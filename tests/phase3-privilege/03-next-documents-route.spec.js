'use strict';

const { assertIsolatedHarness, SYNTHETIC_ANON_KEY, SYNTHETIC_SERVICE_ROLE_KEY } = require('./helpers/isolation-guard');
const { invokeGet, invokePost } = require('./helpers/next-route');
const {
  OWNER_A,
  OWNER_B,
  PROJECT_A_ID,
  DOCUMENT_SCHEMA_COLUMNS,
  documentTableOperations,
} = require('./helpers/supabase-recorder');

function collectFilterColumns(recorder) {
  return recorder.queries.flatMap((query) => query.filters.map((filter) => filter.column));
}

function collectOrderColumns(recorder) {
  return recorder.queries.map((query) => query.order && query.order.column).filter(Boolean);
}

function responseDocuments(response) {
  if (Array.isArray(response.body)) return response.body;
  if (response.body && Array.isArray(response.body.documents)) return response.body.documents;
  return [];
}

function assertNoServiceRoleClients(recorder) {
  expect(recorder.createClientCalls.length).toBeGreaterThan(0);
  recorder.createClientCalls.forEach((call) => {
    expect(call.key).not.toBe(SYNTHETIC_SERVICE_ROLE_KEY);
    expect(call.key).toBe(SYNTHETIC_ANON_KEY);
  });
}

function assertDocumentTableOpsUseAnonAndJwt(recorder, token) {
  const operations = documentTableOperations(recorder);
  expect(operations.length).toBeGreaterThan(0);
  operations.forEach((operation) => {
    expect(operation.key).toBe(SYNTHETIC_ANON_KEY);
    expect(operation.key).not.toBe(SYNTHETIC_SERVICE_ROLE_KEY);
    expect(operation.authorization).toBe(`Bearer ${token}`);
  });
}

describe('P3-T4/T5/T6 Next /api/documents contract', () => {
  beforeEach(() => {
    assertIsolatedHarness();
  });

  test('P3-T4 owner A GET uses anon key plus JWT and schema columns, not owner_id/created_at/service role', async () => {
    const { response, recorder } = await invokeGet({
      token: OWNER_A.token,
      projectId: PROJECT_A_ID,
    });

    assertNoServiceRoleClients(recorder);
    assertDocumentTableOpsUseAnonAndJwt(recorder, OWNER_A.token);

    const filterColumns = collectFilterColumns(recorder);
    const orderColumns = collectOrderColumns(recorder);
    const queriedProjects = recorder.queries.some((query) => query.table === 'projects');
    expect(filterColumns).toContain('project_id');
    expect(
      filterColumns.includes('uploaded_by') ||
        orderColumns.includes('uploaded_at') ||
        queriedProjects
    ).toBe(true);
    expect(filterColumns).not.toContain('owner_id');
    expect(orderColumns).not.toContain('created_at');
    expect(response.status).toBe(200);
    const documents = responseDocuments(response);
    expect(documents.length).toBeGreaterThan(0);
    documents.forEach((document) => {
      expect(document.project_id || document.projectId).toBe(PROJECT_A_ID);
      expect(JSON.stringify(document)).not.toContain('secret-document-b');
    });
  });

  test('P3-T5 owner B GET for project A returns 404 or empty and does not leak project A rows', async () => {
    const { response, recorder } = await invokeGet({
      token: OWNER_B.token,
      projectId: PROJECT_A_ID,
    });

    const documents = responseDocuments(response);
    const serialized = JSON.stringify(response.body || documents);
    expect(serialized).not.toContain('secret-document-a');
    expect(serialized).not.toContain('Owner A synthetic document');
    expect(response.status === 404 || (response.status === 200 && documents.length === 0)).toBe(true);

    recorder.createClientCalls.forEach((call) => {
      expect(call.key).not.toBe(SYNTHETIC_SERVICE_ROLE_KEY);
    });
    documentTableOperations(recorder).forEach((operation) => {
      expect(operation.key).not.toBe(SYNTHETIC_SERVICE_ROLE_KEY);
      expect(operation.authorization).toBe(`Bearer ${OWNER_B.token}`);
    });
    const filterColumns = collectFilterColumns(recorder);
    expect(filterColumns).not.toContain('owner_id');
  });

  test('P3-T6 POST inserts uploaded_by = caller id and schema columns only', async () => {
    const { response, recorder } = await invokePost({
      token: OWNER_A.token,
      body: {
        projectId: PROJECT_A_ID,
        name: 'phase3-owner-a-doc',
        filename: 'phase3-owner-a-doc.txt',
        fileSize: 12,
        mimeType: 'text/plain',
      },
    });

    assertNoServiceRoleClients(recorder);
    assertDocumentTableOpsUseAnonAndJwt(recorder, OWNER_A.token);

    expect(recorder.inserts.length).toBeGreaterThan(0);
    const payload = recorder.inserts[0].payload || {};
    expect(payload.owner_id).toBeUndefined();
    expect(payload.uploaded_by || payload.uploadedBy).toBe(OWNER_A.id);
    Object.keys(payload).forEach((key) => {
      expect(DOCUMENT_SCHEMA_COLUMNS).toContain(key);
    });
    expect(payload.filename).toBeUndefined();
    expect(payload.file_size).toBeUndefined();
    expect(payload.mime_type).toBeUndefined();
    expect(payload.status).toBeUndefined();
    expect(response.status).toBe(201);
  });
});
