'use strict';

process.env.NODE_ENV = 'test';

const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const { OWNER_B, COLLABORATOR_C, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { MUTATE_ROUTES, resolveBody } = require('./helpers/routes');
const { assertNotFoundProject, assertNoMutations } = require('./helpers/assertions');

describe('Phase 1 coverage 4: unauthorized modification rejection', () => {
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

  test.each(MUTATE_ROUTES)(
    'authenticated non-owner cannot $name and receives 404 Project not found',
    async (route) => {
      const before = harness.snapshot();
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        headers: authHeader(OWNER_B.token),
        body: resolveBody(route, PROJECT_A_ID),
      });
      assertNotFoundProject(response);
      assertNoMutations(harness.audit(), before, harness.snapshot());
    }
  );

  test.each(MUTATE_ROUTES)(
    'authenticated collaborator cannot $name',
    async (route) => {
      const before = harness.snapshot();
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        headers: authHeader(COLLABORATOR_C.token),
        body: resolveBody(route, PROJECT_A_ID),
      });
      assertNotFoundProject(response);
      assertNoMutations(harness.audit(), before, harness.snapshot());
    }
  );
});
