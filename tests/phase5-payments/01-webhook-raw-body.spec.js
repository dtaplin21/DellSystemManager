'use strict';

const { createServerHarness } = require('./helpers/bootstrap-backend');
const { VALID_SIGNATURE } = require('./mocks/stripe-client');
const { OWNER_A } = require('./helpers/synthetic-store');
const { readRepoFile } = require('./helpers/source');

describe('P5-01 webhook raw body regression lock', () => {
  test('server registers webhook raw body before the JSON parser skip', () => {
    const source = readRepoFile('backend/server.js');
    const rawIndex = source.indexOf("app.use('/api/payments/webhook', express.raw({ type: 'application/json' }))");
    const skipIndex = source.indexOf("req.originalUrl.startsWith('/api/payments/webhook')");
    expect(rawIndex).toBeGreaterThan(-1);
    expect(skipIndex).toBeGreaterThan(rawIndex);
  });
});

describe('P5-01 webhook raw body runtime lock', () => {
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


  test('constructEvent receives a Buffer or string raw body, not a parsed object', async () => {
    const raw = JSON.stringify({
      type: 'checkout.session.completed',
      data: {
        object: {
          mode: 'subscription',
          metadata: { userId: OWNER_A.id, planId: 'basic' },
          subscription: 'sub_synthetic',
        },
      },
    });
    const response = await harness.request('POST', '/api/payments/webhook', {
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': VALID_SIGNATURE,
      },
      rawBody: raw,
    });
    const construct = harness.audit().stripeCalls.find((call) => call.op === 'webhooks.constructEvent');
    expect(construct).toBeDefined();
    expect(['buffer', 'string']).toContain(construct.detail.bodyType);
    expect(construct.detail.bodyType).not.toBe('object');
    expect(response.status).not.toBe(400);
  });
});
