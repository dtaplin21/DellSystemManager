'use strict';

const { readRepoFile } = require('./helpers/source');

describe('P5-02 frontend checkout path regression lock', () => {
  test('frontend checkout posts to /api/payments/create-checkout-session', () => {
    const frontend = readRepoFile('frontend/src/lib/api.ts');
    expect(frontend).toContain('/api/payments/create-checkout-session');
    expect(frontend).not.toContain('/api/subscription/create-checkout-session');
    expect(frontend).toMatch(/createCheckoutSession/);
    expect(frontend).toMatch(/planId/);
  });
});
