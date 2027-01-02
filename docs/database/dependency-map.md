# Database dependency map

Inspected from the isolated implementation worktree on `db/supabase-migration-transition`.

## Active schema owners today

| Mechanism | Path | When it runs | Status |
| --- | --- | --- | --- |
| Backend boot migrations | `backend/server.js` → `applyMigrations()` | Every API start | Active on current production |
| CLI migrate | `backend/scripts/migrate.js`, `npm run migrate` | Manual / scripts | Active |
| Custom tracking | `public.schema_migrations` via `backend/db/index.js` | During boot/CLI | Active; 18 success rows on production |
| Historical SQL | `backend/db/migrations/000`–`016` plus `000b` | Applied by boot/CLI | Active historical set |
| Supabase migration history | `supabase_migrations.schema_migrations` | Not used | Empty on production |

## Historical custom migrations

| File | Role | Empty-db behavior |
| --- | --- | --- |
| `000_create_migration_tracking.sql` | Creates `schema_migrations` | Active, idempotent |
| `000b_create_core_tables.sql` | Core application tables | Active, idempotent |
| `001_create_asbuilt_tables.sql` | As-built table, enum, trigger | Active, mostly idempotent |
| `002_create_uploaded_files_table.sql` | Upload tracking | Active, **not idempotent** on committed main |
| `003_create_file_metadata_table.sql` | File metadata | Active |
| `004_ml_infrastructure.sql` | ML tables | Active |
| `005_telemetry_tables.sql` | Telemetry tables | Active |
| `006_add_form_review_columns.sql` | Form review columns | Active |
| `007_add_automation_jobs_table.sql` | Automation jobs | Active |
| `008_add_patches_and_destructs.sql` | Layout JSON columns | Active |
| `009_add_form_linking.sql` | Indexes/comments | Active |
| `010_create_user_settings.sql` | User settings | Active |
| `011_add_cardinal_directions.sql` | Cardinal direction | Active |
| `012_add_structured_location.sql` | Structured location | Active |
| `013_add_automation_trigger_timing.sql` | Automation timing | Active |
| `014_create_plan_geometry_model.sql` | Geometry and compliance | Active |
| `015_unique_panel_layouts_project_id.sql` | One layout per project | Active |
| `016_add_excel_import.sql` | Excel import tables and RLS | Active |

## Manual or operator SQL outside boot

These files can modify schema if an operator runs them. They are not applied by `applyMigrations()`.

- `scripts/setup-supabase-database.sql`
- `scripts/rls-policies.sql`
- `scripts/phase3-rls-and-documents-contract.sql` (explicitly non-production, unapplied)
- `scripts/phase4-schema-contract.sql`
- `setup-profiles-table.sql`
- `backend/setup-profiles-table.sql`
- `backend/scripts/*.sql`
- `scripts/add-admin-column.sql` (contains a specific user update; do not replay)

## ORM and application maps

- `backend/db/schema.js` is a Drizzle map. It does not apply schema.
- `shared/schema.ts` describes profiles for application types.
- Frontend and backend Data API reads use the caller JWT for `projects`, `documents`, `file_metadata`, and `asbuilt_records`.

## Runtime dependencies

- Backend requires `DATABASE_URL` and currently mutates schema on boot.
- Auth uses Supabase Auth. `profiles.id` references `auth.users`.
- Production storage buckets: none.
- Production extensions: `pgcrypto`, `uuid-ossp`, `pg_stat_statements`, `pg_graphql`, `supabase_vault`, `plpgsql`.
- CI empty-db tests currently apply `backend/db/migrations` to `postgres:16`.

## New authority

Reviewed empty-database schema now lives in `supabase/migrations/`. Production boot remains on the legacy mechanism until staging validation and explicit production approval.
