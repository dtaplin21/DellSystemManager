'use strict';

const { spawn } = require('child_process');
const path = require('path');
const {
  SENTINEL_REDIS_URL,
  classifyRedisUrl,
  buildWorkerChildEnv,
} = require('./helpers/isolation-guard');
const { ROOT } = require('./helpers/source');

const WORKER_TIMEOUT_MS = 20000;

describe('P5-09 worker Redis-down fail-closed proof', () => {
  test('production worker exits 1 within a bounded timeout when sentinel Redis is down', async () => {
    const workerPath = path.join(ROOT, 'backend/workers/start-worker.js');
    const preload = path.join(__dirname, 'helpers/worker-preload.cjs');
    const childEnv = buildWorkerChildEnv();

    expect(childEnv.NODE_ENV).toBe('production');
    expect(childEnv.REDIS_URL).toBe('redis://127.0.0.1:1/phase5_payments_disposable_mock');
    expect(childEnv.REDIS_URL).toBe(SENTINEL_REDIS_URL);
    expect(classifyRedisUrl(childEnv.REDIS_URL).disposableSentinel).toBe(true);

    const child = spawn(process.execPath, ['-r', preload, workerPath], {
      cwd: ROOT,
      env: childEnv,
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
      }, WORKER_TIMEOUT_MS);
      child.on('exit', (code) => {
        clearTimeout(timer);
        resolve({ timedOut: false, code });
      });
    });

    if (outcome.timedOut) {
      child.kill('SIGKILL');
      await new Promise((resolve) => child.once('exit', resolve));
    }

    const combined = `${stdout}\n${stderr}`;
    expect(outcome.timedOut).toBe(false);
    expect(outcome.code).toBe(1);
    expect(outcome.code).not.toBe(0);
    expect(combined.toLowerCase()).toMatch(/retry|retrying|redis/);
    expect(combined).not.toMatch(/Cannot find module 'bull'/);
    expect(combined).not.toMatch(/Cannot find module 'ioredis'/);
  });
});
