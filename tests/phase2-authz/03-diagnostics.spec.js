'use strict';

const { createHarness, createServerHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { assertUnauthorized, assertNoDatabaseMetadata, bodyText } = require('./helpers/assertions');
const { SENTINEL_DATABASE_URL } = require('./helpers/isolation-guard');

describe('P2-03 Diagnostics and public health metadata', () => {
  let harness;
  let serverHarness;

  beforeAll(async () => {
    harness = await createHarness();
    serverHarness = await createServerHarness();
  });

  afterAll(async () => {
    if (serverHarness) await serverHarness.close();
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('unauthenticated GET /api/system/db-test returns 401', async () => {
    const response = await harness.request('GET', '/api/system/db-test');
    assertUnauthorized(response);
    assertNoDatabaseMetadata(response);
  });

  test('authenticated db-test response must not include DATABASE_URL prefix, hostname, database name, schema columns, pool host, or stacks', async () => {
    const response = await harness.request('GET', '/api/system/db-test', {
      headers: authHeader(OWNER_A.token),
    });
    expect([200, 401, 403]).toContain(response.status);
    if (response.status === 200) {
      assertNoDatabaseMetadata(response);
    }
    const text = bodyText(response);
    expect(text).not.toContain(SENTINEL_DATABASE_URL.substring(0, 20));
    expect(text).not.toContain('postgresql://');
    expect(text).not.toContain('phase2_authz_disposable_mock');
    expect(text).not.toContain('"hostname"');
    expect(text).not.toContain('column_name');
    expect(text).not.toMatch(/"stack"\s*:/);
  });

  test('public /api/health must not return database metadata', async () => {
    const response = await serverHarness.request('GET', '/api/health');
    assertNoDatabaseMetadata(response);
    expect(bodyText(response)).not.toContain('connected');
    expect(bodyText(response)).not.toContain('disconnected');
  });

  test('public /health must not return database metadata', async () => {
    const response = await serverHarness.request('GET', '/health');
    assertNoDatabaseMetadata(response);
    expect(bodyText(response)).not.toContain('connected');
    expect(bodyText(response)).not.toContain('disconnected');
  });

  test('public /api/system/health must not return database metadata', async () => {
    const response = await harness.request('GET', '/api/system/health');
    assertNoDatabaseMetadata(response);
  });
});
