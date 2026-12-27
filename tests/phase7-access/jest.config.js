'use strict';

const path = require('path');

module.exports = {
  rootDir: path.resolve(__dirname, '../..'),
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/phase7-access/**/*.spec.js'],
  testTimeout: 180000,
  verbose: true,
  forceExit: true,
};
