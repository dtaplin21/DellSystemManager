'use strict';

const { spawn } = require('child_process');
const path = require('path');
const Queue = require('../../backend/node_modules/bull');
const { startIsolatedRedis, assertIsolatedRedisUrl } = require('./helpers/isolated-redis');

const ROOT = path.resolve(__dirname, '../..');

function loadJobQueue() {
  const jobQueuePath = path.resolve(__dirname, '../../backend/services/jobQueue.js');
  delete require.cache[require.resolve(jobQueuePath)];
  return require(jobQueuePath);
}

function startNamedProcessor(queue, name, handler) {
  // Bull 4 process() resolves only when processing stops, so callers must not await it.
  const processing = queue.process(name, handler);
  if (processing && typeof processing.catch === 'function') {
    processing.catch(() => {});
  }
  return processing;
}

async function waitForBlockingClient(queue, timeoutMs = 5000) {
  if (typeof queue.isReady === 'function') {
    await queue.isReady();
  }

  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const bclient = queue.bclient;
    if (bclient && bclient.status === 'ready') {
      return;
    }
    await new Promise(resolve => {
      setTimeout(resolve, 25);
    });
  }

  throw new Error('Blocking Redis client did not become ready');
}

async function waitForCondition(predicate, timeoutMs, message) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) {
      return;
    }
    await new Promise(resolve => {
      setTimeout(resolve, 25);
    });
  }
  throw new Error(message);
}

describe('Synthetic jobs, worker registration, and shutdown', () => {
  let redis;
  let jobQueue;

  beforeAll(async () => {
    redis = await startIsolatedRedis();
    assertIsolatedRedisUrl(redis.url);
    process.env.NODE_ENV = 'test';
    process.env.REDIS_URL = redis.url;
    process.env.LOG_LEVEL = 'error';
  });

  afterEach(async () => {
    if (jobQueue) {
      await jobQueue.close();
      jobQueue = null;
    }
  });

  afterAll(async () => {
    if (redis) {
      await redis.stop();
    }
  });

  test('successful enqueue, consumption, and completion of a synthetic job', async () => {
    jobQueue = loadJobQueue();
    await jobQueue.initialize();
    await jobQueue.automationQueue.empty();

    const processed = [];
    startNamedProcessor(jobQueue.automationQueue, 'browser-automation', async job => {
      processed.push({
        data: job.data,
        result: { ok: true, uploadId: job.data.upload_id },
      });
      return { ok: true, uploadId: job.data.upload_id };
    });
    await waitForBlockingClient(jobQueue.automationQueue);

    const queued = await jobQueue.addAutomationJob({
      type: 'defect_automation',
      project_id: 'project-synthetic',
      user_id: 'user-synthetic',
      upload_id: 'upload-synthetic',
      defect_data: { label: 'synthetic' },
    });

    expect(queued.status).toBe('queued');
    await waitForCondition(
      () => processed.length === 1,
      10000,
      'Synthetic browser-automation job was not consumed'
    );
    expect(processed[0].data.project_id).toBe('project-synthetic');
    expect(processed[0].result).toEqual({ ok: true, uploadId: 'upload-synthetic' });
  });

  test('form-automation jobs keep the existing job name and payload shape', async () => {
    jobQueue = loadJobQueue();
    await jobQueue.initialize();
    await jobQueue.automationQueue.empty();

    const processed = [];
    startNamedProcessor(jobQueue.automationQueue, 'form-automation', async job => {
      const result = { formId: job.data.form_record.id, itemType: job.data.item_type };
      processed.push({ data: job.data, result });
      return result;
    });
    await waitForBlockingClient(jobQueue.automationQueue);

    await jobQueue.addAutomationJob({
      type: 'form_automation',
      project_id: 'project-synthetic',
      user_id: 'user-synthetic',
      form_record: { id: 'form-1' },
      item_type: 'panel',
      positioning: { x: 1 },
    });

    await waitForCondition(
      () => processed.length === 1,
      10000,
      'Synthetic form-automation job was not consumed'
    );
    expect(processed[0].result).toEqual({ formId: 'form-1', itemType: 'panel' });
    expect(processed[0].data.type).toBe('form_automation');
    expect(processed[0].data.form_record.id).toBe('form-1');
    expect(processed[0].data.positioning).toEqual({ x: 1 });
  });

  test('two worker consumers can share the isolated queue without sharing one blocking client', async () => {
    const queueA = new Queue('browser-automation', {
      redis: { host: '127.0.0.1', port: redis.port },
    });
    const queueB = new Queue('browser-automation', {
      redis: { host: '127.0.0.1', port: redis.port },
    });
    await queueA.empty();

    expect(queueA.bclient).not.toBe(queueB.bclient);

    const seen = [];
    startNamedProcessor(queueA, 'browser-automation', async job => {
      seen.push(`a:${job.id}`);
      return { worker: 'a' };
    });
    startNamedProcessor(queueB, 'browser-automation', async job => {
      seen.push(`b:${job.id}`);
      return { worker: 'b' };
    });
    await waitForBlockingClient(queueA);
    await waitForBlockingClient(queueB);

    await queueA.add('browser-automation', { type: 'defect_automation', upload_id: 'one' });
    await queueA.add('browser-automation', { type: 'defect_automation', upload_id: 'two' });
    await waitForCondition(
      () => seen.length === 2,
      10000,
      'Two worker consumers did not finish both synthetic jobs'
    );

    expect(seen).toHaveLength(2);
    await queueA.close(true);
    await queueB.close(true);
  });

  test('start-worker.js still registers browser-automation and form-automation processors', () => {
    const source = require('fs').readFileSync(
      path.join(ROOT, 'backend/workers/start-worker.js'),
      'utf8'
    );
    expect(source).toMatch(/process\('browser-automation'/);
    expect(source).toMatch(/process\('form-automation'/);
    expect(source).toMatch(/verifyConsumerConnections/);
    expect(source).toMatch(/SIGTERM/);
    expect(source).toMatch(/SIGINT/);
  });

  test('graceful worker shutdown exits 0 on SIGTERM after Redis is ready', async () => {
    const workerPath = path.join(ROOT, 'backend/workers/start-worker.js');
    const child = spawn(process.execPath, [workerPath], {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: 'test',
        REDIS_URL: redis.url,
        DATABASE_URL: 'postgresql://redis_worker_mock:unused@127.0.0.1:1/redis_worker_mock',
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_ANON_KEY: 'synthetic-anon-key',
        SUPABASE_KEY: 'synthetic-anon-key',
        LOG_LEVEL: 'info',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => {
      stdout += String(chunk);
    });
    child.stderr.on('data', chunk => {
      stderr += String(chunk);
    });

    const ready = await new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), 15000);
      const check = () => {
        if (
          `${stdout}\n${stderr}`.includes('Automation worker started and ready to process jobs')
        ) {
          clearTimeout(timer);
          resolve(true);
        }
      };
      child.stdout.on('data', check);
      child.stderr.on('data', check);
      child.on('exit', () => {
        clearTimeout(timer);
        resolve(false);
      });
    });

    expect(ready).toBe(true);
    child.kill('SIGTERM');

    const exitCode = await new Promise(resolve => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve(null);
      }, 8000);
      child.on('exit', code => {
        clearTimeout(timer);
        resolve(code);
      });
    });

    expect(exitCode).toBe(0);
  });
});
