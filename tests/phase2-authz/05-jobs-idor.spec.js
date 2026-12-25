'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_A,
  OWNER_B,
  PROJECT_A_ID,
  JOB_A_ID,
  FORM_A_ID,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { assertUnauthorized, assertNoResourceLeak, bodyText } = require('./helpers/assertions');

describe('P2-05 Jobs IDOR and route capture', () => {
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

  test('unauthenticated job routes are rejected', async () => {
    const response = await harness.request('GET', `/api/jobs/${JOB_A_ID}`);
    assertUnauthorized(response);
  });

  test('owner B cannot GET job by jobId, recordId, or projectId belonging to A', async () => {
    const headers = authHeader(OWNER_B.token);
    const byJob = await harness.request('GET', `/api/jobs/${JOB_A_ID}`, { headers });
    const byRecord = await harness.request('GET', `/api/jobs/record/${FORM_A_ID}`, { headers });
    const byProject = await harness.request('GET', `/api/jobs/project/${PROJECT_A_ID}`, { headers });

    [byJob, byRecord, byProject].forEach((response) => {
      expect(response.status).toBe(404);
      assertNoResourceLeak(response);
      expect(bodyText(response)).not.toContain('secret-job-a');
    });
  });

  test('owner B cannot retry owner A job', async () => {
    const beforeJobs = harness.store().jobs.length;
    const response = await harness.request('POST', `/api/jobs/${JOB_A_ID}/retry`, {
      headers: authHeader(OWNER_B.token),
    });
    expect(response.status).toBe(404);
    expect(harness.store().jobs.length).toBe(beforeJobs);
    expect(harness.audit().businessOps.filter((entry) => entry.op === 'jobQueue.addAutomationJob')).toEqual([]);
  });

  test('GET /api/jobs/project/:projectId must not be captured as jobId', async () => {
    const response = await harness.request('GET', `/api/jobs/project/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual(expect.objectContaining({ success: true }));
    expect(Array.isArray(response.body.jobs)).toBe(true);
    expect(response.body.jobs.some((job) => job.job_id === JOB_A_ID)).toBe(true);
    expect(response.body.error).not.toBe('Job not found');
  });
});
