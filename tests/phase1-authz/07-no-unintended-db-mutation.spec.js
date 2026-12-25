'use strict';

process.env.NODE_ENV = 'test';

const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const { OWNER_B, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { READ_ROUTES, MUTATE_ROUTES, resolveBody } = require('./helpers/routes');
const { assertUnauthorized, assertNotFoundProject, assertNoMutations } = require('./helpers/assertions');

describe('Phase 1 coverage 7: no unintended DB mutation after rejection', () => {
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

  test.each(READ_ROUTES)('unauthenticated $name leaves the synthetic store unchanged', async (route) => {
    const before = harness.snapshot();
    const response = await harness.request(route.method, route.path(PROJECT_A_ID));
    assertUnauthorized(response);
    assertNoMutations(harness.audit(), before, harness.snapshot());
  });

  test.each(MUTATE_ROUTES)('unauthenticated $name leaves the synthetic store unchanged', async (route) => {
    const before = harness.snapshot();
    const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
      body: resolveBody(route, PROJECT_A_ID),
    });
    assertUnauthorized(response);
    assertNoMutations(harness.audit(), before, harness.snapshot());
  });

  test.each(MUTATE_ROUTES)('cross-customer $name leaves the synthetic store unchanged', async (route) => {
    const before = harness.snapshot();
    const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
      headers: authHeader(OWNER_B.token),
      body: resolveBody(route, PROJECT_A_ID),
    });
    assertNotFoundProject(response);
    assertNoMutations(harness.audit(), before, harness.snapshot());
  });

  test('rejected GET layout must not auto-create a panel layout row', async () => {
    harness.boundary.state.store.layouts = harness.boundary.state.store.layouts.filter(
      (row) => row.projectId !== PROJECT_A_ID
    );
    const before = harness.snapshot();
    const response = await harness.request('GET', `/api/panels/layout/${PROJECT_A_ID}`);
    assertUnauthorized(response);
    assertNoMutations(harness.audit(), before, harness.snapshot());
    expect(harness.boundary.state.store.layouts.some((row) => row.projectId === PROJECT_A_ID)).toBe(false);
  });
});
