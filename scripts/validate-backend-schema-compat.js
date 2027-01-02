#!/usr/bin/env node
'use strict';

/**
 * Confirm the reviewed baseline contains the tables and columns the backend
 * Drizzle map and project-create path require. Uses a disposable local database.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { Pool } = require('pg');

const ROOT = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const PG_BIN = process.env.PHASE7_PG_BIN
  || '/Users/dominiquetaplin/.local/share/procore-asbuilt/pg/node_modules/@embedded-postgres/darwin-arm64/native/bin';

const BACKEND_TABLES = [
  'users',
  'projects',
  'panel_layouts',
  'documents',
  'qc_data',
  'notifications',
  'user_settings',
  'asbuilt_records',
  'uploaded_files',
  'file_metadata',
  'automation_jobs',
  'excel_imports',
  'excel_column_knowledge',
];

function fail(message) {
  console.error(`FAIL: ${message}`);
  throw new Error(message);
}

function run(bin, args) {
  const result = spawnSync(bin, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    fail(`${path.basename(bin)} failed: ${result.stderr || result.stdout || result.error}`);
  }
}

async function main() {
  const dataDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'dsm-backend-compat-'));
  const port = 57432 + Math.floor(Math.random() * 1000);
  let pool;
  try {
    run(path.join(PG_BIN, 'initdb'), ['-D', dataDir, '-U', 'baseline', '--auth=trust', '--no-instructions']);
    run(path.join(PG_BIN, 'pg_ctl'), [
      '-D', dataDir,
      '-l', path.join(dataDir, 'postgres.log'),
      '-o', `-p ${port} -k ${dataDir} -c listen_addresses=127.0.0.1`,
      '-w', 'start',
    ]);
    const admin = new Pool({
      connectionString: `postgresql://baseline@127.0.0.1:${port}/postgres`,
      ssl: false,
    });
    await admin.query('CREATE DATABASE baseline');
    await admin.end();

    pool = new Pool({
      connectionString: `postgresql://baseline@127.0.0.1:${port}/baseline`,
      ssl: false,
    });
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort();
    for (const file of files) {
      await pool.query(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
    }

    const tables = await pool.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [BACKEND_TABLES]
    );
    if (tables.rowCount !== BACKEND_TABLES.length) {
      fail('backend tables missing from baseline');
    }

    const userId = '11111111-1111-1111-1111-111111111111';
    const projectId = '33333333-3333-3333-3333-333333333333';
    await pool.query(
      `INSERT INTO users (id, email, display_name, subscription, is_admin)
       VALUES ($1, 'compat@example.test', 'Compat', 'basic', false)`,
      [userId]
    );
    const created = await pool.query(
      `INSERT INTO projects (id, user_id, name, description, status, location, created_at, updated_at)
       VALUES ($1, $2, 'Compat Project', '', 'active', '', NOW(), NOW())
       RETURNING scale, layout_width, layout_height, subscription`,
      [projectId, userId]
    );
    if (!created.rows[0] || created.rows[0].subscription !== 'basic') {
      fail('project create path did not receive live defaults');
    }

    await pool.query(
      `INSERT INTO user_settings (user_id, auto_create_from_forms, auto_create_project_ids)
       VALUES ($1, true, '[]'::jsonb)`,
      [userId]
    );

    console.log('BACKEND_SCHEMA_COMPAT_PASSED');
    console.log(`- backend tables present (${BACKEND_TABLES.length})`);
    console.log(`- project create defaults scale=${created.rows[0].scale} layout=${created.rows[0].layout_width}x${created.rows[0].layout_height}`);
  } finally {
    if (pool) {
      await pool.end();
    }
    spawnSync(path.join(PG_BIN, 'pg_ctl'), ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { encoding: 'utf8' });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
