'use strict';

process.env.NODE_ENV = 'production';

const { createHarness } = require('./helpers/bootstrap-backend');
const { PROJECT_A_ID } = require('./helpers/synthetic-store');
const { assertUnauthorized } = require('./helpers/assertions');

describe('Phase 1 coverage 8: development bypass cannot impersonate in NODE_ENV=production', () => {
  let harness;

  beforeAll(async () => {
    harness = await createHarness({ nodeEnv: 'production' });
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('x-dev-bypass does not authenticate project detail in production', async () => {
    const response = await harness.request('GET', `/api/projects/${PROJECT_A_ID}`, {
      headers: { 'x-dev-bypass': 'true' },
    });
    assertUnauthorized(response);
  });

  test('x-dev-bypass does not authenticate SSR layout in production', async () => {
    const response = await harness.request('GET', `/api/panel-layout/ssr-layout/${PROJECT_A_ID}`, {
      headers: { 'x-dev-bypass': 'true' },
    });
    assertUnauthorized(response);
  });

  test('x-dev-bypass does not authenticate patches in production', async () => {
    const response = await harness.request('GET', `/api/panels/${PROJECT_A_ID}/patches`, {
      headers: { 'x-dev-bypass': 'true' },
    });
    assertUnauthorized(response);
  });
});
