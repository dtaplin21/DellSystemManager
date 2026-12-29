'use strict';

const fs = require('fs');
const path = require('path');
const {
  redisRetryStrategy,
  resolveRedisConnectionUrl,
  parseRedisUrl,
} = require('../../backend/config/redisConnection');
const { startIsolatedRedis, assertIsolatedRedisUrl } = require('./helpers/isolated-redis');

const ROOT = path.resolve(__dirname, '../..');

function loadJobQueue() {
  const jobQueuePath = path.resolve(ROOT, 'backend/services/jobQueue.js');
  delete require.cache[require.resolve(jobQueuePath)];
  return require(jobQueuePath);
}

async function waitUntil(predicate, timeoutMs, message) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) {
      return;
    }
    await new Promise(resolve => {
      setTimeout(resolve, 25);
    });
  }
  throw new Error(message);
}

describe('Redis recovery and job retention', () => {
  let redis;
  let jobQueue;
  const originalEnv = { ...process.env };

  beforeEach(async () => {
    redis = await startIsolatedRedis();
    assertIsolatedRedisUrl(redis.url);
    process.env.NODE_ENV = 'test';
    process.env.REDIS_URL = redis.url;
    process.env.LOG_LEVEL = 'error';
    jobQueue = loadJobQueue();
  });

  afterEach(async () => {
    await jobQueue.close();
    if (redis) {
      await redis.stop();
    }
    process.env = { ...originalEnv };
  });

  test('reconnect strategy never gives up and stays capped', () => {
    expect(redisRetryStrategy(1)).toBe(200);
    for (const attempt of [9, 50, 10000]) {
      const delay = redisRetryStrategy(attempt);
      expect(delay).toBeGreaterThan(0);
      expect(delay).toBeLessThanOrEqual(10000);
    }
  });

  test('background recovery initializes the queue once Redis returns', async () => {
    const port = redis.port;
    await redis.stop();
    redis = null;

    await expect(jobQueue.initialize()).rejects.toThrow();
    expect(jobQueue.startRecovery()).toBe(true);

    redis = await startIsolatedRedis({ port });
    await waitUntil(() => Boolean(jobQueue.automationQueue), 10000, 'Queue did not recover');
    const queued = await jobQueue.addAutomationJob({ project_id: 'recovered', upload_id: 'u1' });
    expect(queued.status).toBe('queued');
    expect(jobQueue.recoveryEnabled).toBe(false);
  });

  test('enqueue initializes the queue on demand and schedules recovery when Redis is down', async () => {
    await redis.stop();
    redis = null;
    await expect(
      jobQueue.addAutomationJob({ project_id: 'down', upload_id: 'u2' })
    ).rejects.toMatchObject({ code: 'REDIS_UNAVAILABLE' });
    expect(jobQueue.recoveryEnabled).toBe(true);
    await jobQueue.close();
    expect(jobQueue.recoveryHandle).toBeNull();
  });

  test('missing production Redis configuration is not retried', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.REDIS_URL;
    expect(jobQueue.startRecovery()).toBe(false);
    expect(resolveRedisConnectionUrl()).toBeNull();
  });

  test('closing the queue during an outage does not hang', async () => {
    await jobQueue.initialize();
    await jobQueue.verifyConsumerConnections();
    await redis.stop();
    redis = null;
    await waitUntil(() => jobQueue.redisClient.status !== 'ready', 3000, 'Outage not observed');
    await jobQueue.close();
    expect(jobQueue.automationQueue).toBeNull();
  });

  test('completed jobs stay queryable with the completed state', async () => {
    const queue = await jobQueue.initialize();
    queue.process('browser-automation', () => Promise.resolve({ ok: true })).catch(() => {});

    const queued = await jobQueue.addAutomationJob({ project_id: 'retained', upload_id: 'u3' });
    await waitUntil(
      async () => {
        const job = await jobQueue.getJob(queued.jobId);
        return job && job.state === 'completed';
      },
      10000,
      'Completed state was not reported'
    );

    const job = await jobQueue.getJob(queued.jobId);
    expect(job.returnvalue).toEqual({ ok: true });
    const [listed] = await jobQueue.getJobsByProject('retained');
    expect(listed.state).toBe('completed');
  });

  test('MCP rate limiting uses the shared Redis configuration', () => {
    process.env.REDIS_URL = 'rediss://user:p%40ss@red-internal.example:6380/2';
    const parsed = parseRedisUrl(resolveRedisConnectionUrl());
    expect(parsed).toMatchObject({
      host: 'red-internal.example',
      port: 6380,
      db: 2,
      username: 'user',
      password: 'p@ss',
      tls: {},
    });

    for (const file of ['config-wrapper.js', 'config-wrapper.cjs', 'config.js']) {
      const source = fs.readFileSync(path.join(ROOT, 'backend/mcp', file), 'utf8');
      expect(source).toContain('url: resolveRedisConnectionUrl()');
      expect(source).not.toContain('redis://localhost:6379');
    }
  });
});
