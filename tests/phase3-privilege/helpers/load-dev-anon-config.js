'use strict';

/**
 * Child-process loader for P3-T11.
 * Uses synthetic environment only and never opens .env files.
 */

const {
  installSyntheticEnvironment,
  installDotenvGuard,
  installSecretFileGuard,
  SYNTHETIC_ANON_KEY,
} = require('./isolation-guard');

installDotenvGuard();
installSecretFileGuard();
installSyntheticEnvironment('development');

delete process.env.SUPABASE_KEY;
process.env.SUPABASE_ANON_KEY = SYNTHETIC_ANON_KEY;
process.env.NODE_ENV = 'development';
process.env.__ENV_LOADED__ = 'true';

const config = require('../../../config/env');
const anonKey = config && config.supabase ? config.supabase.anonKey : null;
process.stdout.write(
  JSON.stringify({
    anonKeyIsSyntheticAnon: anonKey === SYNTHETIC_ANON_KEY,
    anonKeyPresent: Boolean(anonKey),
    mappedFromSupabaseAnonKey: anonKey === process.env.SUPABASE_ANON_KEY,
  })
);
