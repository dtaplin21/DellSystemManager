'use strict';

const { createServerHarness } = require('./helpers/bootstrap-backend');

const KNOWN_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:3001',
  'https://dellsystemmanager.vercel.app',
];

describe('P5-04 Express CORS allowlist regression lock', () => {
  let harness;

  beforeAll(async () => {
    harness = await createServerHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  test.each(KNOWN_ORIGINS)('known origin %s remains allowed', async (origin) => {
    const response = await harness.request('GET', '/api/health', {
      headers: { Origin: origin },
    });
    expect(response.headers.get('access-control-allow-origin')).toBe(origin);
    expect(response.headers.get('access-control-allow-origin')).not.toBe('*');
  });

  test('unknown Origin is denied and wildcard is not reflected', async () => {
    const response = await harness.request('GET', '/api/health', {
      headers: { Origin: 'https://evil.example.test' },
    });
    const allowOrigin = response.headers.get('access-control-allow-origin');
    expect(allowOrigin).not.toBe('https://evil.example.test');
    expect(allowOrigin).not.toBe('*');
  });
});
