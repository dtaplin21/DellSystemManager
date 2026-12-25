'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_B,
  PROJECT_A_ID,
  DOCUMENT_A_ID,
  OPERATION_A_ID,
  PANEL_A_ID,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { assertUnauthorized, bodyText } = require('./helpers/assertions');

const PROJECT_SCOPED = [
  {
    name: 'extract-plan-geometry',
    path: '/api/compliance/extract-plan-geometry',
    body: { projectId: PROJECT_A_ID, documentIds: [DOCUMENT_A_ID] },
  },
  {
    name: 'register-layout',
    path: '/api/compliance/register-layout',
    body: { projectId: PROJECT_A_ID, planGeometryModelId: 'pgm-a', method: 'boundary_fit' },
  },
  {
    name: 'validate-scale',
    path: '/api/compliance/validate-scale',
    body: { projectId: PROJECT_A_ID, planGeometryModelId: 'pgm-a', transformId: 'tf-a' },
  },
  {
    name: 'apply-transform',
    path: '/api/compliance/apply-transform',
    body: { projectId: PROJECT_A_ID, transformId: 'tf-a' },
  },
  {
    name: 'validate-boundary',
    path: '/api/compliance/validate-boundary',
    body: { projectId: PROJECT_A_ID, planGeometryModelId: 'pgm-a' },
  },
  {
    name: 'clamp-boundary',
    path: '/api/compliance/clamp-boundary',
    body: {
      projectId: PROJECT_A_ID,
      itemIds: [PANEL_A_ID],
      boundary: { type: 'polygon', coordinates: [] },
      strategy: 'clamp',
    },
  },
  {
    name: 'validate-shapes',
    path: '/api/compliance/validate-shapes',
    body: { projectId: PROJECT_A_ID, planGeometryModelId: 'pgm-a' },
  },
  {
    name: 'propose-shape-correction',
    path: '/api/compliance/propose-shape-correction',
    body: { projectId: PROJECT_A_ID, panelId: PANEL_A_ID, planRuleRef: 'rule-a' },
  },
];

describe('P2-08 Compliance tenant isolation', () => {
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

  test('unauthenticated compliance routes are rejected', async () => {
    const response = await harness.request('POST', '/api/compliance/extract-plan-geometry', {
      body: { projectId: PROJECT_A_ID, documentIds: [DOCUMENT_A_ID] },
    });
    assertUnauthorized(response);
  });

  test.each(PROJECT_SCOPED)('owner B cannot run $name on owner A project', async (route) => {
    const before = JSON.stringify(harness.store().layouts);
    const response = await harness.request('POST', route.path, {
      headers: authHeader(OWNER_B.token),
      body: route.body,
    });
    expect(response.status).toBe(404);
    expect(bodyText(response)).not.toContain('secret-layout-a');
    expect(JSON.stringify(harness.store().layouts)).toBe(before);
  });

  test('owner B cannot approve or reject owner A operationId and layout stays unchanged', async () => {
    const beforeLayout = JSON.stringify(harness.store().layouts);
    const beforeOp = JSON.stringify(harness.store().complianceOperations.find((row) => row.id === OPERATION_A_ID));

    const approve = await harness.request('POST', `/api/compliance/operations/${OPERATION_A_ID}/approve`, {
      headers: authHeader(OWNER_B.token),
    });
    const reject = await harness.request('POST', `/api/compliance/operations/${OPERATION_A_ID}/reject`, {
      headers: authHeader(OWNER_B.token),
      body: { reason: 'idor' },
    });

    expect(approve.status).toBe(404);
    expect(reject.status).toBe(404);
    expect(JSON.stringify(harness.store().layouts)).toBe(beforeLayout);
    expect(JSON.stringify(harness.store().complianceOperations.find((row) => row.id === OPERATION_A_ID))).toBe(beforeOp);
  });

  test('owner B cannot list owner A compliance operations or validations', async () => {
    const headers = authHeader(OWNER_B.token);
    const operations = await harness.request('GET', `/api/compliance/operations/${PROJECT_A_ID}`, { headers });
    const validations = await harness.request('GET', `/api/compliance/validations/${PROJECT_A_ID}`, { headers });
    expect(operations.status).toBe(404);
    expect(validations.status).toBe(404);
  });
});
