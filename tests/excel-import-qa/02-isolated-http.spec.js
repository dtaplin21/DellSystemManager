'use strict';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.DATABASE_URL = 'postgresql://excel_qa_mock:unused@127.0.0.1:1/excel_qa_disposable_mock';
process.env.SUPABASE_URL = 'https://excel-qa.example.test';
process.env.SUPABASE_ANON_KEY = 'synthetic-excel-qa-anon-not-a-real-key';
process.env.SUPABASE_KEY = 'synthetic-excel-qa-anon-not-a-real-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-excel-qa-service-role-not-a-real-key';
process.env.JWT_SECRET = 'synthetic-excel-qa-jwt-secret-not-for-production';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:1';
process.env.RATE_LIMIT_UPLOAD_MAX = '10000';
process.env.OPENAI_API_KEY = 'synthetic-excel-qa-openai-not-a-real-key';

jest.mock('dotenv', () => ({
  config: jest.fn(() => ({ parsed: {} })),
  configDotenv: jest.fn(() => ({ parsed: {} })),
}));

const mockConfig = {
  nodeEnv: 'test',
  isProduction: false,
  isDevelopment: false,
  isTest: true,
  databaseUrl: process.env.DATABASE_URL,
  supabase: {
    url: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    jwtSecret: null,
  },
  secrets: { jwt: process.env.JWT_SECRET },
  logging: { level: 'error' },
};

jest.mock('../../config/env', () => mockConfig);
jest.mock('../../backend/config/env', () => mockConfig);

const mockGetUser = jest.fn();
const mockQueryWithRetry = jest.fn();
const mockAxiosPost = jest.fn();
const mockWithLockedLayout = jest.fn();
const mockSaveLayout = jest.fn();

jest.mock('../../backend/db', () => ({
  db: {},
  pool: { totalCount: 0, idleCount: 0, waitingCount: 0 },
  queryWithRetry: (...args) => mockQueryWithRetry(...args),
  supabase: { auth: { getUser: (...args) => mockGetUser(...args) } },
}));
jest.mock('../../backend/db/index', () => ({
  db: {},
  pool: { totalCount: 0, idleCount: 0, waitingCount: 0 },
  queryWithRetry: (...args) => mockQueryWithRetry(...args),
  supabase: { auth: { getUser: (...args) => mockGetUser(...args) } },
}));
jest.mock('../../backend/middlewares/rateLimiter', () => ({
  uploadLimiter: (_req, _res, next) => next(),
}));
jest.mock('../../backend/services/panelLayoutService', () => ({
  _withLockedLayout: (...args) => mockWithLockedLayout(...args),
  _saveLayout: (...args) => mockSaveLayout(...args),
}));
jest.mock('../../backend/node_modules/axios/dist/node/axios.cjs', () => ({
  post: (...args) => mockAxiosPost(...args),
}));
jest.mock('axios', () => ({
  post: (...args) => mockAxiosPost(...args),
}));

const http = require('http');
const express = require('express');
const { sqlInfo } = require('./helpers/sql');

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PROJECT_A = '11111111-1111-4111-8111-111111111111';
const PROJECT_B = '22222222-2222-4222-8222-222222222222';
const IMPORT_A = '33333333-3333-4333-8333-333333333333';
const IMPORT_OTHER_USER = '44444444-4444-4444-8444-444444444444';

const TOKENS = {
  'token-basic-a': { id: USER_A, email: 'a@example.test', subscription: 'basic', is_admin: false },
  'token-premium-a': {
    id: USER_A,
    email: 'a@example.test',
    subscription: 'premium',
    is_admin: false,
  },
  'token-admin-a': { id: USER_A, email: 'a@example.test', subscription: 'basic', is_admin: true },
  'token-basic-b': { id: USER_B, email: 'b@example.test', subscription: 'basic', is_admin: false },
};

const PLACEMENT_TABLE = {
  id: 't0',
  sheet: 'Placement',
  title: 'Panel Placement',
  headers: ['Panel #', 'Date', 'Width', 'Length', 'Location'],
  rows: [{ row: 2, cells: ['P-1', '3/4/2026', 22, 100, 'Cell 1'] }],
  formType: 'panel_placement',
  columns: { 0: 'panelNumber', 1: 'dateTime', 2: 'width', 3: 'length', 4: 'locationDescription' },
  confidence: 0.91,
};

