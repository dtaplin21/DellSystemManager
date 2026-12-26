'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_A,
  OWNER_B,
  PROJECT_A_ID,
  PROJECT_B_ID,
  PANEL_A_LABEL,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

describe('P4-05 foreign owner QC save and optimize are denied', () => {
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

  test('P4-05 foreign owner cannot save QC data or write another owner layout', async () => {
    const layoutABefore = JSON.stringify(
      harness.store().layouts.find((row) => row.projectId === PROJECT_A_ID).panels
    );
    const layoutBBefore = JSON.stringify(
      harness.store().layouts.find((row) => row.projectId === PROJECT_B_ID).panels
    );

    const response = await harness.request('POST', `/api/qc-data/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_B.token),
      body: {
        type: 'destructive',
        panelId: PANEL_A_LABEL,
        date: '2026-01-02T00:00:00.000Z',
        result: 'fail',
      },
    });

    expect(response.status).toBe(404);
    expect(harness.store().qcData).toEqual([]);
    expect(JSON.stringify(harness.store().layouts.find((row) => row.projectId === PROJECT_A_ID).panels)).toBe(
      layoutABefore
    );
    expect(JSON.stringify(harness.store().layouts.find((row) => row.projectId === PROJECT_B_ID).panels)).toBe(
      layoutBBefore
    );
  });

  test('P4-05 foreign owner cannot optimize another owner panel layout', async () => {
    const layoutABefore = JSON.stringify(
      harness.store().layouts.find((row) => row.projectId === PROJECT_A_ID).panels
    );

    const response = await harness.request('POST', `/api/ai-automation/${PROJECT_A_ID}/optimize-panels`, {
      headers: authHeader(OWNER_B.token),
      body: { optimizationSettings: { mode: 'material' } },
    });

    expect(response.status).toBe(404);
    expect(JSON.stringify(harness.store().layouts.find((row) => row.projectId === PROJECT_A_ID).panels)).toBe(
      layoutABefore
    );

    const ownerAUpdates = harness.audit().mutations.filter(
      (entry) =>
        entry.op === 'drizzle.update' &&
        entry.detail &&
        entry.detail.table === 'panel_layouts' &&
        (entry.detail.filters || []).some((filter) => filter.value === PROJECT_A_ID)
    );
    expect(ownerAUpdates).toEqual([]);
    void OWNER_A;
  });
});
