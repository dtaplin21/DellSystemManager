'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_A,
  PROJECT_A_ID,
  FORM_A_ID,
  DOCUMENT_A_ID,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { flaskAxiosCalls, assertOutboundAuthorization } = require('./helpers/axios-headers');
const { runRealComplianceHarness } = require('./helpers/real-compliance-runner');
const { loadAxiosCopies } = require('./helpers/isolation-guard');

function wrapAxiosCopies(handler) {
  const copies = loadAxiosCopies();
  const originals = copies.map((axios) => axios.post.bind(axios));
  copies.forEach((axios) => {
    axios.post = handler;
  });
  return () => {
    copies.forEach((axios, index) => {
      axios.post = originals[index];
    });
  };
}

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function imageForm(fieldName) {
  const form = new FormData();
  form.append(fieldName, new Blob([PNG_1X1], { type: 'image/png' }), 'synthetic.png');
  return form;
}

describe('P2-18 Backend-to-Flask callers must send Authorization', () => {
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

  test('forms AI review outbound Flask call includes Authorization', async () => {
    await harness.request('POST', `/api/forms/${FORM_A_ID}/ai-review`, {
      headers: authHeader(OWNER_A.token),
      body: {},
    });
    const calls = flaskAxiosCalls(harness.audit()).filter((call) =>
      String(call.url).includes('/api/automate-from-form')
    );
    assertOutboundAuthorization(calls, OWNER_A.token);
  });

  test('panels image analysis outbound Flask call includes Authorization', async () => {
    await harness.request('POST', `/api/panels/image-analysis/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
      formData: imageForm('image'),
    });
    const calls = flaskAxiosCalls(harness.audit()).filter((call) =>
      String(call.url).includes('/api/ai/analyze-image')
    );
    assertOutboundAuthorization(calls, OWNER_A.token);
  });

  test('mobile as-built extraction outbound Flask call includes Authorization', async () => {
    const form = imageForm('image');
    form.append('formType', 'panel_placement');
    await harness.request('POST', `/api/mobile/extract-form-data/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
      formData: form,
    });
    const calls = flaskAxiosCalls(harness.audit()).filter((call) =>
      String(call.url).includes('/api/ai/extract-asbuilt-fields')
    );
    assertOutboundAuthorization(calls, OWNER_A.token);
  });

  test('mobile defect detection outbound Flask call includes Authorization', async () => {
    await harness.request('POST', `/api/mobile/upload-defect/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
      formData: imageForm('image'),
    });
    const calls = flaskAxiosCalls(harness.audit()).filter((call) =>
      String(call.url).includes('/api/ai/detect-defects')
    );
    assertOutboundAuthorization(calls, OWNER_A.token);
  });

  test('compliance geometry extraction outbound Flask call includes Authorization', () => {
    const payload = runRealComplianceHarness();
    const calls = (payload.axiosCalls || []).filter((call) =>
      String(call.url).includes('/api/ai/extract-plan-geometry')
    );
    expect(payload.geometryExtract && payload.geometryExtract.status).not.toBe(401);
    assertOutboundAuthorization(calls, OWNER_A.token);
  });

  test('automation worker Flask calls include Authorization', async () => {
    const recorded = [];
    const restoreAxios = wrapAxiosCopies(async (url, payload, options) => {
      recorded.push({ url, payload, options, headers: options && options.headers });
      return { status: 200, data: { success: true, job_id: 'synthetic-job', item_id: 'item-1' } };
    });

    try {
      const AutomationWorker = require('../../backend/services/automationWorker');
      const worker = new AutomationWorker();
      // Worker jobs must carry a caller or service token. user_id mapping is
      // not a production-safe Authorization source for queued automation jobs.
      const job = {
        id: 'phase2-worker-authz',
        data: {
          type: 'form_automation',
          form_record: harness.store().forms.find((row) => row.id === FORM_A_ID),
          project_id: PROJECT_A_ID,
          user_id: OWNER_A.id,
          item_type: 'panel',
          positioning: { x: 1, y: 1 },
          asbuilt_record_id: FORM_A_ID,
          authorization: `Bearer ${OWNER_A.token}`,
        },
        progress: async () => {},
      };
      try {
        await worker.processFormAutomation(job);
      } catch (error) {
        // Header assertion is independent of downstream job bookkeeping.
      }
      const formCalls = recorded.filter((call) => String(call.url).includes('/api/automate-from-form'));
      assertOutboundAuthorization(formCalls, OWNER_A.token);

      recorded.length = 0;
      const defectJob = {
        id: 'phase2-worker-defect-authz',
        data: {
          project_id: PROJECT_A_ID,
          defect_data: { note: 'synthetic' },
          user_id: OWNER_A.id,
          upload_id: 'upload-1',
          asbuilt_record_id: FORM_A_ID,
          authorization: `Bearer ${OWNER_A.token}`,
        },
        progress: async () => 0,
      };
      try {
        await worker.processDefectAutomation(defectJob);
      } catch (error) {
        // Header assertion is independent of downstream job bookkeeping.
      }
      const defectCalls = recorded.filter((call) =>
        String(call.url).includes('/api/ai/automate-panel-population')
      );
      assertOutboundAuthorization(defectCalls, OWNER_A.token);
    } finally {
      restoreAxios();
    }
  });

  test('worker job with caller authorization uses that caller token', async () => {
    const recorded = [];
    const restoreAxios = wrapAxiosCopies(async (url, payload, options) => {
      recorded.push({ url, payload, options, headers: options && options.headers });
      return { status: 200, data: { success: true, job_id: 'synthetic-job', item_id: 'item-1' } };
    });

    try {
      const AutomationWorker = require('../../backend/services/automationWorker');
      const worker = new AutomationWorker();
      const job = {
        id: 'phase2-worker-caller-authz',
        data: {
          type: 'form_automation',
          form_record: harness.store().forms.find((row) => row.id === FORM_A_ID),
          project_id: PROJECT_A_ID,
          user_id: OWNER_A.id,
          item_type: 'panel',
          positioning: { x: 1, y: 1 },
          asbuilt_record_id: FORM_A_ID,
          authorization: 'Bearer caller-forwarded-owner-a-token',
        },
        progress: async () => {},
      };
      try {
        await worker.processFormAutomation(job);
      } catch (error) {
        // Header assertion is independent of downstream job bookkeeping.
      }
      const formCalls = recorded.filter((call) => String(call.url).includes('/api/automate-from-form'));
      assertOutboundAuthorization(formCalls, 'caller-forwarded-owner-a-token');
    } finally {
      restoreAxios();
    }
  });

  test('worker job without job.data.authorization fails unless a production-safe caller or service token is present', async () => {
    const recorded = [];
    const restoreAxios = wrapAxiosCopies(async (url, payload, options) => {
      recorded.push({ url, payload, options, headers: options && options.headers });
      return { status: 200, data: { success: true, job_id: 'synthetic-job', item_id: 'item-1' } };
    });

    const previousService = process.env.AI_SERVICE_AUTH_TOKEN;
    const previousFlask = process.env.FLASK_SERVICE_TOKEN;
    delete process.env.AI_SERVICE_AUTH_TOKEN;
    delete process.env.FLASK_SERVICE_TOKEN;

    try {
      const AutomationWorker = require('../../backend/services/automationWorker');
      const worker = new AutomationWorker();
      const job = {
        id: 'phase2-worker-missing-authz',
        data: {
          type: 'form_automation',
          form_record: harness.store().forms.find((row) => row.id === FORM_A_ID),
          project_id: PROJECT_A_ID,
          user_id: OWNER_A.id,
          item_type: 'panel',
          positioning: { x: 1, y: 1 },
          asbuilt_record_id: FORM_A_ID,
        },
        progress: async () => {},
      };
      let error = null;
      try {
        await worker.processFormAutomation(job);
      } catch (caught) {
        error = caught;
      }
      const formCalls = recorded.filter((call) => String(call.url).includes('/api/automate-from-form'));
      formCalls.forEach((call) => {
        const headers = (call.options && call.options.headers) || call.headers || {};
        const authorization = String(headers.Authorization || headers.authorization || '');
        expect(authorization).not.toContain(OWNER_A.token);
        expect(authorization).not.toContain('isolated-flask-outbound');
      });
      expect(error).toBeTruthy();
      expect(
        formCalls.filter((call) => {
          const headers = (call.options && call.options.headers) || call.headers || {};
          return Boolean(headers.Authorization || headers.authorization);
        })
      ).toEqual([]);
    } finally {
      restoreAxios();
      if (previousService === undefined) {
        delete process.env.AI_SERVICE_AUTH_TOKEN;
      } else {
        process.env.AI_SERVICE_AUTH_TOKEN = previousService;
      }
      if (previousFlask === undefined) {
        delete process.env.FLASK_SERVICE_TOKEN;
      } else {
        process.env.FLASK_SERVICE_TOKEN = previousFlask;
      }
    }
  });

  test('form automation placement Flask call includes Authorization', async () => {
    const recorded = [];
    const restoreAxios = wrapAxiosCopies(async (url, payload, options) => {
      recorded.push({ url, payload, options, headers: options && options.headers });
      return { status: 200, data: { success: true, placement: { x: 1, y: 1, confidence: 0.9 } } };
    });
    try {
      const formAutomationService = require('../../backend/services/formAutomationService');
      await formAutomationService.analyzePlacement(
        harness.store().forms.find((row) => row.id === FORM_A_ID),
        PROJECT_A_ID,
        'panel'
      );
      const calls = recorded.filter((call) => String(call.url).includes('/api/ai/analyze-placement'));
      assertOutboundAuthorization(calls);
    } finally {
      restoreAxios();
    }
  });
});