function createStore() {
  return {
    users: [
      {
        id: USER_A,
        email: 'a@example.test',
        display_name: 'Owner A',
        company: null,
        subscription: 'basic',
        is_admin: false,
        profile_image_url: null,
      },
      {
        id: USER_B,
        email: 'b@example.test',
        display_name: 'Owner B',
        company: null,
        subscription: 'basic',
        is_admin: false,
        profile_image_url: null,
      },
    ],
    projects: [
      { id: PROJECT_A, user_id: USER_A, name: 'Project A' },
      { id: PROJECT_B, user_id: USER_B, name: 'Project B' },
    ],
    layouts: [{ project_id: PROJECT_A, panels: [], width: 4000, height: 4000 }],
    imports: [],
    asbuilt: [],
    knowledgeDeletes: 0,
    knowledgeInserts: 0,
    queries: [],
    tx: [],
  };
}

let store = createStore();
let server;
let baseUrl;

function applyUserToken(token) {
  const identity = TOKENS[token];
  if (!identity) {
    return { data: { user: null }, error: { message: 'invalid token' } };
  }
  const profile = store.users.find(user => user.id === identity.id);
  if (profile) {
    profile.subscription = identity.subscription;
    profile.is_admin = identity.is_admin;
  }
  return {
    data: { user: { id: identity.id, email: identity.email, user_metadata: {} } },
    error: null,
  };
}

function installQueryMock() {
  mockQueryWithRetry.mockImplementation(async (sql, params = []) => {
    const text = String(sql);
    store.queries.push({ text, params });

    if (/FROM users/i.test(text)) {
      const user = store.users.find(row => row.id === params[0]);
      return { rows: user ? [user] : [] };
    }
    if (/FROM projects/i.test(text)) {
      const project = store.projects.find(row => row.id === params[0] && row.user_id === params[1]);
      return { rows: project ? [project] : [] };
    }
    if (/INSERT INTO excel_imports/i.test(text)) {
      const row = {
        id: params[0],
        project_id: params[1],
        user_id: params[2],
        file_name: params[3],
        tables: JSON.parse(params[4]),
        status: 'review',
        result: null,
      };
      store.imports.push(row);
      return { rows: [row] };
    }
    if (/FROM excel_imports/i.test(text)) {
      const row = store.imports.find(
        item => item.id === params[0] && item.project_id === params[1] && item.user_id === params[2]
      );
      return { rows: row ? [{ ...row }] : [] };
    }
    if (/FROM panel_layouts/i.test(text)) {
      const layout = store.layouts.find(item => item.project_id === params[0]);
      return { rows: layout ? [layout] : [] };
    }
    if (/_rowKey/i.test(text)) {
      return {
        rows: store.asbuilt
          .filter(
            record => record.project_id === params[0] && record.raw_data && record.raw_data._rowKey
          )
          .map(record => ({ key: record.raw_data._rowKey })),
      };
    }
    throw new Error(`Unexpected queryWithRetry SQL: ${text}`);
  });
}

function executeTx(query) {
  const { text, params } = sqlInfo(query);
  store.tx.push({ text, params });

  if (/FROM excel_imports/i.test(text)) {
    const row = store.imports.find(
      item => item.id === params[0] && item.project_id === params[1] && item.user_id === params[2]
    );
    return { rows: row ? [{ ...row }] : [] };
  }
  if (/_rowKey/i.test(text)) {
    return {
      rows: store.asbuilt
        .filter(
          record => record.project_id === params[0] && record.raw_data && record.raw_data._rowKey
        )
        .map(record => ({ key: record.raw_data._rowKey })),
    };
  }
  if (/INSERT INTO asbuilt_records/i.test(text)) {
    const records = JSON.parse(
      params.find(value => typeof value === 'string' && value.startsWith('['))
    );
    for (const record of records) {
      store.asbuilt.push({
        ...record,
        project_id: params[0],
        created_by: params[1],
        raw_data: record.raw_data,
      });
    }
    return { rows: [] };
  }
  if (/DELETE FROM excel_column_knowledge/i.test(text)) {
    store.knowledgeDeletes += 1;
    return { rows: [] };
  }
  if (/INSERT INTO excel_column_knowledge/i.test(text)) {
    store.knowledgeInserts += 1;
    return { rows: [] };
  }
  if (/UPDATE excel_imports/i.test(text)) {
    const resultJson = params.find(value => typeof value === 'string' && value.startsWith('{'));
    const importId = params[params.length - 1];
    const row = store.imports.find(item => item.id === importId);
    if (row) {
      row.status = 'imported';
      row.result = JSON.parse(resultJson);
    }
    return { rows: [] };
  }
  throw new Error(`Unexpected tx SQL: ${text}`);
}

