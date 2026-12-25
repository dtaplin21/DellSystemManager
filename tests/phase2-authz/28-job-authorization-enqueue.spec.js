'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID, FORM_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

async function waitFor(predicate, timeoutMs = 1500) {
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

function authorizationOf(job) {
  return job.authorization || job.Authorization || job.authorizationHeader || job.authToken || null;
}

function assertCallerAuthorizationPersisted(jobs, token) {
  expect(jobs.length).toBeGreaterThan(0);
  jobs.forEach((job) => {
    const authorization = authorizationOf(job);
    expect(authorization).toEqual(expect.any(String));
    expect(String(authorization)).toContain(token);
  });
}

describe('P2-28 Production enqueue paths persist caller Authorization', () => {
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

  test('form approval persists the caller Authorization header onto the automation job', async () => {
    const response = await harness.request('POST', `/api/forms/${FORM_A_ID}/approve`, {
      headers: authHeader(OWNER_A.token),
      body: { notes: 'phase2-approve-authz' },
    });
    expect(response.status).toBe(200);
    const jobs = await waitFor(() => {
      const queued = queuedJobs(harness).filter((job) => job.type === 'form_automation' || job.asbuilt_record_id === FORM_A_ID);
      return queued.length ? queued : null;
    });
    assertCallerAuthorizationPersisted(jobs || [], OWNER_A.token);
  });

  test('bulk approval persists the caller Authorization header onto the automation job', async () => {
    const response = await harness.request('POST', '/api/forms/bulk-approve', {
      headers: authHeader(OWNER_A.token),
      body: { recordIds: [FORM_A_ID], notes: 'phase2-bulk-approve-authz' },
    });
    expect(response.status).toBe(200);
    const jobs = await waitFor(() => {
      const queued = queuedJobs(harness).filter((job) => job.type === 'form_automation' || job.asbuilt_record_id === FORM_A_ID);
      return queued.length ? queued : null;
    });
    assertCallerAuthorizationPersisted(jobs || [], OWNER_A.token);
  });

  test('mobile auto-approve persists the caller Authorization header onto the automation job', async () => {
    harness.store().userSettings = [
      {
        userId: OWNER_A.id,
        user_id: OWNER_A.id,
        autoCreateFromForms: true,
        auto_create_from_forms: true,
        automationTriggerTiming: 'upload',
        automation_trigger_timing: 'upload',
      },
    ];

    const form = new FormData();
    form.append('image', new Blob([PNG_1X1], { type: 'image/png' }), 'synthetic.png');
    form.append('formType', 'panel_placement');
    form.append('formData', JSON.stringify({ panelNumber: 'A-1', note: 'mobile-auto-approve' }));

    const response = await harness.request('POST', `/api/mobile/upload-defect/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
      formData: form,
    });
    expect(response.status).toBeLessThan(500);

    const jobs = await waitFor(() => {
      const queued = queuedJobs(harness).filter((job) => job.type === 'form_automation');
      return queued.length ? queued : null;
    });
    assertCallerAuthorizationPersisted(jobs || [], OWNER_A.token);
  });
});
