'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_A,
  OWNER_B,
  PROJECT_A_ID,
  DOCUMENT_A_ID,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { assertUnauthorized, assertNotFoundProject, assertDeniedNotFound, bodyText } = require('./helpers/assertions');

describe('P2-07 Documents and document-processing tenant isolation', () => {
  let harness;

  beforeAll(async () => {
    harness = await createHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('unauthenticated document routes are rejected', async () => {
    const list = await harness.request('GET', `/api/documents/${PROJECT_A_ID}`);
    const download = await harness.request('GET', `/api/documents/download/${DOCUMENT_A_ID}`);
    assertUnauthorized(list);
    assertUnauthorized(download);
  });

  test('owner B cannot list, upload, analyze, delete, or download owner A documents', async () => {
    const headers = authHeader(OWNER_B.token);
    const beforeDocs = JSON.stringify(harness.store().documents);

    const list = await harness.request('GET', `/api/documents/${PROJECT_A_ID}`, { headers });
    assertNotFoundProject(list);

    const form = new FormData();
    form.append('documents', new Blob(['%PDF-synthetic'], { type: 'application/pdf' }), 'synthetic.pdf');
    const upload = await harness.request('POST', `/api/documents/${PROJECT_A_ID}/upload`, {
      headers,
      formData: form,
    });
    assertNotFoundProject(upload);

    const analyze = await harness.request('POST', `/api/documents/${PROJECT_A_ID}/analyze`, {
      headers,
      body: { documentIds: [DOCUMENT_A_ID], question: 'leak owner A' },
    });
    assertNotFoundProject(analyze);

    const del = await harness.request('DELETE', `/api/documents/${DOCUMENT_A_ID}`, { headers });
    assertDeniedNotFound(del);
    expect(del.status).not.toBe(403);

    const download = await harness.request('GET', `/api/documents/download/${DOCUMENT_A_ID}`, { headers });
    assertDeniedNotFound(download);
    expect(download.status).not.toBe(403);
    expect(bodyText(download)).not.toContain('secret-document-a');

    expect(JSON.stringify(harness.store().documents)).toBe(beforeDocs);
  });

  test('owner A can still list own documents', async () => {
    const response = await harness.request('GET', `/api/documents/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(200);
  });

  test('owner B cannot process-document, process-all, status, or create-test-data for project A', async () => {
    const headers = authHeader(OWNER_B.token);
    const beforeForms = harness.store().forms.length;

    const processDocument = await harness.request('POST', '/api/document-processing/process-document', {
      headers,
      body: { documentId: DOCUMENT_A_ID, projectId: PROJECT_A_ID },
    });
    const processAll = await harness.request('POST', '/api/document-processing/process-all', {
      headers,
      body: { projectId: PROJECT_A_ID },
    });
    const status = await harness.request('GET', `/api/document-processing/status/${PROJECT_A_ID}`, { headers });
    const createTestData = await harness.request('POST', '/api/document-processing/create-test-data', {
      headers,
      body: { projectId: PROJECT_A_ID },
    });

    [processDocument, processAll, status, createTestData].forEach((response) => {
      expect(response.status).toBe(404);
      expect(bodyText(response)).not.toContain('secret-document-a');
    });
    expect(harness.store().forms.length).toBe(beforeForms);
    expect(harness.audit().serviceCalls.filter((call) => String(call.op).startsWith('panelLinking.'))).toEqual([]);
  });
});
