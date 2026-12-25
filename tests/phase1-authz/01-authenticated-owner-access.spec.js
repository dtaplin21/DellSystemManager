'use strict';

process.env.NODE_ENV = 'test';

const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const {
  OWNER_A,
  PROJECT_A_ID,
  PANEL_A_ID,
  PATCH_A_ID,
  TEST_A_ID,
  panelA,
} = require('./helpers/synthetic-store');
const { READ_ROUTES, MUTATE_ROUTES, resolveBody } = require('./helpers/routes');

describe('Phase 1 coverage 1: valid authenticated project access', () => {
  let harness;

  beforeAll(async () => {
    harness = await createHarness({ nodeEnv: 'test' });
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('isolation guard uses only the synthetic mock destination', () => {
    harness.boundary.assertMocksInstalled();
    expect(process.env.DATABASE_URL).toContain('phase1_authz_disposable_mock');
    expect(process.env.SUPABASE_URL).toBe('https://phase1-authz.example.test');
  });

  test('authenticated owner can read own project detail', async () => {
    const response = await harness.request('GET', `/api/projects/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(200);
    expect(response.body.id).toBe(PROJECT_A_ID);
    expect(response.body.name).toBe('Owner A Project');
  });

  test.each(READ_ROUTES)('authenticated owner can read $name for own project', async (route) => {
    const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(200);
    expect(response.body).toBeTruthy();
  });

  test('authenticated owner can mutate own panel layout', async () => {
    const response = await harness.request('PATCH', `/api/panels/layout/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
      body: { panels: [{ ...panelA(), x: 144 }] },
    });
    expect(response.status).toBe(200);
    const layout = harness.boundary.state.store.layouts.find((row) => row.projectId === PROJECT_A_ID);
    expect(layout.panels[0].x).toBe(144);
  });

  test.each(MUTATE_ROUTES)('authenticated owner can $name on own project', async (route) => {
    const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
      headers: authHeader(OWNER_A.token),
      body: resolveBody(route, PROJECT_A_ID),
    });
    expect([200, 201]).toContain(response.status);
  });

  test('authenticated owner can read panel-page as-built records', async () => {
    const response = await harness.request('GET', `/api/asbuilt/${PROJECT_A_ID}/${PANEL_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(Array.isArray(response.body.records)).toBe(true);
    expect(response.body.records[0].id).toBe('asbuilt-a-001');
  });

  test('owner patch and destructive-test reads return own resources', async () => {
    const patches = await harness.request('GET', `/api/panels/${PROJECT_A_ID}/patches`, {
      headers: authHeader(OWNER_A.token),
    });
    const tests = await harness.request('GET', `/api/panels/${PROJECT_A_ID}/destructive-tests`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(patches.status).toBe(200);
    expect(tests.status).toBe(200);
    expect(JSON.stringify(patches.body)).toContain(PATCH_A_ID);
    expect(JSON.stringify(tests.body)).toContain(TEST_A_ID);
  });
});
