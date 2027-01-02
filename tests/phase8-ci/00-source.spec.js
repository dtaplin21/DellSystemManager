'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

describe('Phase 8 CI source contracts', () => {
  test('pull requests run all six phase suites', () => {
    const workflow = read('.github/workflows/ci.yml');
    expect(workflow).toMatch(/pull_request:/);
    expect(workflow).toMatch(/tests\/phase1-authz\/jest.config.js/);
    expect(workflow).toMatch(/tests\/phase2-authz\/jest.config.js/);
    expect(workflow).toMatch(/tests\/phase3-privilege\/jest.config.js/);
    expect(workflow).toMatch(/tests\/phase4-integrity\/jest.config.js/);
    expect(workflow).toMatch(/tests\/phase5-payments\/jest.config.js/);
    expect(workflow).toMatch(/tests\/phase6-operability\/jest.config.js/);
  });

  test('CI uses real Postgres and the simultaneous-save suite', () => {
    const workflow = read('.github/workflows/ci.yml');
    expect(workflow).toMatch(/image: postgres:16/);
    expect(workflow).toMatch(/tests\/phase7-access\/jest.config.js/);
    expect(workflow).toMatch(/ci-saving-gate/);
  });

  test('browser tests refuse the production host', () => {
    const playwright = read('playwright.config.ts');
    const e2e = read('.github/workflows/e2e-tests.yml');
    expect(playwright).not.toMatch(/PLAYWRIGHT_TEST_BASE_URL \|\| DEPLOYED_BASE_URL/);
    expect(playwright).toMatch(/localhost:3000/);
    expect(e2e).toMatch(/refuse the production host/);
    expect(e2e).toMatch(/chfdozvsvltdmglcuoqf/);
    expect(e2e).not.toMatch(
      /secrets\.PLAYWRIGHT_TEST_BASE_URL \|\| 'https:\/\/dellsystemmanager\.vercel\.app'/
    );
    expect(e2e).toMatch(/PLAYWRIGHT_TEST_BASE_URL: http:\/\/localhost:3000/);
    expect(e2e).toMatch(/scripts\/ci-e2e-local\.sh/);
    expect(e2e).toMatch(/supabase start|Boot localhost stack/);
    const helpers = read('tests/helpers/service-urls.ts');
    const fixtures = read('tests/fixtures/test-data.ts');
    expect(helpers).not.toMatch(/dellsystemmanager\.vercel\.app'\s*\)/);
    expect(helpers).toMatch(/refused the production host/);
    expect(helpers).toMatch(/chfdozvsvltdmglcuoqf/);
    expect(playwright).toMatch(/chfdozvsvltdmglcuoqf/);
    expect(fixtures).not.toMatch(/DEPLOYED_DEFAULT_BASE_URL/);
    expect(fixtures).toMatch(/localhost:3000/);
    expect(fixtures).toMatch(/chfdozvsvltdmglcuoqf/);
    const boot = read('scripts/ci-e2e-local.sh');
    const createUser = read('backend/scripts/create-test-user.js');
    expect(boot).toMatch(/npx supabase start/);
    expect(boot).toMatch(/refused the production host/);
    expect(createUser).toMatch(/CREATE_LOCAL_CI_TEST_USER/);
    expect(createUser).toMatch(/chfdozvsvltdmglcuoqf/);
  });

  test('xlsx is removed from application manifests', () => {
    expect(read('package.json')).not.toMatch(/"xlsx"/);
    expect(read('backend/package.json')).not.toMatch(/"xlsx"/);
    expect(read('frontend/package.json')).not.toMatch(/"xlsx"/);
    expect(read('backend/services/asbuiltImportAI.js')).toMatch(/spreadsheet/);
    expect(read('frontend/src/lib/excel-import.ts')).toMatch(/exceljs/);
  });

  test('patched next, multer, and drizzle-orm versions are installed', () => {
    expect(read('frontend/package.json')).toMatch(/"next": "15\.5\.31"/);
    expect(read('package.json')).toMatch(/"next": "15\.5\.31"/);
    expect(read('backend/package.json')).toMatch(/"multer": "\^2\.5\.0"/);
    expect(read('package.json')).toMatch(/"multer": "\^2\.5\.0"/);
    expect(read('backend/package.json')).toMatch(/"drizzle-orm": "\^0\.45\.4"/);
    expect(read('package.json')).toMatch(/"drizzle-orm": "\^0\.45\.4"/);
  });

  test('core tables are created by an early migration', () => {
    const files = fs
      .readdirSync(path.join(root, 'backend/db/migrations'))
      .filter(name => name.endsWith('.sql'))
      .sort();
    expect(files.indexOf('000b_create_core_tables.sql')).toBeGreaterThan(
      files.indexOf('000_create_migration_tracking.sql')
    );
    expect(files.indexOf('000b_create_core_tables.sql')).toBeLessThan(
      files.indexOf('001_create_asbuilt_tables.sql')
    );
    const migration = read('backend/db/migrations/000b_create_core_tables.sql');
    for (const table of [
      'users',
      'projects',
      'panel_layouts',
      'documents',
      'qc_data',
      'notifications',
      'panel_layout_requirements',
    ]) {
      expect(migration).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
    }
  });
});
