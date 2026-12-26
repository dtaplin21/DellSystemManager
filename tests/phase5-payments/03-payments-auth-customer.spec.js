'use strict';

const { createServerHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { readRepoFile } = require('./helpers/source');

describe('P5-03 payments auth and stored Stripe customer regression lock', () => {
  test('payments routes use auth and attachStripeCustomer', () => {
    const source = readRepoFile('backend/routes/payments.js');
    expect(source).toMatch(/router\.post\('\/create-checkout-session',\s*auth,\s*attachStripeCustomer/);
    expect(source).toMatch(/req\.user\.stripeCustomerId/);
    expect(source).not.toMatch(/req\.body\.stripeCustomerId/);
    expect(source).not.toMatch(/req\.body\.customerId/);
  });
});

describe('P5-03 payments stored Stripe customer runtime lock', () => {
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


  test('authenticated checkout reuses stripeCustomerId loaded from the database', async () => {
    const response = await harness.request('POST', '/api/payments/create-checkout-session', {
      headers: authHeader(OWNER_A.token),
      body: { planId: 'basic' },
    });
    expect(response.status).toBe(200);
    expect(response.body.sessionId).toBe('cs_synthetic_phase5');
    const retrieve = harness.audit().stripeCalls.find((call) => call.op === 'customers.retrieve');
    const created = harness.audit().stripeCalls.find((call) => call.op === 'customers.create');
    expect(retrieve).toBeDefined();
    expect(retrieve.detail.id).toBe('cus_synthetic_owner_a');
    expect(created).toBeUndefined();
  });
});
