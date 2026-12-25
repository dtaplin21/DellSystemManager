'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

function runMcpHarness() {
  const script = path.resolve(__dirname, 'helpers/mcp-harness.cjs');
  const register = path.resolve(__dirname, 'helpers/mcp-register.mjs');
  const result = spawnSync(process.execPath, ['--import', register, script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://phase2_authz_mock:unused@127.0.0.1:1/phase2_authz_disposable_mock',
      SUPABASE_URL: 'https://phase2-authz.example.test',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic-phase2-authz-not-a-real-key',
      MCP_MODE: 'internal',
      MCP_INTERNAL_AUTH: 'true',
      MCP_ALLOWED_EMAILS: 'internal-mcp@example.test,owner-a@example.test,owner-b@example.test,collaborator-c@example.test',
    },
    timeout: 15000,
  });
  if (result.status !== 0) {
    throw new Error(`MCP harness failed: ${result.stderr || result.stdout}`);
  }
  const lines = String(result.stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const jsonLine = [...lines].reverse().find((line) => line.startsWith('{') && line.endsWith('}'));
  if (!jsonLine) {
    throw new Error(`MCP harness produced no JSON payload: ${result.stdout || result.stderr}`);
  }
  return JSON.parse(jsonLine);
}

function toolText(result) {
  if (!result) return '';
  if (result.isError) return JSON.stringify(result);
  const content = result.content && result.content[0] && result.content[0].text;
  return content || JSON.stringify(result);
}

describe('P2-14 MCP identity and tenant isolation', () => {
  let payload;

  beforeAll(() => {
    payload = runMcpHarness();
  });

  test('internal auth does not accept client-supplied _meta.userEmail as sufficient identity', () => {
    const text = toolText(payload.emailOnly);
    expect(payload.emailOnly.isError || /access denied|unauthorized|authentication/i.test(text)).toBe(true);
    expect(text).not.toContain('Owner A Project');
    expect(text).not.toContain('Owner B Project');
  });

  test('get_projects returns only the authenticated caller\'s projects', () => {
    const text = toolText(payload.ownerAProjects);
    expect(text).toContain('Owner A Project');
    expect(text).not.toContain('Owner B Project');
  });

  test('project tools deny another owner\'s projectId', () => {
    const text = toolText(payload.foreignPanels);
    expect(payload.foreignPanels.isError || /not found|denied|unauthorized/i.test(text)).toBe(true);
    expect(text).not.toContain('secret-layout-a');
    expect(text).not.toContain('panel-a-001');
  });
});
