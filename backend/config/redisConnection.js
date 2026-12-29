'use strict';

const CONNECTION_DESTINATION_KEYS = [
  'host',
  'port',
  'path',
  'db',
  'username',
  'password',
  'tls',
  'family',
];

const LOCAL_REDIS_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function isProductionRuntime() {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
}

function allowsLocalRedisFallback() {
  if (process.env.REDIS_ALLOW_LOCALHOST === '1') {
    return true;
  }
  const nodeEnv = process.env.NODE_ENV || 'development';
  return nodeEnv === 'development' || nodeEnv === 'test';
}

const REDIS_RETRY_BASE_DELAY_MS = 200;
const REDIS_RETRY_MAX_DELAY_MS = 10000;

function redisRetryStrategy(times) {
  // Reconnect indefinitely so a recovered Redis is picked up without a restart.
  const exponent = Math.min(Math.max(times - 1, 0), 10);
  return Math.min(REDIS_RETRY_BASE_DELAY_MS * 2 ** exponent, REDIS_RETRY_MAX_DELAY_MS);
}

function baseClientOptions() {
  return {
    connectTimeout: 5000,
    // Bull waits for the ready event and does not call connect() on lazy clients.
    lazyConnect: false,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    retryStrategy: redisRetryStrategy,
  };
}

function decodeRedisCredential(value) {
  try {
    return decodeURIComponent(value);
  } catch (error) {
    return value;
  }
}

function parseDatabaseNumber(pathname) {
  const raw = String(pathname || '').replace(/^\//, '');
  if (!raw) {
    return 0;
  }
  if (/^\d+$/.test(raw)) {
    return Number.parseInt(raw, 10);
  }
  // Isolated test sentinels use a non-numeric path label. Treat those as DB 0.
  return 0;
}

function parseRedisUrl(redisUrl) {
  if (typeof redisUrl !== 'string' || redisUrl.trim() === '') {
    throw new Error('REDIS_URL is empty');
  }

  let parsed;
  try {
    parsed = new URL(redisUrl);
  } catch (error) {
    throw new Error('REDIS_URL is not a valid URL');
  }

  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
    throw new Error('REDIS_URL must use redis:// or rediss://');
  }
  if (!parsed.hostname) {
    throw new Error('REDIS_URL is missing a hostname');
  }

  const port = Number.parseInt(parsed.port || '6379', 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('REDIS_URL port is invalid');
  }

  const config = {
    host: parsed.hostname,
    port,
    db: parseDatabaseNumber(parsed.pathname),
    ...baseClientOptions(),
  };

  if (parsed.username) {
    config.username = decodeRedisCredential(parsed.username);
  }
  if (parsed.password) {
    config.password = decodeRedisCredential(parsed.password);
  }
  if (parsed.protocol === 'rediss:') {
    config.tls = {};
  }

  return config;
}

function resolveRedisConnectionConfig() {
  if (process.env.REDIS_URL) {
    return parseRedisUrl(process.env.REDIS_URL);
  }

  if (isProductionRuntime() || !allowsLocalRedisFallback()) {
    throw new Error('REDIS_URL is required in production');
  }

  const host = process.env.REDIS_HOST || '127.0.0.1';
  if (LOCAL_REDIS_HOSTS.has(host) && !allowsLocalRedisFallback()) {
    throw new Error('Local Redis is permitted only in development or isolated test environments');
  }

  const port = Number.parseInt(process.env.REDIS_PORT || '6379', 10);
  const db = Number.parseInt(process.env.REDIS_DB || '0', 10);
  const config = {
    host,
    port: Number.isInteger(port) ? port : 6379,
    db: Number.isInteger(db) ? db : 0,
    ...baseClientOptions(),
  };

  if (process.env.REDIS_USERNAME) {
    config.username = process.env.REDIS_USERNAME;
  }
  if (process.env.REDIS_PASSWORD) {
    config.password = process.env.REDIS_PASSWORD;
  }
  if (process.env.REDIS_TLS === '1' || process.env.REDIS_TLS === 'true') {
    config.tls = {};
  }

  return config;
}

/**
 * Resolve the shared Redis connection as a URL for consumers that only accept one.
 * Returns null when Redis is unconfigured or invalid in this runtime.
 */
function resolveRedisConnectionUrl() {
  let config;
  try {
    config = resolveRedisConnectionConfig();
  } catch (error) {
    return null;
  }

  const scheme = config.tls ? 'rediss' : 'redis';
  const host =
    config.host.includes(':') && !config.host.startsWith('[') ? `[${config.host}]` : config.host;
  let auth = '';
  if (config.username || config.password) {
    const username = encodeURIComponent(config.username || '');
    const password = config.password ? `:${encodeURIComponent(config.password)}` : '';
    auth = `${username}${password}@`;
  }
  return `${scheme}://${auth}${host}:${config.port}/${config.db}`;
}

function mergeBullRedisOptions(authoritativeConfig, type, redisOpts) {
  const incoming = redisOpts && typeof redisOpts === 'object' ? { ...redisOpts } : {};

  for (const key of CONNECTION_DESTINATION_KEYS) {
    delete incoming[key];
  }

  const authoritative =
    authoritativeConfig && typeof authoritativeConfig === 'object'
      ? { ...authoritativeConfig }
      : {};

  const merged = {
    ...incoming,
    ...authoritative,
  };

  if (type === 'subscriber' || type === 'bclient') {
    merged.maxRetriesPerRequest = null;
    merged.enableReadyCheck = false;
  }

  return merged;
}

function sanitizeRedisConfigForLog(config) {
  if (!config || typeof config !== 'object') {
    return { redisConfigured: Boolean(config) };
  }

  return {
    host: config.host || null,
    port: config.port || null,
    db: config.db,
    tls: Boolean(config.tls),
    hasUsername: Boolean(config.username),
    hasPassword: Boolean(config.password),
  };
}

function assertRedisUrlIfPresent(redisUrl) {
  if (redisUrl === null || redisUrl === undefined || redisUrl === '') {
    return;
  }
  parseRedisUrl(redisUrl);
}

module.exports = {
  CONNECTION_DESTINATION_KEYS,
  LOCAL_REDIS_HOSTS,
  isProductionRuntime,
  allowsLocalRedisFallback,
  redisRetryStrategy,
  parseRedisUrl,
  resolveRedisConnectionConfig,
  resolveRedisConnectionUrl,
  mergeBullRedisOptions,
  sanitizeRedisConfigForLog,
  assertRedisUrlIfPresent,
};
