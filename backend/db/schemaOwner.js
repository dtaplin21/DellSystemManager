'use strict';

const PRODUCTION_PROJECT_REF = 'chfdozvsvltdmglcuoqf';

const REQUIRED_TABLES = [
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
  'profiles',
];

function resolveSchemaOwner(env = process.env) {
  const raw = String(env.DB_SCHEMA_OWNER || 'legacy').trim().toLowerCase();
  if (raw !== 'legacy' && raw !== 'supabase') {
    throw new Error('DB_SCHEMA_OWNER must be legacy or supabase');
  }
  return raw;
}

function databaseUrlContainsProductionRef(databaseUrl) {
  return String(databaseUrl || '').includes(PRODUCTION_PROJECT_REF);
}

function assertSafeMigrationTarget(options = {}) {
  const env = options.env || process.env;
  const databaseUrl = options.databaseUrl || env.DATABASE_URL || '';
  const expectedTarget = String(options.expectedTarget || env.EXPECTED_DB_TARGET || '').trim().toLowerCase();

  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required before any migration command');
  }
  if (!expectedTarget) {
    throw new Error('EXPECTED_DB_TARGET must be set to local, ci, staging, or production');
  }
  if (!['local', 'ci', 'staging', 'production'].includes(expectedTarget)) {
    throw new Error('EXPECTED_DB_TARGET must be local, ci, staging, or production');
  }

  const isProduction = databaseUrlContainsProductionRef(databaseUrl);
  if (expectedTarget !== 'production' && isProduction) {
    throw new Error('Refusing to migrate the production project from a non-production target');
  }
  if (expectedTarget === 'production') {
    if (!isProduction) {
      throw new Error('Production migration target does not contain the production project reference');
    }
    if (env.ALLOW_PRODUCTION_MIGRATIONS !== 'explicitly-approved') {
      throw new Error('Production migrations require ALLOW_PRODUCTION_MIGRATIONS=explicitly-approved');
    }
  }
  if (expectedTarget === 'staging' && env.STAGING_SUPABASE_PROJECT_REF) {
    if (!databaseUrl.includes(env.STAGING_SUPABASE_PROJECT_REF)) {
      throw new Error('Staging DATABASE_URL does not contain STAGING_SUPABASE_PROJECT_REF');
    }
    if (env.STAGING_SUPABASE_PROJECT_REF === PRODUCTION_PROJECT_REF) {
      throw new Error('Staging project reference must not be the production project');
    }
  }

  return { expectedTarget, isProduction };
}

async function verifySupabaseSchema(pool) {
  const result = await pool.query(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = ANY($1::text[])`,
    [REQUIRED_TABLES]
  );
  const present = new Set(result.rows.map((row) => row.table_name));
  const missing = REQUIRED_TABLES.filter((table) => !present.has(table));
  if (missing.length) {
    throw new Error(`Supabase schema is incomplete; missing tables: ${missing.join(', ')}`);
  }
}

async function prepareSchemaForStartup(pool, applyLegacyMigrations) {
  const owner = resolveSchemaOwner();
  if (owner === 'legacy') {
    await applyLegacyMigrations();
    return { owner, appliedLegacy: true };
  }

  await verifySupabaseSchema(pool);
  return { owner, appliedLegacy: false };
}

module.exports = {
  PRODUCTION_PROJECT_REF,
  REQUIRED_TABLES,
  resolveSchemaOwner,
  databaseUrlContainsProductionRef,
  assertSafeMigrationTarget,
  verifySupabaseSchema,
  prepareSchemaForStartup,
};
