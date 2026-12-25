'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

function runEmptyAllowlistHarness(mode) {
  const script = path.resolve(__dirname, 'helpers/mcp-empty-allowlist-harness.cjs');
  const register = path.resolve(__dirname, 'helpers/mcp-register.mjs');
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    PHASE2_AUTHZ_ISOLATED: '1',
    DATABASE_URL: 'postgresql://phase2_authz_mock:unused@127.0.0.1:1/phase2_authz_disposable_mock',
    SUPABASE_URL: 'https://phase2-authz.example.test',
    SUPABASE_SERVICE_ROLE_KEY: 'synthetic-phase2-authz-not-a-real-key',
    MCP_MODE: 'internal',
    MCP_INTERNAL_AUTH: 'true',
    PHASE2_MCP_ALLOWLIST_MODE: mode,
  };
  if (mode === 'unset') {
    delete env.MCP_ALLOWED_EMAILS;
  } else {
    env.MCP_ALLOWED_EMAILS = '';
  }

  const result = spawnSync(process.execPath, ['--import', register, script], {
    encoding: 'utf8',
    env,
    timeout: 15000,
  });
  if (result.status !== 0) {
    throw new Error(`MCP empty-allowlist harness failed: ${result.stderr || result.stdout}`);
  }
  const combined = `${result.stdout || ''}\n${result.stderr || ''}`;
  const lines = String(result.stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const jsonLine = [...lines].reverse().find((line) => line.startsWith('{') && line.endsWith('}'));
  if (!jsonLine) {
    throw new Error('MCP empty-allowlist harness produced no JSON payload');
  }
  return { payload: JSON.parse(jsonLine), combined };
}

function toolText(result) {
  if (!result) return '';
  if (result.isError) return JSON.stringify(result);
  const content = result.content && result.content[0] && result.content[0].text;
  return content || JSON.stringify(result);
}

function assertDenied(result) {
  const text = toolText(result);
  expect(result.isError || /access denied|unauthorized|authentication|allow/i.test(text)).toBe(true);
  expect(text).not.toContain('Owner A Project');
  expect(text).not.toContain('Owner B Project');
}

describe('P2-37 MCP empty or unset MCP_ALLOWED_EMAILS denies internal callers', () => {
  test('empty MCP_ALLOWED_EMAILS denies an otherwise valid owner token', () => {
    const { payload } = runEmptyAllowlistHarness('empty');
    expect(payload.mode).toBe('empty');
    expect(payload.allowlistConfigured).toBe(false);
    assertDenied(payload.ownerAProjects);
  });

  test('unset MCP_ALLOWED_EMAILS denies an otherwise valid owner token', () => {
    const { payload } = runEmptyAllowlistHarness('unset');
    expect(payload.mode).toBe('unset');
    expect(payload.allowlistConfigured).toBe(false);
    assertDenied(payload.ownerAProjects);
  });

  test('empty MCP_ALLOWED_EMAILS denies the config-wrapper fallback identity', () => {
    const { payload } = runEmptyAllowlistHarness('empty');
    assertDenied(payload.fallbackIdentityProjects);
  });

  test('unset MCP_ALLOWED_EMAILS denies the config-wrapper fallback identity', () => {
    const { payload } = runEmptyAllowlistHarness('unset');
    assertDenied(payload.fallbackIdentityProjects);
  });
});
