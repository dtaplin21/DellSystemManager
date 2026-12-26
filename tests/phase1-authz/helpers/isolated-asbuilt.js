'use strict';

const path = require('path');
const {
  assertSafeTestDestinations,
  classifyDatabaseUrl,
  installPostgresGuard,
  loadPgCopies,
  SENTINEL_DATABASE_URL,
} = require('./isolation-guard');
const { createInitialStore } = require('./synthetic-store');

const REAL_ASBUILT_PATH = path.resolve(__dirname, '../../../backend/services/asbuiltService.js');
const FORM_TO_PANEL_PATH = path.resolve(__dirname, '../../../backend/services/formToPanelService.js');
const PANEL_LAYOUT_SERVICE_PATH = path.resolve(__dirname, '../../../backend/services/panelLayoutService.js');

function normalizeSql(sql) {
  return String(sql).replace(/\s+/g, ' ').trim().toLowerCase();
}

function cloneRow(row) {
  return row ? JSON.parse(JSON.stringify(row)) : row;
}

function createIsolatedMemoryPoolClass(getStore, audit) {
  return class IsolatedMemoryPool {
    constructor(config = {}) {
      assertSafeTestDestinations();
      const connectionString = config.connectionString || process.env.DATABASE_URL;
      const classified = classifyDatabaseUrl(connectionString);
      if (!classified.disposableSentinel) {
        throw new Error(
          'PHASE1_AUTHZ_ISOLATION: isolated memory pool refused a non-sentinel database destination'
        );
      }
      this.__phase1AuthzMemoryPool = true;
      this.config = { connectionString: SENTINEL_DATABASE_URL };
    }

    async query(sql, params = []) {
      assertSafeTestDestinations();
      const store = getStore();
      const normalized = normalizeSql(sql);
      audit.queries.push({ sql: normalized, params: params.slice() });

      if (normalized.startsWith('update asbuilt_records')) {
        const recordId = params[3];
        const projectId = params[4];
        const record = store.asbuilt.find((row) => row.id === recordId && row.project_id === projectId);
        if (!record) {
          return { rows: [] };
        }
        const mapped = params[0];
        record.mapped_data = typeof mapped === 'string' ? JSON.parse(mapped) : mapped;
        record.ai_confidence = params[1];
        record.requires_review = params[2];
        record.updated_at = new Date().toISOString();
        audit.mutations = audit.mutations || [];
        audit.mutations.push({ op: 'asbuilt.update', recordId, projectId });
        return { rows: [cloneRow(record)] };
      }

      if (normalized.startsWith('delete from asbuilt_records')) {
        const recordId = params[0];
        const projectId = params[1];
        const index = store.asbuilt.findIndex(
          (row) => row.id === recordId && (!projectId || row.project_id === projectId)
        );
        if (index < 0) {
          return { rows: [] };
        }
        const [deleted] = store.asbuilt.splice(index, 1);
        audit.mutations = audit.mutations || [];
        audit.mutations.push({ op: 'asbuilt.delete', recordId, projectId });
        return { rows: [cloneRow(deleted)] };
      }

      if (
        normalized.startsWith('select') &&
        normalized.includes('from asbuilt_records') &&
        normalized.includes('where id')
      ) {
        const record = store.asbuilt.find((row) => row.id === params[0]);
        return { rows: record ? [cloneRow(record)] : [] };
      }

      if (
        normalized.startsWith('select') &&
        normalized.includes('from projects') &&
        normalized.includes('user_id') &&
        normalized.includes('where id')
      ) {
        const project = store.projects.find(
          (row) => row.id === params[0] && (row.user_id === params[1] || row.userId === params[1])
        );
        return { rows: project ? [{ id: project.id }] : [] };
      }

      if (
        normalized.startsWith('select') &&
        normalized.includes('from asbuilt_records') &&
        normalized.includes('project_id')
      ) {
        const rows = store.asbuilt
          .filter((row) => row.project_id === params[0])
          .map(cloneRow);
        return { rows };
      }

      audit.unhandled.push({ sql: normalized, params: params.slice() });
      return { rows: [] };
    }

    async connect() {
      assertSafeTestDestinations();
      return {
        query: (sql, params) => this.query(sql, params),
        release() {},
      };
    }

    async end() {}
  };
}

