'use strict';

const path = require('path');

module.exports = {
  rootDir: path.resolve(__dirname, '../..'),
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/phase6-operability/**/*.spec.js'],
  setupFiles: ['<rootDir>/tests/phase6-operability/helpers/jest-setup-env.js'],
  modulePaths: ['<rootDir>/backend/node_modules', '<rootDir>/node_modules'],
  moduleNameMapper: {
    '^openai$': '<rootDir>/tests/phase6-operability/mocks/openai.js',
    '^bull$': '<rootDir>/tests/phase6-operability/mocks/bull.js',
    '^ioredis$': '<rootDir>/tests/phase6-operability/mocks/ioredis.js',
    '^\\.\\./db/index$': '<rootDir>/tests/phase6-operability/mocks/db.js',
    '^\\.\\./db$': '<rootDir>/tests/phase6-operability/mocks/db.js',
    '^\\.\\./\\.\\./db$': '<rootDir>/tests/phase6-operability/mocks/db.js',
    '^\\.\\./\\.\\./db/index$': '<rootDir>/tests/phase6-operability/mocks/db.js',
    '^\\./db$': '<rootDir>/tests/phase6-operability/mocks/db.js',
    '^\\.\\./lib/supabase-server$': '<rootDir>/tests/phase6-operability/mocks/supabase-server.js',
    '^\\.\\./services/stripe$': '<rootDir>/tests/phase6-operability/mocks/stripe-client.js',
    '^\\.\\./services/websocket$': '<rootDir>/tests/phase6-operability/mocks/websocket.js',
    '^\\./services/websocket$': '<rootDir>/tests/phase6-operability/mocks/websocket.js',
    '^\\.\\./services/mlMonitor$': '<rootDir>/tests/phase6-operability/mocks/mlMonitor.js',
    '^\\./services/mlMonitor$': '<rootDir>/tests/phase6-operability/mocks/mlMonitor.js',
    '^\\./mlMonitor$': '<rootDir>/tests/phase6-operability/mocks/mlMonitor.js',
    '^\\.\\./services/handwriting-ocr$': '<rootDir>/tests/phase6-operability/mocks/handwriting-ocr.js',
    '^\\.\\./services/documentService$': '<rootDir>/tests/phase6-operability/mocks/documentService.js',
  },
  testTimeout: 45000,
  verbose: true,
  forceExit: true,
};
