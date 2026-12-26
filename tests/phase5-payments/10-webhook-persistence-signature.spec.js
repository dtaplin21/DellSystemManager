'use strict';

const { createServerHarness } = require('./helpers/bootstrap-backend');
const { VALID_SIGNATURE } = require('./mocks/stripe-client');
const { OWNER_A } = require('./helpers/synthetic-store');

function checkoutCompletedBody() {
  return JSON.stringify({
    type: 'checkout.session.completed',
    data: {
      object: {
        mode: 'subscription',
        metadata: { userId: OWNER_A.id, planId: 'premium' },
        subscription: 'sub_synthetic',
      },
    },
  });
}

function subscriptionUpdatedBody() {
  return JSON.stringify({
    type: 'customer.subscription.updated',
    data: {
      object: {
        customer: OWNER_A.stripeCustomerId,
        status: 'active',
        items: { data: [{ price: { id: 'price_synthetic_premium' } }] },
      },
    },
  });
}

describe('P5-10 webhook signature and persistence fail-closed', () => {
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

  test('missing Stripe signature returns 400', async () => {
    const response = await harness.request('POST', '/api/payments/webhook', {
      headers: { 'Content-Type': 'application/json' },
      rawBody: checkoutCompletedBody(),
    });
    expect(response.status).toBe(400);
  });

  test('invalid Stripe signature returns 400', async () => {
    const response = await harness.request('POST', '/api/payments/webhook', {
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': 'synthetic-invalid-signature',
      },
      rawBody: checkoutCompletedBody(),
    });
    expect(response.status).toBe(400);
  });

  test('checkout.session.completed persistence failure returns non-2xx', async () => {
    harness.setFailPersistence(true);
    const response = await harness.request('POST', '/api/payments/webhook', {
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': VALID_SIGNATURE,
      },
      rawBody: checkoutCompletedBody(),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.body && response.body.received).not.toBe(true);
  });

  test('customer.subscription.updated persistence failure returns non-2xx', async () => {
    harness.setFailPersistence(true);
    const response = await harness.request('POST', '/api/payments/webhook', {
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': VALID_SIGNATURE,
      },
      rawBody: subscriptionUpdatedBody(),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.body && response.body.received).not.toBe(true);
  });
});
