'use strict';

const {
  SYNTHETIC_ANON_KEY,
  SYNTHETIC_SERVICE_ROLE_KEY,
  SENTINEL_SUPABASE_URL,
} = require('./isolation-guard');

const OWNER_A = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'owner-a@example.test',
  token: 'synthetic-owner-a-token',
};
const OWNER_B = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  email: 'owner-b@example.test',
  token: 'synthetic-owner-b-token',
};
const PROJECT_A_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_B_ID = '22222222-2222-4222-8222-222222222222';
const DOCUMENT_A_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const DOCUMENT_SCHEMA_COLUMNS = [
  'id',
  'project_id',
  'projectId',
  'name',
  'type',
  'size',
  'path',
  'uploaded_at',
  'uploadedAt',
  'uploaded_by',
  'uploadedBy',
  'text_content',
  'textContent',
];

function createInitialDocuments() {
  return [
    {
      id: DOCUMENT_A_ID,
      project_id: PROJECT_A_ID,
      projectId: PROJECT_A_ID,
      name: 'secret-document-a',
      type: 'application/pdf',
      size: 128,
      path: '/synthetic/secret-document-a.pdf',
      uploaded_at: '2026-01-01T00:00:00.000Z',
      uploadedAt: '2026-01-01T00:00:00.000Z',
      uploaded_by: OWNER_A.id,
      uploadedBy: OWNER_A.id,
      text_content: 'Owner A synthetic document',
      textContent: 'Owner A synthetic document',
    },
  ];
}

function createInitialProjects() {
  return [
    {
      id: PROJECT_A_ID,
      user_id: OWNER_A.id,
      userId: OWNER_A.id,
      name: 'Owner A Project',
    },
    {
      id: PROJECT_B_ID,
      user_id: OWNER_B.id,
      userId: OWNER_B.id,
      name: 'Owner B Project',
    },
  ];
}

function collectionForTable(recorder, table) {
  if (table === 'documents') return recorder.documents;
  if (table === 'projects') return recorder.projects;
  return [];
}

function getRecorder() {
  if (!global.__phase3PrivilegeRecorder) {
    resetRecorder();
  }
  return global.__phase3PrivilegeRecorder;
}

function resetRecorder() {
  global.__phase3PrivilegeRecorder = {
    createClientCalls: [],
    queries: [],
    inserts: [],
    documents: createInitialDocuments(),
    projects: createInitialProjects(),
  };
  return global.__phase3PrivilegeRecorder;
}

function userByToken(token) {
  return [OWNER_A, OWNER_B].find((user) => user.token === token) || null;
}

function rowValue(row, column) {
  if (!row) return undefined;
  if (Object.prototype.hasOwnProperty.call(row, column)) return row[column];
  const camel = String(column).replace(/_([a-z])/g, (_, ch) => ch.toUpperCase());
  if (Object.prototype.hasOwnProperty.call(row, camel)) return row[camel];
  const snake = String(column).replace(/[A-Z]/g, (ch) => '_' + ch.toLowerCase());
  if (Object.prototype.hasOwnProperty.call(row, snake)) return row[snake];
  return undefined;
}

