'use strict';

/**
 * Isolated MCP import_asbuilt_excel harness.
 * Spies file reads and uses synthetic identities. Does not open a real database.
 */

const fs = require('fs');
const path = require('path');
const {
  installSyntheticEnvironment,
  installPostgresGuard,
  installNetworkGuard,
} = require('./isolation-guard');

const PROJECT_A_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_B_ID = '22222222-2222-4222-8222-222222222222';
const SECRET_SHARED = 'secret-owner-a-shared-root-excel';
const SECRET_PROJECT = 'secret-owner-a-project-dir-excel';

function resolvedReads(reads, targetPath) {
  const resolvedTarget = path.resolve(targetPath);
  return reads.filter((entry) => path.resolve(entry) === resolvedTarget);
}

async function main() {
  installSyntheticEnvironment(process.env.NODE_ENV || 'test');
  installPostgresGuard();
  installNetworkGuard();
  process.env.PHASE2_AUTHZ_ISOLATED = '1';
  process.env.MCP_MODE = 'internal';
  process.env.MCP_INTERNAL_AUTH = 'true';
  process.env.MCP_ALLOWED_EMAILS =
    'owner-a@example.test,owner-b@example.test,internal-mcp@example.test';

  const { getRuntime } = require('./mock-boundary');
  const runtime = getRuntime();
  runtime.reset();

  const uploadsRoot = path.resolve(__dirname, '../../../backend/uploads');
  const projectADir = path.join(uploadsRoot, PROJECT_A_ID);
  fs.mkdirSync(projectADir, { recursive: true });

  const sharedFile = path.join(uploadsRoot, 'owner-a-shared-root-asbuilt.xlsx');
  const projectFile = path.join(projectADir, 'owner-a-project-asbuilt.xlsx');
  fs.writeFileSync(sharedFile, SECRET_SHARED);
  fs.writeFileSync(projectFile, SECRET_PROJECT);

  const reads = [];
  const originalReadFileSync = fs.readFileSync;
  const originalReadFile = fs.readFile;
  const originalPromisesReadFile = fs.promises.readFile;
  fs.readFileSync = function patchedReadFileSync(filePath, ...args) {
    reads.push(String(filePath));
    return originalReadFileSync.call(this, filePath, ...args);
  };
  fs.readFile = function patchedReadFile(filePath, ...args) {
    reads.push(String(filePath));
    return originalReadFile.call(this, filePath, ...args);
  };
  fs.promises.readFile = async function patchedPromisesReadFile(filePath, ...args) {
    reads.push(String(filePath));
    return originalPromisesReadFile.call(this, filePath, ...args);
  };

  const beforeForms = runtime.state.store.forms.length;
  const serverPath = path.resolve(__dirname, '../../../backend/mcp/server.js');
  await import(serverPath);
  await new Promise((resolve) => setTimeout(resolve, 50));

  const callToolHandler = global.__phase2McpCallToolHandler;
  if (typeof callToolHandler !== 'function') {
    throw new Error('MCP CallTool handler was not registered');
  }

  const ownerBSharedImport = await callToolHandler({
    params: {
      name: 'import_asbuilt_excel',
      arguments: {
        projectId: PROJECT_B_ID,
        filePath: sharedFile,
        domain: 'panel_placement',
      },
      _meta: {
        userEmail: 'owner-b@example.test',
        userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        authorization: 'Bearer synthetic-owner-b-token',
      },
    },
  });
  const sharedReadsAfterOwnerB = resolvedReads(reads, sharedFile);

  const ownerBProjectDirImport = await callToolHandler({
    params: {
      name: 'import_asbuilt_excel',
      arguments: {
        projectId: PROJECT_B_ID,
        filePath: projectFile,
        domain: 'panel_placement',
      },
      _meta: {
        userEmail: 'owner-b@example.test',
        userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        authorization: 'Bearer synthetic-owner-b-token',
      },
    },
  });
  const projectReadsAfterOwnerB = resolvedReads(reads, projectFile);

  const ownerAProjectDirImport = await callToolHandler({
    params: {
      name: 'import_asbuilt_excel',
      arguments: {
        projectId: PROJECT_A_ID,
        filePath: projectFile,
        domain: 'panel_placement',
      },
      _meta: {
        userEmail: 'owner-a@example.test',
        userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        authorization: 'Bearer synthetic-owner-a-token',
      },
    },
  });

  const pgStub = await import('./mcp-stubs/pg.mjs');
  const payload = {
    ownerBSharedImport,
    ownerBProjectDirImport,
    ownerAProjectDirImport,
    sharedFileReads: sharedReadsAfterOwnerB,
    projectFileReadsAfterOwnerB: projectReadsAfterOwnerB,
    formsBefore: beforeForms,
    formsAfter: runtime.state.store.forms.length,
    mutations: runtime.state.audit.mutations,
    queries: pgStub.queries,
    sharedFile,
    projectFile,
  };

  fs.readFileSync = originalReadFileSync;
  fs.readFile = originalReadFile;
  fs.promises.readFile = originalPromisesReadFile;
  if (fs.existsSync(sharedFile)) fs.unlinkSync(sharedFile);
  if (fs.existsSync(projectFile)) fs.unlinkSync(projectFile);

  process.stdout.write(JSON.stringify(payload));
  process.exit(0);
}

main().catch((error) => {
  process.stderr.write(String(error && error.stack ? error.stack : error));
  process.exit(1);
});
