'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

function runMcpHarness(allowedEmails) {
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
      MCP_ALLOWED_EMAILS: allowedEmails,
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

describe('P2-32 MCP internal mode enforces MCP_ALLOWED_EMAILS after token verification', () => {
  let payload;

  beforeAll(() => {
    payload = runMcpHarness('owner-a@example.test');
  });

  test('authenticated caller whose email is not on MCP_ALLOWED_EMAILS is denied', () => {
    const text = toolText(payload.ownerBProjects);
    expect(payload.allowedEmails).toBe('owner-a@example.test');
    expect(payload.ownerBProjects.isError || /access denied|unauthorized|authentication|allow/i.test(text)).toBe(
      true
    );
    expect(text).not.toContain('Owner A Project');
    expect(text).not.toContain('Owner B Project');
  });

  test('allowlisted owner still sees only own projects', () => {
    const text = toolText(payload.ownerAProjects);
    expect(payload.ownerAProjects.isError).not.toBe(true);
    expect(text).toContain('Owner A Project');
    expect(text).not.toContain('Owner B Project');
  });
});
