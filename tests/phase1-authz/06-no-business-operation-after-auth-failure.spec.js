'use strict';

process.env.NODE_ENV = 'test';

const fs = require('fs');
const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const { PROJECT_A_ID } = require('./helpers/synthetic-store');
const { READ_ROUTES, MUTATE_ROUTES, resolveBody } = require('./helpers/routes');
const { assertUnauthorized, assertNoBusinessOps } = require('./helpers/assertions');

describe('Phase 1 coverage 6: no business operation after auth failure', () => {
  let harness;

  beforeAll(async () => {
    harness = await createHarness({ nodeEnv: 'test' });
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test.each(READ_ROUTES)(
    'unauthenticated $name does not run project/layout/patch/as-built handlers',
    async (route) => {
      const response = await harness.request(route.method, route.path(PROJECT_A_ID));
      assertUnauthorized(response);
      assertNoBusinessOps(harness.audit());
    }
  );

  test.each(MUTATE_ROUTES)(
    'unauthenticated $name does not run mutation handlers',
    async (route) => {
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        body: resolveBody(route, PROJECT_A_ID),
      });
      assertUnauthorized(response);
      assertNoBusinessOps(harness.audit());
    }
  );

  test.each(READ_ROUTES)(
    'invalid session $name does not run business operations',
    async (route) => {
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        headers: authHeader('invalid-session-token'),
      });
      assertUnauthorized(response);
      const businessOps = harness.audit().businessOps.filter((entry) => entry.op !== 'users.byId');
      expect(businessOps).toEqual([]);
      expect(harness.audit().serviceCalls).toEqual([]);
    }
  );

  test('GET /api/projects/:id must not continue into the handler after auth failure', async () => {
    const response = await harness.request('GET', `/api/projects/${PROJECT_A_ID}`);
    assertUnauthorized(response);
    const projectQueries = harness.audit().businessOps.filter((entry) =>
      String(entry.op).startsWith('projects.')
    );
    expect(projectQueries).toEqual([]);
  });

  test('Phase 1 routes register auth as fail-closed Express middleware', () => {
    const projects = fs.readFileSync(path.resolve(__dirname, '../../backend/routes/projects.js'), 'utf8');
    const panels = fs.readFileSync(path.resolve(__dirname, '../../backend/routes/panels.js'), 'utf8');
    const panelLayout = fs.readFileSync(path.resolve(__dirname, '../../backend/routes/panelLayout.js'), 'utf8');
    const asbuilt = fs.readFileSync(path.resolve(__dirname, '../../backend/routes/asbuilt.js'), 'utf8');

    expect(projects).not.toMatch(/await auth\(req,\s*res,\s*\(\)\s*=>\s*\{\}\)/);
    expect(panels).not.toMatch(/await auth\(req,\s*res,\s*\(\)\s*=>\s*\{\}\)/);
    expect(projects).toMatch(/router\.get\('\/:id',\s*auth/);
    expect(projects).toMatch(/router\.get\('\/ssr\/:id',\s*auth/);
    expect(panelLayout).toMatch(/router\.get\('\/ssr-layout\/:projectId',\s*auth/);
    expect(panels).toMatch(/router\.get\('\/layout\/:projectId',\s*auth/);
    expect(panels).toMatch(/router\.patch\('\/layout\/:projectId',\s*auth/);
    expect(panels).toMatch(/router\.get\('\/debug\/:projectId',\s*auth/);
    expect(asbuilt).toMatch(/router\.get\('\/:projectId',\s*auth/);
  });
});
