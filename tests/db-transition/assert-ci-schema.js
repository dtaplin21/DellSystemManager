#!/usr/bin/env node
'use strict';

const { Pool } = require('pg');

const REQUIRED_TABLES = [
  'users',
  'projects',
  'profiles',
  'panel_layouts',
  'documents',
  'asbuilt_records',
  'uploaded_files',
  'file_metadata',
  'automation_jobs',
  'excel_imports',
  'compliance_operations',
];

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !/127\.0\.0\.1|localhost/.test(databaseUrl)) {
    throw new Error('CI schema assertion requires a local DATABASE_URL');
  }
  if (databaseUrl.includes('chfdozvsvltdmglcuoqf')) {
    throw new Error('CI schema assertion refused the production project');
  }

  const pool = new Pool({ connectionString: databaseUrl, ssl: false });
  try {
    const tables = await pool.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [REQUIRED_TABLES]
    );
    if (tables.rowCount !== REQUIRED_TABLES.length) {
      throw new Error('Baseline schema is incomplete');
    }

    const backup = await pool.query(
      `SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'asbuilt_records_backup_20241003'`
    );
    if (backup.rowCount) {
      throw new Error('Backup table must not exist on a fresh database');
    }

    const rls = await pool.query(
      `SELECT relname FROM pg_class
         JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
        WHERE nspname = 'public'
          AND relname = ANY($1::text[])
          AND relrowsecurity = false`,
      [REQUIRED_TABLES]
    );
    if (rls.rowCount) {
      throw new Error(`RLS disabled on ${rls.rows.map((row) => row.relname).join(', ')}`);
    }

    console.log('CI_SCHEMA_ASSERTION_PASSED');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
