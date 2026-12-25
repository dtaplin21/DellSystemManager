'use strict';

const fs = require('fs');
const path = require('path');

const PHASE1_ROOT = path.resolve(__dirname, '../phase1-authz');

const REQUIRED_PHASE1_FILES = [
  'jest.config.js',
  'helpers/isolation-guard.js',
  'helpers/jest-setup-env.js',
  'helpers/bootstrap-backend.js',
  '01-authenticated-owner-access.spec.js',
  '02-unauthenticated-rejection.spec.js',
  '03-cross-customer-rejection.spec.js',
  '04-unauthorized-modification.spec.js',
  '05-invalid-session-rejection.spec.js',
  '06-no-business-operation-after-auth-failure.spec.js',
  '07-no-unintended-db-mutation.spec.js',
  '08-dev-bypass-cannot-impersonate.spec.js',
  '08-dev-bypass-production-and-test.spec.js',
  '09-authorized-panel-loading.spec.js',
  '10-panel-state-survives-refresh.spec.js',
  '11-asbuilt-record-id-access.spec.js',
  '12-form-to-panel-require.spec.js',
  '13-project-context-store.spec.js',
  '14-update-project-context-non-owner.spec.js',
  '15-asbuilt-put-delete-record-id.spec.js',
  '16-asbuilt-file-delete-ownership.spec.js',
  '17-form-to-panel-create-panel-userid.spec.js',
  '18-connected-workflow-context-routes.spec.js',
];

describe('Phase 2 smoke: Phase 1 suite files still exist', () => {
  test.each(REQUIRED_PHASE1_FILES)('Phase 1 file %s is present and was not relocated', (relativePath) => {
    const fullPath = path.join(PHASE1_ROOT, relativePath);
    expect(fs.existsSync(fullPath)).toBe(true);
    expect(fs.statSync(fullPath).isFile()).toBe(true);
  });
});
