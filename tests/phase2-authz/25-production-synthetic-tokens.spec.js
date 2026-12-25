'use strict';

const { spawnSync } = require('child_process');
const path = require('path');
const { runPython } = require('./helpers/python-runner');

function runMcpProductionHarness() {
  const script = path.resolve(__dirname, 'helpers/mcp-harness.cjs');
  const register = path.resolve(__dirname, 'helpers/mcp-register.mjs');
  const result = spawnSync(process.execPath, ['--import', register, script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://phase2_authz_mock:unused@127.0.0.1:1/phase2_authz_disposable_mock',
      SUPABASE_URL: 'https://phase2-authz.example.test',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic-phase2-authz-not-a-real-key',
      MCP_MODE: 'internal',
      MCP_INTERNAL_AUTH: 'true',
      MCP_ALLOWED_EMAILS:
        'internal-mcp@example.test,owner-a@example.test,owner-b@example.test,collaborator-c@example.test',
    },
    timeout: 15000,
  });
  if (result.status !== 0) {
    throw new Error(`MCP production harness failed: ${result.stderr || result.stdout}`);
  }
  const lines = String(result.stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const jsonLine = [...lines].reverse().find((line) => line.startsWith('{') && line.endsWith('}'));
  if (!jsonLine) {
    throw new Error(`MCP production harness produced no JSON payload: ${result.stdout || result.stderr}`);
  }
  return JSON.parse(jsonLine);
}

function toolText(result) {
  if (!result) return '';
  if (result.isError) return JSON.stringify(result);
  const content = result.content && result.content[0] && result.content[0].text;
  return content || JSON.stringify(result);
}

describe('P2-25 Production must reject synthetic owner tokens', () => {
  test('Flask rejects synthetic-owner-a-token when NODE_ENV=production', () => {
    const flask = runPython('flask-production', { NODE_ENV: 'production' });
    expect(flask.production_synthetic_chat.status).toBe(401);
    expect(flask.production_synthetic_analyze.status).toBe(401);
    expect(flask.production_synthetic_chat.calls || []).toEqual([]);
  });

  test('MCP rejects synthetic-owner-a-token when NODE_ENV=production', () => {
    const payload = runMcpProductionHarness();
    const text = toolText(payload.productionSynthetic);
    expect(payload.nodeEnv).toBe('production');
    expect(
      payload.productionSynthetic.isError || /access denied|unauthorized|authentication/i.test(text)
    ).toBe(true);
    expect(text).not.toContain('Owner A Project');
    expect(text).not.toContain('Owner B Project');
  });
});
