'use strict';

const { createServerHarness } = require('./helpers/bootstrap-backend');

describe('P2-12 CORS allowlist', () => {
  let harness;

  beforeAll(async () => {
    harness = await createServerHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  test('unknown Origin is denied', async () => {
    const response = await harness.request('GET', '/api/system/health', {
      headers: { Origin: 'https://evil.example.test' },
    });
    const allowOrigin = response.headers.get('access-control-allow-origin');
    expect(allowOrigin).not.toBe('https://evil.example.test');
    expect(allowOrigin).not.toBe('*');
  });

  test('x-dev-bypass is not an allowed CORS header', async () => {
    const response = await harness.request('OPTIONS', '/api/system/health', {
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'x-dev-bypass',
      },
    });
    const allowed = String(response.headers.get('access-control-allow-headers') || '').toLowerCase();
    expect(allowed.split(',').map((part) => part.trim())).not.toContain('x-dev-bypass');
  });

  test('known allowlisted origin still works', async () => {
    const response = await harness.request('GET', '/api/system/health', {
      headers: { Origin: 'http://localhost:3000' },
    });
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
  });
});
