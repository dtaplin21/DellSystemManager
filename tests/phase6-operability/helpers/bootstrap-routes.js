'use strict';

const path = require('path');
const {
  installSyntheticEnvironment,
  assertSafeTestDestinations,
  classifyDatabaseUrl,
  classifyRedisUrl,
} = require('./isolation-guard');
const { getRuntime } = require('./mock-boundary');
const { request } = require('./http');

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

async function createRouteHarness() {
  if (process.env.PHASE6_OPERABILITY_ISOLATED !== '1') {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: run these tests with --config tests/phase6-operability/jest.config.js');
  }

  installSyntheticEnvironment('test');
  assertSafeTestDestinations();

  const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
  if (!destination.disposableSentinel) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: destination verification failed');
  }
  const redis = classifyRedisUrl(process.env.REDIS_URL);
  if (!redis.disposableSentinel) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: redis destination verification failed');
  }

  const boundary = getRuntime();
  boundary.reset();
  boundary.assertMocksInstalled();

  const express = require('express');
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  const root = path.resolve(__dirname, '../../..');
  app.use('/api/projects', require(path.join(root, 'backend/routes/projects')));
  app.use('/api/documents', require(path.join(root, 'backend/routes/documents')));
  app.use('/api/mobile', require(path.join(root, 'backend/routes/mobile')));

  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    res.status(500).json({ message: 'Internal server error', error: err.message });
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
    },
    store() {
      return boundary.state.store;
    },
    async close() {
      await closeListener(server);
    },
  };
}

module.exports = {
  createRouteHarness,
  closeListener,
};
