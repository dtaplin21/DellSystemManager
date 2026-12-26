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
      displayName: 'phase4-mock-db',
      testMatch: [
        '<rootDir>/tests/phase4-integrity/00-isolation.spec.js',
        '<rootDir>/tests/phase4-integrity/01-schema-export.spec.js',
        '<rootDir>/tests/phase4-integrity/02-source-scan-panels.spec.js',
        '<rootDir>/tests/phase4-integrity/03-qc-data-layout-update.spec.js',
        '<rootDir>/tests/phase4-integrity/04-optimize-panels-layout.spec.js',
        '<rootDir>/tests/phase4-integrity/05-foreign-owner-denied.spec.js',
        '<rootDir>/tests/phase4-integrity/06-document-to-panel-linker.spec.js',
        '<rootDir>/tests/phase4-integrity/07-get-or-create-layout.spec.js',
        '<rootDir>/tests/phase4-integrity/08-failed-delete-preserves.spec.js',
        '<rootDir>/tests/phase4-integrity/09-delete-includes-panel-layouts.spec.js',
        '<rootDir>/tests/phase4-integrity/10-uploaded-path-confinement.spec.js',
        '<rootDir>/tests/phase4-integrity/13-bulk-approve-regression.spec.js',
        '<rootDir>/tests/phase4-integrity/15-owned-project-delete.spec.js',
        '<rootDir>/tests/phase4-integrity/16-qc-save-fail-closed.spec.js',
        '<rootDir>/tests/phase4-integrity/17-successful-delete-unlinks-confined-file.spec.js',
      ],
      setupFiles: ['<rootDir>/tests/phase4-integrity/helpers/jest-setup-mock-db.js'],
      moduleNameMapper: {
        '^\\.\\./db/index$': '<rootDir>/tests/phase4-integrity/mocks/db.js',
        '^\\.\\./db$': '<rootDir>/tests/phase4-integrity/mocks/db.js',
        '^\\.\\./\\.\\./db$': '<rootDir>/tests/phase4-integrity/mocks/db.js',
        '^\\.\\./\\.\\./db/index$': '<rootDir>/tests/phase4-integrity/mocks/db.js',
        '^\\./db$': '<rootDir>/tests/phase4-integrity/mocks/db.js',
        '^\\.\\./services/websocket$': '<rootDir>/tests/phase4-integrity/mocks/websocket.js',
        '^\\./services/websocket$': '<rootDir>/tests/phase4-integrity/mocks/websocket.js',
      },
    },
    {
      ...shared,
      displayName: 'phase4-real-source',
      testMatch: [
        '<rootDir>/tests/phase4-integrity/11-apply-migrations-fail-closed.spec.js',
        '<rootDir>/tests/phase4-integrity/12-server-migrate-before-listen.spec.js',
      ],
      setupFiles: ['<rootDir>/tests/phase4-integrity/helpers/jest-setup-real-source.js'],
    },
  ],
};
