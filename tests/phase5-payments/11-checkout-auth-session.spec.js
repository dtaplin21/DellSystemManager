'use strict';

const { createServerHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

describe('P5-11 checkout authentication and customer binding', () => {
  let harness;

  beforeAll(async () => {
    harness = await createServerHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('unauthenticated POST /api/payments/create-checkout-session returns 401', async () => {
    const response = await harness.request('POST', '/api/payments/create-checkout-session', {
      body: { planId: 'basic' },
    });
    expect(response.status).toBe(401);
    expect(harness.audit().stripeCalls).toEqual([]);
  });

  test('authenticated checkout creates a synthetic session and reuses stored stripeCustomerId', async () => {
    const response = await harness.request('POST', '/api/payments/create-checkout-session', {
      headers: authHeader(OWNER_A.token),
      body: { planId: 'premium' },
    });
    expect(response.status).toBe(200);
    expect(response.body.sessionId).toBe('cs_synthetic_phase5');
    const retrieve = harness.audit().stripeCalls.find((call) => call.op === 'customers.retrieve');
    const session = harness.audit().stripeCalls.find((call) => call.op === 'checkout.sessions.create');
    expect(retrieve.detail.id).toBe('cus_synthetic_owner_a');
    expect(session.detail.customer).toBe('cus_synthetic_owner_a');
  });

  test('body customer IDs are ignored', async () => {
    const response = await harness.request('POST', '/api/payments/create-checkout-session', {
      headers: authHeader(OWNER_A.token),
      body: {
        planId: 'basic',
        stripeCustomerId: 'cus_attacker_from_body',
        customerId: 'cus_attacker_from_body',
        customer: 'cus_attacker_from_body',
      },
    });
    expect(response.status).toBe(200);
    const retrieve = harness.audit().stripeCalls.find((call) => call.op === 'customers.retrieve');
    const session = harness.audit().stripeCalls.find((call) => call.op === 'checkout.sessions.create');
    expect(retrieve.detail.id).toBe('cus_synthetic_owner_a');
    expect(retrieve.detail.id).not.toBe('cus_attacker_from_body');
    expect(session.detail.customer).toBe('cus_synthetic_owner_a');
    expect(session.detail.customer).not.toBe('cus_attacker_from_body');
  });
});
