'use strict';

process.env.NODE_ENV = 'test';

const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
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

const UPDATE_BODY = {
  mappedData: { note: 'updated-by-owner-a' },
  aiConfidence: 0.77,
  requiresReview: true,
};

describe('Phase 1 correction: as-built PUT/DELETE record-id authorization', () => {
  describe('HTTP PUT/DELETE with userId-enforcing asbuilt mock', () => {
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

    test('authenticated owner can update own as-built record by id', async () => {
      const response = await harness.request('PUT', `/api/asbuilt/${ASBUILT_A_ID}`, {
        headers: authHeader(OWNER_A.token),
        body: UPDATE_BODY,
      });
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.record.id).toBe(ASBUILT_A_ID);
      expect(response.body.record.mapped_data).toEqual({ note: 'updated-by-owner-a' });
      const stored = harness.boundary.state.store.asbuilt.find((row) => row.id === ASBUILT_A_ID);
      expect(stored.mapped_data).toEqual({ note: 'updated-by-owner-a' });
      const updateCalls = harness.audit().serviceCalls.filter((entry) => entry.op === 'asbuilt.updateRecord');
      expect(updateCalls.length).toBeGreaterThan(0);
      expect(updateCalls[0].userId).toBe(OWNER_A.id);
    });

    test('authenticated owner can delete own as-built record by id', async () => {
      const response = await harness.request('DELETE', `/api/asbuilt/${ASBUILT_A_ID}`, {
        headers: authHeader(OWNER_A.token),
      });
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(harness.boundary.state.store.asbuilt.some((row) => row.id === ASBUILT_A_ID)).toBe(false);
      const deleteCalls = harness.audit().serviceCalls.filter((entry) => entry.op === 'asbuilt.deleteRecord');
      expect(deleteCalls.length).toBeGreaterThan(0);
      expect(deleteCalls[0].userId).toBe(OWNER_A.id);
    });

    test('cross-customer cannot update owner A as-built record and row stays unchanged', async () => {
      const before = JSON.stringify(harness.boundary.state.store.asbuilt);
      const response = await harness.request('PUT', `/api/asbuilt/${ASBUILT_A_ID}`, {
        headers: authHeader(OWNER_B.token),
        body: { mappedData: { note: 'hijacked-by-owner-b' }, aiConfidence: 0.1, requiresReview: true },
      });
      expect(response.status).toBe(404);
      assertNoResourceLeak(response);
      expect(JSON.stringify(response.body || {})).not.toContain('synthetic-asbuilt-a');
      expect(JSON.stringify(harness.boundary.state.store.asbuilt)).toBe(before);
    });

    test('cross-customer cannot delete owner A as-built record and row remains', async () => {
      const response = await harness.request('DELETE', `/api/asbuilt/${ASBUILT_A_ID}`, {
        headers: authHeader(OWNER_B.token),
      });
      expect(response.status).toBe(404);
      assertNoResourceLeak(response);
      expect(harness.boundary.state.store.asbuilt.some((row) => row.id === ASBUILT_A_ID)).toBe(true);
      const stored = harness.boundary.state.store.asbuilt.find((row) => row.id === ASBUILT_A_ID);
      expect(stored.mapped_data).toEqual({ note: 'synthetic-asbuilt-a' });
    });

    test('collaborator cannot update or delete owner A as-built record', async () => {
      const update = await harness.request('PUT', `/api/asbuilt/${ASBUILT_A_ID}`, {
        headers: authHeader(COLLABORATOR_C.token),
        body: UPDATE_BODY,
      });
      const remove = await harness.request('DELETE', `/api/asbuilt/${ASBUILT_A_ID}`, {
        headers: authHeader(COLLABORATOR_C.token),
      });
      expect(update.status).toBe(404);
      expect(remove.status).toBe(404);
      assertNoResourceLeak(update);
      assertNoResourceLeak(remove);
      expect(harness.boundary.state.store.asbuilt.some((row) => row.id === ASBUILT_A_ID)).toBe(true);
    });

    test('unauthenticated PUT is rejected with 401 and does not update the record', async () => {
      const before = JSON.stringify(harness.boundary.state.store.asbuilt);
      const response = await harness.request('PUT', `/api/asbuilt/${ASBUILT_A_ID}`, {
        body: UPDATE_BODY,
      });
      assertUnauthorized(response);
      assertNoBusinessOps(harness.audit());
      expect(JSON.stringify(harness.boundary.state.store.asbuilt)).toBe(before);
    });

    test('unauthenticated DELETE is rejected with 401 and does not delete the record', async () => {
      const response = await harness.request('DELETE', `/api/asbuilt/${ASBUILT_A_ID}`);
      assertUnauthorized(response);
      assertNoBusinessOps(harness.audit());
      expect(harness.boundary.state.store.asbuilt.some((row) => row.id === ASBUILT_A_ID)).toBe(true);
    });

    test('owner B can update own record and cannot update owner A record', async () => {
      const own = await harness.request('PUT', `/api/asbuilt/${ASBUILT_B_ID}`, {
        headers: authHeader(OWNER_B.token),
        body: { mappedData: { note: 'updated-by-owner-b' }, aiConfidence: 0.5, requiresReview: false },
      });
      const foreign = await harness.request('PUT', `/api/asbuilt/${ASBUILT_A_ID}`, {
        headers: authHeader(OWNER_B.token),
        body: UPDATE_BODY,
      });
      expect(own.status).toBe(200);
      expect(own.body.record.id).toBe(ASBUILT_B_ID);
      expect(foreign.status).toBe(404);
      const ownerA = harness.boundary.state.store.asbuilt.find((row) => row.id === ASBUILT_A_ID);
      expect(ownerA.mapped_data).toEqual({ note: 'synthetic-asbuilt-a' });
    });
  });

  describe('real asbuiltService update/delete owner checks against isolated memory pool', () => {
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

    test('owner can update own as-built record', async () => {
      const updated = await runtime.service.updateRecord(ASBUILT_A_ID, UPDATE_BODY, OWNER_A.id);
      expect(updated).toBeTruthy();
      expect(updated.id).toBe(ASBUILT_A_ID);
      const stored = runtime.state.store.asbuilt.find((row) => row.id === ASBUILT_A_ID);
      expect(stored.mapped_data).toEqual({ note: 'updated-by-owner-a' });
      expect(runtime.state.audit.unhandled).toEqual([]);
    });

    test('cross-customer updateRecord does not mutate another owner record', async () => {
      const before = JSON.stringify(runtime.state.store.asbuilt);
      const updated = await runtime.service.updateRecord(
        ASBUILT_A_ID,
        { mappedData: { note: 'hijacked-by-owner-b' }, aiConfidence: 0.1, requiresReview: true },
        OWNER_B.id
      );
      expect(updated).toBeUndefined();
      expect(JSON.stringify(runtime.state.store.asbuilt)).toBe(before);
    });

    test('owner can delete own as-built record', async () => {
      const deleted = await runtime.service.deleteRecord(ASBUILT_A_ID, OWNER_A.id);
      expect(deleted).toBeTruthy();
      expect(deleted.id).toBe(ASBUILT_A_ID);
      expect(runtime.state.store.asbuilt.some((row) => row.id === ASBUILT_A_ID)).toBe(false);
      expect(runtime.state.store.asbuilt.some((row) => row.id === ASBUILT_B_ID)).toBe(true);
    });

    test('cross-customer deleteRecord does not remove another owner record', async () => {
      const deleted = await runtime.service.deleteRecord(ASBUILT_A_ID, OWNER_B.id);
      expect(deleted).toBeUndefined();
      expect(runtime.state.store.asbuilt.some((row) => row.id === ASBUILT_A_ID)).toBe(true);
      const collaboratorDeleted = await runtime.service.deleteRecord(ASBUILT_A_ID, COLLABORATOR_C.id);
      expect(collaboratorDeleted).toBeUndefined();
      expect(runtime.state.store.asbuilt.some((row) => row.id === ASBUILT_A_ID)).toBe(true);
    });

    test('missing userId is denied for updateRecord and deleteRecord', async () => {
      await expect(runtime.service.updateRecord(ASBUILT_A_ID, UPDATE_BODY)).rejects.toMatchObject({
        code: 'AUTH_USER_REQUIRED',
      });
      await expect(runtime.service.deleteRecord(ASBUILT_A_ID)).rejects.toMatchObject({
        code: 'AUTH_USER_REQUIRED',
      });
      await expect(runtime.service.updateRecord(ASBUILT_A_ID, UPDATE_BODY, '')).rejects.toMatchObject({
        code: 'AUTH_USER_REQUIRED',
      });
      await expect(runtime.service.deleteRecord(ASBUILT_A_ID, null)).rejects.toMatchObject({
        code: 'AUTH_USER_REQUIRED',
      });
      expect(runtime.state.store.asbuilt.some((row) => row.id === ASBUILT_A_ID)).toBe(true);
    });
  });
});
