'use strict';

const path = require('path');
const {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  createInitialStore,
  cloneStore,
} = require('./synthetic-store');
const { assertSafeTestDestinations, installPostgresGuard } = require('./isolation-guard');

const ROOT = path.resolve(__dirname, '../../..');
const RUNTIME_KEY = '__phase1AuthzRuntime';

function tableName(table) {
  if (!table) return '';
  return table[Symbol.for('drizzle:Name')] || table[Symbol.for('drizzle:OriginalName')] || '';
}

function extractFilters(condition) {
  const filters = [];
  const columns = [];
  const params = [];

  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node.queryChunks) {
      walk(node.queryChunks);
    }
    const ctor = node.constructor && node.constructor.name;
    if (typeof node.name === 'string' && (ctor === 'PgUUID' || ctor === 'PgText' || ctor === 'PgVarchar' || node.columnType)) {
      columns.push(node.name);
    }
    if (ctor === 'Param' && Object.prototype.hasOwnProperty.call(node, 'value')) {
      params.push(node.value);
    }
  }

  walk(condition);
  const count = Math.min(columns.length, params.length);
  for (let i = 0; i < count; i += 1) {
    filters.push({ column: columns[i], value: params[i] });
  }
  return filters;
}

function camelize(column) {
  return String(column).replace(/_([a-z])/g, (_, ch) => ch.toUpperCase());
}

function rowValue(row, column) {
  if (Object.prototype.hasOwnProperty.call(row, column)) return row[column];
  const camel = camelize(column);
  if (Object.prototype.hasOwnProperty.call(row, camel)) return row[camel];
  return undefined;
}

function matchesFilters(row, filters) {
  return filters.every((filter) => rowValue(row, filter.column) === filter.value);
}

function collectionForTable(store, name) {
  if (name === 'users') return store.users;
  if (name === 'projects') return store.projects;
  if (name === 'panel_layouts') return store.layouts;
  if (name === 'documents') return store.documents;
  if (name === 'qc_data') return store.qcData;
  return [];
}

function normalizeLayout(row) {
  if (!row) return row;
  return {
    ...row,
    projectId: row.projectId || row.project_id,
    project_id: row.project_id || row.projectId,
    destructiveTests: row.destructiveTests || row.destructive_tests || [],
    destructive_tests: row.destructive_tests || row.destructiveTests || [],
    cardinalDirection: row.cardinalDirection || row.cardinal_direction,
    lastUpdated: row.lastUpdated || row.last_updated,
  };
}

function normalizeProject(row) {
  if (!row) return row;
  return {
    ...row,
    userId: row.userId || row.user_id,
    user_id: row.user_id || row.userId,
    cardinalDirection: row.cardinalDirection || row.cardinal_direction,
  };
}

function createAudit() {
  return {
    queries: [],
    mutations: [],
    businessOps: [],
    authCalls: [],
    serviceCalls: [],
  };
}

