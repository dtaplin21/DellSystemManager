'use strict';

/**
 * Fail-closed isolation guard for Phase 2 authorization tests.
 * These tests must never open a production, shared, or unverified database.
 */

const SENTINEL_HOST = 'phase2-authz.invalid';
const SENTINEL_DB = 'phase2_authz_disposable_mock';
const SENTINEL_DATABASE_URL =
  'postgresql://phase2_authz_mock:unused@127.0.0.1:1/' + SENTINEL_DB;
const SENTINEL_SUPABASE_URL = 'https://phase2-authz.example.test';
const SENTINEL_REDIS_URL = 'redis://127.0.0.1:1/phase2_authz_disposable_mock';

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
];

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
    parsed.username === 'phase2_authz_mock';
  return { present: true, disposableSentinel, forbidden, host, database, port: parsed.port };
}

function assertSafeTestDestinations() {
  const db = classifyDatabaseUrl(process.env.DATABASE_URL);
  if (!db.present) {
    throw new Error('PHASE2_AUTHZ_ISOLATION: DATABASE_URL is unset; refusing to continue');
  }
  if (db.forbidden) {
    throw new Error('PHASE2_AUTHZ_ISOLATION: DATABASE_URL host is a forbidden production-like destination');
  }
  if (!db.disposableSentinel) {
    throw new Error(
      'PHASE2_AUTHZ_ISOLATION: DATABASE_URL is not the isolated mock sentinel; refusing any database connection'
    );
  }
  const supabaseUrl = process.env.SUPABASE_URL || '';
  if (supabaseUrl !== SENTINEL_SUPABASE_URL && supabaseUrl !== 'https://phase1-authz.example.test') {
    throw new Error('PHASE2_AUTHZ_ISOLATION: SUPABASE_URL is not the synthetic test URL');
  }
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (
    serviceKey !== 'synthetic-phase2-authz-not-a-real-key' &&
    serviceKey !== 'synthetic-phase1-authz-not-a-real-key'
  ) {
    throw new Error('PHASE2_AUTHZ_ISOLATION: refusing non-synthetic Supabase credentials');
  }
}

function installSyntheticEnvironment(nodeEnv) {
  process.env.NODE_ENV = nodeEnv || 'test';
  process.env.DATABASE_URL = SENTINEL_DATABASE_URL;
  process.env.SUPABASE_DATABASE_URL = SENTINEL_DATABASE_URL;
  process.env.PGHOST = '127.0.0.1';
  process.env.PGPORT = '1';
  process.env.PGDATABASE = SENTINEL_DB;
  process.env.PGUSER = 'phase2_authz_mock';
  process.env.PGPASSWORD = 'unused';
  process.env.SUPABASE_URL = SENTINEL_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = SENTINEL_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-phase2-authz-not-a-real-key';
  process.env.SUPABASE_KEY = 'synthetic-phase2-authz-anon-not-a-real-key';
  process.env.SUPABASE_ANON_KEY = 'synthetic-phase2-authz-anon-not-a-real-key';
  process.env.JWT_SECRET = 'synthetic-phase2-authz-jwt-secret-not-for-production';
  process.env.LOG_LEVEL = process.env.PHASE2_AUTHZ_LOG_LEVEL || 'debug';
  process.env.RATE_LIMIT_MAX = '10000';
  process.env.OPENAI_API_KEY = 'synthetic-phase2-openai-not-a-real-key';
  process.env.STRIPE_SECRET_KEY = 'sk_test_synthetic_phase2_not_a_real_key';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_synthetic_phase2_not_a_real_secret';
  process.env.STRIPE_BASIC_PRICE_ID = 'price_synthetic_basic';
  process.env.STRIPE_PREMIUM_PRICE_ID = 'price_synthetic_premium';
  process.env.REDIS_URL = SENTINEL_REDIS_URL;
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '1';
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:1';
  process.env.PYTHON_AI_SERVICE_URL = 'http://127.0.0.1:1';
  process.env.USE_PYTHON_AI_SERVICE = 'true';
  process.env.FRONTEND_URL = 'http://localhost:3000';
  process.env.MCP_MODE = 'internal';
  process.env.MCP_INTERNAL_AUTH = 'true';
  process.env.MCP_ALLOWED_EMAILS = 'internal-mcp@example.test';
  process.env.BROWSER_ALLOWED_DOMAINS = '';
  assertSafeTestDestinations();
}

function installPostgresGuard() {
  const pg = require('pg');
  if (pg.__phase2AuthzGuarded) {
    return;
  }

  class IsolatedMockPool {
    constructor() {
      this.totalCount = 0;
      this.idleCount = 0;
      this.waitingCount = 0;
    }

    async connect() {
      const { getRuntime } = require('./mock-boundary');
      return getRuntime().dbExports.pool.connect();
    }

    query(sql, params) {
      const { getRuntime } = require('./mock-boundary');
      return getRuntime().dbExports.pool.query(sql, params);
    }

    async end() {}

    on() {
      return this;
    }
  }

  pg.Pool = IsolatedMockPool;
  pg.__phase2AuthzGuarded = true;
}

function installNetworkGuard() {
  if (global.__phase2AuthzNetworkGuarded) {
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
      throw new Error('PHASE2_AUTHZ_ISOLATION: refused outbound network connection to non-local host');
    }
    if (port === 1) {
      const error = new Error('PHASE2_AUTHZ_ISOLATION: sentinel port 1 is unreachable');
      error.code = 'ECONNREFUSED';
      throw error;
    }
    return originalConnect.apply(this, args);
  };

  global.__phase2AuthzNetworkGuarded = true;
}

module.exports = {
  SENTINEL_HOST,
  SENTINEL_DB,
  SENTINEL_DATABASE_URL,
  SENTINEL_SUPABASE_URL,
  SENTINEL_REDIS_URL,
  FORBIDDEN_HOST_MARKERS,
  classifyDatabaseUrl,
  assertSafeTestDestinations,
  installSyntheticEnvironment,
  installPostgresGuard,
  installNetworkGuard,
};
