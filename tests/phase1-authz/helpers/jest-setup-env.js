'use strict';

const { installSyntheticEnvironment, installPostgresGuard } = require('./isolation-guard');

const nodeEnv = process.env.NODE_ENV || 'test';
installSyntheticEnvironment(nodeEnv);
installPostgresGuard();
process.env.PHASE1_AUTHZ_ISOLATED = '1';
