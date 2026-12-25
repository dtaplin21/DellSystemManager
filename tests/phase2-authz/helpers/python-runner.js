'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

function runPython(command, envOverrides = {}) {
  const script = path.resolve(__dirname, 'flask_isolated_runner.py');
  const result = spawnSync('python3', [script, command], {
    encoding: 'utf8',
    env: {
      ...process.env,
      OPENAI_API_KEY: 'synthetic-phase2-openai-not-a-real-key',
      BROWSER_ALLOWED_DOMAINS: '',
      PHASE2_AUTHZ_ISOLATED: '1',
      DATABASE_URL: process.env.DATABASE_URL,
      ...envOverrides,
    },
    timeout: 20000,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Python helper failed: ${result.stderr || result.stdout}`);
  }
  const lines = String(result.stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const jsonLine = [...lines].reverse().find((line) => line.startsWith('{') && line.endsWith('}'));
  if (!jsonLine) {
    throw new Error(`Python helper produced no JSON payload: ${result.stdout || result.stderr}`);
  }
  return JSON.parse(jsonLine);
}

module.exports = {
  runPython,
};
