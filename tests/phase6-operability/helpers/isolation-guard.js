'use strict';

/**
 * Fail-closed isolation guard for Phase 6 client honesty and operability tests.
 * These tests must never open a production, shared, or unverified database,
 * Redis, Stripe account, object store, or live customer host.
 */

const fs = require('fs');
const path = require('path');

const SENTINEL_HOST = 'phase6-operability.invalid';
const SENTINEL_DB = 'phase6_operability_disposable_mock';
const SENTINEL_DATABASE_URL =
  'postgresql://phase6_operability_mock:unused@127.0.0.1:1/' + SENTINEL_DB;
const SENTINEL_SUPABASE_URL = 'https://phase6-operability.example.test';
const SENTINEL_REDIS_URL = 'redis://127.0.0.1:1/phase6_operability_disposable_mock';
const SYNTHETIC_SERVICE_ROLE_KEY = 'synthetic-phase6-operability-service-role-not-a-real-key';
const SYNTHETIC_ANON_KEY = 'synthetic-phase6-operability-anon-not-a-real-key';
const SYNTHETIC_STRIPE_SECRET = 'sk_test_synthetic_phase6_not_a_real_key';
const SYNTHETIC_STRIPE_WEBHOOK_SECRET = 'whsec_synthetic_phase6_not_a_real_secret';
const SYNTHETIC_ACCESS_TOKEN = 'synthetic-phase6-access-token-not-a-real-secret';

const FORBIDDEN_HOST_MARKERS = [
  'supabase.co',
  'supabase.com',
  'neon.tech',
  'amazonaws.com',
  'render.com',
  'railway.app',
  'rlwy.net',
  'vercel-storage.com',
  'elephantsql.com',
  'stripe.com',
  'redis.com',
  'upstash.io',
  'redislabs.com',
];

const BLOCKED_SECRET_BASENAMES = new Set([
  '.env',
  '.env.local',
  '.env.local.backup',
  '.env.playwright',
]);

function classifyDatabaseUrl(urlString) {
  if (!urlString) {
    return { present: false, disposableSentinel: false, forbidden: false, host: null, database: null };
  }
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch (error) {
    return { present: true, disposableSentinel: false, forbidden: true, host: 'unparseable', database: null };
  }
  const host = (parsed.hostname || '').toLowerCase();
  const database = (parsed.pathname || '').replace(/^\//, '');
  const forbidden = FORBIDDEN_HOST_MARKERS.some((marker) => host.includes(marker));
  const disposableSentinel =
    host === '127.0.0.1' &&
    String(parsed.port) === '1' &&
    database === SENTINEL_DB &&
    parsed.username === 'phase6_operability_mock';
  return { present: true, disposableSentinel, forbidden, host, database, port: parsed.port };
}

function classifyRedisUrl(urlString) {
  if (!urlString) {
    return { present: false, disposableSentinel: false, forbidden: false, host: null, database: null };
  }
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch (error) {
    return { present: true, disposableSentinel: false, forbidden: true, host: 'unparseable', database: null };
  }
  const host = (parsed.hostname || '').toLowerCase();
  const database = (parsed.pathname || '').replace(/^\//, '');
  const forbidden = FORBIDDEN_HOST_MARKERS.some((marker) => host.includes(marker));
  const disposableSentinel =
    host === '127.0.0.1' &&
    String(parsed.port) === '1' &&
    database === 'phase6_operability_disposable_mock';
  return { present: true, disposableSentinel, forbidden, host, database, port: parsed.port };
}

function isBlockedSecretPath(filePath) {
  if (!filePath) return false;
  const resolved = path.resolve(String(filePath));
  const base = path.basename(resolved);
  if (BLOCKED_SECRET_BASENAMES.has(base)) return true;
  if (base === '.env.local.backup') return true;
  return (
    resolved.includes(`${path.sep}.grok${path.sep}secrets${path.sep}`) ||
    resolved.endsWith(`${path.sep}.grok${path.sep}secrets`)
  );
}

function assertSafeTestDestinations() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: NODE_ENV=production is refused for in-process tests');
  }
  const db = classifyDatabaseUrl(process.env.DATABASE_URL);
  if (!db.present) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: DATABASE_URL is unset; refusing to continue');
  }
  if (db.forbidden) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: DATABASE_URL host is a forbidden production-like destination');
  }
  if (!db.disposableSentinel) {
    throw new Error(
      'PHASE6_OPERABILITY_ISOLATION: DATABASE_URL is not the isolated mock sentinel; refusing any database connection'
    );
  }
  const redis = classifyRedisUrl(process.env.REDIS_URL);
  if (!redis.present) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: REDIS_URL is unset; refusing to continue');
  }
  if (redis.forbidden) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: REDIS_URL host is a forbidden production-like destination');
  }
  if (!redis.disposableSentinel) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: REDIS_URL is not the isolated mock sentinel');
  }
  const supabaseUrl = process.env.SUPABASE_URL || '';
  if (supabaseUrl !== SENTINEL_SUPABASE_URL) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: SUPABASE_URL is not the synthetic test URL');
  }
  if (FORBIDDEN_HOST_MARKERS.some((marker) => supabaseUrl.toLowerCase().includes(marker))) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: SUPABASE_URL is a forbidden production-like destination');
  }
  if (process.env.SUPABASE_SERVICE_ROLE_KEY !== SYNTHETIC_SERVICE_ROLE_KEY) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: refusing non-synthetic Supabase service-role credentials');
  }
  if (process.env.SUPABASE_ANON_KEY !== SYNTHETIC_ANON_KEY) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: refusing non-synthetic Supabase anon credentials');
  }
  if (process.env.STRIPE_SECRET_KEY !== SYNTHETIC_STRIPE_SECRET) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: refusing non-synthetic Stripe credentials');
  }
}

