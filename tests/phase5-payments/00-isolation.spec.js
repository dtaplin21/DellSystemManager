'use strict';

const fs = require('fs');
const {
  SENTINEL_DATABASE_URL,
  SENTINEL_REDIS_URL,
  SENTINEL_SUPABASE_URL,
  SYNTHETIC_SERVICE_ROLE_KEY,
  SYNTHETIC_ANON_KEY,
  SYNTHETIC_STRIPE_SECRET,
  classifyDatabaseUrl,
  classifyRedisUrl,
  assertSafeTestDestinations,
  assertIsolatedHarness,
  isBlockedSecretPath,
  installSyntheticEnvironment,
  buildWorkerChildEnv,
} = require('./helpers/isolation-guard');

describe('P5-00 isolation fail-closed guard', () => {
  test('synthetic destinations are the disposable Phase 5 sentinels', () => {
    assertIsolatedHarness();
    assertSafeTestDestinations();
    expect(process.env.PHASE5_PAYMENTS_ISOLATED).toBe('1');
    expect(process.env.NODE_ENV).not.toBe('production');
    expect(process.env.DATABASE_URL).toBe(SENTINEL_DATABASE_URL);
    expect(process.env.REDIS_URL).toBe(SENTINEL_REDIS_URL);
    expect(process.env.SUPABASE_URL).toBe(SENTINEL_SUPABASE_URL);
    expect(process.env.SUPABASE_SERVICE_ROLE_KEY).toBe(SYNTHETIC_SERVICE_ROLE_KEY);
    expect(process.env.SUPABASE_ANON_KEY).toBe(SYNTHETIC_ANON_KEY);
    expect(process.env.STRIPE_SECRET_KEY).toBe(SYNTHETIC_STRIPE_SECRET);
    expect(classifyDatabaseUrl(process.env.DATABASE_URL).disposableSentinel).toBe(true);
    expect(classifyRedisUrl(process.env.REDIS_URL).disposableSentinel).toBe(true);
  });

  test('production-like database and Redis hosts are classified forbidden', () => {
    expect(classifyDatabaseUrl('postgresql://user:pass@db.supabase.co:5432/postgres').forbidden).toBe(true);
    expect(classifyDatabaseUrl('postgresql://user:pass@ep-example.neon.tech:5432/neondb').forbidden).toBe(true);
    expect(classifyRedisUrl('redis://default:secret@redis.upstash.io:6379').forbidden).toBe(true);
    expect(classifyRedisUrl('redis://cache.render.com:6379').forbidden).toBe(true);
    expect(classifyDatabaseUrl('postgresql://phase5_payments_mock:unused@127.0.0.1:5432/phase5_payments_disposable_mock').disposableSentinel).toBe(false);
    expect(classifyRedisUrl('redis://127.0.0.1:6379/phase5_payments_disposable_mock').disposableSentinel).toBe(false);
  });

  test('in-process production NODE_ENV is refused', () => {
    expect(() => installSyntheticEnvironment('production')).toThrow(/NODE_ENV=production is refused/);
    installSyntheticEnvironment('test');
    expect(process.env.NODE_ENV).toBe('test');
  });

  test('secret environment files are blocked from being opened', () => {
    expect(isBlockedSecretPath('/tmp/project/.env')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/.env.local')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/.env.local.backup')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/frontend/.env.local.backup')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/.env.playwright')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/.grok/secrets/token')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/config/env.js')).toBe(false);
    expect(() => fs.readFileSync('/tmp/project/.env')).toThrow(/refused opening a secret/);
  });

  test('worker child env uses sentinel Redis and production only in the child', () => {
    const childEnv = buildWorkerChildEnv();
    expect(childEnv.NODE_ENV).toBe('production');
    expect(childEnv.REDIS_URL).toBe(SENTINEL_REDIS_URL);
    expect(childEnv.DATABASE_URL).toBe(SENTINEL_DATABASE_URL);
    expect(classifyRedisUrl(childEnv.REDIS_URL).disposableSentinel).toBe(true);
    expect(process.env.NODE_ENV).not.toBe('production');
  });
});
