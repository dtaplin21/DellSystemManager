'use strict';

process.env.NODE_ENV = 'test';

const fs = require('fs');
const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  FILE_A_ID,
  FILE_B_ID,
  ASBUILT_A_ID,
} = require('./helpers/synthetic-store');
const {
  assertUnauthorized,
  assertNoResourceLeak,
  assertNoBusinessOps,
} = require('./helpers/assertions');
const { assertSafeTestDestinations, classifyDatabaseUrl } = require('./helpers/isolation-guard');

const ASBUILT_ROUTE_PATH = path.resolve(__dirname, '../../backend/routes/asbuilt.js');

describe('Phase 1 correction: as-built file delete ownership', () => {
  describe('HTTP file delete against isolated supabase/db mocks', () => {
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
      expect(process.env.SUPABASE_URL).toBe('https://phase1-authz.example.test');
    });

    test('authenticated owner can delete own as-built file', async () => {
      const response = await harness.request('DELETE', `/api/asbuilt/files/${FILE_A_ID}`, {
        headers: authHeader(OWNER_A.token),
      });
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(harness.boundary.state.store.files.some((row) => row.id === FILE_A_ID)).toBe(false);
      expect(harness.boundary.state.store.files.some((row) => row.id === FILE_B_ID)).toBe(true);
    });

    test('cross-customer cannot delete owner A file and file plus records remain', async () => {
      const beforeFiles = JSON.stringify(harness.boundary.state.store.files);
      const beforeRecords = JSON.stringify(harness.boundary.state.store.asbuilt);
      const response = await harness.request('DELETE', `/api/asbuilt/files/${FILE_A_ID}`, {
        headers: authHeader(OWNER_B.token),
      });
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ message: 'Project not found' });
      assertNoResourceLeak(response);
      expect(JSON.stringify(harness.boundary.state.store.files)).toBe(beforeFiles);
      expect(JSON.stringify(harness.boundary.state.store.asbuilt)).toBe(beforeRecords);
      expect(harness.boundary.state.store.files.some((row) => row.id === FILE_A_ID)).toBe(true);
      expect(harness.boundary.state.store.asbuilt.some((row) => row.id === ASBUILT_A_ID)).toBe(true);
    });

    test('collaborator cannot delete owner A file', async () => {
      const response = await harness.request('DELETE', `/api/asbuilt/files/${FILE_A_ID}`, {
        headers: authHeader(COLLABORATOR_C.token),
      });
      expect(response.status).toBe(404);
      assertNoResourceLeak(response);
      expect(harness.boundary.state.store.files.some((row) => row.id === FILE_A_ID)).toBe(true);
    });

    test('unauthenticated file delete is rejected with 401 and no mutation', async () => {
      const before = harness.snapshot();
      const response = await harness.request('DELETE', `/api/asbuilt/files/${FILE_A_ID}`);
      assertUnauthorized(response);
      assertNoBusinessOps(harness.audit());
      expect(harness.snapshot()).toBe(before);
      expect(harness.boundary.state.store.files.some((row) => row.id === FILE_A_ID)).toBe(true);
    });

    test('owner B can delete own file and cannot delete owner A file', async () => {
      const foreign = await harness.request('DELETE', `/api/asbuilt/files/${FILE_A_ID}`, {
        headers: authHeader(OWNER_B.token),
      });
      const own = await harness.request('DELETE', `/api/asbuilt/files/${FILE_B_ID}`, {
        headers: authHeader(OWNER_B.token),
      });
      expect(foreign.status).toBe(404);
      expect(own.status).toBe(200);
      expect(harness.boundary.state.store.files.some((row) => row.id === FILE_A_ID)).toBe(true);
      expect(harness.boundary.state.store.files.some((row) => row.id === FILE_B_ID)).toBe(false);
    });
  });

  describe('source/contract ownership checks for file delete', () => {
    test('file delete route requires auth and project ownership before deleting', () => {
      const source = fs.readFileSync(ASBUILT_ROUTE_PATH, 'utf8');
      expect(source).toMatch(/router\.delete\('\/files\/:fileId',\s*auth/);
      expect(source).toMatch(/SELECT id FROM projects WHERE id = \$1 AND user_id = \$2/);
      expect(source).toMatch(/\.eq\('project_id',\s*fileData\.project_id\)/);
      expect(source).toMatch(/Project not found/);
    });
  });
});
