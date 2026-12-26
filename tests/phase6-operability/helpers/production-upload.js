'use strict';

const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const path = require('path');
const { buildProductionUploadChildEnv, classifyDatabaseUrl, classifyRedisUrl } = require('./isolation-guard');

function parseChildResult(stdout, resultPath) {
  if (resultPath && fs.existsSync(resultPath)) {
    return JSON.parse(fs.readFileSync(resultPath, 'utf8'));
  }
  const lines = String(stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (line.startsWith('PHASE6_UPLOAD_RESULT:')) {
      return JSON.parse(line.slice('PHASE6_UPLOAD_RESULT:'.length));
    }
    if (line.startsWith('{') && line.endsWith('}')) {
      return JSON.parse(line);
    }
  }
  throw new Error('PHASE6 production upload child did not return a parseable result');
}

function runProductionUploadChild() {
  const childEnv = buildProductionUploadChildEnv();
  if (childEnv.NODE_ENV !== 'production') {
    return Promise.reject(new Error('PHASE6_OPERABILITY_ISOLATION: production child env is not production'));
  }
  if (!classifyDatabaseUrl(childEnv.DATABASE_URL).disposableSentinel) {
    return Promise.reject(new Error('PHASE6_OPERABILITY_ISOLATION: production child DATABASE_URL is not the sentinel'));
  }
  if (!classifyRedisUrl(childEnv.REDIS_URL).disposableSentinel) {
    return Promise.reject(new Error('PHASE6_OPERABILITY_ISOLATION: production child REDIS_URL is not the sentinel'));
  }

  const resultPath = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'phase6-operability-upload-')),
    'result.json'
  );
  childEnv.PHASE6_UPLOAD_RESULT_PATH = resultPath;

  const childPath = path.join(__dirname, 'production-upload-child.cjs');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [childPath], {
      cwd: path.resolve(__dirname, '../../..'),
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      const cleanup = () => {
        try {
          fs.rmSync(path.dirname(resultPath), { recursive: true, force: true });
        } catch (error) {
          // Result-directory cleanup is best-effort after the child exits.
        }
      };
      if (code !== 0) {
        cleanup();
        reject(new Error(`PHASE6 production upload child exited ${code}: ${stderr || stdout}`));
        return;
      }
      try {
        const result = parseChildResult(stdout, resultPath);
        cleanup();
        resolve(result);
      } catch (error) {
        cleanup();
        reject(new Error(`PHASE6 production upload child returned non-JSON output: ${stdout || stderr}`));
      }
    });
  });
}

module.exports = {
  runProductionUploadChild,
};
