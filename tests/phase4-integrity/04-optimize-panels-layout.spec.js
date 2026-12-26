'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

describe('P4-04 owner optimize-panels reads and writes panel_layouts', () => {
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

  test('P4-04 POST /api/ai-automation/:projectId/optimize-panels persists optimized array panels', async () => {
    const before = harness.store().layouts.find((row) => row.projectId === PROJECT_A_ID);
    const beforeSnapshot = JSON.stringify(before.panels);
    expect(Array.isArray(before.panels)).toBe(true);

    const response = await harness.request('POST', `/api/ai-automation/${PROJECT_A_ID}/optimize-panels`, {
      headers: authHeader(OWNER_A.token),
      body: { optimizationSettings: { mode: 'material' } },
    });

    expect(response.status).toBe(200);
    expect(response.body && response.body.message).toMatch(/optimized/i);

    const layout = harness.store().layouts.find((row) => row.projectId === PROJECT_A_ID);
    expect(Array.isArray(layout.panels)).toBe(true);
    expect(JSON.stringify(layout.panels)).not.toBe(beforeSnapshot);

    const selects = harness.audit().queries.filter(
      (entry) => entry.kind === 'drizzle.select' && entry.detail && entry.detail.table === 'panel_layouts'
    );
    const updates = harness.audit().mutations.filter(
      (entry) => entry.op === 'drizzle.update' && entry.detail && entry.detail.table === 'panel_layouts'
    );
    expect(selects.length).toBeGreaterThan(0);
    expect(updates.length).toBeGreaterThan(0);
    expect(updates.some((entry) => Array.isArray(entry.detail.values && entry.detail.values.panels))).toBe(true);
  });
});
