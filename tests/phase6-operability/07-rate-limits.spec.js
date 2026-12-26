'use strict';

process.env.RATE_LIMIT_MAX = '20';
process.env.RATE_LIMIT_UPLOAD_MAX = '2';
process.env.RATE_LIMIT_AUTH_MAX = '2';

const { readRepoFile } = require('./helpers/source');
const { loadRealRateLimiter } = require('./helpers/rate-limiter');
const { createServerHarness } = require('./helpers/bootstrap-server');
const { createRouteHarness } = require('./helpers/bootstrap-routes');
const { OWNER_A, OWNER_B, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

function uploadLimiterSource() {
  const source = readRepoFile('backend/middlewares/rateLimiter.js');
  const start = source.indexOf('const uploadLimiter');
  const end = source.indexOf('module.exports');
  return source.slice(start, end);
}

function generalLimiterSource() {
  const source = readRepoFile('backend/middlewares/rateLimiter.js');
  const start = source.indexOf('const generalLimiter');
  const end = source.indexOf('const authLimiter');
  return source.slice(start, end);
}

describe('P6-07 already-fixed rate-limit source locks', () => {
  test('Phase 6 Jest config uses the real rateLimiter module and does not map a passthrough mock', () => {
    const config = readRepoFile('tests/phase6-operability/jest.config.js');
    expect(config).not.toMatch(/rateLimiter/);
    expect(readRepoFile('backend/server.js')).toMatch(/require\('\.\/middlewares\/rateLimiter'\)/);
  });

  test('health remains skipped by the general limiter', () => {
    const general = generalLimiterSource();
    expect(general).toMatch(/\/api\/health/);
    expect(readRepoFile('backend/server.js')).toMatch(/app\.get\('\/api\/health'/);
  });

  test('auth login limiter remains strict and mounted on /api/auth', () => {
    const source = readRepoFile('backend/middlewares/rateLimiter.js');
    expect(source).toMatch(/RATE_LIMIT_AUTH_MAX \|\| '5'/);
    expect(readRepoFile('backend/server.js')).toMatch(/app\.use\('\/api\/auth',\s*authLimiter/);
  });
});

describe('P6-07 remaining rate-limit mount defects', () => {
  test('document and mobile GETs are not limited by the upload maximum', () => {
    const server = readRepoFile('backend/server.js');
    const upload = uploadLimiterSource();
    const documentsWrapped = /app\.use\('\/api\/documents',\s*uploadLimiter/.test(server);
    const mobileWrapped = /app\.use\('\/api\/mobile',\s*uploadLimiter/.test(server);
    if (documentsWrapped || mobileWrapped) {
      expect(upload).toMatch(/skip\s*:/);
      expect(upload).toMatch(/GET/);
    }
    expect(documentsWrapped && !/skip\s*:/.test(upload)).toBe(false);
    expect(mobileWrapped && !/skip\s*:/.test(upload)).toBe(false);
  });

  test('upload POSTs remain covered by an upload limiter', () => {
    const server = readRepoFile('backend/server.js');
    const documents = readRepoFile('backend/routes/documents.js');
    const mobile = readRepoFile('backend/routes/mobile.js');
    const uploadStillMounted =
      /uploadLimiter/.test(server) || /uploadLimiter/.test(documents) || /uploadLimiter/.test(mobile);
    expect(uploadStillMounted).toBe(true);
    expect(readRepoFile('backend/middlewares/rateLimiter.js')).toMatch(/RATE_LIMIT_UPLOAD_MAX/);
  });

  test('webhook is not 429 solely due to the general UI budget', () => {
    const server = readRepoFile('backend/server.js');
    const general = generalLimiterSource();
    const generalOnAllApi = /app\.use\('\/api',\s*generalLimiter\)/.test(server);
    expect(generalOnAllApi).toBe(true);
    expect(general).toMatch(/webhook/);
  });
});

describe('P6-07 real rateLimiter runtime', () => {
  test('real rateLimiter module loads and is not a passthrough mock', () => {
    const limiters = loadRealRateLimiter();
    expect(typeof limiters.generalLimiter).toBe('function');
    expect(typeof limiters.uploadLimiter).toBe('function');
    expect(typeof limiters.authLimiter).toBe('function');
    expect(limiters.generalLimiter).not.toBe(limiters.uploadLimiter);
  });
});

describe('P6-07 runtime with real server mounts', () => {
  let harness;
  let loadError = null;

  beforeAll(async () => {
    try {
      harness = await createServerHarness();
    } catch (error) {
      loadError = error;
    }
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  function requireHarness() {
    if (loadError) {
      throw new Error(
        'PHASE6_RATE_LIMIT runtime failed closed: real rateLimiter/server could not be loaded. ' + loadError.message
      );
    }
    return harness;
  }

  test('document GETs are not limited by the upload maximum', async () => {
    const runtime = requireHarness();
    runtime.reset();
    const statuses = [];
    for (let i = 0; i < 4; i += 1) {
      const response = await runtime.request('GET', `/api/documents/${PROJECT_A_ID}`, {
        headers: authHeader(OWNER_A.token),
      });
      statuses.push(response.status);
    }
    expect(statuses.every((status) => status !== 429)).toBe(true);
  });

  test('mobile GETs are not limited by the upload maximum', async () => {
    const runtime = requireHarness();
    runtime.reset();
    const statuses = [];
    for (let i = 0; i < 4; i += 1) {
      const response = await runtime.request('GET', '/api/mobile/projects', {
        headers: authHeader(OWNER_A.token),
      });
      statuses.push(response.status);
    }
    expect(statuses.every((status) => status !== 429)).toBe(true);
  });

  test('upload POSTs remain limited', async () => {
    const runtime = requireHarness();
    runtime.reset();
    const statuses = [];
    for (let i = 0; i < 3; i += 1) {
      const form = new FormData();
      form.append('documents', new Blob(['phase6 upload limiter'], { type: 'text/plain' }), 'phase6-limit.txt');
      const response = await runtime.request('POST', `/api/documents/${PROJECT_A_ID}/upload`, {
        headers: authHeader(OWNER_A.token),
        formData: form,
      });
      statuses.push(response.status);
    }
    expect(statuses[statuses.length - 1]).toBe(429);
  });

  test('webhook is not 429 solely because the general UI budget is exhausted', async () => {
    const runtime = requireHarness();
    runtime.reset();
    for (let i = 0; i < 21; i += 1) {
      await runtime.request('GET', '/api/projects');
    }
    const webhook = await runtime.request('POST', '/api/payments/webhook', {
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': 'synthetic-invalid-signature',
      },
      rawBody: JSON.stringify({ type: 'ping' }),
    });
    expect(webhook.status).not.toBe(429);
  });

  test('auth login limiter remains strict', async () => {
    const runtime = requireHarness();
    runtime.reset();
    const statuses = [];
    for (let i = 0; i < 3; i += 1) {
      const response = await runtime.request('POST', '/api/auth/login', {
        body: { email: 'owner-a@example.test', password: 'synthetic-password-not-logged' },
      });
      statuses.push(response.status);
    }
    expect(statuses[statuses.length - 1]).toBe(429);
  });
});

describe('P6-07 already-fixed authz locks without removing authentication', () => {
  let harness;

  beforeAll(async () => {
    harness = await createRouteHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('unauthenticated /api/projects still 401 on the real projects route', async () => {
    const response = await harness.request('GET', '/api/projects');
    expect(response.status).toBe(401);
  });

  test('owner B cannot read owner A project', async () => {
    const ownerA = await harness.request('GET', `/api/projects/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    const ownerB = await harness.request('GET', `/api/projects/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_B.token),
    });
    expect(ownerA.status).toBe(200);
    expect(ownerB.status).toBe(404);
    expect(JSON.stringify(ownerB.body || {})).not.toContain('Owner A Project');
  });
});
