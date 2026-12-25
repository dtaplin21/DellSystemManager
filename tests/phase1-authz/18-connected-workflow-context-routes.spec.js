'use strict';

process.env.NODE_ENV = 'test';

const { createConnectedWorkflowHarness } = require('./helpers/bootstrap-connected-workflow');
const { authHeader } = require('./helpers/http');
const {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  PROJECT_A_ID,
} = require('./helpers/synthetic-store');
const {
  assertUnauthorized,
  assertNotFoundProject,
  assertNoResourceLeak,
  assertNoMutations,
} = require('./helpers/assertions');
const { assertSafeTestDestinations, classifyDatabaseUrl } = require('./helpers/isolation-guard');

const CONTEXT_READ_ROUTES = [
  { name: 'status', method: 'GET', path: (id) => `/api/connected-workflow/status/${id}` },
  { name: 'insights', method: 'GET', path: (id) => `/api/connected-workflow/insights/${id}` },
  { name: 'documents', method: 'GET', path: (id) => `/api/connected-workflow/documents/${id}` },
  { name: 'recommendations', method: 'GET', path: (id) => `/api/connected-workflow/recommendations/${id}` },
  { name: 'excel-export', method: 'GET', path: (id) => `/api/connected-workflow/excel-export/${id}` },
];

const CONTEXT_MUTATE_ROUTES = [
  {
    name: 'update-context',
    method: 'POST',
    path: (id) => `/api/connected-workflow/update-context/${id}`,
    body: {
      componentType: 'project',
      action: 'update',
      data: {
        name: 'Hijacked Connected Workflow Name',
        description: 'mutated',
        location: 'elsewhere',
        status: 'archived',
      },
    },
  },
  {
    name: 'ask-question',
    method: 'POST',
    path: (id) => `/api/connected-workflow/ask-question/${id}`,
    body: { question: 'What is the project name?' },
  },
  {
    name: 'trigger',
    method: 'POST',
    path: (id) => `/api/connected-workflow/trigger/${id}`,
    body: { workflowType: 'comprehensive', triggerSource: 'phase1-authz' },
  },
  {
    name: 'auto-trigger',
    method: 'POST',
    path: (id) => `/api/connected-workflow/auto-trigger/${id}`,
    body: { changeType: 'update', componentType: 'project', data: { name: 'Owner A Project' } },
  },
];

