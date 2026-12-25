'use strict';

const path = require('path');
const {
  installSyntheticEnvironment,
  assertSafeTestDestinations,
  classifyDatabaseUrl,
} = require('./isolation-guard');
const { getRuntime } = require('./mock-boundary');
const { snapshotStore } = require('./synthetic-store');
const { request } = require('./http');

let singleton = null;

async function createHarness(options = {}) {
  if (singleton) {
    return singleton;
  }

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

  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use('/api/projects', require(path.resolve(__dirname, '../../../backend/routes/projects')));
  app.use('/api/panel-layout', require(path.resolve(__dirname, '../../../backend/routes/panelLayout')));
  app.use('/api/panels', require(path.resolve(__dirname, '../../../backend/routes/panels')));
  app.use('/api/asbuilt', require(path.resolve(__dirname, '../../../backend/routes/asbuilt')));
  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    res.status(500).json({ message: 'Internal server error' });
  });

  boundary.assertMocksInstalled();

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  singleton = {
    app,
    server,
    boundary,
    nodeEnv,
    request: (method, urlPath, opts) => request(server, method, urlPath, opts),
    reset() {
      boundary.reset();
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
      singleton = null;
    },
  };

  return singleton;
}

module.exports = {
  createHarness,
};
