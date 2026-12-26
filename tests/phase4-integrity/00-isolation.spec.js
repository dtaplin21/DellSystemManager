'use strict';

const {
  SENTINEL_DATABASE_URL,
  SENTINEL_SUPABASE_URL,
  SYNTHETIC_SERVICE_ROLE_KEY,
  SYNTHETIC_ANON_KEY,
  classifyDatabaseUrl,
  assertSafeTestDestinations,
  assertIsolatedHarness,
  isBlockedSecretPath,
} = require('./helpers/isolation-guard');

describe('P4-14 isolation fail-closed guard', () => {
  test('P4-14 synthetic destinations are the disposable Phase 4 sentinels', () => {
    assertIsolatedHarness();
    assertSafeTestDestinations();
    expect(process.env.PHASE4_INTEGRITY_ISOLATED).toBe('1');
    expect(process.env.NODE_ENV).not.toBe('production');
    expect(process.env.DATABASE_URL).toBe(SENTINEL_DATABASE_URL);
    expect(process.env.SUPABASE_URL).toBe(SENTINEL_SUPABASE_URL);
    expect(process.env.SUPABASE_SERVICE_ROLE_KEY).toBe(SYNTHETIC_SERVICE_ROLE_KEY);
    expect(process.env.SUPABASE_ANON_KEY).toBe(SYNTHETIC_ANON_KEY);
    expect(classifyDatabaseUrl(process.env.DATABASE_URL).disposableSentinel).toBe(true);
    expect(process.env.DATABASE_URL).toContain('127.0.0.1:1');
    expect(process.env.DATABASE_URL).toContain('phase4_integrity_disposable_mock');
  });

  test('P4-14 production-like database hosts are classified forbidden', () => {
    expect(classifyDatabaseUrl('postgresql://user:pass@db.supabase.co:5432/postgres').forbidden).toBe(true);
    expect(classifyDatabaseUrl('postgresql://user:pass@ep-example.neon.tech:5432/neondb').forbidden).toBe(true);
    expect(classifyDatabaseUrl('postgresql://user:pass@db.render.com:5432/app').forbidden).toBe(true);
  });

  test('P4-14 secret environment files are blocked from being opened', () => {
    expect(isBlockedSecretPath('/tmp/project/.env')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/.env.local')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/.env.local.backup')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/.env.playwright')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/.grok/secrets/token')).toBe(true);
    expect(isBlockedSecretPath('/tmp/project/config/env.js')).toBe(false);
  });
});
