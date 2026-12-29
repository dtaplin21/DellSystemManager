'use strict';

const {
  parseRedisUrl,
  resolveRedisConnectionConfig,
  mergeBullRedisOptions,
} = require('../../backend/config/redisConnection');

describe('Redis URL parsing and authoritative merge', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  test('parses a production redis:// URL with host, port, and database', () => {
    const config = parseRedisUrl('redis://red-internal.example:6379/2');
    expect(config.host).toBe('red-internal.example');
    expect(config.port).toBe(6379);
    expect(config.db).toBe(2);
    expect(config.tls).toBeUndefined();
  });

  test('parses an internal Render-style Redis hostname', () => {
    const config = parseRedisUrl('redis://red-abc123:6379');
    expect(config.host).toBe('red-abc123');
    expect(config.port).toBe(6379);
    expect(config.db).toBe(0);
  });

  test('parses external TLS rediss:// configuration', () => {
    const config = parseRedisUrl('rediss://oregon-redis.example.com:6380/0');
    expect(config.host).toBe('oregon-redis.example.com');
    expect(config.port).toBe(6380);
    expect(config.tls).toEqual({});
  });

  test('decodes URL-encoded username and password', () => {
    const config = parseRedisUrl('redis://queue%40user:p%40ss%3Aword@127.0.0.1:6379/0');
    expect(config.username).toBe('queue@user');
    expect(config.password).toBe('p@ss:word');
  });

  test('Bull default localhost options cannot override the configured host', () => {
    const authoritative = parseRedisUrl('redis://red-internal.example:6380/1');
    const merged = mergeBullRedisOptions(authoritative, 'bclient', {
      host: '127.0.0.1',
      port: 6379,
      db: 0,
      enableReadyCheck: false,
    });

    expect(merged.host).toBe('red-internal.example');
    expect(merged.port).toBe(6380);
    expect(merged.db).toBe(1);
    expect(merged.maxRetriesPerRequest).toBeNull();
    expect(merged.enableReadyCheck).toBe(false);
  });

  test('subscriber and blocking clients keep Bull-compatible retry settings', () => {
    const authoritative = parseRedisUrl('redis://red-internal.example:6379/0');
    const subscriber = mergeBullRedisOptions(authoritative, 'subscriber', {
      host: '127.0.0.1',
      port: 6379,
    });
    const bclient = mergeBullRedisOptions(authoritative, 'bclient', {
      host: '127.0.0.1',
      port: 6379,
    });

    expect(subscriber.host).toBe('red-internal.example');
    expect(bclient.host).toBe('red-internal.example');
    expect(subscriber.maxRetriesPerRequest).toBeNull();
    expect(bclient.maxRetriesPerRequest).toBeNull();
    expect(subscriber.enableReadyCheck).toBe(false);
    expect(bclient.enableReadyCheck).toBe(false);
  });

  test('missing production REDIS_URL is rejected instead of falling back to localhost', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.REDIS_URL;
    delete process.env.RENDER;
    expect(() => resolveRedisConnectionConfig()).toThrow(/REDIS_URL is required in production/);
  });

  test('invalid Redis URLs are rejected', () => {
    expect(() => parseRedisUrl('not-a-url')).toThrow(/not a valid URL/);
    expect(() => parseRedisUrl('http://127.0.0.1:6379')).toThrow(/redis:\/\/ or rediss:\/\//);
    expect(() => parseRedisUrl('redis://')).toThrow(/missing a hostname|not a valid URL/);
  });

  test('development may fall back to localhost when REDIS_URL is absent', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.REDIS_URL;
    delete process.env.REDIS_HOST;
    delete process.env.RENDER;
    const config = resolveRedisConnectionConfig();
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(6379);
  });
});
