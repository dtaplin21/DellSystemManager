'use strict';

const { OWNER_A, OWNER_B, COLLABORATOR_C, createInitialStore } = require('./synthetic-store');
const { assertSafeTestDestinations, installPostgresGuard } = require('./isolation-guard');

const RUNTIME_KEY = '__phase5PaymentsRuntime';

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

function normalizeUser(row) {
  if (!row) return row;
  return {
    ...row,
    displayName: row.displayName || row.display_name,
    stripeCustomerId: row.stripeCustomerId || row.stripe_customer_id || null,
    stripe_customer_id: row.stripe_customer_id || row.stripeCustomerId || null,
    stripeSubscriptionId: row.stripeSubscriptionId || row.stripe_subscription_id || null,
    isAdmin: row.isAdmin || row.is_admin,
  };
}

function createAudit() {
  return {
    queries: [],
    mutations: [],
    businessOps: [],
    authCalls: [],
    stripeCalls: [],
  };
}

function createMockBoundary() {
  assertSafeTestDestinations();
  installPostgresGuard();

  const state = {
    store: createInitialStore(),
    audit: createAudit(),
    failPersistence: false,
  };

  function reset() {
    state.store = createInitialStore();
    state.audit = createAudit();
    state.failPersistence = false;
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

    if (normalized.includes('from users') && normalized.includes('where id')) {
      recordBusiness('users.byId', { id: params[0] });
      const user = state.store.users.find((row) => row.id === params[0]);
      return { rows: user ? [normalizeUser(user)] : [] };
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
        stripe_customer_id: null,
      };
      state.store.users.push(inserted);
      return { rows: [inserted] };
    }

    recordBusiness('sql.unhandled', { sql, params });
    return { rows: [] };
  }

  function runSelect(table, condition) {
    const name = tableName(table);
    recordQuery('drizzle.select', { table: name, filters: extractFilters(condition) });
    recordBusiness('drizzle.select', { table: name });
    const filters = extractFilters(condition);
    return (state.store.users || [])
      .filter((row) => name === 'users' && matchesFilters(normalizeUser(row), filters))
      .map((row) => normalizeUser(row));
  }

  function runUpdate(table, values, condition) {
    const name = tableName(table);
    if (state.failPersistence) {
      const error = new Error('synthetic persistence failure');
      error.code = 'PHASE5_SYNTHETIC_PERSISTENCE_FAILURE';
      throw error;
    }
    recordMutation('drizzle.update', { table: name, values, filters: extractFilters(condition) });
    recordBusiness('drizzle.update', { table: name, values });
    const filters = extractFilters(condition);
    const updated = [];
    state.store.users.forEach((row, index) => {
      if (matchesFilters(normalizeUser(row), filters)) {
        const next = normalizeUser({
          ...row,
          ...values,
          stripe_customer_id: values.stripeCustomerId || values.stripe_customer_id || row.stripe_customer_id,
          stripeCustomerId: values.stripeCustomerId || values.stripe_customer_id || row.stripeCustomerId,
          stripe_subscription_id:
            values.stripeSubscriptionId || values.stripe_subscription_id || row.stripe_subscription_id,
        });
        state.store.users[index] = next;
        updated.push(next);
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
    const builderState = { table, condition };
    const builder = {
      where(nextCondition) {
        builderState.condition = nextCondition;
        return builder;
      },
      limit() {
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
  }

  const db = {
    select() {
      return {
        from(table) {
          return selectBuilder(table, null);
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
    __phase5PaymentsMock: true,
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
    __phase5PaymentsMock: true,
    supabase,
    getAuthenticatedUser: async () => ({ user: null, error: 'mocked' }),
    requireAuth: async (req, res) => res.status(401).json({ message: 'mocked' }),
  };

  function assertMocksInstalled() {
    if (process.env.PHASE5_PAYMENTS_ISOLATED !== '1') {
      throw new Error('PHASE5_PAYMENTS_ISOLATION: run these tests with --config tests/phase5-payments/jest.config.js');
    }
    const loadedDb = require('../mocks/db');
    if (!loadedDb || loadedDb.__phase5PaymentsMock !== true) {
      throw new Error('PHASE5_PAYMENTS_ISOLATION: database mock was not installed');
    }
  }

  return {
    state,
    reset,
    assertMocksInstalled,
    dbExports,
    supabaseServerExports,
    setFailPersistence(value) {
      state.failPersistence = Boolean(value);
    },
  };
}

function getRuntime() {
  if (!global[RUNTIME_KEY]) {
    if (process.env.PHASE5_PAYMENTS_ISOLATED !== '1') {
      throw new Error('PHASE5_PAYMENTS_ISOLATION: mock runtime refused to start outside the isolated Jest config');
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