describe('Phase 1 correction: connected-workflow context routes require auth and ownership', () => {
  let harness;

  beforeAll(async () => {
    assertSafeTestDestinations();
    harness = await createConnectedWorkflowHarness({ nodeEnv: 'test' });
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('isolation guard uses only the synthetic mock destination', () => {
    const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
    expect(destination.disposableSentinel).toBe(true);
    expect(destination.forbidden).toBe(false);
    harness.boundary.assertMocksInstalled();
    expect(process.env.SUPABASE_URL).toBe('https://phase1-authz.example.test');
  });

  test.each(CONTEXT_READ_ROUTES)(
    'unauthenticated $name is rejected with 401 and no resource body',
    async (route) => {
      const response = await harness.request(route.method, route.path(PROJECT_A_ID));
      assertUnauthorized(response);
    }
  );

  test.each(CONTEXT_MUTATE_ROUTES)(
    'unauthenticated $name is rejected with 401 and no resource body',
    async (route) => {
      const before = harness.snapshot();
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        body: route.body,
      });
      assertUnauthorized(response);
      assertNoMutations(harness.audit(), before, harness.snapshot());
    }
  );

  test.each(CONTEXT_READ_ROUTES)(
    'authenticated non-owner is denied $name with 404 Project not found',
    async (route) => {
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        headers: authHeader(OWNER_B.token),
      });
      assertNotFoundProject(response);
    }
  );

  test.each(CONTEXT_READ_ROUTES)(
    'authenticated collaborator is denied $name with 404 Project not found',
    async (route) => {
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        headers: authHeader(COLLABORATOR_C.token),
      });
      assertNotFoundProject(response);
    }
  );

  test.each(CONTEXT_MUTATE_ROUTES)(
    'authenticated non-owner cannot $name and receives 404 without mutation',
    async (route) => {
      const before = harness.snapshot();
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        headers: authHeader(OWNER_B.token),
        body: route.body,
      });
      assertNotFoundProject(response);
      assertNoMutations(harness.audit(), before, harness.snapshot());
      expect(harness.boundary.state.store.projects.find((row) => row.id === PROJECT_A_ID).name).toBe(
        'Owner A Project'
      );
    }
  );

  test('authenticated owner can read connected-workflow status for own project', async () => {
    const response = await harness.request('GET', `/api/connected-workflow/status/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.projectId).toBe(PROJECT_A_ID);
  });

  test('authenticated owner can read connected-workflow insights for own project', async () => {
    const response = await harness.request('GET', `/api/connected-workflow/insights/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.projectId).toBe(PROJECT_A_ID);
  });

  test('authenticated owner can read connected-workflow documents for own project', async () => {
    const response = await harness.request('GET', `/api/connected-workflow/documents/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(Array.isArray(response.body.documents)).toBe(true);
    expect(response.body.documents.some((doc) => doc.name === 'secret-document-a')).toBe(true);
  });

  test('authenticated owner can read connected-workflow recommendations for own project', async () => {
    const response = await harness.request(
      'GET',
      `/api/connected-workflow/recommendations/${PROJECT_A_ID}`,
      { headers: authHeader(OWNER_A.token) }
    );
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.projectId).toBe(PROJECT_A_ID);
  });

  test('authenticated owner can ask a connected-workflow question for own project', async () => {
    const response = await harness.request(
      'POST',
      `/api/connected-workflow/ask-question/${PROJECT_A_ID}`,
      {
        headers: authHeader(OWNER_A.token),
        body: { question: 'What is the project name?' },
      }
    );
    expect(response.status).toBe(200);
    expect(response.body.answer).toEqual(expect.any(String));
  });

  test('authenticated owner can read connected-workflow excel-export for own project', async () => {
    const response = await harness.request(
      'GET',
      `/api/connected-workflow/excel-export/${PROJECT_A_ID}`,
      { headers: authHeader(OWNER_A.token) }
    );
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.projectId).toBe(PROJECT_A_ID);
  });

  test('authenticated owner can trigger connected-workflow for own project', async () => {
    const response = await harness.request(
      'POST',
      `/api/connected-workflow/trigger/${PROJECT_A_ID}`,
      {
        headers: authHeader(OWNER_A.token),
        body: { workflowType: 'comprehensive', triggerSource: 'phase1-authz' },
      }
    );
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.projectId).toBe(PROJECT_A_ID);
  });

  test('authenticated owner can update connected-workflow context for own project', async () => {
    const response = await harness.request(
      'POST',
      `/api/connected-workflow/update-context/${PROJECT_A_ID}`,
      {
        headers: authHeader(OWNER_A.token),
        body: {
          componentType: 'project',
          action: 'update',
          data: {
            name: 'Owner A Project Updated',
            description: 'Synthetic project for owner A',
            location: 'Test Site A',
            status: 'active',
          },
        },
      }
    );
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(harness.boundary.state.store.projects.find((row) => row.id === PROJECT_A_ID).name).toBe(
      'Owner A Project Updated'
    );
  });

  test('non-owner connected-workflow status response does not leak owner project context', async () => {
    const response = await harness.request('GET', `/api/connected-workflow/status/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_B.token),
    });
    expect(response.status).toBe(404);
    assertNoResourceLeak(response);
    expect(JSON.stringify(response.body || {})).not.toContain('Owner A Project');
    expect(JSON.stringify(response.body || {})).not.toContain('secret-document-a');
  });
});
