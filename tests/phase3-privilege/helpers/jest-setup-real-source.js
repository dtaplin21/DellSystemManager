'use strict';

const {
  installSyntheticEnvironment,
  installPostgresGuard,
  installNetworkGuard,
  installDotenvGuard,
  installSecretFileGuard,
} = require('./isolation-guard');
const { installSupabaseRecorder, resetRecorder } = require('./supabase-recorder');

installDotenvGuard();
installSecretFileGuard();
installSyntheticEnvironment(process.env.NODE_ENV === 'development' ? 'development' : 'test');
installPostgresGuard();
installNetworkGuard();
installSupabaseRecorder();
resetRecorder();
process.env.PHASE3_PRIVILEGE_ISOLATED = '1';
