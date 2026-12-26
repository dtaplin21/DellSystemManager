'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

describe('P4-09 successful project delete SQL includes panel_layouts', () => {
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

  test('P4-09 successful DELETE /api/projects/:id issues DELETE FROM panel_layouts for that project', async () => {
    const response = await harness.request('DELETE', `/api/projects/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });

    expect(response.status).toBe(200);

    const deleteSql = harness
      .audit()
      .sql.map((entry) => String(entry.sql).replace(/\s+/g, ' ').trim().toLowerCase());
    const panelLayoutDeletes = harness.audit().sql.filter((entry) => {
      const sql = String(entry.sql).replace(/\s+/g, ' ').trim().toLowerCase();
      return sql.includes('delete from panel_layouts') && (entry.params || []).includes(PROJECT_A_ID);
    });

    expect(panelLayoutDeletes.length).toBeGreaterThan(0);
    expect(deleteSql.some((sql) => sql.includes('delete from projects'))).toBe(true);
    expect(harness.store().projects.some((row) => row.id === PROJECT_A_ID)).toBe(false);
  });
});
