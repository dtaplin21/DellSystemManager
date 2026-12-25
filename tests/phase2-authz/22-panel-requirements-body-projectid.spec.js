'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_B,
  PROJECT_A_ID,
  PROJECT_B_ID,
  REQUIREMENTS_A_ID,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

function requirementsA(store) {
  return store.requirements.find((row) => row.id === REQUIREMENTS_A_ID);
}

describe('P2-22 Panel requirements body projectId must not reassign victim records', () => {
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

  test('POST to owner B project with body projectId of A must not reassign or mutate A requirements', async () => {
    const beforeA = JSON.stringify(requirementsA(harness.store()));
    const response = await harness.request('POST', `/api/panel-requirements/${PROJECT_B_ID}`, {
      headers: authHeader(OWNER_B.token),
      body: {
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        panelSpecifications: { panelCount: 99, note: 'idor-reassign-post' },
      },
    });

    expect(response.status).toBeLessThan(500);
    const afterA = requirementsA(harness.store());
    expect(JSON.stringify(afterA)).toBe(beforeA);
    expect(afterA.projectId).toBe(PROJECT_A_ID);
    expect(afterA.project_id).toBe(PROJECT_A_ID);
    expect(JSON.stringify(afterA)).not.toContain('idor-reassign-post');
    const reassigned = harness.store().requirements.filter(
      (row) =>
        (row.projectId === PROJECT_A_ID || row.project_id === PROJECT_A_ID) &&
        row.id !== REQUIREMENTS_A_ID
    );
    expect(reassigned).toEqual([]);
  });

  test('PATCH to owner B project with body projectId of A must not reassign or mutate A requirements', async () => {
    const beforeA = JSON.stringify(requirementsA(harness.store()));
    const response = await harness.request('PATCH', `/api/panel-requirements/${PROJECT_B_ID}`, {
      headers: authHeader(OWNER_B.token),
      body: {
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        confidenceScore: 1,
        installationNotes: { requirements: 'idor-reassign-patch' },
      },
    });

    expect(response.status).toBeLessThan(500);
    const afterA = requirementsA(harness.store());
    expect(JSON.stringify(afterA)).toBe(beforeA);
    expect(afterA.projectId).toBe(PROJECT_A_ID);
    expect(JSON.stringify(harness.store().requirements)).not.toContain('idor-reassign-patch');
  });
});
