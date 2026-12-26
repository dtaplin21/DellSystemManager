'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID, PANEL_A_LABEL } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

describe('P4-03 owner QC save updates panel_layouts JSONB panels', () => {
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

  test('P4-03 owner POST /api/qc-data/:projectId sets qcStatus on array panels in panel_layouts', async () => {
    const before = harness.store().layouts.find((row) => row.projectId === PROJECT_A_ID);
    expect(Array.isArray(before.panels)).toBe(true);

    const response = await harness.request('POST', `/api/qc-data/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
      body: {
        type: 'destructive',
        panelId: PANEL_A_LABEL,
        date: '2026-01-02T00:00:00.000Z',
        result: 'pass',
        technician: 'Synthetic Tech',
      },
    });

    expect(response.status).toBe(201);
    expect(harness.store().qcData.length).toBe(1);

    const layout = harness.store().layouts.find((row) => row.projectId === PROJECT_A_ID);
    expect(Array.isArray(layout.panels)).toBe(true);
    const updatedPanel = layout.panels.find(
      (panel) => panel.label === PANEL_A_LABEL || panel.id === PANEL_A_LABEL || panel.panelNumber === PANEL_A_LABEL
    );
    expect(updatedPanel).toBeDefined();
    expect(updatedPanel.qcStatus).toBe('pass');

    const layoutUpdates = harness.audit().mutations.filter(
      (entry) => entry.op === 'drizzle.update' && entry.detail && entry.detail.table === 'panel_layouts'
    );
    expect(layoutUpdates.length).toBeGreaterThan(0);
    expect(layoutUpdates.some((entry) => Array.isArray(entry.detail.values && entry.detail.values.panels))).toBe(true);
  });
});
