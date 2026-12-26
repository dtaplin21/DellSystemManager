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
installPostgresGuard();
installNetworkGuard();
process.env.PHASE6_OPERABILITY_ISOLATED = '1';
