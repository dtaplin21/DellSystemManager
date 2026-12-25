'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

function runImportHarness() {
  const script = path.resolve(__dirname, 'helpers/mcp-import-harness.cjs');
  const register = path.resolve(__dirname, 'helpers/mcp-register.mjs');
  const result = spawnSync(process.execPath, ['--import', register, script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PHASE2_AUTHZ_ISOLATED: '1',
      DATABASE_URL: 'postgresql://phase2_authz_mock:unused@127.0.0.1:1/phase2_authz_disposable_mock',
      SUPABASE_URL: 'https://phase2-authz.example.test',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic-phase2-authz-not-a-real-key',
      MCP_MODE: 'internal',
      MCP_INTERNAL_AUTH: 'true',
      MCP_ALLOWED_EMAILS: 'owner-a@example.test,owner-b@example.test,internal-mcp@example.test',
    },
    timeout: 20000,
  });
  if (result.status !== 0) {
    throw new Error(`MCP import harness failed: ${result.stderr || result.stdout}`);
  }
  const lines = String(result.stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const jsonLine = [...lines].reverse().find((line) => line.startsWith('{') && line.endsWith('}'));
  if (!jsonLine) {
    throw new Error(`MCP import harness produced no JSON payload: ${result.stdout || result.stderr}`);
  }
  return JSON.parse(jsonLine);
}

function toolText(result) {
  if (!result) return '';
  if (result.isError) return JSON.stringify(result);
  const content = result.content && result.content[0] && result.content[0].text;
  return content || JSON.stringify(result);
}

function assertDeniedWithoutRead(result, reads, secret) {
  const text = toolText(result);
  expect(result.isError || /not found|denied|outside|unauthorized|access denied|allowed upload/i.test(text)).toBe(
    true
  );
  expect(text).not.toContain(secret);
  expect(text).not.toContain('Import successful');
  expect(reads).toEqual([]);
}

describe('P2-34 MCP import_asbuilt_excel confines files to the owner project upload directory', () => {
  let payload;

  beforeAll(() => {
    payload = runImportHarness();
  });

  test('owner B cannot import an owner A file stored in the shared backend/uploads root into project B', () => {
    assertDeniedWithoutRead(
      payload.ownerBSharedImport,
      payload.sharedFileReads,
      'secret-owner-a-shared-root-excel'
    );
    expect(payload.formsAfter).toBe(payload.formsBefore);
    const serialized = JSON.stringify(payload.ownerBSharedImport);
    expect(serialized).not.toContain('secret-owner-a-shared-root-excel');
  });

  test('owner B cannot import an owner A project-directory file into project B', () => {
    assertDeniedWithoutRead(
      payload.ownerBProjectDirImport,
      payload.projectFileReadsAfterOwnerB,
      'secret-owner-a-project-dir-excel'
    );
    expect(payload.formsAfter).toBe(payload.formsBefore);
  });
});