function installLayoutMock() {
  mockWithLockedLayout.mockImplementation(async (projectId, userId, _options, mutator) => {
    const project = store.projects.find(row => row.id === projectId && row.user_id === userId);
    if (!project) {
      const error = new Error('Project not found');
      error.code = 'PROJECT_NOT_FOUND';
      error.status = 404;
      throw error;
    }
    let layout = store.layouts.find(item => item.project_id === projectId);
    if (!layout) {
      layout = { project_id: projectId, panels: [], width: 4000, height: 4000 };
      store.layouts.push(layout);
    }
    const tx = { execute: async query => executeTx(query) };
    return mutator(tx, layout);
  });
  mockSaveLayout.mockImplementation(async (_tx, projectId, fields) => {
    const layout = store.layouts.find(item => item.project_id === projectId);
    Object.assign(layout, fields);
    return layout;
  });
}

async function request(pathname, { method = 'POST', token, body, headers = {} } = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body,
  });
  const text = await response.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch (_error) {
    json = { raw: text };
  }
  return { status: response.status, json };
}

async function upload(projectId, token, filename, buffer) {
  const form = new FormData();
  form.append('file', new Blob([buffer]), filename);
  return request(`/api/excel-import/${projectId}`, { token, body: form });
}

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/excel-import', require('../../backend/routes/excelImport'));
  server = http.createServer(app);
  await new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close(error => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }
});

beforeEach(() => {
  store = createStore();
  mockGetUser.mockReset();
  mockQueryWithRetry.mockReset();
  mockAxiosPost.mockReset();
  mockWithLockedLayout.mockReset();
  mockSaveLayout.mockReset();
  mockGetUser.mockImplementation(async token => applyUserToken(token));
  installQueryMock();
  installLayoutMock();
  mockAxiosPost.mockResolvedValue({ status: 200, data: { tables: [PLACEMENT_TABLE] } });
});

