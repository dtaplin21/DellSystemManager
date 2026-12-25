'use strict';

const fs = require('fs');
const path = require('path');
const { assertIsolatedHarness, SYNTHETIC_ANON_KEY, SYNTHETIC_SERVICE_ROLE_KEY } = require('./helpers/isolation-guard');
const {
  resetRecorder,
  getRecorder,
  clientUsesServiceRole,
  documentTableOperations,
  resolveDefaultUserTableClient,
  OWNER_A,
  DOCUMENT_A_ID,
  PROJECT_A_ID,
} = require('./helpers/supabase-recorder');
const { loadDocumentsRoute } = require('./helpers/next-route');

const ROOT = path.resolve(__dirname, '../..');

function readSource(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function clearModule(relativePath) {
  const resolved = path.resolve(ROOT, relativePath);
  Object.keys(require.cache).forEach((key) => {
    if (key === resolved) {
      delete require.cache[key];
    }
  });
}

function assertNoServiceRoleCreateClient(calls) {
  calls.forEach((call) => {
    expect(call.key).not.toBe(SYNTHETIC_SERVICE_ROLE_KEY);
  });
}

function assertTableOpsAreAnon(operations) {
  operations.forEach((operation) => {
    expect(operation.key).not.toBe(SYNTHETIC_SERVICE_ROLE_KEY);
    expect(operation.key).toBe(SYNTHETIC_ANON_KEY);
  });
}

function assertDocumentTableOpsUseAnonAndJwt(operations, token) {
  expect(operations.length).toBeGreaterThan(0);
  operations.forEach((operation) => {
    expect(operation.key).toBe(SYNTHETIC_ANON_KEY);
    expect(operation.key).not.toBe(SYNTHETIC_SERVICE_ROLE_KEY);
    expect(operation.authorization).toBe(`Bearer ${token}`);
  });
}

describe('P3-T3 user-request Supabase table clients must not use the service-role key', () => {
  beforeEach(() => {
    assertIsolatedHarness();
    resetRecorder();
  });

  test('P3-T3 supabase-server default user-request table client is not service role', () => {
    clearModule('backend/lib/supabase-server.js');
    const supabaseServer = require(path.join(ROOT, 'backend/lib/supabase-server.js'));
    const defaultClient = resolveDefaultUserTableClient(supabaseServer);
    expect(defaultClient).toBeTruthy();
    expect(clientUsesServiceRole(defaultClient)).toBe(false);
    expect(defaultClient.__phase3Key).toBe(SYNTHETIC_ANON_KEY);

    if (typeof supabaseServer.createAdminSupabaseClient === 'function') {
      const adminClient = supabaseServer.createAdminSupabaseClient();
      expect(adminClient).toBeTruthy();
    }
    if (typeof supabaseServer.createAdminClient === 'function') {
      const adminClient = supabaseServer.createAdminClient();
      expect(adminClient).toBeTruthy();
    }
  });

  test('P3-T3 documentService table access does not use the service-role key', async () => {
    clearModule('backend/lib/supabase-server.js');
    clearModule('backend/services/documentService.js');
    clearModule('backend/db/index.js');
    const documentService = require(path.join(ROOT, 'backend/services/documentService.js'));
    try {
      await documentService.getDocumentText(DOCUMENT_A_ID, {
        userId: OWNER_A.id,
        projectId: PROJECT_A_ID,
        accessToken: OWNER_A.token,
        token: OWNER_A.token,
      });
    } catch (error) {
      // Ownership lookup may fail closed under the isolated mock pool.
    }
    try {
      await documentService.getProjectDocuments(PROJECT_A_ID, {
        userId: OWNER_A.id,
        accessToken: OWNER_A.token,
        token: OWNER_A.token,
      });
    } catch (error) {
      // Ownership lookup may fail closed under the isolated mock pool.
    }

    const operations = documentTableOperations(getRecorder());
    const source = readSource('backend/services/documentService.js');
    const usesSupabaseTableIo = /\.from\(\s*['"]documents['"]\s*\)/.test(source);
    if (usesSupabaseTableIo || operations.length > 0) {
      expect(operations.length).toBeGreaterThan(0);
      assertTableOpsAreAnon(operations);
    }
    expect(source).not.toMatch(/createClient\([^)]*SUPABASE_SERVICE_ROLE_KEY/);
    expect(source).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  test('P3-T3 asbuilt.js table access does not use the service-role key', () => {
    const source = readSource('backend/routes/asbuilt.js');
    expect(source).not.toMatch(/createClient\([^)]*SUPABASE_SERVICE_ROLE_KEY/);
    expect(source).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);

    const usesSharedSupabaseServer = /require\(['"]\.\.\/lib\/supabase-server['"]\)/.test(source);
    const usesSupabaseTableIo = /supabase\s*\n?\s*\.from\(/.test(source);
    if (usesSharedSupabaseServer || usesSupabaseTableIo) {
      clearModule('backend/lib/supabase-server.js');
      const supabaseServer = require(path.join(ROOT, 'backend/lib/supabase-server.js'));
      const defaultClient = resolveDefaultUserTableClient(supabaseServer);
      expect(defaultClient).toBeTruthy();
      expect(clientUsesServiceRole(defaultClient)).toBe(false);
      expect(defaultClient.__phase3Key).toBe(SYNTHETIC_ANON_KEY);
    }
  });

  test('P3-T3 duplicateDetectionService does not construct a service-role table client', () => {
    clearModule('backend/services/duplicateDetectionService.js');
    const DuplicateDetectionService = require(path.join(ROOT, 'backend/services/duplicateDetectionService.js'));
    const service = new DuplicateDetectionService();
    if (service.supabase) {
      expect(clientUsesServiceRole(service.supabase)).toBe(false);
      expect(service.supabase.__phase3Key).toBe(SYNTHETIC_ANON_KEY);
    }
    assertNoServiceRoleCreateClient(getRecorder().createClientCalls);
  });

  test('P3-T3 Next documents route table I/O uses anon key and caller JWT', async () => {
    loadDocumentsRoute();
    const route = require(path.join(ROOT, 'frontend/src/app/api/documents/route.ts'));
    const { NextRequest } = require('./mocks/next-server');
    await route.GET(
      new NextRequest('http://127.0.0.1/api/documents?projectId=11111111-1111-4111-8111-111111111111', {
        method: 'GET',
        headers: { authorization: 'Bearer synthetic-owner-a-token' },
      })
    );

    const recorder = getRecorder();
    recorder.createClientCalls.forEach((call) => {
      expect(call.key).not.toBe(SYNTHETIC_SERVICE_ROLE_KEY);
    });
    assertDocumentTableOpsUseAnonAndJwt(documentTableOperations(recorder), 'synthetic-owner-a-token');
  });
});
