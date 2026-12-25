'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  PROJECT_A_ID,
  DOCUMENT_A_ID,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { assertUnauthorized, assertNotFoundProject, assertNoResourceLeak } = require('./helpers/assertions');

const AI_ROUTES = [
  {
    name: 'POST /api/ai/query',
    method: 'POST',
    path: '/api/ai/query',
    body: { projectId: PROJECT_A_ID, question: 'Summarize owner A documents', documents: [{ id: DOCUMENT_A_ID, filename: 'secret-document-a', text: 'Owner A synthetic document' }] },
    projectScoped: true,
  },
  {
    name: 'POST /api/ai/analyze-documents',
    method: 'POST',
    path: '/api/ai/analyze-documents',
    body: { projectId: PROJECT_A_ID, documents: [{ filename: 'secret-document-a', text: 'Owner A synthetic document' }] },
    projectScoped: true,
  },
  {
    name: 'POST /api/ai/automate-layout',
    method: 'POST',
    path: '/api/ai/automate-layout',
    body: { projectId: PROJECT_A_ID },
    projectScoped: true,
  },
  {
    name: 'POST /api/ai/extract-data',
    method: 'POST',
    path: '/api/ai/extract-data',
    body: { projectId: PROJECT_A_ID, documents: [{ filename: 'secret-document-a', text: 'Owner A synthetic document' }] },
    projectScoped: true,
  },
  {
    name: 'POST /api/ai/analyze-panel-requirements',
    method: 'POST',
    path: '/api/ai/analyze-panel-requirements',
    body: { projectId: PROJECT_A_ID, documentIds: [DOCUMENT_A_ID] },
    projectScoped: true,
  },
  {
    name: 'POST /api/ai/generate-advanced-layout',
    method: 'POST',
    path: '/api/ai/generate-advanced-layout',
    body: { projectId: PROJECT_A_ID },
    projectScoped: true,
  },
  {
    name: 'GET /api/ai/job-status/:projectId',
    method: 'GET',
    path: `/api/ai/job-status/${PROJECT_A_ID}`,
    projectScoped: true,
  },
  {
    name: 'GET /api/ai/test-enhanced',
    method: 'GET',
    path: '/api/ai/test-enhanced',
    projectScoped: false,
  },
  {
    name: 'POST /api/ai/test-document-analysis',
    method: 'POST',
    path: '/api/ai/test-document-analysis',
    body: { projectId: PROJECT_A_ID, documents: [{ id: DOCUMENT_A_ID, name: 'secret-document-a', text: 'Owner A synthetic document' }] },
    projectScoped: true,
  },
];

describe('P2-01 AI authentication and tenant isolation', () => {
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

  test.each(AI_ROUTES)('unauthenticated $name returns 401 and performs no business operation', async (route) => {
    const response = await harness.request(route.method, route.path, { body: route.body });
    assertUnauthorized(response);
    expect(harness.audit().openaiCalls).toEqual([]);
    expect(harness.audit().flaskCalls).toEqual([]);
    expect(harness.audit().businessOps.filter((entry) => String(entry.op).startsWith('users.') === false)).toEqual([]);
  });

  test('requireAuth no-op is gone: missing Bearer is rejected on previously open AI routes', async () => {
    const response = await harness.request('POST', '/api/ai/query', {
      body: { question: 'no token' },
    });
    expect(response.status).toBe(401);
  });

  test.each(AI_ROUTES.filter((route) => route.projectScoped))(
    'authenticated non-owner cannot read or mutate owner A project via $name',
    async (route) => {
      for (const actor of [OWNER_B, COLLABORATOR_C]) {
        harness.reset();
        const response = await harness.request(route.method, route.path, {
          headers: authHeader(actor.token),
          body: route.body,
        });
        assertNotFoundProject(response);
        assertNoResourceLeak(response);
        expect(harness.audit().flaskCalls).toEqual([]);
      }
    }
  );

  test('POST /api/ai/chat by non-owner must not succeed and must not call Flask with the victim projectId', async () => {
    const response = await harness.request('POST', '/api/ai/chat', {
      headers: authHeader(OWNER_B.token),
      body: { projectId: PROJECT_A_ID, message: 'Show owner A panels' },
    });
    expect(response.status).not.toBe(200);
    expect([401, 403, 404]).toContain(response.status);
    assertNoResourceLeak(response);
    const flaskProjectIds = harness.audit().flaskCalls.map((call) => call.payload && call.payload.projectId);
    expect(flaskProjectIds).not.toContain(PROJECT_A_ID);
  });

  test('owner chat may proceed only after ownership is established', async () => {
    const response = await harness.request('POST', '/api/ai/chat', {
      headers: authHeader(OWNER_A.token),
      body: { projectId: PROJECT_A_ID, message: 'Summarize my panels' },
    });
    expect(response.status).toBe(200);
    const flaskCalls = harness.audit().flaskCalls;
    if (flaskCalls.length > 0) {
      expect(flaskCalls[0].payload.projectId).toBe(PROJECT_A_ID);
    }
  });
});
