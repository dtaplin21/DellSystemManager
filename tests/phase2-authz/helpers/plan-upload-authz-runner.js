'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

function runPlanUploadAuthzHarness() {
  const script = path.resolve(__dirname, 'plan-upload-authz-harness.cjs');
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PHASE2_AUTHZ_ISOLATED: '1',
      DATABASE_URL: 'postgresql://phase2_authz_mock:unused@127.0.0.1:1/phase2_authz_disposable_mock',
      SUPABASE_URL: 'https://phase2-authz.example.test',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic-phase2-authz-not-a-real-key',
      AI_SERVICE_URL: 'http://127.0.0.1:1',
      LOG_LEVEL: 'error',
    },
    timeout: 20000,
  });
  if (result.status !== 0) {
    throw new Error(`Plan upload authz harness failed: ${result.stderr || result.stdout}`);
  }
  const lines = String(result.stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const jsonLine = [...lines].reverse().find((line) => line.startsWith('{') && line.endsWith('}'));
  if (!jsonLine) {
    throw new Error(`Plan upload authz harness produced no JSON payload: ${result.stdout || result.stderr}`);
  }
  return JSON.parse(jsonLine);
}

module.exports = {
  runPlanUploadAuthzHarness,
};
