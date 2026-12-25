'use strict';

const {
  installSyntheticEnvironment,
  installPostgresGuard,
  installNetworkGuard,
} = require('./isolation-guard');

const nodeEnv = process.env.NODE_ENV || 'test';
installSyntheticEnvironment(nodeEnv);
installPostgresGuard();
installNetworkGuard();
process.env.PHASE2_AUTHZ_ISOLATED = '1';
