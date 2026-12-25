'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_B, COLLABORATOR_C, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { assertUnauthorized, assertNotFoundProject, bodyText } = require('./helpers/assertions');

describe('P2-06 Panel requirements tenant isolation', () => {
  let harness;

  beforeAll(async () => {
    harness = await createHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('unauthenticated panel-requirements routes are rejected', async () => {
    const response = await harness.request('GET', `/api/panel-requirements/${PROJECT_A_ID}`);
    assertUnauthorized(response);
  });

  test.each([OWNER_B, COLLABORATOR_C])('$email cannot GET/POST/PATCH/DELETE owner A panel requirements', async (actor) => {
    const headers = authHeader(actor.token);
    const before = JSON.stringify(harness.store().requirements);

    const get = await harness.request('GET', `/api/panel-requirements/${PROJECT_A_ID}`, { headers });
    const analysis = await harness.request('GET', `/api/panel-requirements/${PROJECT_A_ID}/analysis`, { headers });
    const post = await harness.request('POST', `/api/panel-requirements/${PROJECT_A_ID}`, {
      headers,
      body: { panelSpecifications: { panelCount: 99, note: 'idor-write' } },
    });
    const patch = await harness.request('PATCH', `/api/panel-requirements/${PROJECT_A_ID}`, {
      headers,
      body: { confidenceScore: 1 },
    });
    const del = await harness.request('DELETE', `/api/panel-requirements/${PROJECT_A_ID}`, { headers });

    [get, analysis, post, patch, del].forEach((response) => {
      assertNotFoundProject(response);
      expect(bodyText(response)).not.toContain('secret-requirements-a');
    });
    expect(JSON.stringify(harness.store().requirements)).toBe(before);
  });
});
