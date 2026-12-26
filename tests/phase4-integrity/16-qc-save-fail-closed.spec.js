'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID, PROJECT_B_ID, PANEL_A_LABEL } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

function layoutPanels(harness, projectId) {
  const layout = harness.store().layouts.find((row) => row.projectId === projectId || row.project_id === projectId);
  return layout ? layout.panels : undefined;
}

function snapshotPanels(harness, projectId) {
  return JSON.parse(JSON.stringify(layoutPanels(harness, projectId)));
}

function qcRowsForProject(harness, projectId) {
  return harness.store().qcData.filter((row) => row.projectId === projectId || row.project_id === projectId);
}

async function postOwnerQc(harness) {
  return harness.request('POST', `/api/qc-data/${PROJECT_A_ID}`, {
    headers: authHeader(OWNER_A.token),
    body: {
      type: 'destructive',
      panelId: PANEL_A_LABEL,
      date: '2026-01-02T00:00:00.000Z',
      result: 'pass',
      technician: 'Synthetic Tech',
    },
  });
}

function auditOps(harness, op) {
  return harness.audit().businessOps.filter((entry) => entry.op === op);
}

function mutationOps(harness, op, table) {
  return harness.audit().mutations.filter(
    (entry) => entry.op === op && (!table || (entry.detail && entry.detail.table === table))
  );
}

function expectTransactionRollbackWithoutCompensatingDelete(harness) {
  expect(typeof harness.boundary.dbExports.db.transaction).toBe('function');
  expect(auditOps(harness, 'drizzle.transaction.begin').length).toBeGreaterThan(0);
  expect(auditOps(harness, 'drizzle.transaction.rollback').length).toBeGreaterThan(0);
  expect(auditOps(harness, 'drizzle.transaction.commit')).toEqual([]);
  expect(mutationOps(harness, 'drizzle.insert', 'qc_data').length).toBeGreaterThan(0);
  expect(mutationOps(harness, 'drizzle.delete', 'qc_data')).toEqual([]);
}

