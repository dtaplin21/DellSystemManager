'use strict';

process.env.NODE_ENV = 'test';

const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  PROJECT_A_ID,
  ASBUILT_A_ID,
  ASBUILT_B_ID,
} = require('./helpers/synthetic-store');
const {
  assertUnauthorized,
  assertNoResourceLeak,
  assertNoBusinessOps,
} = require('./helpers/assertions');
const { createIsolatedAsbuiltRuntime } = require('./helpers/isolated-asbuilt');
const { assertSafeTestDestinations, classifyDatabaseUrl } = require('./helpers/isolation-guard');

describe('Phase 1 coverage: as-built record-id access', () => {
  describe('HTTP record-id routes with userId-enforcing asbuilt mock', () => {
    let harness;

    beforeAll(async () => {
      assertSafeTestDestinations();
      harness = await createHarness({ nodeEnv: 'test' });
    });

    afterAll(async () => {
      if (harness) await harness.close();
    });

    beforeEach(() => {
      harness.reset();
    });

    test('isolation guard uses only the synthetic mock destination', () => {
      const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
      expect(destination.disposableSentinel).toBe(true);
      expect(destination.forbidden).toBe(false);
      harness.boundary.assertMocksInstalled();
    });

    test('authenticated owner can read own as-built record by id', async () => {
      const response = await harness.request('GET', `/api/asbuilt/records/${ASBUILT_A_ID}`, {
        headers: authHeader(OWNER_A.token),
      });
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.record.id).toBe(ASBUILT_A_ID);
      expect(response.body.record.project_id).toBe(PROJECT_A_ID);
      const recordCalls = harness.audit().serviceCalls.filter((entry) => entry.op === 'asbuilt.getRecordById');
      expect(recordCalls.length).toBeGreaterThan(0);
      expect(recordCalls[0].userId).toBe(OWNER_A.id);
    });

    test('authenticated owner can read own as-built record through query route', async () => {
      const response = await harness.request(
        'GET',
        `/api/asbuilt/records?projectId=${PROJECT_A_ID}&asbuiltRecordId=${ASBUILT_A_ID}`,
        { headers: authHeader(OWNER_A.token) }
      );
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.records.map((record) => record.id)).toContain(ASBUILT_A_ID);
    });

    test('cross-customer cannot read another owner as-built record by id', async () => {
      const response = await harness.request('GET', `/api/asbuilt/records/${ASBUILT_A_ID}`, {
        headers: authHeader(OWNER_B.token),
      });
      expect(response.status).toBe(404);
      assertNoResourceLeak(response);
      expect(JSON.stringify(response.body || {})).not.toContain(ASBUILT_A_ID);
      expect(JSON.stringify(response.body || {})).not.toContain('synthetic-asbuilt-a');
    });

    test('collaborator cannot read owner A as-built record by id', async () => {
      const response = await harness.request('GET', `/api/asbuilt/records/${ASBUILT_A_ID}`, {
        headers: authHeader(COLLABORATOR_C.token),
      });
      expect(response.status).toBe(404);
      assertNoResourceLeak(response);
      expect(JSON.stringify(response.body || {})).not.toContain(ASBUILT_A_ID);
    });

    test('cross-customer cannot read owner A record through query route', async () => {
      const response = await harness.request(
        'GET',
        `/api/asbuilt/records?projectId=${PROJECT_A_ID}&asbuiltRecordId=${ASBUILT_A_ID}`,
        { headers: authHeader(OWNER_B.token) }
      );
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ message: 'Project not found' });
      assertNoResourceLeak(response);
    });

    test('unauthenticated record-id read is rejected with 401 and no resource body', async () => {
      const response = await harness.request('GET', `/api/asbuilt/records/${ASBUILT_A_ID}`);
      assertUnauthorized(response);
      assertNoBusinessOps(harness.audit());
    });

    test('unauthenticated query record-id read is rejected with 401 and no resource body', async () => {
      const response = await harness.request(
        'GET',
        `/api/asbuilt/records?projectId=${PROJECT_A_ID}&asbuiltRecordId=${ASBUILT_A_ID}`
      );
      assertUnauthorized(response);
      assertNoBusinessOps(harness.audit());
    });

    test('owner B can read own record and cannot read owner A record', async () => {
      const own = await harness.request('GET', `/api/asbuilt/records/${ASBUILT_B_ID}`, {
        headers: authHeader(OWNER_B.token),
      });
      const foreign = await harness.request('GET', `/api/asbuilt/records/${ASBUILT_A_ID}`, {
        headers: authHeader(OWNER_B.token),
      });
      expect(own.status).toBe(200);
      expect(own.body.record.id).toBe(ASBUILT_B_ID);
      expect(foreign.status).toBe(404);
      assertNoResourceLeak(foreign);
    });
  });

  describe('real asbuiltService owner checks against isolated memory pool', () => {
    let runtime;

    beforeAll(() => {
      assertSafeTestDestinations();
      runtime = createIsolatedAsbuiltRuntime();
    });

    afterAll(() => {
      if (runtime) runtime.restore();
    });

    beforeEach(() => {
      runtime.reset();
    });

    test('real asbuiltService uses only the isolated memory pool and sentinel destination', () => {
      const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
      expect(destination.disposableSentinel).toBe(true);
      expect(runtime.service.pool.__phase1AuthzMemoryPool).toBe(true);
    });

    test('owner can read own as-built record by id', async () => {
      const record = await runtime.service.getRecordById(ASBUILT_A_ID, OWNER_A.id);
      expect(record).toBeTruthy();
      expect(record.id).toBe(ASBUILT_A_ID);
      expect(record.project_id).toBe(PROJECT_A_ID);
      expect(runtime.state.audit.unhandled).toEqual([]);
    });

    test('cross-customer getRecordById does not return another owner record', async () => {
      const record = await runtime.service.getRecordById(ASBUILT_A_ID, OWNER_B.id);
      expect(record).toBeNull();
      const collaboratorRecord = await runtime.service.getRecordById(ASBUILT_A_ID, COLLABORATOR_C.id);
      expect(collaboratorRecord).toBeNull();
    });

    test('unauthenticated getRecordById is denied when userId is missing or empty', async () => {
      await expect(runtime.service.getRecordById(ASBUILT_A_ID)).rejects.toMatchObject({
        code: 'AUTH_USER_REQUIRED',
      });
      await expect(runtime.service.getRecordById(ASBUILT_A_ID, '')).rejects.toMatchObject({
        code: 'AUTH_USER_REQUIRED',
      });
      await expect(runtime.service.getRecordById(ASBUILT_A_ID, '   ')).rejects.toMatchObject({
        code: 'AUTH_USER_REQUIRED',
      });
      await expect(runtime.service.getRecordById(ASBUILT_A_ID, null)).rejects.toMatchObject({
        code: 'AUTH_USER_REQUIRED',
      });
    });
  });
});
