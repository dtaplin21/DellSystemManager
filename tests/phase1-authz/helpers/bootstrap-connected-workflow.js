'use strict';

const fs = require('fs');
const path = require('path');
const {
  installSyntheticEnvironment,
  assertSafeTestDestinations,
  classifyDatabaseUrl,
} = require('./isolation-guard');
const { getRuntime } = require('./mock-boundary');
const { snapshotStore } = require('./synthetic-store');
const { request } = require('./http');
const { installIsolatedMemoryPool, restoreForbiddenPostgresPool } = require('./isolated-asbuilt');

const UPLOADS_DIR = path.resolve(__dirname, '../../../backend/uploads');

function preventUploadsDirectorySideEffect() {
  const originalExists = fs.existsSync;
  const originalMkdir = fs.mkdirSync;
  fs.existsSync = function patchedExists(target, ...rest) {
    const resolved = path.resolve(String(target));
    if (resolved === UPLOADS_DIR || resolved.startsWith(UPLOADS_DIR + path.sep)) {
      return true;
    }
    return originalExists.call(this, target, ...rest);
  };
  fs.mkdirSync = function patchedMkdir(target, options) {
    const resolved = path.resolve(String(target));
    if (resolved === UPLOADS_DIR || resolved.startsWith(UPLOADS_DIR + path.sep)) {
      return undefined;
    }
    return originalMkdir.call(this, target, options);
  };
  return function restoreFs() {
    fs.existsSync = originalExists;
    fs.mkdirSync = originalMkdir;
  };
}

async function createConnectedWorkflowHarness(options = {}) {
  if (process.env.PHASE1_AUTHZ_ISOLATED !== '1') {
    throw new Error(
      'PHASE1_AUTHZ_ISOLATION: run these tests with --config tests/phase1-authz/jest.config.js'
    );
  }

  const nodeEnv = options.nodeEnv || process.env.NODE_ENV || 'test';
  installSyntheticEnvironment(nodeEnv);
  assertSafeTestDestinations();

  const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
  if (!destination.disposableSentinel) {
    throw new Error('PHASE1_AUTHZ_ISOLATION: destination verification failed');
  }

  const boundary = getRuntime();
  boundary.reset();
  boundary.assertMocksInstalled();

  installIsolatedMemoryPool({
    store: boundary.state.store,
    audit: { queries: [], unhandled: [], mutations: [] },
  });

  const restoreFs = preventUploadsDirectorySideEffect();
  let connectedWorkflowRouter;
  try {
    connectedWorkflowRouter = require(path.resolve(
      __dirname,
      '../../../backend/routes/connected-workflow'
    ));
  } finally {
    restoreFs();
  }

  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use('/api/connected-workflow', connectedWorkflowRouter);
  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    res.status(500).json({ message: 'Internal server error' });
  });

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  return {
    app,
    server,
    boundary,
    request: (method, urlPath, opts) => request(server, method, urlPath, opts),
    reset() {
      boundary.reset();
      try {
        const store = require(path.resolve(
          __dirname,
          '../../../backend/services/project-context-store'
        ));
        if (store && typeof store.clearAllCache === 'function') {
          store.clearAllCache();
        }
      } catch (error) {
        // Context store may not have loaded if the route module failed.
      }
    },
    snapshot() {
      return snapshotStore(boundary.state.store);
    },
    audit() {
      return boundary.state.audit;
    },
    async close() {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      restoreForbiddenPostgresPool();
    },
  };
}

module.exports = {
  createConnectedWorkflowHarness,
  UPLOADS_DIR,
};
