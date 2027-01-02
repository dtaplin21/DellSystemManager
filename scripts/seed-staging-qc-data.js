#!/usr/bin/env node
'use strict';

/**
 * Insert synthetic QC fixtures into a verified staging database.
 * Refuses production and refuses to run without an explicit staging target.
 */

const { Pool } = require('pg');
const { assertSafeMigrationTarget, PRODUCTION_PROJECT_REF } = require('../backend/db/schemaOwner');

const OWNER_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
const OTHER_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2';
const PROJECT_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1';
const PANEL_ID = 'cccccccc-cccc-cccc-cccc-ccccccccccc1';
const DOCUMENT_ID = 'dddddddd-dddd-dddd-dddd-ddddddddddd1';
const UPLOAD_ID = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee1';
const ASBUILT_ID = 'ffffffff-ffff-ffff-ffff-fffffffffff1';

async function main() {
  const databaseUrl = process.env.DATABASE_URL || process.env.STAGING_DATABASE_URL;
  if (String(databaseUrl || '').includes(PRODUCTION_PROJECT_REF)) {
    throw new Error('Refusing to seed the production database');
  }
  assertSafeMigrationTarget({
    databaseUrl,
    expectedTarget: process.env.EXPECTED_DB_TARGET || 'staging',
  });

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: /localhost|127\.0\.0\.1/.test(databaseUrl) ? false : { rejectUnauthorized: false },
  });

  try {
    await pool.query(
      `INSERT INTO users (id, email, display_name, subscription, is_admin)
       VALUES
         ($1, 'staging.owner@example.test', 'Staging Owner', 'premium', false),
         ($2, 'staging.other@example.test', 'Staging Other', 'basic', false)
       ON CONFLICT (id) DO NOTHING`,
      [OWNER_ID, OTHER_ID]
    );
    await pool.query(
      `INSERT INTO projects (id, user_id, name, description, status, location)
       VALUES ($1, $2, 'Staging Landfill Cell 4', 'Synthetic QC project', 'active', 'Test Site')
       ON CONFLICT (id) DO NOTHING`,
      [PROJECT_ID, OWNER_ID]
    );
    await pool.query(
      `INSERT INTO panel_layouts (project_id, panels, patches, destructive_tests, width, height, scale, last_updated)
       VALUES (
         $1,
         $2::jsonb,
         $3::jsonb,
         $4::jsonb,
         1200,
         800,
         1,
         NOW()
       )
       ON CONFLICT (project_id) DO NOTHING`,
      [
        PROJECT_ID,
        JSON.stringify([{ id: PANEL_ID, name: 'P-1', x: 10, y: 10, width: 20, height: 40 }]),
        JSON.stringify([{ id: 'patch-1', panelId: PANEL_ID, x: 12, y: 14, radius: 2 }]),
        JSON.stringify([{ id: 'destruct-1', panelId: PANEL_ID, x: 16, y: 18, width: 3, height: 2 }]),
      ]
    );
    await pool.query(
      `INSERT INTO documents (id, project_id, name, type, size, path, uploaded_at, uploaded_by, text_content)
       VALUES ($1, $2, 'staging-plan.pdf', 'application/pdf', 128, 'staging-plan.pdf', NOW(), $3, 'Synthetic plan text')
       ON CONFLICT (id) DO NOTHING`,
      [DOCUMENT_ID, PROJECT_ID, OWNER_ID]
    );
    await pool.query(
      `INSERT INTO uploaded_files (
         id, project_id, filename, original_filename, file_path, domain, uploader_id, file_size
       ) VALUES ($1, $2, 'staging.xlsx', 'staging.xlsx', '/tmp/staging.xlsx', 'panel_placement', $3, 256)
       ON CONFLICT (id) DO NOTHING`,
      [UPLOAD_ID, PROJECT_ID, OWNER_ID]
    );
    await pool.query(
      `INSERT INTO asbuilt_records (
         id, project_id, panel_id, domain, source_doc_id, raw_data, mapped_data, status, source
       ) VALUES (
         $1, $2, $3, 'panel_placement', $4, '{"row":1}'::jsonb, '{"panel":"P-1"}'::jsonb, 'approved', 'import'
       )
       ON CONFLICT (id) DO NOTHING`,
      [ASBUILT_ID, PROJECT_ID, PANEL_ID, UPLOAD_ID]
    );
    await pool.query(
      `INSERT INTO asbuilt_records (
         project_id, panel_id, domain, raw_data, mapped_data, status, source
       ) VALUES
         ($1, $2, 'panel_seaming', '{"seam":"S-1"}'::jsonb, '{"seam":"S-1"}'::jsonb, 'pending', 'mobile'),
         ($1, $2, 'destructive', '{"coupon":"D-1"}'::jsonb, '{"coupon":"D-1"}'::jsonb, 'approved', 'web')`,
      [PROJECT_ID, PANEL_ID]
    );
    await pool.query(
      `INSERT INTO file_metadata (file_name, file_type, file_size, project_id, uploaded_by, domain, panel_id, metadata)
       VALUES ('staging.xlsx', 'excel', 256, $1, $2, 'panel_placement', $3, '{"synthetic":true}'::jsonb)`,
      [PROJECT_ID, OWNER_ID, PANEL_ID]
    );
    await pool.query(
      `INSERT INTO automation_jobs (job_id, asbuilt_record_id, project_id, upload_id, status, progress)
       VALUES ('staging-job-1', $1, $2, $3, 'completed', 100)
       ON CONFLICT (job_id) DO NOTHING`,
      [ASBUILT_ID, PROJECT_ID, UPLOAD_ID]
    );
    await pool.query(
      `INSERT INTO user_settings (user_id, auto_create_from_forms, auto_create_project_ids, automation_trigger_timing)
       VALUES ($1, true, '[]'::jsonb, 'approval')
       ON CONFLICT (user_id) DO NOTHING`,
      [OWNER_ID]
    );
    await pool.query(
      `INSERT INTO excel_imports (project_id, user_id, file_name, status, tables)
       VALUES ($1, $2, 'staging.xlsx', 'review', '[]'::jsonb)`,
      [PROJECT_ID, OWNER_ID]
    );
    await pool.query(
      `INSERT INTO compliance_operations (project_id, operation_type, operation_data, risk_level, status, proposed_by)
       VALUES ($1, 'REGISTER_LAYOUT', '{"synthetic":true}'::jsonb, 'low', 'pending', $2)`,
      [PROJECT_ID, OWNER_ID]
    );
    await pool.query(
      `INSERT INTO qc_data (id, project_id, type, panel_id, date, result, technician, created_at, created_by)
       VALUES ('99999999-9999-9999-9999-999999999991', $1, 'seam', 'P-1', NOW(), 'pass', 'Staging Tech', NOW(), $2)
       ON CONFLICT (id) DO NOTHING`,
      [PROJECT_ID, OWNER_ID]
    );

    console.log('STAGING_SYNTHETIC_SEED_COMPLETE');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
