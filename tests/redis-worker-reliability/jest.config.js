'use strict';

const path = require('path');

module.exports = {
  rootDir: path.resolve(__dirname, '../..'),
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/redis-worker-reliability/**/*.spec.js'],
  testTimeout: 45000,
  verbose: true,
  forceExit: true,
};
