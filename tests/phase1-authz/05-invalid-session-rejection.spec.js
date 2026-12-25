'use strict';

process.env.NODE_ENV = 'test';

const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const { OWNER_A, PROJECT_A_ID, INVALID_PROJECT_ID } = require('./helpers/synthetic-store');
const { READ_ROUTES } = require('./helpers/routes');
const { assertUnauthorized, assertNoResourceLeak } = require('./helpers/assertions');

describe('Phase 1 coverage 5: invalid session rejection', () => {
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

  test.each(READ_ROUTES)('invalid session is rejected for $name', async (route) => {
    const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
      headers: authHeader('invalid-session-token'),
    });
    assertUnauthorized(response);
  });

  test.each(READ_ROUTES)('expired session is rejected for $name', async (route) => {
    const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
      headers: authHeader('expired-session-token'),
    });
    assertUnauthorized(response);
  });

  test('malformed Authorization header is rejected', async () => {
    const response = await harness.request('GET', `/api/projects/${PROJECT_A_ID}`, {
      headers: { Authorization: 'Token not-a-bearer-session' },
    });
    assertUnauthorized(response);
  });

  test('invalid UUID after authentication returns 400', async () => {
    const response = await harness.request('GET', `/api/projects/${INVALID_PROJECT_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(400);
    assertNoResourceLeak(response);
  });

  test('invalid UUID after authentication is rejected on layout read', async () => {
    const response = await harness.request('GET', `/api/panels/layout/${INVALID_PROJECT_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(400);
    assertNoResourceLeak(response);
  });

  test('auth dependency failure returns 503 and does not invent a fake user', async () => {
    harness.boundary.setAuthMode('unavailable');
    const response = await harness.request('GET', `/api/projects/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(503);
    assertNoResourceLeak(response);
    expect(JSON.stringify(response.body || {})).not.toContain('dev@example.com');
    expect(JSON.stringify(response.body || {})).not.toContain('00000000-0000-0000-0000-000000000001');
  });
});
