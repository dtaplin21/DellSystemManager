'use strict';

const path = require('path');
const { spawnSync } = require('child_process');
const {
  assertIsolatedHarness,
  SENTINEL_DATABASE_URL,
  SENTINEL_SUPABASE_URL,
  SYNTHETIC_SERVICE_ROLE_KEY,
  SYNTHETIC_ANON_KEY,
} = require('./helpers/isolation-guard');

describe('P3-T11 development anon key mapping', () => {
  test('P3-T11 config/env.js populates anonKey from SUPABASE_ANON_KEY when SUPABASE_KEY is unset', () => {
    assertIsolatedHarness();

    const childEnv = {
      PATH: process.env.PATH,
      NODE_ENV: 'development',
      PHASE3_PRIVILEGE_ISOLATED: '1',
      DATABASE_URL: SENTINEL_DATABASE_URL,
      SUPABASE_URL: SENTINEL_SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: SYNTHETIC_SERVICE_ROLE_KEY,
      SUPABASE_ANON_KEY: SYNTHETIC_ANON_KEY,
      JWT_SECRET: 'synthetic-phase3-privilege-jwt-secret-not-for-production',
      LOG_LEVEL: 'error',
    };

    const result = spawnSync(process.execPath, [path.join(__dirname, 'helpers/load-dev-anon-config.js')], {
      env: childEnv,
      encoding: 'utf8',
      timeout: 10000,
    });

    expect(result.error).toBeFalsy();
    expect(result.status).toBe(0);
    const payload = JSON.parse(result.stdout);
    expect(payload.anonKeyPresent).toBe(true);
    expect(payload.anonKeyIsSyntheticAnon).toBe(true);
    expect(payload.mappedFromSupabaseAnonKey).toBe(true);
  });
});
