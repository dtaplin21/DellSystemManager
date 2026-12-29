'use strict';

/**
 * Independent commit/preview check against disposable Postgres using the real
 * Excel import service and panel layout lock. Never uses DATABASE_URL from the
 * parent environment. Never connects to 5432/5433/6543.
 */

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { Client } = require('pg');

const ROOT = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(ROOT, 'backend/db/migrations');
const PG_BIN = '/Volumes/Postgres-3.0-19/Postgres.app/Contents/Versions/19/bin';
const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PROJECT_A = '11111111-1111-4111-8111-111111111111';
const IMPORT_A = '33333333-3333-4333-8333-333333333333';

function run(bin, args) {
  const result = spawnSync(bin, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${path.basename(bin)} failed: ${result.stderr || result.stdout}`);
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => (error ? reject(error) : resolve(port)));
    });
    server.on('error', reject);
  });
}

function assertDisposableUrl(databaseUrl) {
  const parsed = new URL(databaseUrl);
  if (!['127.0.0.1', 'localhost'].includes(parsed.hostname)) {
    throw new Error('Refusing non-local database host');
  }
  if (['5432', '5433', '6543'].includes(parsed.port)) {
    throw new Error(`Refusing reserved database port ${parsed.port}`);
  }
}

const PLACEMENT_TABLE = {
  id: 't0',
  sheet: 'Placement',
  title: 'Panel Placement',
  headers: ['Panel #', 'Date', 'Width', 'Length', 'Location'],
  rows: [{ row: 2, cells: ['P-1', '3/4/2026', 22, 100, 'Cell 1'] }],
  formType: 'panel_placement',
  columns: { 0: 'panelNumber', 1: 'dateTime', 2: 'width', 3: 'length', 4: 'locationDescription' },
  confidence: 0.91,
};

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'excel-qa-commit-'));
  const port = await getFreePort();
  if ([5432, 5433, 6543].includes(port)) {
    throw new Error(`Refusing reserved port ${port}`);
  }
  const pgCtl = path.join(PG_BIN, 'pg_ctl');
  const report = { port, checks: {} };
  let started = false;

  try {
    run(path.join(PG_BIN, 'initdb'), [
      '-D',
      dataDir,
      '-U',
      'excelqa',
      '--auth=trust',
      '--no-instructions',
    ]);
    run(pgCtl, [
      '-D',
      dataDir,
      '-l',
      path.join(dataDir, 'postgres.log'),
      '-o',
      `-p ${port} -k ${dataDir} -c listen_addresses=127.0.0.1`,
      '-w',
      'start',
    ]);
    started = true;
    run(path.join(PG_BIN, 'createdb'), [
      '-h',
      '127.0.0.1',
      '-p',
      String(port),
      '-U',
      'excelqa',
      'excelqa',
    ]);

    const databaseUrl = `postgresql://excelqa@127.0.0.1:${port}/excelqa`;
    assertDisposableUrl(databaseUrl);

    const setup = new Client({ connectionString: databaseUrl, ssl: false });
    await setup.connect();
    try {
      const files = fs
        .readdirSync(MIGRATIONS_DIR)
        .filter(name => name.endsWith('.sql'))
        .sort();
      for (const filename of files) {
        await setup.query(fs.readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf8'));
      }
      await setup.query(
        `INSERT INTO users (id, email, subscription, is_admin) VALUES ($1, $2, 'premium', false), ($3, $4, 'basic', false)`,
        [USER_A, 'a@example.test', USER_B, 'b@example.test']
      );
      await setup.query(`INSERT INTO projects (id, user_id, name) VALUES ($1, $2, $3)`, [
        PROJECT_A,
        USER_A,
        'Excel QA',
      ]);
      await setup.query(
        `INSERT INTO excel_imports (id, project_id, user_id, file_name, tables)
         VALUES ($1, $2, $3, 'qa.xlsx', $4::jsonb)`,
        [IMPORT_A, PROJECT_A, USER_A, JSON.stringify([PLACEMENT_TABLE])]
      );
    } finally {
      await setup.end();
    }

    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'error';
    process.env.DATABASE_URL = databaseUrl;
    process.env.SUPABASE_DATABASE_URL = databaseUrl;
    process.env.SUPABASE_URL = 'https://excel-qa.example.test';
    process.env.SUPABASE_ANON_KEY = 'synthetic-excel-qa-anon-not-a-real-key';
    process.env.SUPABASE_KEY = 'synthetic-excel-qa-anon-not-a-real-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-excel-qa-service-role-not-a-real-key';
    process.env.JWT_SECRET = 'synthetic-excel-qa-jwt-secret-not-for-production';
    process.env.OPENAI_API_KEY = 'synthetic-excel-qa-openai-not-a-real-key';
    process.env.PGSSLMODE = 'disable';
    process.env.SUPABASE_CONNECTION_MODE = 'auto';
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:1';

    const excelImport = require(path.join(ROOT, 'backend/services/excelFormImport'));

    const preview = await excelImport.preview(IMPORT_A, PROJECT_A, USER_A, { createPanels: true });
    report.checks.previewFormsReady = preview.formsReady;
    report.checks.previewNewPanels = preview.newPanels.length;

    let foreignPreview = null;
    try {
      await excelImport.preview(IMPORT_A, PROJECT_A, USER_B, {});
    } catch (error) {
      foreignPreview = { status: error.status, message: error.message };
    }
    report.checks.foreignPreview = foreignPreview;

    let basicDenied = null;
    try {
      await excelImport.commit(IMPORT_A, PROJECT_A, USER_A, { createPanels: true }, false);
    } catch (error) {
      basicDenied = { status: error.status, message: error.message };
    }
    report.checks.basicPanelCreateDenied = basicDenied;

    const first = await excelImport.commit(
      IMPORT_A,
      PROJECT_A,
      USER_A,
      { createPanels: true },
      true
    );
    report.checks.firstCommit = first;
    const second = await excelImport.commit(
      IMPORT_A,
      PROJECT_A,
      USER_A,
      { createPanels: true },
      true
    );
    report.checks.secondCommit = second;
    const resultKeys = ['formsCreated', 'panelsCreated', 'needReview', 'skipped'];
    report.checks.repeatCommitMatches = resultKeys.every(key => first[key] === second[key]);
    report.checks.repeatCommitKeyOrder = {
      first: Object.keys(first),
      second: Object.keys(second),
    };

    const verify = new Client({ connectionString: databaseUrl, ssl: false });
    await verify.connect();
    try {
      const forms = await verify.query(
        `SELECT source, status, domain, mapped_data->>'panelNumber' AS panel, created_by
         FROM asbuilt_records WHERE project_id = $1`,
        [PROJECT_A]
      );
      report.checks.persistedForms = forms.rows;
      const layout = await verify.query(`SELECT panels FROM panel_layouts WHERE project_id = $1`, [
        PROJECT_A,
      ]);
      const panels = layout.rows[0] ? layout.rows[0].panels : [];
      report.checks.persistedPanelCount = Array.isArray(panels) ? panels.length : null;
      report.checks.persistedPanelNumber =
        Array.isArray(panels) && panels[0] ? panels[0].panelNumber || panels[0].panel_number : null;
      const imported = await verify.query(
        `SELECT status, result FROM excel_imports WHERE id = $1`,
        [IMPORT_A]
      );
      report.checks.importRow = imported.rows[0];
      const knowledge = await verify.query(
        `SELECT count(*)::int AS n FROM excel_column_knowledge WHERE user_id = $1`,
        [USER_A]
      );
      report.checks.learnedRows = knowledge.rows[0].n;
    } finally {
      await verify.end();
    }

    const { pool } = require(path.join(ROOT, 'backend/db'));
    if (pool && typeof pool.end === 'function') {
      await pool.end();
    }
  } finally {
    if (started) {
      spawnSync(pgCtl, ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { encoding: 'utf8' });
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  const ok =
    report.checks.firstCommit &&
    report.checks.firstCommit.formsCreated === 1 &&
    report.checks.firstCommit.panelsCreated === 1 &&
    report.checks.repeatCommitMatches &&
    report.checks.persistedForms &&
    report.checks.persistedForms.length === 1 &&
    report.checks.basicPanelCreateDenied &&
    report.checks.basicPanelCreateDenied.status === 403 &&
    report.checks.foreignPreview &&
    report.checks.foreignPreview.status === 404;
  process.exit(ok ? 0 : 1);
}

main().catch(error => {
  console.error(
    JSON.stringify({ fatal: error.name, error: error.message, status: error.status || null })
  );
  process.exit(1);
});
