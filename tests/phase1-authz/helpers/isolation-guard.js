'use strict';

/**
 * Fail-closed isolation guard for Phase 1 authorization tests.
 * These tests must never open a production, shared, or unverified database.
 */

const SENTINEL_HOST = 'phase1-authz.invalid';
const SENTINEL_DB = 'phase1_authz_disposable_mock';
const SENTINEL_DATABASE_URL =
  'postgresql://phase1_authz_mock:unused@127.0.0.1:1/' + SENTINEL_DB;
const SENTINEL_SUPABASE_URL = 'https://phase1-authz.example.test';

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
    parsed.username === 'phase1_authz_mock';
  return { present: true, disposableSentinel, forbidden, host, database, port: parsed.port };
}

function assertSafeTestDestinations() {
  const db = classifyDatabaseUrl(process.env.DATABASE_URL);
  if (!db.present) {
    throw new Error('PHASE1_AUTHZ_ISOLATION: DATABASE_URL is unset; refusing to continue');
  }
  if (db.forbidden) {
    throw new Error('PHASE1_AUTHZ_ISOLATION: DATABASE_URL host is a forbidden production-like destination');
  }
  if (!db.disposableSentinel) {
    throw new Error(
      'PHASE1_AUTHZ_ISOLATION: DATABASE_URL is not the isolated mock sentinel; refusing any database connection'
    );
  }
  const supabaseUrl = process.env.SUPABASE_URL || '';
  if (supabaseUrl !== SENTINEL_SUPABASE_URL) {
    throw new Error('PHASE1_AUTHZ_ISOLATION: SUPABASE_URL is not the synthetic test URL');
  }
  if (process.env.SUPABASE_SERVICE_ROLE_KEY !== 'synthetic-phase1-authz-not-a-real-key') {
    throw new Error('PHASE1_AUTHZ_ISOLATION: refusing non-synthetic Supabase credentials');
  }
}

function installSyntheticEnvironment(nodeEnv) {
  process.env.NODE_ENV = nodeEnv || 'test';
  process.env.DATABASE_URL = SENTINEL_DATABASE_URL;
  process.env.SUPABASE_DATABASE_URL = SENTINEL_DATABASE_URL;
  process.env.PGHOST = '127.0.0.1';
  process.env.PGPORT = '1';
  process.env.PGDATABASE = SENTINEL_DB;
  process.env.PGUSER = 'phase1_authz_mock';
  process.env.PGPASSWORD = 'unused';
  process.env.SUPABASE_URL = SENTINEL_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = SENTINEL_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-phase1-authz-not-a-real-key';
  process.env.SUPABASE_KEY = 'synthetic-phase1-authz-anon-not-a-real-key';
  process.env.SUPABASE_ANON_KEY = 'synthetic-phase1-authz-anon-not-a-real-key';
  process.env.JWT_SECRET = 'synthetic-phase1-authz-jwt-secret-not-for-production';
  process.env.LOG_LEVEL = 'error';
  process.env.RATE_LIMIT_MAX = '10000';
  assertSafeTestDestinations();
}

function installPostgresGuard() {
  const pg = require('pg');
  if (pg.__phase1AuthzGuarded) {
    return;
  }
  class ForbiddenPool {
    constructor() {
      throw new Error(
        'PHASE1_AUTHZ_ISOLATION: refused real PostgreSQL Pool construction; tests must use the in-memory mock boundary'
      );
    }
  }
  pg.Pool = ForbiddenPool;
  pg.__phase1AuthzGuarded = true;
}

module.exports = {
  SENTINEL_HOST,
  SENTINEL_DB,
  SENTINEL_DATABASE_URL,
  SENTINEL_SUPABASE_URL,
  classifyDatabaseUrl,
  assertSafeTestDestinations,
  installSyntheticEnvironment,
  installPostgresGuard,
};
