'use strict';

const path = require('path');
const { assertSafeTestDestinations, classifyDatabaseUrl } = require('./isolation-guard');
const { getRuntime } = require('./mock-boundary');
const { installIsolatedMemoryPool, restoreForbiddenPostgresPool } = require('./isolated-asbuilt');

const PROJECT_CONTEXT_PATH = path.resolve(
  __dirname,
  '../../../backend/services/project-context-store.js'
);

function clearModule(modulePath) {
  try {
    const resolved = require.resolve(modulePath);
    delete require.cache[resolved];
  } catch (error) {
    // Module was never loaded.
  }
}

function createIsolatedProjectContextRuntime() {
  if (process.env.PHASE1_AUTHZ_ISOLATED !== '1') {
    throw new Error(
      'PHASE1_AUTHZ_ISOLATION: run these tests with --config tests/phase1-authz/jest.config.js'
    );
  }
  assertSafeTestDestinations();
  const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
  if (!destination.disposableSentinel) {
    throw new Error('PHASE1_AUTHZ_ISOLATION: destination verification failed before project-context load');
  }

  const runtime = getRuntime();
  runtime.reset();
  runtime.assertMocksInstalled();

  const memoryState = {
    store: runtime.state.store,
    audit: { queries: [], unhandled: [], mutations: [] },
  };
  installIsolatedMemoryPool(memoryState);

  const loadedDb = require('../mocks/db');
  if (!loadedDb || loadedDb.__phase1AuthzMock !== true) {
    throw new Error('PHASE1_AUTHZ_ISOLATION: project-context tests require the mocked database boundary');
  }

  clearModule(PROJECT_CONTEXT_PATH);
  const store = require(PROJECT_CONTEXT_PATH);
  assertSafeTestDestinations();

  if (!store || typeof store.getProjectContext !== 'function') {
    throw new Error('Real project-context-store export is missing getProjectContext');
  }
  if (typeof store.clearAllCache === 'function') {
    store.clearAllCache();
  }

  return {
    store,
    runtime,
    reset() {
      runtime.reset();
      if (typeof store.clearAllCache === 'function') {
        store.clearAllCache();
      }
    },
    snapshot() {
      return JSON.stringify({
        projects: runtime.state.store.projects,
        layouts: runtime.state.store.layouts,
        documents: runtime.state.store.documents,
        qcData: runtime.state.store.qcData,
        asbuilt: runtime.state.store.asbuilt,
      });
    },
    restore() {
      if (typeof store.clearAllCache === 'function') {
        store.clearAllCache();
      }
      restoreForbiddenPostgresPool();
    },
  };
}

module.exports = {
  PROJECT_CONTEXT_PATH,
  createIsolatedProjectContextRuntime,
};
