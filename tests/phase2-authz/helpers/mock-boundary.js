'use strict';

const {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  createInitialStore,
  cloneStore,
} = require('./synthetic-store');
const { assertSafeTestDestinations, installPostgresGuard } = require('./isolation-guard');

const RUNTIME_KEY = '__phase2AuthzRuntime';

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
  if (name === 'panel_layout_requirements') return store.requirements;
  if (name === 'compliance_operations') return store.complianceOperations;
  if (name === 'compliance_validations') return store.complianceValidations;
  if (name === 'asbuilt_records') return store.forms;
  if (name === 'plan_geometry_models') return store.planGeometryModels;
  if (name === 'layout_transforms') return store.layoutTransforms;
  if (name === 'user_settings') return store.userSettings || [];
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
      stripeCustomerId: row.stripeCustomerId || row.stripe_customer_id,
      isAdmin: row.isAdmin || row.is_admin,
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
    serviceCalls: [],
    openaiCalls: [],
    flaskCalls: [],
    stripeCalls: [],
    axiosCalls: [],
    fetchCalls: [],
    logs: [],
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

  function formsForProject(projectId) {
    return state.store.forms.filter((row) => row.project_id === projectId || row.projectId === projectId);
  }

  async function queryWithRetry(sql, params = []) {
    recordQuery('sql', { sql, params });
    const normalized = String(sql).replace(/\s+/g, ' ').trim().toLowerCase();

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

    if (normalized.includes('from projects') && !normalized.includes('where')) {
      recordBusiness('projects.unscopedList', {});
      return { rows: state.store.projects.map(normalizeProject) };
    }

    if (normalized.includes('information_schema.columns') && normalized.includes('asbuilt_records')) {
      return {
        rows: [
          { column_name: 'source', data_type: 'text' },
          { column_name: 'status', data_type: 'text' },
        ],
      };
    }

    if (normalized.includes('information_schema.tables') && normalized.includes('automation_jobs')) {
      return { rows: [{ exists: true }] };
    }

    if (normalized.includes('information_schema.columns') && normalized.includes('table_schema')) {
      return {
        rows: [
          { table_name: 'projects', column_name: 'id', data_type: 'uuid' },
          { table_name: 'users', column_name: 'id', data_type: 'uuid' },
        ],
      };
    }

    if (normalized.includes('from asbuilt_records') && normalized.includes('count(')) {
      const projectId = params[0];
      const count = formsForProject(projectId).filter((row) => row.status === 'pending').length;
      recordBusiness('forms.pendingCount', { projectId });
      return { rows: [{ count }] };
    }

    if (normalized.startsWith('insert into asbuilt_records')) {
      const record = {
        id: params[0],
        project_id: params[1],
        projectId: params[1],
        panel_id: params[2],
        domain: params[3],
        source_doc_id: params[4],
        raw_data: params[5],
        mapped_data: params[6],
        ai_confidence: params[7],
        requires_review: params[8],
        created_by: params[9],
        source: params[10],
        status: params[11] || 'pending',
        location_description: params[12],
        placement_type: params[13],
        location_distance: params[14],
        location_direction: params[15],
      };
      recordMutation('forms.insert', { recordId: record.id });
      recordBusiness('forms.insert', { recordId: record.id });
      state.store.forms.push(record);
      return { rows: [{ ...record }] };
    }

    if (normalized.includes('from asbuilt_records') && normalized.includes('any(')) {
      const ids = Array.isArray(params[0]) ? params[0] : [];
      const rows = state.store.forms.filter((row) => ids.includes(row.id)).map((row) => ({ ...row }));
      return { rows };
    }

    if (normalized.includes('from asbuilt_records') && normalized.includes('where id')) {
      const record = state.store.forms.find((row) => row.id === params[0]);
      return { rows: record ? [record] : [] };
    }

    if (normalized.includes('update asbuilt_records') && normalized.includes('any(')) {
      const ids = Array.isArray(params[params.length - 1]) ? params[params.length - 1] : [];
      const updated = [];
      ids.forEach((recordId) => {
        const record = state.store.forms.find((row) => row.id === recordId);
        recordMutation('forms.update', { recordId, params });
        recordBusiness('forms.update', { recordId });
        if (!record) return;
        if (normalized.includes("status = 'approved'") || normalized.includes('status = \'approved\'')) {
          record.status = 'approved';
          record.approved_by = params[0];
        }
        if (normalized.includes("status = 'rejected'") || normalized.includes('rejected')) {
          record.status = 'rejected';
          record.approved_by = params[0];
        }
        updated.push({ ...record });
      });
      return { rows: updated };
    }

    if (normalized.includes('update asbuilt_records') && normalized.includes('where id')) {
      const recordId = params[params.length - 1];
      const record = state.store.forms.find((row) => row.id === recordId);
      recordMutation('forms.update', { recordId, params });
      recordBusiness('forms.update', { recordId });
      if (!record) return { rows: [] };
      if (normalized.includes("status = 'approved'") || normalized.includes('status = \'approved\'')) {
        record.status = 'approved';
      }
      if (normalized.includes("status = 'rejected'") || normalized.includes('rejected')) {
        record.status = 'rejected';
      }
      return { rows: [{ ...record }] };
    }

    if (normalized.includes('from asbuilt_records') || normalized.includes('from asbuilt_records ar')) {
      const projectId = params[0];
      recordBusiness('forms.byProject.unscoped', { projectId });
      return { rows: formsForProject(projectId).map((row) => ({ ...row })) };
    }

    if (normalized.includes('from automation_jobs') && normalized.includes('job_id')) {
      const job = state.store.jobs.find((row) => row.job_id === params[0]);
      recordBusiness('jobs.byId.unscoped', { jobId: params[0] });
      return { rows: job ? [{ ...job }] : [] };
    }

    if (normalized.includes('from automation_jobs') && normalized.includes('asbuilt_record_id')) {
      const job = state.store.jobs.find((row) => row.asbuilt_record_id === params[0]);
      recordBusiness('jobs.byRecord.unscoped', { recordId: params[0] });
      return { rows: job ? [{ ...job }] : [] };
    }

    if (normalized.includes('from automation_jobs') && normalized.includes('project_id')) {
      recordBusiness('jobs.byProject.unscoped', { projectId: params[0] });
      return { rows: state.store.jobs.filter((row) => row.project_id === params[0]).map((row) => ({ ...row })) };
    }

    if (normalized.includes('insert into cost_metrics')) {
      const row = {
        user_id: params[0],
        user_tier: params[1],
        service: params[2],
        model: params[3],
        cost: params[4],
        tokens: params[5],
        metadata: params[6],
      };
      recordMutation('telemetry.cost.insert', row);
      recordBusiness('telemetry.cost.insert', row);
      state.store.costMetrics.push(row);
      return { rows: [row] };
    }

    if (normalized.includes('insert into analytics_events')) {
      const row = { event_name: params[0], properties: params[1], environment: params[2] };
      recordMutation('telemetry.analytics.insert', row);
      recordBusiness('telemetry.analytics.insert', row);
      state.store.analyticsEvents.push(row);
      return { rows: [row] };
    }

    if (normalized.includes('insert into error_logs')) {
      const row = {
        error_message: params[0],
        error_stack: params[1],
        error_name: params[2],
        context: params[3],
        environment: params[4],
        user_id: params[5],
      };
      recordMutation('telemetry.errors.insert', row);
      recordBusiness('telemetry.errors.insert', row);
      state.store.errorLogs.push(row);
      return { rows: [row] };
    }

    if (normalized.includes('from cost_metrics')) {
      recordBusiness('telemetry.cost.summary', { params });
      let rows = state.store.costMetrics.map((row) => ({
        ...row,
        total_cost: row.cost,
        total_tokens: row.tokens,
        request_count: 1,
      }));
      if (normalized.includes('user_id') && params[0]) {
        rows = rows.filter((row) => row.user_id === params[0]);
      }
      return { rows };
    }

    if (normalized.includes('from error_logs')) {
      recordBusiness('telemetry.errors.summary', { params });
      return {
        rows: state.store.errorLogs.map((row) => ({
          error_name: row.error_name,
          error_count: 1,
          last_occurrence: '2026-01-01T00:00:00.000Z',
          user_id: row.user_id,
          error_message: row.error_message,
        })),
      };
    }

    if (normalized.includes('from panel_layouts') && normalized.includes('project_id')) {
      const layout = state.store.layouts.find(
        (row) => row.projectId === params[0] || row.project_id === params[0]
      );
      recordBusiness('panels.byProject.unscoped', { projectId: params[0] });
      return { rows: layout ? [{ panels: layout.panels }] : [] };
    }

    if (normalized.includes('select 1') || normalized.includes('select now()')) {
      return { rows: [{ test: 1, current_time: '2026-01-01T00:00:00.000Z', db_version: 'PostgreSQL synthetic' }] };
    }

    if (normalized.includes('count(*)') && normalized.includes('from projects')) {
      return { rows: [{ count: state.store.projects.length }] };
    }

    if (normalized === 'begin' || normalized === 'commit' || normalized === 'rollback') {
      return { rows: [] };
    }

    recordBusiness('sql.unhandled', { sql, params });
    return { rows: [] };
  }

  function runSelect(table, condition, limit) {
    const name = tableName(table);
    recordQuery('drizzle.select', { table: name, filters: extractFilters(condition) });
    recordBusiness('drizzle.select', { table: name });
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
    recordBusiness('drizzle.delete', { table: name });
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
    const row = normalizeRow(name, { ...values });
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
    async execute() {
      recordBusiness('drizzle.execute', {});
      return { rows: [{ count: state.store.projects.length }] };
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
          database: 'phase2_authz_disposable_mock',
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
        state.audit.authCalls.push({ token, mode: state.authMode });
        if (state.authMode === 'unavailable' || token === 'auth-service-down-token') {
          const error = new Error('fetch failed timeout');
          error.code = 'UND_ERR_CONNECT_TIMEOUT';
          error.cause = { code: 'UND_ERR_CONNECT_TIMEOUT' };
          throw error;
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
      const query = {
        table,
        filters: [],
        select() {
          return query;
        },
        eq(column, value) {
          query.filters.push({ column, value });
          return query;
        },
        order() {
          return query;
        },
        update() {
          return query;
        },
        async single() {
          const rows = collectionForTable(state.store, table).filter((row) =>
            query.filters.every((filter) => rowValue(row, filter.column) === filter.value)
          );
          if (!rows.length) {
            return { data: null, error: { message: 'not found' } };
          }
          const row = rows[0];
          return {
            data: {
              ...row,
              text_content: row.text_content || row.textContent || row.text || null,
            },
            error: null,
          };
        },
        then(resolve) {
          const rows = collectionForTable(state.store, table).filter((row) =>
            query.filters.every((filter) => rowValue(row, filter.column) === filter.value)
          );
          return Promise.resolve({ data: rows, error: null }).then(resolve);
        },
      };
      return query;
    },
  };

  const dbExports = {
    __phase2AuthzMock: true,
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
    __phase2AuthzMock: true,
    supabase,
    getAuthenticatedUser: async () => ({ user: null, error: 'mocked' }),
    requireAuth: async (req, res) => res.status(401).json({ message: 'mocked' }),
  };

  function assertMocksInstalled() {
    if (process.env.PHASE2_AUTHZ_ISOLATED !== '1') {
      throw new Error('PHASE2_AUTHZ_ISOLATION: run these tests with --config tests/phase2-authz/jest.config.js');
    }
    const loadedDb = require('../mocks/db');
    if (!loadedDb || loadedDb.__phase2AuthzMock !== true) {
      throw new Error('PHASE2_AUTHZ_ISOLATION: database mock was not installed');
    }
  }

  return {
    state,
    reset,
    cloneStore,
    assertMocksInstalled,
    dbExports,
    supabaseServerExports,
    setAuthMode(mode) {
      state.authMode = mode;
    },
  };
}

function getRuntime() {
  if (!global[RUNTIME_KEY]) {
    if (process.env.PHASE2_AUTHZ_ISOLATED !== '1') {
      throw new Error('PHASE2_AUTHZ_ISOLATION: mock runtime refused to start outside the isolated Jest config');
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
