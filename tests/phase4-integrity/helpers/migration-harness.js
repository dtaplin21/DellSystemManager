'use strict';

const fs = require('fs');
const path = require('path');
const {
  installSyntheticEnvironment,
  installNetworkGuard,
  installDotenvGuard,
  installSecretFileGuard,
  assertSafeTestDestinations,
  loadPgCopies,
} = require('./isolation-guard');

const MIGRATIONS_DIR = path.resolve(__dirname, '../../../backend/db/migrations');
const FIRST_FILE = '001_phase4_first_pending.sql';
const SECOND_FILE = '002_phase4_second_pending.sql';
const FIRST_SQL = '-- PHASE4_MIGRATION_FIRST\nSELECT 1;';
const SECOND_SQL = '-- PHASE4_MIGRATION_SECOND\nSELECT 2;';

function installMigrationMockPool(state) {
  class MigrationMockPool {
    constructor() {
      this.totalCount = 0;
      this.idleCount = 0;
      this.waitingCount = 0;
    }

    async connect() {
      return {
        query: (sql, params) => this.query(sql, params),
        release() {},
      };
    }

    async query(sql, params) {
      const text = String(sql);
      const normalized = text.replace(/\s+/g, ' ').trim().toLowerCase();
      state.queries.push({ sql: text, params });

      if (normalized.includes('information_schema.tables') && normalized.includes('schema_migrations')) {
        return { rows: [{ exists: true }] };
      }

      if (normalized.includes('from schema_migrations') && normalized.includes('success = true')) {
        if (state.failAppliedMigrationsQuery) {
          throw new Error('synthetic schema_migrations query failure');
        }
        return { rows: [] };
      }

      if (normalized.includes('from schema_migrations') && normalized.includes('success = false')) {
        return { rows: state.failedRows };
      }

      if (normalized === 'begin' || normalized === 'commit' || normalized === 'rollback') {
        return { rows: [] };
      }

      if (normalized.includes('insert into schema_migrations') || normalized.includes('create table schema_migrations')) {
        if (normalized.includes('success') && params && params[4] === false) {
          state.failedRows.push({
            migration_name: params[0],
            error_message: params[5],
            retry_count: 1,
          });
        }
        return { rows: [] };
      }

      if (text.includes('PHASE4_MIGRATION_FIRST') || text.includes('PHASE4_MIGRATION_SECOND')) {
        state.executedMigrationSql.push(text);
        if (state.failFirstMigration && text.includes('PHASE4_MIGRATION_FIRST')) {
          throw new Error('synthetic first pending migration failure');
        }
        return { rows: [] };
      }

      return { rows: [] };
    }

    async end() {}

    on() {
      return this;
    }
  }

  for (const pg of loadPgCopies()) {
    pg.Pool = MigrationMockPool;
    pg.__phase4IntegrityGuarded = 'migration-mock';
  }
}

function installMigrationFsMocks() {
  const promises = fs.promises;
  if (!promises.__phase4MigrationFsMocked) {
    const originalReaddir = promises.readdir.bind(promises);
    const originalReadFile = promises.readFile.bind(promises);

    promises.readdir = async (target, options) => {
      if (path.resolve(String(target)) === MIGRATIONS_DIR) {
        return [FIRST_FILE, SECOND_FILE];
      }
      return originalReaddir(target, options);
    };

    promises.readFile = async (target, options) => {
      const resolved = path.resolve(String(target));
      if (resolved === path.join(MIGRATIONS_DIR, FIRST_FILE)) {
        return FIRST_SQL;
      }
      if (resolved === path.join(MIGRATIONS_DIR, SECOND_FILE)) {
        return SECOND_SQL;
      }
      return originalReadFile(target, options);
    };

    promises.__phase4MigrationFsMocked = true;
  }
}

function createMigrationState(overrides = {}) {
  return {
    queries: [],
    executedMigrationSql: [],
    failedRows: [],
    failFirstMigration: true,
    failAppliedMigrationsQuery: false,
    ...overrides,
  };
}

async function loadApplyMigrations(state) {
  installDotenvGuard();
  installSecretFileGuard();
  installSyntheticEnvironment('test');
  installNetworkGuard();
  assertSafeTestDestinations();
  installMigrationFsMocks();

  jest.resetModules();
  installDotenvGuard();
  installSecretFileGuard();
  installSyntheticEnvironment('test');
  installNetworkGuard();
  installMigrationMockPool(state);
  installMigrationFsMocks();

  const db = require('../../../backend/db/index.js');
  return db.applyMigrations;
}

module.exports = {
  FIRST_SQL,
  SECOND_SQL,
  createMigrationState,
  loadApplyMigrations,
};
