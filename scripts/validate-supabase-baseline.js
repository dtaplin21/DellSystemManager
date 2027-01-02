#!/usr/bin/env node
'use strict';

/**
 * Apply the reviewed Supabase baseline to a disposable local database and
 * verify schema completeness, repeatability, constraints, and isolation.
 * Never accepts a remote or production DATABASE_URL.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { Pool } = require('pg');

const ROOT = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const PG_BIN = process.env.PHASE7_PG_BIN
  || '/Users/dominiquetaplin/.local/share/procore-asbuilt/pg/node_modules/@embedded-postgres/darwin-arm64/native/bin';

const REQUIRED_TABLES = [
  'ai_accuracy_log',
  'ai_jobs',
  'analytics_events',
  'asbuilt_records',
  'automation_jobs',
  'compliance_operations',
  'compliance_validations',
  'cost_metrics',
  'documents',
  'error_logs',
  'excel_column_knowledge',
  'excel_imports',
  'file_metadata',
  'import_patterns',
  'layout_transforms',
  'ml_audit_log',
  'ml_models',
  'ml_predictions',
  'notifications',
  'panel_layout_requirements',
  'panel_layouts',
  'performance_metrics',
  'plan_geometry_models',
  'profiles',
  'projects',
  'prompt_performance',
  'qc_data',
  'schema_migrations',
  'uploaded_files',
  'user_settings',
  'users',
];

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exitCode = 1;
  throw new Error(message);
}

function assertLocalUrl(databaseUrl) {
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch (_error) {
    fail('DATABASE_URL is not a valid URL');
  }
  const host = parsed.hostname;
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    fail(`Refusing non-local database host: ${host}`);
  }
  if (String(databaseUrl).includes('chfdozvsvltdmglcuoqf')) {
    fail('Refusing production project reference');
  }
}

function run(bin, args) {
  const result = spawnSync(bin, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    fail(`${path.basename(bin)} failed: ${result.stderr || result.stdout || result.error}`);
  }
  return result;
}

async function startCluster() {
  const dataDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'dsm-baseline-pg-'));
  const port = 55432 + Math.floor(Math.random() * 1000);
  run(path.join(PG_BIN, 'initdb'), ['-D', dataDir, '-U', 'baseline', '--auth=trust', '--no-instructions']);
  run(path.join(PG_BIN, 'pg_ctl'), [
    '-D', dataDir,
    '-l', path.join(dataDir, 'postgres.log'),
    '-o', `-p ${port} -k ${dataDir} -c listen_addresses=127.0.0.1`,
    '-w', 'start',
  ]);
  const adminUrl = `postgresql://baseline@127.0.0.1:${port}/postgres`;
  const adminPool = new Pool({ connectionString: adminUrl, ssl: false });
  try {
    await adminPool.query('CREATE DATABASE baseline');
  } finally {
    await adminPool.end();
  }
  return {
    dataDir,
    port,
    databaseUrl: `postgresql://baseline@127.0.0.1:${port}/baseline`,
    stop() {
      spawnSync(path.join(PG_BIN, 'pg_ctl'), ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { encoding: 'utf8' });
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

function migrationFiles() {
  return fs.readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => path.join(MIGRATIONS_DIR, file));
}

async function applyMigrations(pool) {
  for (const file of migrationFiles()) {
    const sql = fs.readFileSync(file, 'utf8');
    await pool.query(sql);
  }
}

async function main() {
  if (!fs.existsSync(path.join(PG_BIN, 'initdb'))) {
    fail(`Local Postgres binaries not found at ${PG_BIN}`);
  }

  let cluster;
  let pool;
  const results = [];

  try {
    cluster = await startCluster();
    assertLocalUrl(cluster.databaseUrl);
    pool = new Pool({ connectionString: cluster.databaseUrl, ssl: false });
    await applyMigrations(pool);
    results.push('empty database initialized from supabase/migrations');

    await applyMigrations(pool);
    results.push('baseline reapplied without error');

    const tables = await pool.query(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_type = 'BASE TABLE'
        ORDER BY table_name`
    );
    const present = tables.rows.map((row) => row.table_name);
    for (const table of REQUIRED_TABLES) {
      if (!present.includes(table)) {
        fail(`missing table ${table}`);
      }
    }
    if (present.includes('asbuilt_records_backup_20241003')) {
      fail('backup table must not be created by the baseline');
    }
    results.push(`required tables present (${REQUIRED_TABLES.length})`);

    const domain = await pool.query(
      `SELECT data_type
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'asbuilt_records'
          AND column_name = 'domain'`
    );
    if (domain.rows[0]?.data_type !== 'character varying') {
      fail(`asbuilt_records.domain type is ${domain.rows[0]?.data_type}`);
    }
    results.push('asbuilt_records.domain is varchar');

    const subscription = await pool.query(
      `SELECT 1
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'projects'
          AND column_name = 'subscription'`
    );
    if (subscription.rowCount !== 1) {
      fail('projects.subscription is missing');
    }
    results.push('projects.subscription is present');

    const fks = await pool.query(
      `SELECT conname
         FROM pg_constraint
        WHERE conname IN (
          'fk_asbuilt_source_file',
          'panel_layouts_project_id_fkey',
          'uploaded_files_project_id_fkey',
          'excel_imports_project_id_fkey'
        )`
    );
    if (fks.rowCount < 4) {
      fail(`expected core foreign keys, found ${fks.rows.map((row) => row.conname).join(',')}`);
    }
    results.push('core foreign keys present');

    const uniqueLayout = await pool.query(
      `SELECT 1 FROM pg_constraint WHERE conname = 'panel_layouts_project_id_key'`
    );
    if (uniqueLayout.rowCount !== 1) {
      fail('panel_layouts unique project_id constraint missing');
    }
    results.push('panel_layouts unique project_id present');

    const rls = await pool.query(
      `SELECT relname, relrowsecurity
         FROM pg_class
         JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
        WHERE nspname = 'public'
          AND relname = ANY($1::text[])
          AND relkind = 'r'`,
      [REQUIRED_TABLES]
    );
    const unprotected = rls.rows.filter((row) => !row.relrowsecurity).map((row) => row.relname);
    if (unprotected.length) {
      fail(`RLS disabled on ${unprotected.join(', ')}`);
    }
    results.push('RLS enabled on application tables');

    const ownerId = '11111111-1111-1111-1111-111111111111';
    const otherId = '22222222-2222-2222-2222-222222222222';
    const projectId = '33333333-3333-3333-3333-333333333333';
    await pool.query(
      `INSERT INTO users (id, email, display_name) VALUES ($1, 'owner@example.test', 'Owner'), ($2, 'other@example.test', 'Other')`,
      [ownerId, otherId]
    );
    await pool.query(
      `INSERT INTO projects (id, user_id, name) VALUES ($1, $2, 'Baseline Project')`,
      [projectId, ownerId]
    );
    await pool.query(
      `INSERT INTO panel_layouts (project_id, width, height, last_updated)
       VALUES ($1, 100, 100, NOW())`,
      [projectId]
    );
    await pool.query(
      `INSERT INTO asbuilt_records (project_id, panel_id, domain, raw_data, mapped_data)
       VALUES ($1, $2, 'panel_placement', '{}'::jsonb, '{}'::jsonb)`,
      [projectId, '44444444-4444-4444-4444-444444444444']
    );

    let rejected = false;
    try {
      await pool.query(
        `INSERT INTO asbuilt_records (project_id, panel_id, domain, raw_data, mapped_data)
         VALUES ($1, $2, 'not_a_domain', '{}'::jsonb, '{}'::jsonb)`,
        [projectId, '55555555-5555-5555-5555-555555555555']
      );
    } catch (_error) {
      rejected = true;
    }
    if (!rejected) {
      fail('invalid asbuilt domain was accepted');
    }
    results.push('domain check constraint enforced');

    let fkRejected = false;
    try {
      await pool.query(
        `INSERT INTO documents (id, project_id, name, type, size, path, uploaded_at, uploaded_by)
         VALUES ('66666666-6666-6666-6666-666666666666', '77777777-7777-7777-7777-777777777777', 'x', 'pdf', 1, 'x', NOW(), 'owner')`
      );
    } catch (_error) {
      fkRejected = true;
    }
    if (!fkRejected) {
      fail('documents foreign key was not enforced');
    }
    results.push('foreign keys reject orphan documents');

    const trigger = await pool.query(
      `SELECT 1 FROM pg_trigger WHERE tgname = 'update_asbuilt_records_updated_at'`
    );
    if (trigger.rowCount !== 1) {
      fail('asbuilt updated_at trigger missing');
    }
    results.push('asbuilt updated_at trigger present');

    const functions = await pool.query(
      `SELECT proname FROM pg_proc
         JOIN pg_namespace ON pg_namespace.oid = pg_proc.pronamespace
        WHERE nspname = 'public'
          AND proname IN ('update_updated_at_column', 'handle_new_user')`
    );
    const functionNames = functions.rows.map((row) => row.proname);
    if (!functionNames.includes('update_updated_at_column') || !functionNames.includes('handle_new_user')) {
      fail(`missing functions: ${functionNames.join(',')}`);
    }
    results.push('application functions present');

    console.log('BASELINE_VALIDATION_PASSED');
    for (const line of results) {
      console.log(`- ${line}`);
    }
  } finally {
    if (pool) {
      await pool.end();
    }
    if (cluster) {
      cluster.stop();
    }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
