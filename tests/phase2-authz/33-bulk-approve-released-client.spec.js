'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { getRuntime } = require('./helpers/mock-boundary');
const { OWNER_A, FORM_A_ID } = require('./helpers/synthetic-store');

async function waitFor(predicate, timeoutMs = 2000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return predicate();
}

function queuedJobs(harness) {
  return (harness.audit().businessOps || [])
    .filter((entry) => entry.op === 'jobQueue.addAutomationJob')
    .map((entry) => entry.detail || {});
}

function createReleaseAwarePool() {
  const runtime = getRuntime();
  const events = [];
  const pool = {
    async connect() {
      let released = false;
      const client = {
        async query(sql, params) {
          if (released) {
            events.push({ type: 'query-after-release', sql: String(sql) });
            const error = new Error('Cannot use a released pool client');
            error.code = 'CLIENT_RELEASED';
            throw error;
          }
          events.push({ type: 'query', sql: String(sql) });
          return runtime.dbExports.pool.query(sql, params);
        },
        release() {
          released = true;
          events.push({ type: 'release' });
        },
      };
      events.push({ type: 'connect' });
      return client;
    },
    query: (sql, params) => runtime.dbExports.pool.query(sql, params),
    async end() {},
    on() {
      return pool;
    },
  };
  return { pool, events };
}

describe('P2-33 Bulk approve automation must use a live pool client after release', () => {
  let harness;
  let formReviewService;
  let originalPool;

  beforeAll(async () => {
    harness = await createHarness();
    formReviewService = require('../../backend/services/formReviewService');
    originalPool = formReviewService.pool;
  });

  afterAll(async () => {
    if (formReviewService && originalPool) {
      formReviewService.pool = originalPool;
    }
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
    harness.store().userSettings = [];
    if (formReviewService && originalPool) {
      formReviewService.pool = originalPool;
    }
  });

  test('owned bulk approve with automation enabled fetches records and enqueues jobs on a live client', async () => {
    const { pool, events } = createReleaseAwarePool();
    formReviewService.pool = pool;

    const result = await formReviewService.bulkApprove(
      [FORM_A_ID],
      OWNER_A.id,
      'phase2-bulk-approve-live-client',
      `Bearer ${OWNER_A.token}`
    );

    expect(result.approved).toBe(1);
    expect(harness.store().forms.find((row) => row.id === FORM_A_ID).status).toBe('approved');

    const jobs = await waitFor(() => {
      const queued = queuedJobs(harness).filter(
        (job) => job.type === 'form_automation' || job.asbuilt_record_id === FORM_A_ID
      );
      return queued.length ? queued : null;
    });

    const releasedQueries = events.filter((event) => event.type === 'query-after-release');
    expect(releasedQueries).toEqual([]);
    expect(jobs && jobs.length).toBeGreaterThan(0);
    expect(jobs[0].asbuilt_record_id).toBe(FORM_A_ID);
  });
});
