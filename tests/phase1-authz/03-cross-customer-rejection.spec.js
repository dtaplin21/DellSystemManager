'use strict';

process.env.NODE_ENV = 'test';

const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const { OWNER_B, COLLABORATOR_C, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { READ_ROUTES } = require('./helpers/routes');
const { assertNotFoundProject } = require('./helpers/assertions');

describe('Phase 1 coverage 3: cross-customer rejection', () => {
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
    'authenticated non-owner is denied $name with 404 Project not found and no resource body',
    async (route) => {
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        headers: authHeader(OWNER_B.token),
      });
      assertNotFoundProject(response);
    }
  );

  test.each(READ_ROUTES)(
    'authenticated collaborator is treated as non-owner and denied $name',
    async (route) => {
      const response = await harness.request(route.method, route.path(PROJECT_A_ID), {
        headers: authHeader(COLLABORATOR_C.token),
      });
      assertNotFoundProject(response);
    }
  );
});
