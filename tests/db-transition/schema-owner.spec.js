'use strict';

const {
  resolveSchemaOwner,
  assertSafeMigrationTarget,
  PRODUCTION_PROJECT_REF,
} = require('../../backend/db/schemaOwner');

describe('database schema owner guards', () => {
  test('defaults to the legacy boot mechanism', () => {
    expect(resolveSchemaOwner({})).toBe('legacy');
  });

  test('accepts the supabase owner flag', () => {
    expect(resolveSchemaOwner({ DB_SCHEMA_OWNER: 'supabase' })).toBe('supabase');
  });

  test('rejects an unknown owner', () => {
    expect(() => resolveSchemaOwner({ DB_SCHEMA_OWNER: 'both' })).toThrow(/legacy or supabase/);
  });

  test('refuses an implicit migration target', () => {
    expect(() => assertSafeMigrationTarget({
      databaseUrl: 'postgresql://baseline@127.0.0.1:5432/baseline',
      env: {},
    })).toThrow(/EXPECTED_DB_TARGET/);
  });

  test('refuses the production project from a staging target', () => {
    expect(() => assertSafeMigrationTarget({
      databaseUrl: `postgresql://postgres@db.${PRODUCTION_PROJECT_REF}.supabase.co:5432/postgres`,
      expectedTarget: 'staging',
      env: {},
    })).toThrow(/production project/);
  });

  test('refuses production migrations without explicit approval', () => {
    expect(() => assertSafeMigrationTarget({
      databaseUrl: `postgresql://postgres@db.${PRODUCTION_PROJECT_REF}.supabase.co:5432/postgres`,
      expectedTarget: 'production',
      env: {},
    })).toThrow(/explicitly-approved/);
  });
});
