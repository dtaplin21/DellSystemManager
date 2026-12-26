'use strict';

const {
  OWNER_A,
  OWNER_B,
  createInitialStore,
  cloneStore,
} = require('./synthetic-store');
const { assertSafeTestDestinations, installPostgresGuard } = require('./isolation-guard');

const RUNTIME_KEY = '__phase4IntegrityRuntime';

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
  if (name === 'uploaded_files') return store.uploadedFiles;
  if (name === 'file_metadata') return store.fileMetadata;
  if (name === 'asbuilt_records') return store.forms;
  if (name === 'automation_jobs') return store.jobs;
  return [];
}

function normalizeProject(row) {
  if (!row) return row;
  return {
    ...row,
    userId: row.userId || row.user_id,
    user_id: row.user_id || row.userId,
  };
}

function normalizeRow(name, row) {
  if (!row) return row;
  if (name === 'projects') return normalizeProject(row);
  if (name === 'users') {
    return {
      ...row,
      displayName: row.displayName || row.display_name,
    };
  }
  return {
    ...row,
    projectId: row.projectId || row.project_id,
    project_id: row.project_id || row.projectId,
  };
}

function createAudit() {
  return {
    queries: [],
    mutations: [],
    businessOps: [],
    authCalls: [],
    sql: [],
  };
}

