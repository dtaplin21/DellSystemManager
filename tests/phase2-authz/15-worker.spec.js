'use strict';

const { spawn } = require('child_process');
const path = require('path');

describe('P2-15 Worker Redis failure handling', () => {
  test('when Redis is required and unavailable, worker exits non-zero or retries and must not process.exit(0)', async () => {
    const workerPath = path.resolve(__dirname, '../../backend/workers/start-worker.js');
    const preload = path.resolve(__dirname, 'helpers/worker-preload.cjs');

    const child = spawn(process.execPath, ['-r', preload, workerPath], {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        REDIS_URL: 'redis://127.0.0.1:1/phase2_authz_disposable_mock',
        DATABASE_URL: 'postgresql://phase2_authz_mock:unused@127.0.0.1:1/phase2_authz_disposable_mock',
        LOG_LEVEL: 'error',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });

    const outcome = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve({ timedOut: true, code: null });
      }, 4000);
      child.on('exit', (code) => {
        clearTimeout(timer);
        resolve({ timedOut: false, code });
      });
    });

    if (outcome.timedOut) {
      child.kill('SIGKILL');
      await new Promise((resolve) => child.once('exit', resolve));
      const combined = `${stdout}\n${stderr}`.toLowerCase();
      expect(combined).toMatch(/retry|retrying|reconnect/);
      return;
    }

    expect(outcome.code).not.toBe(0);
  });
});
