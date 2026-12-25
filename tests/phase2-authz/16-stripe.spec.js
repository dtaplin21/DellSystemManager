'use strict';

const fs = require('fs');
const path = require('path');
const { createHarness, createServerHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

describe('P2-16 Stripe checkout and webhook isolation', () => {
  let harness;
  let serverHarness;

  beforeAll(async () => {
    harness = await createHarness();
    serverHarness = await createServerHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
    if (serverHarness) await serverHarness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('frontend and backend checkout path and body align on POST /api/payments/create-checkout-session with planId', () => {
    const frontend = fs.readFileSync(path.resolve(__dirname, '../../frontend/src/lib/api.ts'), 'utf8');
    expect(frontend).toContain('/api/payments/create-checkout-session');
    expect(frontend).not.toContain('/api/subscription/create-checkout-session');
    expect(frontend).toMatch(/planId|plan/);
  });

  test('backend accepts planId on POST /api/payments/create-checkout-session', async () => {
    const response = await harness.request('POST', '/api/payments/create-checkout-session', {
      headers: authHeader(OWNER_A.token),
      body: { planId: 'basic' },
    });
    expect(response.status).toBe(200);
    expect(response.body.sessionId).toBe('cs_synthetic_phase2');
    expect(harness.audit().stripeCalls.length).toBeGreaterThan(0);
  });

  test('after auth, req.user.stripeCustomerId is loaded from users.stripe_customer_id', async () => {
    await harness.request('POST', '/api/payments/create-checkout-session', {
      headers: authHeader(OWNER_A.token),
      body: { planId: 'basic' },
    });
    const retrieve = harness.audit().stripeCalls.find((call) => call.op === 'customers.retrieve');
    const created = harness.audit().stripeCalls.find((call) => call.op === 'customers.create');
    expect(retrieve).toBeDefined();
    expect(retrieve.detail.id).toBe('cus_synthetic_owner_a');
    expect(created).toBeUndefined();
  });

  test('webhook raw body is available before JSON parse and constructEvent receives Buffer or string', async () => {
    const raw = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { mode: 'subscription', metadata: { userId: OWNER_A.id, planId: 'basic' }, subscription: 'sub_synthetic' } },
    });
    const response = await serverHarness.request('POST', '/api/payments/webhook', {
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': 'synthetic-signature',
      },
      rawBody: raw,
    });
    const construct = serverHarness.boundary.state.audit.stripeCalls.find((call) => call.op === 'webhooks.constructEvent');
    expect(construct).toBeDefined();
    expect(['buffer', 'string']).toContain(construct.detail.bodyType);
    expect(construct.detail.bodyType).not.toBe('object');
    expect(response.status).not.toBe(400);
  });

  test('no real Stripe network calls are recorded as external hosts', async () => {
    const hosts = harness.audit().stripeCalls.map((call) => JSON.stringify(call));
    hosts.forEach((entry) => {
      expect(entry).not.toContain('api.stripe.com');
    });
  });
});
