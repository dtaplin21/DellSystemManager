'use strict';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.PGSSLMODE = 'disable';
process.env.SUPABASE_CONNECTION_MODE = 'auto';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://phase8-ci.example.test';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'phase8-anon-key';
process.env.SUPABASE_KEY = process.env.SUPABASE_KEY || 'phase8-anon-key';

const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { startDisposablePostgres } = require('../phase7-access/helpers/disposable-postgres');

const CORE_TABLES = [
  'users',
  'projects',
  'panel_layouts',
  'documents',
  'qc_data',
  'notifications',
  'panel_layout_requirements',
  'user_settings',
  'asbuilt_records',
  'uploaded_files',
];

describe('Phase 8 empty database builds from repo migrations', () => {
  let cluster;
  let adminPool;
  let dbName;

  beforeAll(async () => {
    cluster = await startDisposablePostgres();
    adminPool = new Pool({ connectionString: cluster.databaseUrl, ssl: false });
    dbName = `phase8_empty_${Date.now()}`;
    await adminPool.query(`CREATE DATABASE ${dbName}`);
  });

  afterAll(async () => {
    try {
      const dbExports = require('../../backend/db');
      if (dbExports.pool) {
        await dbExports.pool.end();
      }
    } catch (_error) {
      // Pool may already be closed.
    }
    if (adminPool) {
      try {
        await adminPool.query(`DROP DATABASE IF EXISTS ${dbName}`);
      } catch (_error) {
        // Disposable cluster shutdown will drop leftover databases.
      }
      await adminPool.end();
    }
    if (cluster) {
      await cluster.stop();
    }
  });

  test('applyMigrations creates the core tables on an empty database', async () => {
    const emptyUrl = cluster.databaseUrl.replace(/\/[^/]+$/, `/${dbName}`);
    process.env.DATABASE_URL = emptyUrl;

    const { applyMigrations, pool } = require('../../backend/db');
    await applyMigrations();

    const result = await pool.query(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = ANY($1::text[])
        ORDER BY table_name`,
      [CORE_TABLES]
    );
    expect(result.rows.map(row => row.table_name).sort()).toEqual([...CORE_TABLES].sort());

    const unique = await pool.query(
      `SELECT 1
         FROM pg_constraint
        WHERE conname = 'panel_layouts_project_id_key'`
    );
    expect(unique.rowCount).toBe(1);
  });

  test('applyMigrations can replay after schema exists and tracking is empty', async () => {
    const emptyUrl = cluster.databaseUrl.replace(/\/[^/]+$/, `/${dbName}`);
    process.env.DATABASE_URL = emptyUrl;

    const { applyMigrations, pool } = require('../../backend/db');
    await applyMigrations();

    const migrationFiles = fs
      .readdirSync(path.join(__dirname, '../../backend/db/migrations'))
      .filter(name => name.endsWith('.sql'));

    await pool.query('DELETE FROM schema_migrations');
    await applyMigrations();

    const tables = await pool.query(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = ANY($1::text[])
        ORDER BY table_name`,
      [CORE_TABLES]
    );
    expect(tables.rows.map(row => row.table_name).sort()).toEqual([...CORE_TABLES].sort());

    const tracked = await pool.query(
      `SELECT migration_name
         FROM schema_migrations
        WHERE success = true`
    );
    expect(tracked.rowCount).toBe(migrationFiles.length);

    const sourceFk = await pool.query(
      `SELECT 1
         FROM pg_constraint
        WHERE conname = 'fk_asbuilt_source_file'`
    );
    expect(sourceFk.rowCount).toBe(1);
  });
});