function installIsolatedMemoryPool(state) {
  assertSafeTestDestinations();
  const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
  if (!destination.disposableSentinel) {
    throw new Error('PHASE1_AUTHZ_ISOLATION: destination verification failed before memory pool install');
  }

  const IsolatedMemoryPool = createIsolatedMemoryPoolClass(() => state.store, state.audit);
  for (const pg of loadPgCopies()) {
    pg.Pool = IsolatedMemoryPool;
    pg.__phase1AuthzGuarded = true;
    pg.__phase1AuthzMemoryPool = true;
  }
}

function restoreForbiddenPostgresPool() {
  for (const pg of loadPgCopies()) {
    pg.__phase1AuthzGuarded = false;
    pg.__phase1AuthzMemoryPool = false;
  }
  installPostgresGuard();
}

function clearModule(modulePath) {
  try {
    const resolved = require.resolve(modulePath);
    delete require.cache[resolved];
  } catch (error) {
    // Module was never loaded.
  }
}

function createIsolatedAsbuiltRuntime() {
  if (process.env.PHASE1_AUTHZ_ISOLATED !== '1') {
    throw new Error(
      'PHASE1_AUTHZ_ISOLATION: run these tests with --config tests/phase1-authz/jest.config.js'
    );
  }
  assertSafeTestDestinations();

  const state = {
    store: createInitialStore(),
    audit: { queries: [], unhandled: [], mutations: [] },
  };

  function reset() {
    state.store = createInitialStore();
    state.audit = { queries: [], unhandled: [], mutations: [] };
  }

  installIsolatedMemoryPool(state);
  clearModule(REAL_ASBUILT_PATH);
  const AsbuiltService = require(REAL_ASBUILT_PATH);
  assertSafeTestDestinations();

  if (typeof AsbuiltService !== 'function') {
    throw new Error('Real asbuiltService export is not a constructor');
  }

  const service = new AsbuiltService();
  if (!service.pool || service.pool.__phase1AuthzMemoryPool !== true) {
    throw new Error('PHASE1_AUTHZ_ISOLATION: asbuiltService did not receive the isolated memory pool');
  }

  return {
    state,
    service,
    AsbuiltService,
    reset,
    restore: restoreForbiddenPostgresPool,
  };
}

function requireFormToPanelServiceIsolated() {
  if (process.env.PHASE1_AUTHZ_ISOLATED !== '1') {
    throw new Error(
      'PHASE1_AUTHZ_ISOLATION: run these tests with --config tests/phase1-authz/jest.config.js'
    );
  }
  assertSafeTestDestinations();
  const state = {
    store: createInitialStore(),
    audit: { queries: [], unhandled: [] },
  };
  installIsolatedMemoryPool(state);
  clearModule(REAL_ASBUILT_PATH);
  clearModule(FORM_TO_PANEL_PATH);
  clearModule(PANEL_LAYOUT_SERVICE_PATH);

  let loaded;
  let thrown = null;
  try {
    loaded = require(FORM_TO_PANEL_PATH);
  } catch (error) {
    thrown = error;
  }
  assertSafeTestDestinations();
  return { loaded, thrown, restore: restoreForbiddenPostgresPool };
}

module.exports = {
  REAL_ASBUILT_PATH,
  FORM_TO_PANEL_PATH,
  createIsolatedAsbuiltRuntime,
  requireFormToPanelServiceIsolated,
  restoreForbiddenPostgresPool,
  installIsolatedMemoryPool,
};
