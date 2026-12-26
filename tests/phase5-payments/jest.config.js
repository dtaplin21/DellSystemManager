'use strict';

const path = require('path');

module.exports = {
  rootDir: path.resolve(__dirname, '../..'),
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/phase5-payments/**/*.spec.js'],
  setupFiles: ['<rootDir>/tests/phase5-payments/helpers/jest-setup-env.js'],
  moduleNameMapper: {
    '^openai$': '<rootDir>/tests/phase5-payments/mocks/openai.js',
    '^bull$': '<rootDir>/tests/phase5-payments/mocks/bull.js',
    '^ioredis$': '<rootDir>/tests/phase5-payments/mocks/ioredis.js',
    '^bcrypt$': '<rootDir>/tests/phase5-payments/mocks/bcrypt.js',
    '^\\.\\./db/index$': '<rootDir>/tests/phase5-payments/mocks/db.js',
    '^\\.\\./db$': '<rootDir>/tests/phase5-payments/mocks/db.js',
    '^\\.\\./\\.\\./db$': '<rootDir>/tests/phase5-payments/mocks/db.js',
    '^\\.\\./\\.\\./db/index$': '<rootDir>/tests/phase5-payments/mocks/db.js',
    '^\\./db$': '<rootDir>/tests/phase5-payments/mocks/db.js',
    '^\\.\\./lib/supabase-server$': '<rootDir>/tests/phase5-payments/mocks/supabase-server.js',
    '^\\.\\./services/stripe$': '<rootDir>/tests/phase5-payments/mocks/stripe-client.js',
    '^\\.\\./services/websocket$': '<rootDir>/tests/phase5-payments/mocks/websocket.js',
    '^\\./services/websocket$': '<rootDir>/tests/phase5-payments/mocks/websocket.js',
    '^\\.\\./middlewares/rateLimiter$': '<rootDir>/tests/phase5-payments/mocks/rateLimiter.js',
    '^\\./middlewares/rateLimiter$': '<rootDir>/tests/phase5-payments/mocks/rateLimiter.js',
    '^\\.\\./services/mlMonitor$': '<rootDir>/tests/phase5-payments/mocks/mlMonitor.js',
    '^\\./services/mlMonitor$': '<rootDir>/tests/phase5-payments/mocks/mlMonitor.js',
    '^\\./mlMonitor$': '<rootDir>/tests/phase5-payments/mocks/mlMonitor.js',
    '^\\.\\./services/handwriting-ocr$': '<rootDir>/tests/phase5-payments/mocks/handwriting-ocr.js',
  },
  testTimeout: 45000,
  verbose: true,
  forceExit: true,
};
