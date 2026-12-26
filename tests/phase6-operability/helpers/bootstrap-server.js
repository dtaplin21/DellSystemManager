'use strict';

const {
  installSyntheticEnvironment,
  assertSafeTestDestinations,
  classifyDatabaseUrl,
  classifyRedisUrl,
} = require('./isolation-guard');
const { getRuntime } = require('./mock-boundary');
const { request } = require('./http');
const { loadRealServerApp } = require('./rate-limiter');
const { closeListener } = require('./bootstrap-routes');

async function createServerHarness() {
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

  const app = loadRealServerApp();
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
  createServerHarness,
};