function createMockBoundary() {
  assertSafeTestDestinations();
  installPostgresGuard({ mode: 'delegate' });

  const state = {
    store: createInitialStore(),
    audit: createAudit(),
    failDeleteTable: null,
    failLayoutUpdate: false,
    failLayoutRead: false,
    failLayoutUpdateInvoked: 0,
    failLayoutReadInvoked: 0,
    transactionSnapshot: null,
    drizzleTxSnapshot: null,
    transactionStarts: 0,
    transactionCommits: 0,
    transactionRollbacks: 0,
  };

  function reset() {
    state.store = createInitialStore();
    state.audit = createAudit();
    state.failDeleteTable = null;
    state.failLayoutUpdate = false;
    state.failLayoutRead = false;
    state.failLayoutUpdateInvoked = 0;
    state.failLayoutReadInvoked = 0;
    state.transactionSnapshot = null;
    state.drizzleTxSnapshot = null;
    state.transactionStarts = 0;
    state.transactionCommits = 0;
    state.transactionRollbacks = 0;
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
    return [OWNER_A, OWNER_B].find((user) => user.token === token) || null;
  }

  function deleteFromStore(table, projectId) {
    const collection = collectionForTable(state.store, table);
    const kept = [];
    let deleted = 0;
    collection.forEach((row) => {
      const matches = row.project_id === projectId || row.projectId === projectId;
      if (matches) {
        deleted += 1;
      } else {
        kept.push(row);
      }
    });
    collection.splice(0, collection.length, ...kept);
    return deleted;
  }

  function deleteProjects(params, normalized) {
    const projectId = params[0];
    const scopedToOwner = /\buser_id\b/.test(normalized);
    const userId = scopedToOwner ? params[1] : null;
    const kept = [];
    let deleted = 0;
    state.store.projects.forEach((row) => {
      const idMatch = row.id === projectId;
      const ownerMatch = !scopedToOwner || row.user_id === userId || row.userId === userId;
      if (idMatch && ownerMatch) {
        deleted += 1;
      } else {
        kept.push(row);
      }
    });
    state.store.projects.splice(0, state.store.projects.length, ...kept);
    return deleted;
  }

  async function queryWithRetry(sql, params = []) {
    const text = String(sql);
    const normalized = text.replace(/\s+/g, ' ').trim().toLowerCase();
    recordQuery('sql', { sql: text, params });
    state.audit.sql.push({ sql: text, params, at: Date.now() });

    if (normalized === 'begin') {
      state.transactionSnapshot = cloneStore(state.store);
      return { rows: [], rowCount: 0 };
    }
    if (normalized === 'commit') {
      state.transactionSnapshot = null;
      return { rows: [], rowCount: 0 };
    }
    if (normalized === 'rollback') {
      if (state.transactionSnapshot) {
        state.store = cloneStore(state.transactionSnapshot);
      }
      state.transactionSnapshot = null;
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith('select') && normalized.includes('from users') && normalized.includes('where id')) {
      const user = state.store.users.find((row) => row.id === params[0]);
      return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
    }

    if (normalized.startsWith('select') && normalized.includes('from projects') && normalized.includes('user_id')) {
      const project = state.store.projects.find(
        (row) => row.id === params[0] && (row.user_id === params[1] || row.userId === params[1])
      );
      return { rows: project ? [normalizeProject(project)] : [], rowCount: project ? 1 : 0 };
    }

    if (normalized.startsWith('select') && normalized.includes('from projects') && normalized.includes('where id')) {
      const project = state.store.projects.find((row) => row.id === params[0]);
      return { rows: project ? [normalizeProject(project)] : [], rowCount: project ? 1 : 0 };
    }

    if (normalized.startsWith('select') && normalized.includes('from documents') && normalized.includes('project_id')) {
      const rows = state.store.documents
        .filter((row) => row.project_id === params[0] || row.projectId === params[0])
        .map((row) => ({ path: row.path }));
      return { rows, rowCount: rows.length };
    }

    if (normalized.startsWith('select') && normalized.includes('from uploaded_files') && normalized.includes('project_id')) {
      const rows = state.store.uploadedFiles
        .filter((row) => row.project_id === params[0] || row.projectId === params[0])
        .map((row) => ({ file_path: row.file_path || row.filePath, ...row }));
      return { rows, rowCount: rows.length };
    }

    const deleteMatch = normalized.match(/^delete from ([a-z0-9_]+)/);
    if (deleteMatch) {
      const table = deleteMatch[1];
      if (state.failDeleteTable && state.failDeleteTable === table) {
        const error = new Error(`synthetic delete failure for ${table}`);
        error.code = 'PHASE4_DELETE_FAILED';
        throw error;
      }
      const deleted =
        table === 'projects' ? deleteProjects(params, normalized) : deleteFromStore(table, params[0]);
      recordMutation('sql.delete', {
        table,
        projectId: params[0],
        userId: table === 'projects' && /\buser_id\b/.test(normalized) ? params[1] : undefined,
        deleted,
      });
      return { rows: [], rowCount: deleted };
    }

    if (normalized.includes('select 1') || normalized.includes('select now()')) {
      return { rows: [{ test: 1 }], rowCount: 1 };
    }

    recordBusiness('sql.unhandled', { sql: text, params });
    return { rows: [], rowCount: 0 };
  }

  function runSelect(table, condition, limit) {
    const name = tableName(table);
    recordQuery('drizzle.select', { table: name, filters: extractFilters(condition) });
    recordBusiness('drizzle.select', { table: name });
    if (!table) {
      const error = new Error('PHASE4_INTEGRITY: drizzle select received a missing table export');
      error.code = 'MISSING_TABLE_EXPORT';
      throw error;
    }
    if (state.failLayoutRead && name === 'panel_layouts') {
      state.failLayoutReadInvoked += 1;
      const error = new Error('synthetic panel_layouts read failure');
      error.code = 'PHASE4_LAYOUT_READ_FAILED';
      throw error;
    }
    const filters = extractFilters(condition);
    let rows = collectionForTable(state.store, name)
      .filter((row) => matchesFilters(row, filters))
      .map((row) => normalizeRow(name, row));
    if (typeof limit === 'number') {
      rows = rows.slice(0, limit);
    }
    return rows;
  }

  function runDelete(table, condition) {
    const name = tableName(table);
    recordMutation('drizzle.delete', { table: name, filters: extractFilters(condition) });
    const filters = extractFilters(condition);
    const rows = collectionForTable(state.store, name);
    const kept = [];
    const deleted = [];
    rows.forEach((row) => {
      if (matchesFilters(row, filters)) deleted.push(row);
      else kept.push(row);
    });
    rows.splice(0, rows.length, ...kept);
    return deleted;
  }

  function runInsert(table, values) {
    const name = tableName(table);
    recordMutation('drizzle.insert', { table: name, values });
    recordBusiness('drizzle.insert', { table: name });
    if (!table) {
      const error = new Error('PHASE4_INTEGRITY: drizzle insert received a missing table export');
      error.code = 'MISSING_TABLE_EXPORT';
      throw error;
    }
    const row = normalizeRow(name, { ...values });
    collectionForTable(state.store, name).push(row);
    return [row];
  }

  function runUpdate(table, values, condition) {
    const name = tableName(table);
    recordMutation('drizzle.update', { table: name, values, filters: extractFilters(condition) });
    recordBusiness('drizzle.update', { table: name });
    if (!table) {
      const error = new Error('PHASE4_INTEGRITY: drizzle update received a missing table export');
      error.code = 'MISSING_TABLE_EXPORT';
      throw error;
    }
    if (state.failLayoutUpdate && name === 'panel_layouts') {
      state.failLayoutUpdateInvoked += 1;
      const error = new Error('synthetic panel_layouts update failure');
      error.code = 'PHASE4_LAYOUT_UPDATE_FAILED';
      throw error;
    }
    const filters = extractFilters(condition);
    const rows = collectionForTable(state.store, name);
    const updated = [];
    rows.forEach((row, index) => {
      if (matchesFilters(row, filters)) {
        rows[index] = normalizeRow(name, { ...row, ...values });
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

  function selectBuilder(table, condition) {
    const builderState = { table, condition, limit: undefined };
    const builder = {
      where(nextCondition) {
        builderState.condition = nextCondition;
        return builder;
      },
      limit(value) {
        builderState.limit = value;
        return builder;
      },
      orderBy() {
        return builder;
      },
      then(resolve, reject) {
        return thenable(() => runSelect(builderState.table, builderState.condition, builderState.limit)).then(
          resolve,
          reject
        );
      },
      catch(reject) {
        return thenable(() => runSelect(builderState.table, builderState.condition, builderState.limit)).catch(reject);
      },
    };
    return builder;
  }

  function createQueryApi() {
    return {
      select() {
        return {
          from(table) {
            return selectBuilder(table, null);
          },
        };
      },
      insert(table) {
        return {
          values(values) {
            const exec = () => runInsert(table, values);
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
                  catch(reject) {
                    return thenable(exec).catch(reject);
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
  }

  const db = createQueryApi();

  // Production drizzle(pool, { schema }) exposes db.transaction. Owner QC save
  // uses that path when it exists. Snapshot/rollback must undo in-transaction
  // qc_data inserts when panel_layouts read or write fails.
  db.transaction = async function transaction(callback) {
    if (typeof callback !== 'function') {
      throw new Error('PHASE4_INTEGRITY: db.transaction requires a callback');
    }
    const snapshot = cloneStore(state.store);
    state.drizzleTxSnapshot = snapshot;
    state.transactionStarts += 1;
    recordBusiness('drizzle.transaction.begin', {});
    recordMutation('drizzle.transaction.begin', {});
    const tx = createQueryApi();
    try {
      const result = await callback(tx);
      state.drizzleTxSnapshot = null;
      state.transactionCommits += 1;
      recordBusiness('drizzle.transaction.commit', {});
      recordMutation('drizzle.transaction.commit', {});
      return result;
    } catch (error) {
      state.store = cloneStore(snapshot);
      state.drizzleTxSnapshot = null;
      state.transactionRollbacks += 1;
      recordBusiness('drizzle.transaction.rollback', {
        message: error && error.message,
      });
      recordMutation('drizzle.transaction.rollback', {
        message: error && error.message,
      });
      throw error;
    }
  };

  const pool = {
    totalCount: 0,
    idleCount: 0,
    waitingCount: 0,
    async connect() {
      return {
        query: (sql, params) => queryWithRetry(sql, params),
        release() {},
        connectionParameters: {
          host: '127.0.0.1',
          database: 'phase4_integrity_disposable_mock',
          port: 1,
        },
      };
    },
    query: (sql, params) => queryWithRetry(sql, params),
    async end() {},
    on() {
      return pool;
    },
  };

  const supabase = {
    auth: {
      async getUser(token) {
        state.audit.authCalls.push({ token });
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
  };

  const dbExports = {
    __phase4IntegrityMock: true,
    db,
    supabase,
    pool,
    queryWithRetry,
    createUserScopedSupabaseClient() {
      return supabase;
    },
    async connectToDatabase() {
      return true;
    },
    async applyMigrations() {
      return true;
    },
  };

  function assertMocksInstalled() {
    if (process.env.PHASE4_INTEGRITY_ISOLATED !== '1') {
      throw new Error('PHASE4_INTEGRITY_ISOLATION: run these tests with --config tests/phase4-integrity/jest.config.js');
    }
    const loadedDb = require('../mocks/db');
    if (!loadedDb || loadedDb.__phase4IntegrityMock !== true) {
      throw new Error('PHASE4_INTEGRITY_ISOLATION: database mock was not installed');
    }
  }

  return {
    state,
    reset,
    cloneStore,
    assertMocksInstalled,
    dbExports,
  };
}

function getRuntime() {
  if (!global[RUNTIME_KEY]) {
    if (process.env.PHASE4_INTEGRITY_ISOLATED !== '1') {
      throw new Error('PHASE4_INTEGRITY_ISOLATION: mock runtime refused to start outside the isolated Jest config');
    }
    assertSafeTestDestinations();
    installPostgresGuard({ mode: 'delegate' });
    global[RUNTIME_KEY] = createMockBoundary();
  }
  return global[RUNTIME_KEY];
}

module.exports = {
  createMockBoundary,
  getRuntime,
  extractFilters,
};
