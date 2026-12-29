'use strict';

const path = require('path');
const { startIsolatedRedis, assertIsolatedRedisUrl } = require('./helpers/isolated-redis');

function loadJobQueue() {
  const jobQueuePath = path.resolve(__dirname, '../../backend/services/jobQueue.js');
  delete require.cache[require.resolve(jobQueuePath)];
  delete require.cache[require.resolve('../../backend/config/redisConnection.js')];
  return require(jobQueuePath);
}

describe('JobQueue Redis clients against isolated Redis', () => {
  let redis;
  let jobQueue;

  beforeAll(async () => {
    redis = await startIsolatedRedis();
    assertIsolatedRedisUrl(redis.url);
  });

  afterAll(async () => {
    if (jobQueue) {
      await jobQueue.close();
    }
    if (redis) {
      await redis.stop();
    }
  });

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    process.env.REDIS_URL = redis.url;
    process.env.LOG_LEVEL = 'error';
    jobQueue = loadJobQueue();
  });

  afterEach(async () => {
    if (jobQueue) {
      await jobQueue.close();
      jobQueue = null;
    }
  });

  test('primary, subscriber, and blocking clients use the configured host and stay distinct', async () => {
    await jobQueue.initialize();
    await jobQueue.verifyConsumerConnections();

    const queue = jobQueue.automationQueue;
    expect(queue.client).toBeTruthy();
    expect(queue.eclient).toBeTruthy();
    expect(queue.bclient).toBeTruthy();
    expect(queue.eclient).not.toBe(queue.client);
    expect(queue.bclient).not.toBe(queue.client);
    expect(queue.bclient).not.toBe(queue.eclient);

    expect(queue.client.options.host).toBe('127.0.0.1');
    expect(queue.eclient.options.host).toBe('127.0.0.1');
    expect(queue.bclient.options.host).toBe('127.0.0.1');
    expect(queue.client.options.port).toBe(redis.port);
    expect(queue.eclient.options.port).toBe(redis.port);
    expect(queue.bclient.options.port).toBe(redis.port);
    expect(queue.eclient.options.maxRetriesPerRequest).toBeNull();
    expect(queue.bclient.options.maxRetriesPerRequest).toBeNull();
    expect(queue.eclient.options.enableReadyCheck).toBe(false);
    expect(queue.bclient.options.enableReadyCheck).toBe(false);
  });

  test('Bull localhost defaults do not redirect the blocking client away from REDIS_URL', async () => {
    await jobQueue.initialize();
    const merged = jobQueue.mergeBullRedisOptions('bclient', {
      host: '127.0.0.1',
      port: 6379,
      enableReadyCheck: false,
    });
    expect(merged.port).toBe(redis.port);
    expect(jobQueue.automationQueue.bclient.options.port).toBe(redis.port);
    expect(jobQueue.automationQueue.bclient.options.port).not.toBe(6379);
  });

  test('initialization failure cleans up partial Redis clients', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:1/0';
    jobQueue = loadJobQueue();

    await expect(jobQueue.initialize()).rejects.toThrow();
    expect(jobQueue.automationQueue).toBeNull();
    expect(jobQueue.redisClient).toBeNull();
    expect(jobQueue.extraRedisClients).toEqual([]);
  });

  test('temporary Redis interruption recovers after the isolated server returns', async () => {
    await jobQueue.initialize();
    await jobQueue.verifyConsumerConnections();

    const port = redis.port;
    const client = jobQueue.redisClient;
    jobQueue.readyWaitMs = 150;
    const closed = new Promise(resolve => {
      client.once('close', () => {
        resolve();
      });
    });
    await redis.stop();
    await closed;

    await expect(
      jobQueue.addAutomationJob({ project_id: 'during-outage', upload_id: 'x' })
    ).rejects.toMatchObject({ code: 'REDIS_UNAVAILABLE' });
    await expect(jobQueue.getJob('missing')).rejects.toMatchObject({ code: 'REDIS_UNAVAILABLE' });

    redis = await startIsolatedRedis({ port });
    jobQueue.readyWaitMs = 15000;
    await jobQueue.waitForRedisReady(client);

    expect(jobQueue.redisClient).toBe(client);
    await jobQueue.verifyConsumerConnections();
    expect(await jobQueue.redisClient.ping()).toBe('PONG');
  });
});
