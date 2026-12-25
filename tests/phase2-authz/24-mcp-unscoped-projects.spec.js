'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

function runMcpHarness(nodeEnv = 'test') {
  const script = path.resolve(__dirname, 'helpers/mcp-harness.cjs');
  const register = path.resolve(__dirname, 'helpers/mcp-register.mjs');
  const result = spawnSync(process.execPath, ['--import', register, script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: nodeEnv,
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

function isUnscopedProjectsQuery(sql) {
  const normalized = String(sql || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return normalized.includes('from projects') && !normalized.includes('where');
}

describe('P2-24 MCP get_projects must stay owner-scoped', () => {
  let payload;

  beforeAll(() => {
    payload = runMcpHarness('test');
  });

  test('get_projects must not issue an unscoped FROM projects query', () => {
    const unscoped = (payload.queries || []).filter((entry) => isUnscopedProjectsQuery(entry.sql));
    expect(unscoped).toEqual([]);
  });

  test('empty owner result must stay empty without listing all projects', () => {
    const text = toolText(payload.emptyOwnerProjects);
    expect(text).not.toContain('Owner A Project');
    expect(text).not.toContain('Owner B Project');
    const parsed = (() => {
      try {
        return JSON.parse(text);
      } catch (error) {
        return text;
      }
    })();
    if (Array.isArray(parsed)) {
      expect(parsed).toEqual([]);
    }
    const unscoped = (payload.queries || []).filter((entry) => isUnscopedProjectsQuery(entry.sql));
    expect(unscoped).toEqual([]);
  });
});