describe('P4-16 owner QC save is fail-closed when panel_layouts read or write fails', () => {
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

  test('P4-16 panel_layouts update failure does not return 201', async () => {
    harness.failLayoutUpdate();

    const response = await postOwnerQc(harness);

    expect(harness.failLayoutUpdateInvoked()).toBeGreaterThan(0);
    expect(response.status).not.toBe(201);
    expect(response.status).toBeGreaterThanOrEqual(400);
  });

  test('P4-16 panel_layouts update failure leaves PROJECT_A panels unchanged', async () => {
    const panelsBefore = snapshotPanels(harness, PROJECT_A_ID);
    const panelsBBefore = snapshotPanels(harness, PROJECT_B_ID);
    expect(Array.isArray(panelsBefore)).toBe(true);
    expect(panelsBefore.some((panel) => panel.qcStatus === 'pass')).toBe(false);

    harness.failLayoutUpdate();
    await postOwnerQc(harness);

    expect(harness.failLayoutUpdateInvoked()).toBeGreaterThan(0);
    const panelsAfter = layoutPanels(harness, PROJECT_A_ID);
    expect(JSON.stringify(panelsAfter)).toBe(JSON.stringify(panelsBefore));
    expect(panelsAfter.some((panel) => panel.qcStatus === 'pass')).toBe(false);
    expect(JSON.stringify(layoutPanels(harness, PROJECT_B_ID))).toBe(JSON.stringify(panelsBBefore));
  });

  test('P4-16 panel_layouts update failure does not leave a committed qc_data row', async () => {
    const qcBefore = qcRowsForProject(harness, PROJECT_A_ID).length;
    expect(qcBefore).toBe(0);

    harness.failLayoutUpdate();
    await postOwnerQc(harness);

    expect(harness.failLayoutUpdateInvoked()).toBeGreaterThan(0);
    expect(qcRowsForProject(harness, PROJECT_A_ID)).toHaveLength(qcBefore);
    expect(harness.store().qcData).toEqual([]);
  });

  test('P4-16 panel_layouts read failure does not return 201', async () => {
    harness.failLayoutRead();

    const response = await postOwnerQc(harness);

    expect(harness.failLayoutReadInvoked()).toBeGreaterThan(0);
    expect(response.status).not.toBe(201);
    expect(response.status).toBeGreaterThanOrEqual(400);
  });

  test('P4-16 panel_layouts read failure leaves PROJECT_A panels unchanged', async () => {
    const panelsBefore = snapshotPanels(harness, PROJECT_A_ID);
    const panelsBBefore = snapshotPanels(harness, PROJECT_B_ID);
    expect(Array.isArray(panelsBefore)).toBe(true);

    harness.failLayoutRead();
    await postOwnerQc(harness);

    expect(harness.failLayoutReadInvoked()).toBeGreaterThan(0);
    const panelsAfter = layoutPanels(harness, PROJECT_A_ID);
    expect(JSON.stringify(panelsAfter)).toBe(JSON.stringify(panelsBefore));
    expect(panelsAfter.some((panel) => panel.qcStatus === 'pass')).toBe(false);
    expect(JSON.stringify(layoutPanels(harness, PROJECT_B_ID))).toBe(JSON.stringify(panelsBBefore));
  });

  test('P4-16 panel_layouts read failure does not leave a committed qc_data row', async () => {
    const qcBefore = qcRowsForProject(harness, PROJECT_A_ID).length;
    expect(qcBefore).toBe(0);

    harness.failLayoutRead();
    await postOwnerQc(harness);

    expect(harness.failLayoutReadInvoked()).toBeGreaterThan(0);
    expect(qcRowsForProject(harness, PROJECT_A_ID)).toHaveLength(qcBefore);
    expect(harness.store().qcData).toEqual([]);
  });

  test('P4-16 panel_layouts update failure rolls back db.transaction without compensating qc_data delete', async () => {
    const panelsBefore = snapshotPanels(harness, PROJECT_A_ID);
    harness.failLayoutUpdate();

    const response = await postOwnerQc(harness);

    expect(harness.failLayoutUpdateInvoked()).toBeGreaterThan(0);
    expect(response.status).not.toBe(201);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(layoutPanels(harness, PROJECT_A_ID))).toBe(JSON.stringify(panelsBefore));
    expect(harness.store().qcData).toEqual([]);
    expectTransactionRollbackWithoutCompensatingDelete(harness);
  });

  test('P4-16 panel_layouts read failure rolls back db.transaction without compensating qc_data delete', async () => {
    const panelsBefore = snapshotPanels(harness, PROJECT_A_ID);
    harness.failLayoutRead();

    const response = await postOwnerQc(harness);

    expect(harness.failLayoutReadInvoked()).toBeGreaterThan(0);
    expect(response.status).not.toBe(201);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(layoutPanels(harness, PROJECT_A_ID))).toBe(JSON.stringify(panelsBefore));
    expect(harness.store().qcData).toEqual([]);
    expectTransactionRollbackWithoutCompensatingDelete(harness);
  });

  test('P4-16 successful owner QC save commits db.transaction and does not delete qc_data', async () => {
    const response = await postOwnerQc(harness);

    expect(typeof harness.boundary.dbExports.db.transaction).toBe('function');
    expect(response.status).toBe(201);
    expect(harness.store().qcData).toHaveLength(1);
    expect(auditOps(harness, 'drizzle.transaction.begin').length).toBeGreaterThan(0);
    expect(auditOps(harness, 'drizzle.transaction.commit').length).toBeGreaterThan(0);
    expect(auditOps(harness, 'drizzle.transaction.rollback')).toEqual([]);
    expect(mutationOps(harness, 'drizzle.delete', 'qc_data')).toEqual([]);
  });
});
