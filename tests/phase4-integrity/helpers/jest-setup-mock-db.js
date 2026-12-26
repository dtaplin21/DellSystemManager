'use strict';

const {
  installSyntheticEnvironment,
  installPostgresGuard,
  installNetworkGuard,
  installDotenvGuard,
  installSecretFileGuard,
} = require('./isolation-guard');

installDotenvGuard();
installSecretFileGuard();
installSyntheticEnvironment('test');
installPostgresGuard({ mode: 'delegate' });
installNetworkGuard();
process.env.PHASE4_INTEGRITY_ISOLATED = '1';
