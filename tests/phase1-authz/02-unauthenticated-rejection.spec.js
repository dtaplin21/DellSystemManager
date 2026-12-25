'use strict';

process.env.NODE_ENV = 'test';

const { createHarness } = require('./helpers/bootstrap-backend');
const { PROJECT_A_ID } = require('./helpers/synthetic-store');
const { READ_ROUTES, MUTATE_ROUTES, resolveBody } = require('./helpers/routes');
const { assertUnauthorized } = require('./helpers/assertions');

describe('Phase 1 coverage 2: unauthenticated rejection', () => {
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

  test.each(READ_ROUTES)('unauthenticated $name is rejected with 401 and no resource body', async (route) => {
    const response = await harness.request(route.method, route.path(PROJECT_A_ID));
    assertUnauthorized(response);
  });

  test.each(MUTATE_ROUTES)('unauthenticated $name is rejected with 401 and no resource body', async (route) => {
    const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
      body: resolveBody(route, PROJECT_A_ID),
    });
    assertUnauthorized(response);
  });

  test('public SSR project route must not return project data without authentication', async () => {
    const response = await harness.request('GET', `/api/projects/ssr/${PROJECT_A_ID}`);
    assertUnauthorized(response);
  });

  test('public SSR layout route must not return layout data without authentication', async () => {
    const response = await harness.request('GET', `/api/panel-layout/ssr-layout/${PROJECT_A_ID}`);
    assertUnauthorized(response);
  });

  test('public panels debug route must not return project or layout data without authentication', async () => {
    const response = await harness.request('GET', `/api/panels/debug/${PROJECT_A_ID}`);
    assertUnauthorized(response);
  });
});
