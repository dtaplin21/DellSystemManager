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

let singleton = null;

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

async function createServerHarness() {
  if (singleton) {
    return singleton;
  }

  if (process.env.PHASE5_PAYMENTS_ISOLATED !== '1') {
    throw new Error('PHASE5_PAYMENTS_ISOLATION: run these tests with --config tests/phase5-payments/jest.config.js');
  }

  installSyntheticEnvironment('test');
  assertSafeTestDestinations();

  const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
  if (!destination.disposableSentinel) {
    throw new Error('PHASE5_PAYMENTS_ISOLATION: destination verification failed');
  }
  const redis = classifyRedisUrl(process.env.REDIS_URL);
  if (!redis.disposableSentinel) {
    throw new Error('PHASE5_PAYMENTS_ISOLATION: redis destination verification failed');
  }

  const boundary = getRuntime();
  boundary.reset();
  boundary.assertMocksInstalled();

  const root = path.resolve(__dirname, '../../..');
  const app = require(path.join(root, 'backend/server'));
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
    setFailPersistence(value) {
      boundary.setFailPersistence(value);
    },
    async close() {
      await closeListener(server);
      singleton = null;
    },
  };

  return singleton;
}

module.exports = {
  createServerHarness,
};