describe('Excel import route authorization and validation', () => {
  test('rejects upload, preview, and commit when no token is provided', async () => {
    const uploadResult = await upload(PROJECT_A, null, 'panels.xlsx', Buffer.from('xlsx'));
    expect(uploadResult.status).toBe(401);
    expect(uploadResult.json.code).toBe('NO_TOKEN');

    const preview = await request(`/api/excel-import/${PROJECT_A}/${IMPORT_A}/preview`, {
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(preview.status).toBe(401);

    const commit = await request(`/api/excel-import/${PROJECT_A}/${IMPORT_A}/commit`, {
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(commit.status).toBe(401);
    expect(mockAxiosPost).not.toHaveBeenCalled();
    expect(store.imports).toHaveLength(0);
  });

  test('hides a foreign project behind 404', async () => {
    const result = await upload(PROJECT_B, 'token-basic-a', 'panels.xlsx', Buffer.from('xlsx'));
    expect(result.status).toBe(404);
    expect(result.json.message).toBe('Project not found');
    expect(mockAxiosPost).not.toHaveBeenCalled();
  });

  test('returns 404 for an invalid import UUID', async () => {
    const preview = await request(`/api/excel-import/${PROJECT_A}/not-a-uuid/preview`, {
      token: 'token-basic-a',
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(preview.status).toBe(404);
    expect(preview.json.message).toBe('Import not found');

    const commit = await request(`/api/excel-import/${PROJECT_A}/not-a-uuid/commit`, {
      token: 'token-basic-a',
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(commit.status).toBe(404);
  });

  test('rejects an upload with no file attached', async () => {
    const result = await request(`/api/excel-import/${PROJECT_A}`, {
      token: 'token-basic-a',
      body: new FormData(),
    });
    expect(result.status).toBe(400);
    expect(result.json.message).toMatch(/xlsx/i);
    expect(mockAxiosPost).not.toHaveBeenCalled();
    expect(store.imports).toHaveLength(0);
  });

  test('hides a foreign project on preview and commit behind 404', async () => {
    const preview = await request(`/api/excel-import/${PROJECT_B}/${IMPORT_A}/preview`, {
      token: 'token-basic-a',
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(preview.status).toBe(404);
    expect(preview.json.message).toBe('Project not found');

    const commit = await request(`/api/excel-import/${PROJECT_B}/${IMPORT_A}/commit`, {
      token: 'token-premium-a',
      body: JSON.stringify({ createPanels: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(commit.status).toBe(404);
    expect(commit.json.message).toBe('Project not found');
    expect(store.asbuilt).toHaveLength(0);
  });

  test('rejects non-xlsx uploads and files larger than 10 MB', async () => {
    const csv = await upload(PROJECT_A, 'token-basic-a', 'panels.csv', Buffer.from('a,b'));
    expect(csv.status).toBe(400);
    expect(csv.json.message).toMatch(/xlsx/i);

    const xls = await upload(PROJECT_A, 'token-basic-a', 'panels.xls', Buffer.from('old'));
    expect(xls.status).toBe(400);

    const huge = await upload(
      PROJECT_A,
      'token-basic-a',
      'panels.xlsx',
      Buffer.alloc(10 * 1024 * 1024 + 1, 1)
    );
    expect(huge.status).toBe(400);
    expect(huge.json.message).toMatch(/larger than 10 MB/);
    expect(mockAxiosPost).not.toHaveBeenCalled();
  });

  test('accepts .xlsm uploads for an owned project', async () => {
    const result = await upload(PROJECT_A, 'token-basic-a', 'panels.xlsm', Buffer.from('xlsm'));
    expect(result.status).toBe(200);
    expect(result.json.fileName).toBe('panels.xlsm');
    expect(mockAxiosPost).toHaveBeenCalledTimes(1);
    expect(store.imports).toHaveLength(1);
    expect(store.imports[0].user_id).toBe(USER_A);
    expect(store.imports[0].project_id).toBe(PROJECT_A);
  });
});

describe('Excel import preview/commit scoping and commit rules', () => {
  beforeEach(() => {
    store.imports.push({
      id: IMPORT_A,
      project_id: PROJECT_A,
      user_id: USER_A,
      file_name: 'panels.xlsx',
      tables: [PLACEMENT_TABLE],
      status: 'review',
      result: null,
    });
    store.imports.push({
      id: IMPORT_OTHER_USER,
      project_id: PROJECT_A,
      user_id: USER_B,
      file_name: 'other.xlsx',
      tables: [PLACEMENT_TABLE],
      status: 'review',
      result: null,
    });
  });

  test('preview is scoped by user_id and project_id', async () => {
    const own = await request(`/api/excel-import/${PROJECT_A}/${IMPORT_A}/preview`, {
      token: 'token-basic-a',
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(own.status).toBe(200);
    expect(own.json.importId).toBe(IMPORT_A);

    const otherUserImport = await request(
      `/api/excel-import/${PROJECT_A}/${IMPORT_OTHER_USER}/preview`,
      {
        token: 'token-basic-a',
        body: JSON.stringify({}),
        headers: { 'Content-Type': 'application/json' },
      }
    );
    expect(otherUserImport.status).toBe(404);

    const previewQuery = store.queries.find(entry => /FROM excel_imports/i.test(entry.text));
    expect(previewQuery.params).toEqual([IMPORT_A, PROJECT_A, USER_A]);
  });

  test('basic user may commit forms when createPanels is false and panels already exist', async () => {
    store.layouts[0].panels = [
      {
        id: '77777777-7777-4777-8777-777777777777',
        panelNumber: 'P-1',
        panel_number: 'P-1',
      },
    ];
    const result = await request(`/api/excel-import/${PROJECT_A}/${IMPORT_A}/commit`, {
      token: 'token-basic-a',
      body: JSON.stringify({ createPanels: false }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(result.status).toBe(200);
    expect(result.json.formsCreated).toBe(1);
    expect(result.json.panelsCreated).toBe(0);
    expect(store.asbuilt).toHaveLength(1);
    expect(store.asbuilt[0].panel_id).toBe('77777777-7777-4777-8777-777777777777');
  });

  test('basic user commit that would create panels returns 403', async () => {
    const result = await request(`/api/excel-import/${PROJECT_A}/${IMPORT_A}/commit`, {
      token: 'token-basic-a',
      body: JSON.stringify({ createPanels: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(result.status).toBe(403);
    expect(result.json.message).toMatch(/premium subscription/);
    expect(store.asbuilt).toHaveLength(0);
    expect(store.imports.find(row => row.id === IMPORT_A).status).toBe('review');
  });

  test('premium and admin users may commit a panel-creating import', async () => {
    const premium = await request(`/api/excel-import/${PROJECT_A}/${IMPORT_A}/commit`, {
      token: 'token-premium-a',
      body: JSON.stringify({ createPanels: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(premium.status).toBe(200);
    expect(premium.json.formsCreated).toBe(1);
    expect(premium.json.panelsCreated).toBe(1);
    expect(store.asbuilt).toHaveLength(1);

    store.imports.find(row => row.id === IMPORT_A).status = 'review';
    store.imports.find(row => row.id === IMPORT_A).result = null;
    store.asbuilt = [];
    store.layouts[0].panels = [];

    const admin = await request(`/api/excel-import/${PROJECT_A}/${IMPORT_A}/commit`, {
      token: 'token-admin-a',
      body: JSON.stringify({ createPanels: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(admin.status).toBe(200);
    expect(admin.json.panelsCreated).toBe(1);
  });

  test('repeat commit of an imported id returns the stored result', async () => {
    const first = await request(`/api/excel-import/${PROJECT_A}/${IMPORT_A}/commit`, {
      token: 'token-premium-a',
      body: JSON.stringify({ createPanels: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(first.status).toBe(200);
    const insertsAfterFirst = store.asbuilt.length;

    const second = await request(`/api/excel-import/${PROJECT_A}/${IMPORT_A}/commit`, {
      token: 'token-premium-a',
      body: JSON.stringify({ createPanels: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(second.status).toBe(200);
    expect(second.json).toEqual(first.json);
    expect(store.asbuilt).toHaveLength(insertsAfterFirst);
  });

  test('commit of another user import on the same project is 404', async () => {
    const result = await request(`/api/excel-import/${PROJECT_A}/${IMPORT_OTHER_USER}/commit`, {
      token: 'token-premium-a',
      body: JSON.stringify({ createPanels: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(result.status).toBe(404);
    expect(store.asbuilt).toHaveLength(0);
  });
});

describe('Excel import Flask failure mapping', () => {
  test('forwards Flask 422 workbook errors and saves nothing', async () => {
    const error = new Error('Request failed');
    error.response = {
      status: 422,
      data: {
        error:
          'No table was found. Each table needs one row of column headings, such as Panel # and Date.',
      },
    };
    mockAxiosPost.mockRejectedValue(error);

    const result = await upload(PROJECT_A, 'token-basic-a', 'panels.xlsx', Buffer.from('xlsx'));
    expect(mockAxiosPost).toHaveBeenCalledTimes(1);
    expect(result.status).toBe(422);
    expect(result.json.message).toMatch(/No table was found/);
    expect(store.imports).toHaveLength(0);
  });

  test('returns 502 when Flask is down and saves nothing', async () => {
    const error = new Error('connect ECONNREFUSED 127.0.0.1:1');
    error.code = 'ECONNREFUSED';
    mockAxiosPost.mockRejectedValue(error);

    const result = await upload(PROJECT_A, 'token-basic-a', 'panels.xlsx', Buffer.from('xlsx'));
    expect(mockAxiosPost).toHaveBeenCalledTimes(1);
    expect(result.status).toBe(502);
    expect(result.json.message).toMatch(/Nothing was saved/);
    expect(store.imports).toHaveLength(0);
  });
});