function createMockBoundary() {
  assertSafeTestDestinations();
  installPostgresGuard();

  const state = {
    store: createInitialStore(),
    audit: createAudit(),
    authMode: 'normal',
  };

  function reset() {
    state.store = createInitialStore();
    state.audit = createAudit();
    state.authMode = 'normal';
  }

  function recordQuery(kind, detail) {
    state.audit.queries.push({ kind, detail, at: Date.now() });
  }

  function recordBusiness(op, detail) {
    state.audit.businessOps.push({ op, detail, at: Date.now() });
  }

  function recordMutation(op, detail) {
    state.audit.mutations.push({ op, detail, at: Date.now() });
  }

  function userByToken(token) {
    return [OWNER_A, OWNER_B, COLLABORATOR_C].find((user) => user.token === token) || null;
  }

  async function queryWithRetry(sql, params = []) {
    recordQuery('sql', { sql, params });
    const normalized = String(sql).replace(/\s+/g, ' ').trim().toLowerCase();

    if (normalized.includes('from users') && normalized.includes('limit 1') && !normalized.includes('where id')) {
      recordBusiness('users.limit1', { sql });
      return { rows: state.store.users.slice(0, 1) };
    }

    if (normalized.includes('from users') && normalized.includes('where id')) {
      recordBusiness('users.byId', { id: params[0] });
      const user = state.store.users.find((row) => row.id === params[0]);
      return { rows: user ? [user] : [] };
    }

    if (normalized.startsWith('insert into users')) {
      recordMutation('users.insert', { params });
      const inserted = {
        id: params[0],
        email: params[1],
        display_name: params[2],
        company: params[3],
        subscription: params[4],
        is_admin: false,
        profile_image_url: params[5],
      };
      state.store.users.push(inserted);
      return { rows: [inserted] };
    }

    if (normalized.includes('from projects') && normalized.includes('user_id')) {
      recordBusiness('projects.byIdAndOwner', { id: params[0], userId: params[1] });
      const project = state.store.projects.find(
        (row) => row.id === params[0] && (row.user_id === params[1] || row.userId === params[1])
      );
      return { rows: project ? [normalizeProject(project)] : [] };
    }

    if (normalized.includes('from projects') && normalized.includes('where id')) {
      recordBusiness('projects.byId.unscoped', { id: params[0] });
      const project = state.store.projects.find((row) => row.id === params[0]);
      return { rows: project ? [normalizeProject(project)] : [] };
    }

    if (normalized.includes('from panel_layouts') && normalized.includes('join projects')) {
      recordBusiness('cardinal.read', { projectId: params[0] });
      const layout = state.store.layouts.find(
        (row) => row.projectId === params[0] || row.project_id === params[0]
      );
      const project = state.store.projects.find((row) => row.id === params[0]);
      if (!layout || !project) return { rows: [] };
      return {
        rows: [
          {
            layout_direction: layout.cardinalDirection || layout.cardinal_direction,
            project_direction: project.cardinalDirection || project.cardinal_direction,
          },
        ],
      };
    }

    if (normalized.startsWith('update panel_layouts') && normalized.includes('cardinal_direction')) {
      recordMutation('cardinal.update', { direction: params[0], projectId: params[1] });
      const layout = state.store.layouts.find(
        (row) => row.projectId === params[1] || row.project_id === params[1]
      );
      if (!layout) return { rows: [] };
      layout.cardinalDirection = params[0];
      layout.cardinal_direction = params[0];
      return { rows: [{ cardinal_direction: params[0] }] };
    }

    if (normalized.includes('select 1')) {
      return { rows: [{ test: 1 }] };
    }

    recordBusiness('sql.unhandled', { sql, params });
    return { rows: [] };
  }

  function runSelect(table, condition) {
    const name = tableName(table);
    recordQuery('drizzle.select', { table: name, filters: extractFilters(condition) });
    recordBusiness('drizzle.select', { table: name });
    const filters = extractFilters(condition);
    const rows = collectionForTable(state.store, name)
      .filter((row) => matchesFilters(row, filters))
      .map((row) => (name === 'panel_layouts' ? normalizeLayout(row) : name === 'projects' ? normalizeProject(row) : { ...row }));
    return rows;
  }

  function runDelete(table, condition) {
    const name = tableName(table);
    recordMutation('drizzle.delete', { table: name, filters: extractFilters(condition) });
    recordBusiness('drizzle.delete', { table: name });
    const filters = extractFilters(condition);
    const rows = collectionForTable(state.store, name);
    const kept = [];
    const deleted = [];
    rows.forEach((row) => {
      if (matchesFilters(row, filters)) {
        deleted.push(row);
      } else {
        kept.push(row);
      }
    });
    rows.splice(0, rows.length, ...kept);
    return deleted;
  }

  function runUpsert(table, values, setValues) {
    const name = tableName(table);
    recordMutation('drizzle.upsert', { table: name, values, setValues });
    recordBusiness('drizzle.upsert', { table: name });
    const rows = collectionForTable(state.store, name);
    const projectId = values.projectId || values.project_id;
    const existingIndex = rows.findIndex(
      (row) => (row.projectId || row.project_id) === projectId
    );
    if (existingIndex >= 0) {
      rows[existingIndex] =
        name === 'panel_layouts'
          ? normalizeLayout({ ...rows[existingIndex], ...setValues, projectId, project_id: projectId })
          : { ...rows[existingIndex], ...setValues };
      return [rows[existingIndex]];
    }
    return runInsert(table, values);
  }

  function runInsert(table, values) {
    const name = tableName(table);
    recordMutation('drizzle.insert', { table: name, values });
    recordBusiness('drizzle.insert', { table: name });
    const row = { ...values };
    if (name === 'panel_layouts') {
      const layout = normalizeLayout({
        patches: [],
        destructiveTests: [],
        destructive_tests: [],
        panels: [],
        ...row,
      });
      state.store.layouts.push(layout);
      return [layout];
    }
    collectionForTable(state.store, name).push(row);
    return [row];
  }

  function runUpdate(table, values, condition) {
    const name = tableName(table);
    recordMutation('drizzle.update', { table: name, values, filters: extractFilters(condition) });
    recordBusiness('drizzle.update', { table: name });
    const filters = extractFilters(condition);
    const rows = collectionForTable(state.store, name);
    const updated = [];
    rows.forEach((row, index) => {
      if (matchesFilters(row, filters)) {
        rows[index] = name === 'panel_layouts' ? normalizeLayout({ ...row, ...values }) : { ...row, ...values };
        updated.push(rows[index]);
      }
    });
    return updated;
  }

  function thenable(executor) {
    const promise = Promise.resolve().then(executor);
    return {
      then: promise.then.bind(promise),
      catch: promise.catch.bind(promise),
      finally: promise.finally.bind(promise),
    };
  }

  const db = {
    select() {
      return {
        from(table) {
          const builderState = { table, condition: null };
          const builder = {
            where(condition) {
              builderState.condition = condition;
              return builder;
            },
            then(resolve, reject) {
              return thenable(() => runSelect(builderState.table, builderState.condition)).then(resolve, reject);
            },
            catch(reject) {
              return thenable(() => runSelect(builderState.table, builderState.condition)).catch(reject);
            },
          };
          return builder;
        },
      };
    },
    insert(table) {
      return {
        values(values) {
          const exec = () => runInsert(table, values);
          const builder = {
            returning() {
              return thenable(exec);
            },
            onConflictDoUpdate({ set } = {}) {
              const execUpsert = () => runUpsert(table, values, set || {});
              return {
                returning() {
                  return thenable(execUpsert);
                },
                then(resolve, reject) {
                  return thenable(execUpsert).then(resolve, reject);
                },
                catch(reject) {
                  return thenable(execUpsert).catch(reject);
                },
              };
            },
            then(resolve, reject) {
              return thenable(exec).then(resolve, reject);
            },
          };
          return builder;
        },
      };
    },
    update(table) {
      return {
        set(values) {
          return {
            where(condition) {
              const exec = () => runUpdate(table, values, condition);
              return {
                returning() {
                  return thenable(exec);
                },
                then(resolve, reject) {
                  return thenable(exec).then(resolve, reject);
                },
              };
            },
          };
        },
      };
    },
    delete(table) {
      return {
        where(condition) {
          const exec = () => runDelete(table, condition);
          return {
            returning() {
              return thenable(exec);
            },
            then(resolve, reject) {
              return thenable(exec).then(resolve, reject);
            },
            catch(reject) {
              return thenable(exec).catch(reject);
            },
          };
        },
      };
    },
  };

  const pool = {
    totalCount: 0,
    idleCount: 0,
    waitingCount: 0,
    async connect() {
      return {
        query: (sql, params) => queryWithRetry(sql, params),
        release() {},
      };
    },
    query: (sql, params) => queryWithRetry(sql, params),
    async end() {},
  };

  const supabase = {
    auth: {
      async getUser(token) {
        state.audit.authCalls.push({ token, mode: state.authMode });
        if (state.authMode === 'unavailable' || token === 'auth-service-down-token') {
          const error = new Error('fetch failed timeout');
          error.code = 'UND_ERR_CONNECT_TIMEOUT';
          error.cause = { code: 'UND_ERR_CONNECT_TIMEOUT' };
          throw error;
        }
        if (token === 'expired-session-token') {
          return { data: { user: null }, error: { message: 'Token expired', status: 401 } };
        }
        if (token === 'invalid-session-token') {
          return { data: { user: null }, error: { message: 'invalid JWT', status: 401 } };
        }
        const user = userByToken(token);
        if (!user) {
          return { data: { user: null }, error: { message: 'invalid token', status: 401 } };
        }
        return {
          data: {
            user: {
              id: user.id,
              email: user.email,
              user_metadata: { display_name: user.display_name, company: user.company },
            },
          },
          error: null,
        };
      },
    },
    from(table) {
      const filters = [];
      let operation = 'select';
      const collectionForSupabaseTable = () => {
        if (table === 'file_metadata') return state.store.files;
        if (table === 'asbuilt_records') return state.store.asbuilt;
        return [];
      };
      const matchingRows = () =>
        collectionForSupabaseTable().filter((row) =>
          filters.every((filter) => row[filter.column] === filter.value)
        );
      const executeSelect = () => {
        recordBusiness('supabase.from', { table, filters: filters.slice(), operation: 'select' });
        return matchingRows().map((row) => ({ ...row }));
      };
      const executeDelete = () => {
        recordMutation('supabase.delete', { table, filters: filters.slice() });
        recordBusiness('supabase.delete', { table, filters: filters.slice() });
        const rows = collectionForSupabaseTable();
        const kept = [];
        const deleted = [];
        rows.forEach((row) => {
          if (filters.every((filter) => row[filter.column] === filter.value)) {
            deleted.push(row);
          } else {
            kept.push(row);
          }
        });
        rows.splice(0, rows.length, ...kept);
        return deleted;
      };
      const builder = {
        select() {
          operation = 'select';
          return builder;
        },
        delete() {
          operation = 'delete';
          return builder;
        },
        eq(column, value) {
          filters.push({ column, value });
          return builder;
        },
        order() {
          const rows = table === 'file_metadata' || table === 'asbuilt_records' ? executeSelect() : [];
          if (table !== 'file_metadata' && table !== 'asbuilt_records') {
            recordBusiness('supabase.from', { table, filters: filters.slice() });
          }
          return Promise.resolve({ data: rows, error: null });
        },
        async single() {
          const rows = executeSelect();
          if (!rows.length) {
            return { data: null, error: { message: 'not found', code: 'PGRST116' } };
          }
          return { data: rows[0], error: null };
        },
        then(resolve, reject) {
          if (operation === 'delete') {
            const deleted = executeDelete();
            return Promise.resolve({ data: deleted, error: null }).then(resolve, reject);
          }
          if (table === 'file_metadata' || table === 'asbuilt_records') {
            return Promise.resolve({ data: executeSelect(), error: null }).then(resolve, reject);
          }
          recordBusiness('supabase.from', { table, filters: filters.slice() });
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  };

  function asbuiltAuthUserRequiredError() {
    const error = new Error('Authenticated user ID is required');
    error.code = 'AUTH_USER_REQUIRED';
    error.status = 401;
    return error;
  }

  function asbuiltProjectNotFoundError() {
    const error = new Error('Project not found');
    error.code = 'PROJECT_NOT_FOUND';
    error.status = 404;
    return error;
  }

  function requireAsbuiltUserId(userId) {
    if (typeof userId !== 'string' || userId.trim() === '') {
      throw asbuiltAuthUserRequiredError();
    }
    return userId;
  }

  function assertMockOwnedProject(projectId, userId) {
    requireAsbuiltUserId(userId);
    const project = state.store.projects.find(
      (row) => row.id === projectId && (row.user_id === userId || row.userId === userId)
    );
    if (!project) {
      throw asbuiltProjectNotFoundError();
    }
    return project;
  }

  class MockAsbuiltService {
    async getPanelRecords(projectId, panelId, userId) {
      recordBusiness('asbuilt.getPanelRecords', { projectId, panelId, userId });
      state.audit.serviceCalls.push({ op: 'asbuilt.getPanelRecords', projectId, panelId, userId });
      assertMockOwnedProject(projectId, userId);
      return state.store.asbuilt.filter(
        (row) => row.project_id === projectId && (!panelId || row.panel_id === panelId)
      );
    }

    async getProjectRecords(projectId, userId) {
      recordBusiness('asbuilt.getProjectRecords', { projectId, userId });
      state.audit.serviceCalls.push({ op: 'asbuilt.getProjectRecords', projectId, userId });
      assertMockOwnedProject(projectId, userId);
      return state.store.asbuilt.filter((row) => row.project_id === projectId);
    }

    async getRecordsByDomain(projectId, domain, userId) {
      recordBusiness('asbuilt.getRecordsByDomain', { projectId, domain, userId });
      assertMockOwnedProject(projectId, userId);
      return state.store.asbuilt.filter((row) => row.project_id === projectId && row.domain === domain);
    }

    async getProjectSummary(projectId, userId) {
      recordBusiness('asbuilt.getProjectSummary', { projectId, userId });
      state.audit.serviceCalls.push({ op: 'asbuilt.getProjectSummary', projectId, userId });
      assertMockOwnedProject(projectId, userId);
      const records = state.store.asbuilt.filter((row) => row.project_id === projectId);
      return { totalRecords: records.length, projectId };
    }

    async getRecordById(recordId, userId) {
      recordBusiness('asbuilt.getRecordById', { recordId, userId });
      state.audit.serviceCalls.push({ op: 'asbuilt.getRecordById', recordId, userId });
      requireAsbuiltUserId(userId);
      const record = state.store.asbuilt.find((row) => row.id === recordId) || null;
      if (!record) {
        return null;
      }
      const project = state.store.projects.find(
        (row) =>
          row.id === record.project_id && (row.user_id === userId || row.userId === userId)
      );
      if (!project) {
        return null;
      }
      return { ...record };
    }

    async updateRecord(recordId, updateData, userId) {
      recordBusiness('asbuilt.updateRecord', { recordId, userId });
      state.audit.serviceCalls.push({ op: 'asbuilt.updateRecord', recordId, userId });
      requireAsbuiltUserId(userId);
      const record = state.store.asbuilt.find((row) => row.id === recordId) || null;
      if (!record) {
        return undefined;
      }
      const project = state.store.projects.find(
        (row) =>
          row.id === record.project_id && (row.user_id === userId || row.userId === userId)
      );
      if (!project) {
        return undefined;
      }
      recordMutation('asbuilt.updateRecord', { recordId, userId, projectId: record.project_id });
      if (updateData && Object.prototype.hasOwnProperty.call(updateData, 'mappedData')) {
        record.mapped_data = updateData.mappedData;
      }
      if (updateData && Object.prototype.hasOwnProperty.call(updateData, 'aiConfidence')) {
        record.ai_confidence = updateData.aiConfidence;
      }
      if (updateData && Object.prototype.hasOwnProperty.call(updateData, 'requiresReview')) {
        record.requires_review = updateData.requiresReview;
      }
      return { ...record };
    }

    async deleteRecord(recordId, userId) {
      recordBusiness('asbuilt.deleteRecord', { recordId, userId });
      state.audit.serviceCalls.push({ op: 'asbuilt.deleteRecord', recordId, userId });
      requireAsbuiltUserId(userId);
      const index = state.store.asbuilt.findIndex((row) => row.id === recordId);
      if (index < 0) {
        return undefined;
      }
      const record = state.store.asbuilt[index];
      const project = state.store.projects.find(
        (row) =>
          row.id === record.project_id && (row.user_id === userId || row.userId === userId)
      );
      if (!project) {
        return undefined;
      }
      recordMutation('asbuilt.deleteRecord', { recordId, userId, projectId: record.project_id });
      state.store.asbuilt.splice(index, 1);
      return { ...record };
    }
  }

  class MockAsbuiltImportAI {
    constructor() {}
  }

  const formExportService = {};

  const websocket = {
    wsSendToRoom() {},
    setupWebSocketServer() {},
  };

  const dbExports = {
    __phase1AuthzMock: true,
    db,
    supabase,
    pool,
    queryWithRetry,
    createUserScopedSupabaseClient() {
      return supabase;
    },
    async connectToDatabase() {
      throw new Error('PHASE1_AUTHZ_ISOLATION: connectToDatabase is forbidden in mocked tests');
    },
    async applyMigrations() {
      throw new Error('PHASE1_AUTHZ_ISOLATION: applyMigrations is forbidden in mocked tests');
    },
    async getMigrationStatus() {
      return { total: 0, applied: 0, pending: 0, failed: 0, migrations: [] };
    },
    getPoolHealth() {
      return { totalCount: 0, idleCount: 0, waitingCount: 0 };
    },
    async resetPool() {},
    async testDatabaseConnection() {
      return false;
    },
  };

  const supabaseServerExports = {
    __phase1AuthzMock: true,
    supabase,
    getAuthenticatedUser: async () => ({ user: null, error: 'mocked' }),
    requireAuth: async (req, res) => res.status(401).json({ message: 'mocked' }),
  };

  function assertMocksInstalled() {
    if (process.env.PHASE1_AUTHZ_ISOLATED !== '1') {
      throw new Error(
        'PHASE1_AUTHZ_ISOLATION: run these tests with --config tests/phase1-authz/jest.config.js'
      );
    }
    const loadedDb = require('../mocks/db');
    if (!loadedDb || loadedDb.__phase1AuthzMock !== true) {
      throw new Error('PHASE1_AUTHZ_ISOLATION: database mock was not installed');
    }
  }

  return {
    state,
    reset,
    cloneStore,
    assertMocksInstalled,
    dbExports,
    supabaseServerExports,
    MockAsbuiltService,
    MockAsbuiltImportAI,
    setAuthMode(mode) {
      state.authMode = mode;
    },
  };
}

function getRuntime() {
  if (!global[RUNTIME_KEY]) {
    if (process.env.PHASE1_AUTHZ_ISOLATED !== '1') {
      throw new Error(
        'PHASE1_AUTHZ_ISOLATION: mock runtime refused to start outside the isolated Jest config'
      );
    }
    assertSafeTestDestinations();
    installPostgresGuard();
    global[RUNTIME_KEY] = createMockBoundary();
  }
  return global[RUNTIME_KEY];
}

module.exports = {
  createMockBoundary,
  getRuntime,
  extractFilters,
};
