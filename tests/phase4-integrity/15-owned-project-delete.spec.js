'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, OWNER_B, PROJECT_A_ID, PROJECT_B_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

function normalizeSql(sql) {
  return String(sql).replace(/\s+/g, ' ').trim().toLowerCase();
}

function projectDeletes(harness) {
  return harness.audit().sql.filter((entry) => normalizeSql(entry.sql).startsWith('delete from projects'));
}

describe('P4-15 successful project delete stays owner-scoped', () => {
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

  test('P4-15 mock owned DELETE removes only the matching owner row', async () => {
    const owned = await harness.boundary.dbExports.pool.query(
      'DELETE FROM projects WHERE id = $1 AND user_id = $2',
      [PROJECT_A_ID, OWNER_A.id]
    );
    expect(owned.rowCount).toBe(1);
    expect(harness.store().projects.some((row) => row.id === PROJECT_A_ID)).toBe(false);
    expect(harness.store().projects.some((row) => row.id === PROJECT_B_ID)).toBe(true);

    harness.reset();
    const foreign = await harness.boundary.dbExports.pool.query(
      'DELETE FROM projects WHERE id = $1 AND user_id = $2',
      [PROJECT_A_ID, OWNER_B.id]
    );
    expect(foreign.rowCount).toBe(0);
    expect(harness.store().projects.some((row) => row.id === PROJECT_A_ID)).toBe(true);
    expect(harness.store().projects.some((row) => row.id === PROJECT_B_ID)).toBe(true);
  });

  test('P4-15 mock SELECT ownership checks still distinguish owner and foreign user', async () => {
    const owned = await harness.boundary.dbExports.pool.query(
      'SELECT id FROM projects WHERE id = $1 AND user_id = $2',
      [PROJECT_A_ID, OWNER_A.id]
    );
    const foreign = await harness.boundary.dbExports.pool.query(
      'SELECT id FROM projects WHERE id = $1 AND user_id = $2',
      [PROJECT_A_ID, OWNER_B.id]
    );
    expect(owned.rows).toHaveLength(1);
    expect(owned.rows[0].id).toBe(PROJECT_A_ID);
    expect(foreign.rows).toHaveLength(0);
    expect(harness.store().projects.some((row) => row.id === PROJECT_A_ID)).toBe(true);
  });

  test('P4-15 successful DELETE /api/projects/:id issues only an owned projects delete', async () => {
    const response = await harness.request('DELETE', `/api/projects/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });

    expect(response.status).toBe(200);

    const deletes = projectDeletes(harness);
    expect(deletes.length).toBeGreaterThan(0);
    expect(
      deletes.some((entry) => {
        const sql = normalizeSql(entry.sql);
        return sql.includes('user_id') && (entry.params || []).includes(PROJECT_A_ID) && (entry.params || []).includes(OWNER_A.id);
      })
    ).toBe(true);
    expect(deletes.every((entry) => normalizeSql(entry.sql).includes('user_id'))).toBe(true);
    expect(
      deletes.some((entry) => {
        const sql = normalizeSql(entry.sql);
        return sql.startsWith('delete from projects') && !sql.includes('user_id');
      })
    ).toBe(false);

    expect(harness.store().projects.some((row) => row.id === PROJECT_A_ID)).toBe(false);
    expect(harness.store().projects.some((row) => row.id === PROJECT_B_ID)).toBe(true);
    expect(harness.store().projects).toHaveLength(1);
  });
});
