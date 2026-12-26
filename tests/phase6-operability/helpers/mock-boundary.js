'use strict';

const { OWNER_A, OWNER_B, createInitialStore, cloneStore } = require('./synthetic-store');
const { assertSafeTestDestinations, installPostgresGuard } = require('./isolation-guard');

const RUNTIME_KEY = '__phase6OperabilityRuntime';

function tableName(table) {
  if (!table) return '';
  return table[Symbol.for('drizzle:Name')] || table[Symbol.for('drizzle:OriginalName')] || table.name || '';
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
  if (name === 'documents') return store.documents;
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
    uploadedBy: row.uploadedBy || row.uploaded_by,
    uploaded_by: row.uploaded_by || row.uploadedBy,
    textContent: row.textContent || row.text_content || row.text,
    text_content: row.text_content || row.textContent || row.text,
  };
}

function createMockBoundary() {
  assertSafeTestDestinations();
  installPostgresGuard();

  const state = {
    store: createInitialStore(),
    audit: { queries: [], mutations: [], authCalls: [], stripeCalls: [] },
  };

  function reset() {
    state.store = createInitialStore();
    state.audit = { queries: [], mutations: [], authCalls: [], stripeCalls: [] };
  }

  function userByToken(token) {
    return [OWNER_A, OWNER_B].find((user) => user.token === token) || null;
  }

  async function queryWithRetry(sql, params = []) {
    state.audit.queries.push({ sql, params });
    const normalized = String(sql).replace(/\s+/g, ' ').trim().toLowerCase();

    if (normalized.includes('from users') && normalized.includes('where id')) {
      const user = state.store.users.find((row) => row.id === params[0]);
      return { rows: user ? [normalizeRow('users', user)] : [] };
    }

    if (normalized.includes('from projects') && normalized.includes('where id') && normalized.includes('user_id')) {
      const project = state.store.projects.find(
        (row) => row.id === params[0] && (row.user_id === params[1] || row.userId === params[1])
      );
      return { rows: project ? [normalizeProject(project)] : [] };
    }

    if (normalized.includes('from projects') && normalized.includes('where user_id') && !normalized.includes('where id')) {
      const rows = state.store.projects
        .filter((row) => row.user_id === params[0] || row.userId === params[0])
        .map((row) => normalizeProject(row));
      return { rows };
    }

    if (normalized.includes('from projects') && normalized.includes('where id')) {
      const project = state.store.projects.find((row) => row.id === params[0]);
      return { rows: project ? [normalizeProject(project)] : [] };
    }

    if (normalized.includes('select 1') || normalized.includes('select now()')) {
      return { rows: [{ test: 1, current_time: '2026-01-01T00:00:00.000Z' }] };
    }

    return { rows: [] };
  }

  function runSelect(table, condition, limit) {
    const name = tableName(table);
    const filters = extractFilters(condition);
    let rows = collectionForTable(state.store, name)
      .filter((row) => matchesFilters(row, filters))
      .map((row) => normalizeRow(name, row));
    if (typeof limit === 'number') {
      rows = rows.slice(0, limit);
    }
    return rows;
  }

  function runInsert(table, values) {
    const name = tableName(table);
    const row = normalizeRow(name, { ...values });
    collectionForTable(state.store, name).push(row);
    state.audit.mutations.push({ op: 'insert', table: name, values: row });
    return [row];
  }

  function runUpdate(table, values, condition) {
    const name = tableName(table);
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

  const db = {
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
    delete() {
      return {
        where() {
          return thenable(() => []);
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
        connectionParameters: {
          host: '127.0.0.1',
          database: 'phase6_operability_disposable_mock',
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
        state.audit.authCalls.push({ tokenPresent: Boolean(token) });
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
      async signInWithPassword() {
        return {
          data: { user: null, session: null },
          error: { message: 'synthetic invalid credentials' },
        };
      },
    },
  };

  const dbExports = {
    __phase6OperabilityMock: true,
    db,
    supabase,
    pool,
    queryWithRetry,
    createUserScopedSupabaseClient() {
      return supabase;
    },
    createAdminSupabaseClient() {
      return supabase;
    },
    async connectToDatabase() {
      return true;
    },
    async applyMigrations() {
      return true;
    },
    async getMigrationStatus() {
      return { total: 0, applied: 0, pending: 0, failed: 0, migrations: [] };
    },
    getPoolHealth() {
      return { totalCount: 0, idleCount: 0, waitingCount: 0, host: '127.0.0.1' };
    },
    async resetPool() {},
    async testDatabaseConnection() {
      return { success: true };
    },
  };

  const supabaseServerExports = {
    __phase6OperabilityMock: true,
    supabase,
    getAuthenticatedUser: async () => ({ user: null, error: 'mocked' }),
    requireAuth: async (req, res) => res.status(401).json({ message: 'mocked' }),
  };

  function assertMocksInstalled() {
    if (process.env.PHASE6_OPERABILITY_ISOLATED !== '1') {
      throw new Error('PHASE6_OPERABILITY_ISOLATION: run these tests with --config tests/phase6-operability/jest.config.js');
    }
    const loadedDb = require('../mocks/db');
    if (!loadedDb || loadedDb.__phase6OperabilityMock !== true) {
      throw new Error('PHASE6_OPERABILITY_ISOLATION: database mock was not installed');
    }
  }

  return {
    state,
    reset,
    cloneStore,
    assertMocksInstalled,
    dbExports,
    supabaseServerExports,
  };
}

function getRuntime() {
  if (!global[RUNTIME_KEY]) {
    if (process.env.PHASE6_OPERABILITY_ISOLATED !== '1') {
      throw new Error('PHASE6_OPERABILITY_ISOLATION: mock runtime refused to start outside the isolated Jest config');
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