function createQuery(client, table) {
  const recorder = getRecorder();
  const state = {
    table,
    filters: [],
    order: null,
    payload: null,
    op: 'select',
    selected: '*',
  };

  function schemaError(column) {
    return {
      data: null,
      error: { message: `column ${column} does not exist`, code: '42703' },
    };
  }

  function executeSelect() {
    recorder.queries.push({
      table,
      filters: state.filters.slice(),
      order: state.order,
      key: client.__phase3Key,
      authorization: client.__phase3Authorization,
    });
    const unknownFilter = state.filters.find(
      (filter) => !DOCUMENT_SCHEMA_COLUMNS.includes(filter.column) && table === 'documents'
    );
    if (unknownFilter) {
      return schemaError(unknownFilter.column);
    }
    if (state.order && table === 'documents' && !DOCUMENT_SCHEMA_COLUMNS.includes(state.order.column)) {
      return schemaError(state.order.column);
    }
    const rows = collectionForTable(recorder, table).filter((row) =>
      state.filters.every((filter) => rowValue(row, filter.column) === filter.value)
    );
    return { data: rows, error: null };
  }

  function executeInsert() {
    recorder.inserts.push({
      table,
      payload: state.payload,
      key: client.__phase3Key,
      authorization: client.__phase3Authorization,
    });
    const payload = state.payload || {};
    const unknownKey = Object.keys(payload).find((key) => !DOCUMENT_SCHEMA_COLUMNS.includes(key));
    if (unknownKey) {
      return schemaError(unknownKey);
    }
    const row = {
      id: 'dddddddd-3333-4333-8333-dddddddd3333',
      ...payload,
    };
    recorder.documents.push(row);
    return { data: row, error: null };
  }

  const query = {
    select(columns) {
      state.selected = columns;
      return query;
    },
    eq(column, value) {
      state.filters.push({ column, value });
      return query;
    },
    order(column, options) {
      state.order = { column, options };
      return query;
    },
    limit() {
      return query;
    },
    maybeSingle() {
      return query.single();
    },
    insert(payload) {
      state.op = 'insert';
      state.payload = payload;
      return query;
    },
    update(payload) {
      state.op = 'update';
      state.payload = payload;
      return query;
    },
    async single() {
      if (state.op === 'insert') {
        const result = executeInsert();
        if (result.error) return result;
        return { data: result.data, error: null };
      }
      const result = executeSelect();
      if (result.error) return result;
      if (!result.data.length) {
        return { data: null, error: { message: 'not found' } };
      }
      return { data: result.data[0], error: null };
    },
    then(resolve, reject) {
      try {
        const result = state.op === 'insert' ? executeInsert() : executeSelect();
        return Promise.resolve(result).then(resolve, reject);
      } catch (error) {
        return Promise.reject(error).then(resolve, reject);
      }
    },
  };

  return query;
}

function createRecordingClient(url, key, options) {
  const authorization =
    (options && options.global && options.global.headers && options.global.headers.Authorization) ||
    (options && options.headers && options.headers.Authorization) ||
    null;
  const client = {
    __phase3Key: key,
    __phase3Url: url,
    __phase3Options: options || {},
    __phase3Authorization: authorization,
    __phase3ServiceRole: key === SYNTHETIC_SERVICE_ROLE_KEY,
    __phase3Anon: key === SYNTHETIC_ANON_KEY,
    auth: {
      async getUser(token) {
        const user = userByToken(token);
        if (!user) {
          return { data: { user: null }, error: { message: 'invalid token', status: 401 } };
        }
        return {
          data: {
            user: {
              id: user.id,
              email: user.email,
              user_metadata: { display_name: user.email },
            },
          },
          error: null,
        };
      },
    },
    from(table) {
      return createQuery(client, table);
    },
  };
  getRecorder().createClientCalls.push({
    url,
    key,
    options: options || {},
    authorization,
    client,
  });
  return client;
}

function installSupabaseRecorder() {
  if (global.__phase3PrivilegeSupabaseRecorderInstalled) {
    return;
  }
  const Module = require('module');
  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === '@supabase/supabase-js') {
      return {
        createClient: createRecordingClient,
      };
    }
    return originalLoad.apply(this, arguments);
  };
  global.__phase3PrivilegeSupabaseRecorderInstalled = true;
}

function lastCreateClientCall() {
  const calls = getRecorder().createClientCalls;
  return calls[calls.length - 1] || null;
}

function clientUsesServiceRole(client) {
  return Boolean(client && (client.__phase3ServiceRole || client.__phase3Key === SYNTHETIC_SERVICE_ROLE_KEY));
}

function tableOperations(recorder) {
  return [...(recorder.queries || []), ...(recorder.inserts || [])];
}

function documentTableOperations(recorder) {
  return tableOperations(recorder).filter((operation) => operation.table === 'documents');
}

function resolveDefaultUserTableClient(moduleExports) {
  if (!moduleExports || typeof moduleExports !== 'object') {
    return null;
  }
  return (
    moduleExports.supabase ||
    moduleExports.userSupabase ||
    moduleExports.anonClient ||
    moduleExports.supabaseAnon ||
    null
  );
}

module.exports = {
  OWNER_A,
  OWNER_B,
  PROJECT_A_ID,
  PROJECT_B_ID,
  DOCUMENT_A_ID,
  DOCUMENT_SCHEMA_COLUMNS,
  SENTINEL_SUPABASE_URL,
  SYNTHETIC_ANON_KEY,
  SYNTHETIC_SERVICE_ROLE_KEY,
  getRecorder,
  resetRecorder,
  createRecordingClient,
  installSupabaseRecorder,
  lastCreateClientCall,
  clientUsesServiceRole,
  userByToken,
  tableOperations,
  documentTableOperations,
  resolveDefaultUserTableClient,
};
