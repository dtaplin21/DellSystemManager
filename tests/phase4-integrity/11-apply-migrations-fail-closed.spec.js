'use strict';

const { createMigrationState, loadApplyMigrations } = require('./helpers/migration-harness');

async function runApplyMigrations(state) {
  const applyMigrations = await loadApplyMigrations(state);
  let rejected = false;
  let rejection = null;
  try {
    await applyMigrations();
  } catch (error) {
    rejected = true;
    rejection = error;
  }
  return { rejected, rejection };
}

describe('P4-11 applyMigrations fail-closed', () => {
  test('P4-11 first pending migration failure skips later files and rejects', async () => {
    const state = createMigrationState({ failFirstMigration: true });
    const outcome = await runApplyMigrations(state);

    const executed = state.executedMigrationSql.join('\n');
    expect(executed).toMatch(/PHASE4_MIGRATION_FIRST/);
    expect(executed).not.toMatch(/PHASE4_MIGRATION_SECOND/);
    expect(outcome.rejected).toBe(true);
  });

  test('P4-11 schema_migrations query failure rejects and does not execute pending files', async () => {
    const state = createMigrationState({
      failFirstMigration: false,
      failAppliedMigrationsQuery: true,
    });
    const outcome = await runApplyMigrations(state);

    expect(state.executedMigrationSql).toEqual([]);
    expect(outcome.rejected).toBe(true);
  });
});
