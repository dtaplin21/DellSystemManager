'use strict';

const path = require('path');
const {
  installSyntheticEnvironment,
  assertSafeTestDestinations,
  classifyDatabaseUrl,
} = require('./isolation-guard');
const { getRuntime } = require('./mock-boundary');
const { request } = require('./http');

let singleton = null;

async function createHarness() {
  if (singleton) {
    return singleton;
  }

  if (process.env.PHASE4_INTEGRITY_ISOLATED !== '1') {
    throw new Error('PHASE4_INTEGRITY_ISOLATION: run these tests with --config tests/phase4-integrity/jest.config.js');
  }

  installSyntheticEnvironment('test');
  assertSafeTestDestinations();

  const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
  if (!destination.disposableSentinel) {
    throw new Error('PHASE4_INTEGRITY_ISOLATION: destination verification failed');
  }

  const boundary = getRuntime();
  boundary.reset();
  boundary.assertMocksInstalled();

  const express = require('express');
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  const root = path.resolve(__dirname, '../../..');
  app.use('/api/qc-data', require(path.join(root, 'backend/routes/qc-data')));
  app.use('/api/ai-automation', require(path.join(root, 'backend/routes/ai-automation')));
  app.use('/api/projects', require(path.join(root, 'backend/routes/projects')));

  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    res.status(500).json({ message: 'Internal server error', error: err.message });
  });

  boundary.assertMocksInstalled();

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  singleton = {
    app,
    server,
    boundary,
    request: (method, urlPath, opts) => request(server, method, urlPath, opts),
    reset() {
      boundary.reset();
    },
    audit() {
      return boundary.state.audit;
    },
    store() {
      return boundary.state.store;
    },
    failDeleteTable(table) {
      boundary.state.failDeleteTable = table;
    },
    failLayoutUpdate() {
      boundary.state.failLayoutUpdate = true;
    },
    failLayoutRead() {
      boundary.state.failLayoutRead = true;
    },
    failLayoutUpdateInvoked() {
      return boundary.state.failLayoutUpdateInvoked;
    },
    failLayoutReadInvoked() {
      return boundary.state.failLayoutReadInvoked;
    },
    async close() {
      await closeListener(server);
      singleton = null;
    },
  };

  return singleton;
}

function closeListener(server) {
  return new Promise((resolve) => {
    if (!server) {
      resolve();
      return;
    }
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    const timer = setTimeout(resolve, 1000);
    server.close(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

module.exports = {
  createHarness,
};
