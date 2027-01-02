#!/usr/bin/env node
'use strict';

/**
 * Validate Auth hooks and tenant isolation on a disposable local database
 * that stubs Supabase auth.uid(), auth.users, anon, and authenticated.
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

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exitCode = 1;
  throw new Error(message);
}

function run(bin, args) {
  const result = spawnSync(bin, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    fail(`${path.basename(bin)} failed: ${result.stderr || result.stdout || result.error}`);
  }
}

async function startCluster() {
  const dataDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'dsm-baseline-auth-'));
  const port = 56432 + Math.floor(Math.random() * 1000);
  run(path.join(PG_BIN, 'initdb'), ['-D', dataDir, '-U', 'baseline', '--auth=trust', '--no-instructions']);
  run(path.join(PG_BIN, 'pg_ctl'), [
    '-D', dataDir,
    '-l', path.join(dataDir, 'postgres.log'),
    '-o', `-p ${port} -k ${dataDir} -c listen_addresses=127.0.0.1`,
    '-w', 'start',
  ]);
  const adminPool = new Pool({
    connectionString: `postgresql://baseline@127.0.0.1:${port}/postgres`,
    ssl: false,
  });
  try {
    await adminPool.query('CREATE DATABASE baseline');
  } finally {
    await adminPool.end();
  }
  return {
    dataDir,
    databaseUrl: `postgresql://baseline@127.0.0.1:${port}/baseline`,
    stop() {
      spawnSync(path.join(PG_BIN, 'pg_ctl'), ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { encoding: 'utf8' });
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

async function applyMigrations(pool) {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    await pool.query(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
}

async function main() {
  let cluster;
  let pool;
  const results = [];

  try {
    cluster = await startCluster();
    if (!cluster.databaseUrl.includes('127.0.0.1')) {
      fail('Auth validation target is not local');
    }
    pool = new Pool({ connectionString: cluster.databaseUrl, ssl: false });

    await pool.query(`
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        raw_user_meta_data jsonb DEFAULT '{}'::jsonb
      );
      CREATE OR REPLACE FUNCTION auth.uid()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      GRANT authenticated TO baseline;
      GRANT anon TO baseline;
    `);

    await applyMigrations(pool);
    results.push('baseline applied on auth-stub database');

    const ownerId = '11111111-1111-1111-1111-111111111111';
    const otherId = '22222222-2222-2222-2222-222222222222';
    const ownerProject = '33333333-3333-3333-3333-333333333333';
    const otherProject = '44444444-4444-4444-4444-444444444444';

    await pool.query(
      `INSERT INTO auth.users (id, raw_user_meta_data)
       VALUES ($1, '{"display_name":"Owner"}'::jsonb), ($2, '{"display_name":"Other"}'::jsonb)`,
      [ownerId, otherId]
    );
    const profiles = await pool.query('SELECT id, display_name FROM profiles ORDER BY display_name');
    if (profiles.rowCount !== 2 || profiles.rows[0].display_name !== 'Other') {
      fail('handle_new_user did not create profile rows');
    }
    results.push('auth signup trigger created profiles');

    await pool.query(
      `INSERT INTO users (id, email) VALUES ($1, 'owner@example.test'), ($2, 'other@example.test')`,
      [ownerId, otherId]
    );
    await pool.query(
      `INSERT INTO projects (id, user_id, name) VALUES ($1, $2, 'Owner Project'), ($3, $4, 'Other Project')`,
      [ownerProject, ownerId, otherProject, otherId]
    );
    await pool.query(
      `INSERT INTO documents (id, project_id, name, type, size, path, uploaded_at, uploaded_by)
       VALUES
         ('55555555-5555-5555-5555-555555555555', $1, 'owner.pdf', 'pdf', 1, 'owner.pdf', NOW(), $2),
         ('66666666-6666-6666-6666-666666666666', $3, 'other.pdf', 'pdf', 1, 'other.pdf', NOW(), $4)`,
      [ownerProject, ownerId, otherProject, otherId]
    );

    await pool.query('SET ROLE authenticated');
    await pool.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ownerId]);

    const visibleProjects = await pool.query('SELECT id FROM projects ORDER BY name');
    if (visibleProjects.rowCount !== 1 || visibleProjects.rows[0].id !== ownerProject) {
      fail('authenticated owner saw the wrong projects');
    }
    const visibleDocs = await pool.query('SELECT name FROM documents ORDER BY name');
    if (visibleDocs.rowCount !== 1 || visibleDocs.rows[0].name !== 'owner.pdf') {
      fail('authenticated owner saw the wrong documents');
    }
    results.push('owner JWT sees only owned projects and documents');

    let insertBlocked = false;
    try {
      await pool.query(
        `INSERT INTO documents (id, project_id, name, type, size, path, uploaded_at, uploaded_by)
         VALUES ('77777777-7777-7777-7777-777777777777', $1, 'stolen.pdf', 'pdf', 1, 'stolen.pdf', NOW(), $2)`,
        [otherProject, ownerId]
      );
    } catch (_error) {
      insertBlocked = true;
    }
    if (!insertBlocked) {
      fail('owner inserted a document into another tenant project');
    }
    results.push('cross-tenant document insert blocked');

    await pool.query('RESET ROLE');
    await pool.query('SET ROLE anon');
    let anonBlocked = false;
    try {
      await pool.query('SELECT id FROM projects');
    } catch (_error) {
      anonBlocked = true;
    }
    if (!anonBlocked) {
      fail('anon role could read projects');
    }
    results.push('anon cannot read tenant tables');

    await pool.query('RESET ROLE');
    const policies = await pool.query(
      `SELECT COUNT(*)::int AS n FROM pg_policies WHERE schemaname = 'public'`
    );
    if (policies.rows[0].n < 10) {
      fail(`expected tenant policies, found ${policies.rows[0].n}`);
    }
    results.push(`tenant policies present (${policies.rows[0].n})`);

    console.log('AUTH_ISOLATION_VALIDATION_PASSED');
    for (const line of results) {
      console.log(`- ${line}`);
    }
  } finally {
    if (pool) {
      try { await pool.query('RESET ROLE'); } catch (_error) { /* cluster may already be stopping */ }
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
