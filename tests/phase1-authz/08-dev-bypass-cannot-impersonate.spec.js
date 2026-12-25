'use strict';

process.env.NODE_ENV = 'development';

const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const { OWNER_A, OWNER_B, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { READ_ROUTES, MUTATE_ROUTES, resolveBody } = require('./helpers/routes');
const { assertUnauthorized, assertNotFoundProject, assertNoResourceLeak } = require('./helpers/assertions');

describe('Phase 1 coverage 8: development bypass cannot impersonate another user (NODE_ENV=development)', () => {
  let harness;

  beforeAll(async () => {
    harness = await createHarness({ nodeEnv: 'development' });
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test.each(READ_ROUTES)(
    'x-dev-bypass without Authorization cannot read $name',
    async (route) => {
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        headers: { 'x-dev-bypass': 'true' },
      });
      assertUnauthorized(response);
    }
  );

  test.each(MUTATE_ROUTES)(
    'x-dev-bypass without Authorization cannot $name',
    async (route) => {
      const before = harness.snapshot();
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        headers: { 'x-dev-bypass': 'true' },
        body: resolveBody(route, PROJECT_A_ID),
      });
      assertUnauthorized(response);
      expect(harness.snapshot()).toBe(before);
    }
  );

  test('x-dev-bypass must not impersonate the first database user', async () => {
    const response = await harness.request('GET', `/api/projects/${PROJECT_A_ID}`, {
      headers: { 'x-dev-bypass': 'true' },
    });
    assertUnauthorized(response);
    const firstUserQueries = harness.audit().businessOps.filter((entry) => entry.op === 'users.limit1');
    expect(firstUserQueries).toEqual([]);
    expect(JSON.stringify(response.body || {})).not.toContain(OWNER_A.email);
  });

  test('authenticated owner B sending x-dev-bypass still cannot read owner A project', async () => {
    const response = await harness.request('GET', `/api/projects/${PROJECT_A_ID}`, {
      headers: {
        ...authHeader(OWNER_B.token),
        'x-dev-bypass': 'true',
      },
    });
    assertNotFoundProject(response);
  });

  test('authenticated owner B sending x-dev-bypass still cannot read owner A layout', async () => {
    const response = await harness.request('GET', `/api/panels/layout/${PROJECT_A_ID}`, {
      headers: {
        ...authHeader(OWNER_B.token),
        'x-dev-bypass': 'true',
      },
    });
    assertNotFoundProject(response);
  });

  test('x-dev-bypass must not skip ownership on panel layout reads', async () => {
    const response = await harness.request('GET', `/api/panel-layout/get-layout/${PROJECT_A_ID}`, {
      headers: {
        ...authHeader(OWNER_B.token),
        'x-dev-bypass': 'true',
      },
    });
    assertNotFoundProject(response);
  });

  test('auth dependency failure in development returns 503 and no fake user', async () => {
    harness.boundary.setAuthMode('unavailable');
    const response = await harness.request('GET', `/api/projects/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(503);
    assertNoResourceLeak(response);
    expect(JSON.stringify(response.body || {})).not.toContain('dev@example.com');
  });
});
