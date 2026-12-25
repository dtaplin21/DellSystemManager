'use strict';

const path = require('path');

const rootDir = path.resolve(__dirname, '../..');

const shared = {
  rootDir,
  testEnvironment: 'node',
};

module.exports = {
  testTimeout: 30000,
  verbose: true,
  forceExit: true,
  projects: [
    {
      ...shared,
      displayName: 'phase3-real-source',
      testMatch: [
        '<rootDir>/tests/phase3-privilege/00-isolation.spec.js',
        '<rootDir>/tests/phase3-privilege/01-user-scoped-client.spec.js',
        '<rootDir>/tests/phase3-privilege/02-user-request-clients.spec.js',
        '<rootDir>/tests/phase3-privilege/03-next-documents-route.spec.js',
        '<rootDir>/tests/phase3-privilege/06-source-scan-service-role.spec.js',
        '<rootDir>/tests/phase3-privilege/07-anon-key-config.spec.js',
      ],
      setupFiles: ['<rootDir>/tests/phase3-privilege/helpers/jest-setup-real-source.js'],
      transform: {
        '^.+\\.tsx?$': '<rootDir>/tests/phase3-privilege/helpers/ts-transformer.js',
      },
      moduleNameMapper: {
        '^next/server$': '<rootDir>/tests/phase3-privilege/mocks/next-server.js',
        '^@supabase/supabase-js$': '<rootDir>/tests/phase3-privilege/mocks/supabase-js.js',
      },
    },
    {
      ...shared,
      displayName: 'phase3-express-locks',
      testMatch: ['<rootDir>/tests/phase3-privilege/04-express-documents-locks.spec.js'],
      setupFiles: ['<rootDir>/tests/phase3-privilege/helpers/jest-setup-locks.js'],
      moduleNameMapper: {
        '^\\.\\./db/index$': '<rootDir>/tests/phase3-privilege/mocks/db.js',
        '^\\.\\./db$': '<rootDir>/tests/phase3-privilege/mocks/db.js',
        '^\\.\\./\\.\\./db$': '<rootDir>/tests/phase3-privilege/mocks/db.js',
        '^\\.\\./\\.\\./db/index$': '<rootDir>/tests/phase3-privilege/mocks/db.js',
        '^\\./db$': '<rootDir>/tests/phase3-privilege/mocks/db.js',
        '^\\.\\./lib/supabase-server$': '<rootDir>/tests/phase3-privilege/mocks/supabase-server.js',
        '^\\.\\./services/documentService$': '<rootDir>/tests/phase3-privilege/mocks/documentService.js',
      },
    },
    {
      ...shared,
      displayName: 'phase3-document-service-lock',
      testMatch: ['<rootDir>/tests/phase3-privilege/05-document-service-ownership.spec.js'],
      setupFiles: ['<rootDir>/tests/phase3-privilege/helpers/jest-setup-locks.js'],
      moduleNameMapper: {
        '^\\.\\./db/index$': '<rootDir>/tests/phase3-privilege/mocks/db.js',
        '^\\.\\./db$': '<rootDir>/tests/phase3-privilege/mocks/db.js',
        '^\\.\\./\\.\\./db$': '<rootDir>/tests/phase3-privilege/mocks/db.js',
        '^\\.\\./\\.\\./db/index$': '<rootDir>/tests/phase3-privilege/mocks/db.js',
        '^\\./db$': '<rootDir>/tests/phase3-privilege/mocks/db.js',
        '^\\.\\./lib/supabase-server$': '<rootDir>/tests/phase3-privilege/mocks/supabase-server.js',
      },
    },
  ],
};