function installSyntheticEnvironment(nodeEnv) {
  process.env.NODE_ENV = nodeEnv || 'test';
  if (process.env.NODE_ENV === 'production') {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: NODE_ENV=production is refused for in-process tests');
  }
  process.env.DATABASE_URL = SENTINEL_DATABASE_URL;
  process.env.SUPABASE_DATABASE_URL = SENTINEL_DATABASE_URL;
  process.env.PGHOST = '127.0.0.1';
  process.env.PGPORT = '1';
  process.env.PGDATABASE = SENTINEL_DB;
  process.env.PGUSER = 'phase6_operability_mock';
  process.env.PGPASSWORD = 'unused';
  process.env.SUPABASE_URL = SENTINEL_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = SENTINEL_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = SYNTHETIC_SERVICE_ROLE_KEY;
  process.env.SUPABASE_KEY = SYNTHETIC_ANON_KEY;
  process.env.SUPABASE_ANON_KEY = SYNTHETIC_ANON_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = SYNTHETIC_ANON_KEY;
  process.env.JWT_SECRET = 'synthetic-phase6-operability-jwt-secret-not-for-production';
  process.env.LOG_LEVEL = process.env.PHASE6_OPERABILITY_LOG_LEVEL || 'error';
  process.env.OPENAI_API_KEY = 'synthetic-phase6-openai-not-a-real-key';
  process.env.STRIPE_SECRET_KEY = SYNTHETIC_STRIPE_SECRET;
  process.env.STRIPE_WEBHOOK_SECRET = SYNTHETIC_STRIPE_WEBHOOK_SECRET;
  process.env.STRIPE_BASIC_PRICE_ID = 'price_synthetic_basic';
  process.env.STRIPE_PREMIUM_PRICE_ID = 'price_synthetic_premium';
  process.env.REDIS_URL = SENTINEL_REDIS_URL;
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '1';
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:1';
  process.env.PYTHON_AI_SERVICE_URL = 'http://127.0.0.1:1';
  process.env.FRONTEND_URL = 'http://localhost:3000';
  process.env.NEXT_PUBLIC_BACKEND_URL = 'http://127.0.0.1:1';
  process.env.SUPABASE_CONNECTION_MODE = 'direct';
  process.env.PHASE6_OPERABILITY_ISOLATED = '1';
  delete process.env.AWS_ACCESS_KEY_ID;
  delete process.env.AWS_SECRET_ACCESS_KEY;
  delete process.env.S3_BUCKET;
  delete process.env.OBJECT_STORE_BUCKET;
  delete process.env.STORAGE_BUCKET;
  assertSafeTestDestinations();
}

function installPostgresGuard() {
  const pg = require('pg');
  if (pg.__phase6OperabilityGuarded) {
    return;
  }

  class IsolatedMockPool {
    constructor() {
      this.totalCount = 0;
      this.idleCount = 0;
      this.waitingCount = 0;
    }

    async connect() {
      const error = new Error('PHASE6_OPERABILITY_ISOLATION: refused live PostgreSQL connection');
      error.code = 'ECONNREFUSED';
      throw error;
    }

    query() {
      const error = new Error('PHASE6_OPERABILITY_ISOLATION: refused live PostgreSQL query');
      error.code = 'ECONNREFUSED';
      return Promise.reject(error);
    }

    async end() {}

    on() {
      return this;
    }
  }

  pg.Pool = IsolatedMockPool;
  pg.__phase6OperabilityGuarded = true;
}

function installNetworkGuard() {
  if (global.__phase6OperabilityNetworkGuarded) {
    return;
  }

  const net = require('net');
  const originalConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function guardedConnect(...args) {
    const options = typeof args[0] === 'object' && args[0] !== null ? args[0] : { port: args[0], host: args[1] };
    const host = String(options.host || options.hostname || 'localhost').toLowerCase();
    const port = Number(options.port);
    const local = host === '127.0.0.1' || host === 'localhost' || host === '::1';
    if (!local) {
      throw new Error('PHASE6_OPERABILITY_ISOLATION: refused outbound network connection to non-local host');
    }
    if (port === 1) {
      const error = new Error('PHASE6_OPERABILITY_ISOLATION: sentinel port 1 is unreachable');
      error.code = 'ECONNREFUSED';
      throw error;
    }
    return originalConnect.apply(this, args);
  };

  const originalFetch = global.fetch;
  if (typeof originalFetch === 'function' && !global.__phase6OperabilityFetchGuarded) {
    global.fetch = async (url, options) => {
      const href = String(url);
      let hostname = '';
      try {
        hostname = new URL(href, 'http://127.0.0.1').hostname.toLowerCase();
      } catch (error) {
        hostname = href.toLowerCase();
      }
      const local = hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
      if (!local) {
        throw new Error('PHASE6_OPERABILITY_ISOLATION: refused outbound fetch to non-local host');
      }
      return originalFetch(url, options);
    };
    global.__phase6OperabilityOriginalFetch = originalFetch;
    global.__phase6OperabilityFetchGuarded = true;
  }

  global.__phase6OperabilityNetworkGuarded = true;
}

