'use strict';

const Redis = require('../../backend/node_modules/ioredis');
const { parseRedisUrl } = require('../../backend/config/redisConnection');
const { startIsolatedRedis, assertIsolatedRedisUrl } = require('./helpers/isolated-redis');

describe('Username and password handling against isolated Redis', () => {
  let redis;

  beforeAll(async () => {
    redis = await startIsolatedRedis({ password: 's3cret:value' });
    assertIsolatedRedisUrl(redis.url);
  });

  afterAll(async () => {
    if (redis) {
      await redis.stop();
    }
  });

  test('parsed password authenticates to isolated Redis', async () => {
    const config = parseRedisUrl(redis.url);
    expect(config.password).toBe('s3cret:value');
    expect(config.host).toBe('127.0.0.1');

    const client = new Redis({
      ...config,
      lazyConnect: true,
    });
    await client.connect();
    expect(await client.ping()).toBe('PONG');
    await client.quit();
  });
});
