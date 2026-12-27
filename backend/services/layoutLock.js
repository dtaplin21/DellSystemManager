const { db } = require('../db');
const { panelLayouts } = require('../db/schema');
const { eq } = require('drizzle-orm');

function applyRowLock(query) {
  if (query && typeof query.for === 'function') {
    return query.for('update');
  }
  return query;
}

async function withTransaction(work) {
  if (typeof db.transaction === 'function') {
    return db.transaction(work);
  }
  return work(db);
}

async function lockLayoutRow(executor, projectId) {
  const query = applyRowLock(
    executor
      .select()
      .from(panelLayouts)
      .where(eq(panelLayouts.projectId, projectId))
  );
  const rows = await query;
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function withLockedLayout(projectId, work) {
  return withTransaction(async (tx) => {
    const layout = await lockLayoutRow(tx, projectId);
    return work(tx, layout);
  });
}

module.exports = {
  applyRowLock,
  withTransaction,
  lockLayoutRow,
  withLockedLayout,
};