function installDotenvGuard() {
  if (global.__phase6OperabilityDotenvGuarded) {
    return;
  }
  const dotenv = require('dotenv');
  dotenv.config = function guardedDotenvConfig() {
    return { parsed: {} };
  };
  dotenv.configDotenv = dotenv.config;
  dotenv.__phase6OperabilityGuarded = true;
  global.__phase6OperabilityDotenvGuarded = true;
}

function wrapFsMethod(fsModule, methodName) {
  const original = fsModule[methodName];
  if (typeof original !== 'function' || original.__phase6OperabilityGuarded) {
    return;
  }
  function guarded(...args) {
    if (isBlockedSecretPath(args[0])) {
      throw new Error('PHASE6_OPERABILITY_ISOLATION: refused opening a secret environment or credentials file');
    }
    return original.apply(this, args);
  }
  guarded.__phase6OperabilityGuarded = true;
  fsModule[methodName] = guarded;
}

function installSecretFileGuard() {
  if (global.__phase6OperabilitySecretFileGuarded) {
    return;
  }
  ['readFileSync', 'readFile', 'createReadStream', 'openSync', 'open'].forEach((methodName) => {
    wrapFsMethod(fs, methodName);
  });
  if (fs.promises) {
    wrapFsMethod(fs.promises, 'readFile');
    wrapFsMethod(fs.promises, 'open');
  }
  global.__phase6OperabilitySecretFileGuarded = true;
}

function assertIsolatedHarness() {
  if (process.env.PHASE6_OPERABILITY_ISOLATED !== '1') {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: run these tests with --config tests/phase6-operability/jest.config.js');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: synthetic identity is disabled in production');
  }
  assertSafeTestDestinations();
}

function buildProductionUploadChildEnv() {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    NODE_ENV: 'production',
    DATABASE_URL: SENTINEL_DATABASE_URL,
    SUPABASE_DATABASE_URL: SENTINEL_DATABASE_URL,
    PGHOST: '127.0.0.1',
    PGPORT: '1',
    PGDATABASE: SENTINEL_DB,
    PGUSER: 'phase6_operability_mock',
    PGPASSWORD: 'unused',
    SUPABASE_URL: SENTINEL_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: SYNTHETIC_SERVICE_ROLE_KEY,
    SUPABASE_KEY: SYNTHETIC_ANON_KEY,
    SUPABASE_ANON_KEY: SYNTHETIC_ANON_KEY,
    JWT_SECRET: 'synthetic-phase6-operability-jwt-secret-not-for-production',
    LOG_LEVEL: 'error',
    OPENAI_API_KEY: 'synthetic-phase6-openai-not-a-real-key',
    STRIPE_SECRET_KEY: SYNTHETIC_STRIPE_SECRET,
    STRIPE_WEBHOOK_SECRET: SYNTHETIC_STRIPE_WEBHOOK_SECRET,
    REDIS_URL: SENTINEL_REDIS_URL,
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: '1',
    AI_SERVICE_URL: 'http://127.0.0.1:1',
    FRONTEND_URL: 'http://localhost:3000',
    SUPABASE_CONNECTION_MODE: 'direct',
    STORAGE_REQUIRE_DURABLE: '1',
    PHASE6_OPERABILITY_CHILD: '1',
    PHASE6_OPERABILITY_ISOLATED: '1',
    NODE_PATH: path.resolve(__dirname, '../../../backend/node_modules'),
  };
}

module.exports = {
  SENTINEL_HOST,
  SENTINEL_DB,
  SENTINEL_DATABASE_URL,
  SENTINEL_SUPABASE_URL,
  SENTINEL_REDIS_URL,
  SYNTHETIC_SERVICE_ROLE_KEY,
  SYNTHETIC_ANON_KEY,
  SYNTHETIC_STRIPE_SECRET,
  SYNTHETIC_STRIPE_WEBHOOK_SECRET,
  SYNTHETIC_ACCESS_TOKEN,
  FORBIDDEN_HOST_MARKERS,
  classifyDatabaseUrl,
  classifyRedisUrl,
  assertSafeTestDestinations,
  installSyntheticEnvironment,
  installPostgresGuard,
  installNetworkGuard,
  installDotenvGuard,
  installSecretFileGuard,
  assertIsolatedHarness,
  isBlockedSecretPath,
  buildProductionUploadChildEnv,
};
