'use strict';

const path = require('path');

module.exports = {
  rootDir: path.resolve(__dirname, '../..'),
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/phase1-authz/**/*.spec.js'],
  setupFiles: ['<rootDir>/tests/phase1-authz/helpers/jest-setup-env.js'],
  moduleNameMapper: {
    '^\\.\\./db/index$': '<rootDir>/tests/phase1-authz/mocks/db.js',
    '^\\.\\./db$': '<rootDir>/tests/phase1-authz/mocks/db.js',
    '^\\.\\./lib/supabase-server$': '<rootDir>/tests/phase1-authz/mocks/supabase-server.js',
    '^\\.\\./services/asbuiltService$': '<rootDir>/tests/phase1-authz/mocks/asbuiltService.js',
    '^\\./asbuiltService$': '<rootDir>/tests/phase1-authz/mocks/asbuiltService.js',
    '^\\.\\./services/asbuiltImportAI$': '<rootDir>/tests/phase1-authz/mocks/asbuiltImportAI.js',
    '^\\.\\./services/formExportService$': '<rootDir>/tests/phase1-authz/mocks/formExportService.js',
    '^\\.\\./services/websocket$': '<rootDir>/tests/phase1-authz/mocks/websocket.js',
    '^\\.\\./services/ai-workflow-orchestrator$': '<rootDir>/tests/phase1-authz/mocks/ai-workflow-orchestrator.js',
    '^\\.\\./services/structured-workflow-orchestrator$': '<rootDir>/tests/phase1-authz/mocks/structured-workflow-orchestrator.js',
  },
  testTimeout: 20000,
  verbose: true,
};
