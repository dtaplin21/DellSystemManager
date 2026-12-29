'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, OWNER_B } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { assertUnauthorized, bodyText } = require('./helpers/assertions');

describe('P2-02 Telemetry authentication and tenant isolation', () => {
  let harness;

  beforeAll(async () => {
    harness = await createHarness();
  });

  afterAll(async () => {
    if (harness) {
      await harness.close();
    }
  });

  beforeEach(() => {
    harness.reset();
  });

  const writeRoutes = [
    {
      name: 'POST /api/telemetry/cost',
      path: '/api/telemetry/cost',
      body: {
        costs: [{ userId: OWNER_A.id, userTier: 'paid_user', service: 'openai', cost: 9.99 }],
      },
    },
    {
      name: 'POST /api/telemetry/analytics',
      path: '/api/telemetry/analytics',
      body: { event: 'synthetic-event', properties: { userId: OWNER_A.id } },
    },
    {
      name: 'POST /api/telemetry/errors',
      path: '/api/telemetry/errors',
      body: {
        errors: [
          { message: 'secret-telemetry-a', name: 'OwnerAError', context: { userId: OWNER_A.id } },
        ],
      },
    },
  ];

  const summaryRoutes = [
    { name: 'GET /api/telemetry/cost/summary', path: '/api/telemetry/cost/summary' },
    { name: 'GET /api/telemetry/errors/summary', path: '/api/telemetry/errors/summary' },
  ];

  test.each(writeRoutes)('unauthenticated $name returns 401', async route => {
    const response = await harness.request('POST', route.path, { body: route.body });
    assertUnauthorized(response);
    expect(harness.audit().mutations).toEqual([]);
  });

  test.each(summaryRoutes)('unauthenticated $name returns 401', async route => {
    const response = await harness.request('GET', route.path);
    assertUnauthorized(response);
  });

  test('authenticated cost write binds user_id to req.user.id and ignores body userId of another user', async () => {
    const response = await harness.request('POST', '/api/telemetry/cost', {
      headers: authHeader(OWNER_B.token),
      body: {
        costs: [
          {
            userId: OWNER_A.id,
            userTier: 'paid_user',
            service: 'openai',
            cost: 3.21,
            model: 'gpt-6.3-astra',
          },
        ],
      },
    });
    expect(response.status).toBe(200);
    const inserted = harness.store().costMetrics.filter(row => row.cost === 3.21);
    expect(inserted.length).toBeGreaterThan(0);
    inserted.forEach(row => {
      expect(row.user_id).toBe(OWNER_B.id);
      expect(row.user_id).not.toBe(OWNER_A.id);
    });
  });

  test('authenticated error write binds user_id to req.user.id and ignores body userId of another user', async () => {
    const response = await harness.request('POST', '/api/telemetry/errors', {
      headers: authHeader(OWNER_B.token),
      body: {
        errors: [{ message: 'b-error', name: 'OwnerBWrite', context: { userId: OWNER_A.id } }],
      },
    });
    expect(response.status).toBe(200);
    const inserted = harness.store().errorLogs.filter(row => row.error_name === 'OwnerBWrite');
    expect(inserted.length).toBeGreaterThan(0);
    inserted.forEach(row => {
      expect(row.user_id).toBe(OWNER_B.id);
    });
  });

  test("cost summary does not return another user's rows", async () => {
    const response = await harness.request('GET', '/api/telemetry/cost/summary', {
      headers: authHeader(OWNER_B.token),
    });
    expect(response.status).toBe(200);
    const text = bodyText(response);
    expect(text).not.toContain(OWNER_A.id);
    expect(text).not.toContain('secret-telemetry-a');
  });

  test("error summary does not return another user's rows", async () => {
    const response = await harness.request('GET', '/api/telemetry/errors/summary', {
      headers: authHeader(OWNER_B.token),
    });
    expect(response.status).toBe(200);
    const text = bodyText(response);
    expect(text).not.toContain('OwnerAError');
    expect(text).not.toContain('secret-telemetry-a');
  });
});
