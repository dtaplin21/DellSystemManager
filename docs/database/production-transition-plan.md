# Production transition plan

This plan stops at the production approval gate. No production schema, migration history, environment variables, or boot behavior have been changed.

## Backup requirements

1. Take a verified logical backup of the production database before any approved change.
2. Confirm the backup restores into an isolated non-production database.
3. Record row counts for `users`, `projects`, `panel_layouts`, `asbuilt_records`, `documents`, and `uploaded_files`.
4. Keep the backup outside the staging branch. Do not restore production rows into staging.

## Baseline comparison

The reviewed empty-database baseline is in `supabase/migrations/`. Production discrepancies are listed in `docs/database/schema-discrepancies.md`.

Do not replay `20270102010000_application_schema_baseline.sql` against production. Production already has the application tables.

## Migration history reconciliation

1. Leave `public.schema_migrations` intact. It currently records the 18 custom files as successful.
2. After approval, create `supabase_migrations.schema_migrations` if needed.
3. Register the three baseline versions as already represented only after a schema comparison confirms the objects exist.
4. Apply later repair migrations for unresolved production discrepancies. Do not mark those repairs applied until they succeed.

## Compatibility assessment

- Backend boot still defaults to `DB_SCHEMA_OWNER=legacy`.
- `DB_SCHEMA_OWNER=supabase` verifies required tables and skips competing boot migrations.
- User-scoped Data API paths need the tenant policies on any new database. Production currently relies on API ownership checks and open grants.
- `002_create_uploaded_files_table.sql` is not replay-safe. A database initialized from the Supabase baseline must not also run the legacy boot files.

## Deployment sequence after approval

1. Confirm backup restore.
2. Compare production schema to the baseline and discrepancy list.
3. Apply only approved repair migrations.
4. Register Supabase history without recreating existing objects.
5. Deploy backend with `DB_SCHEMA_OWNER=legacy` first and confirm health.
6. Switch production to `DB_SCHEMA_OWNER=supabase` only after the repair and health checks pass.
7. Keep the historical `backend/db/migrations` files in the repository.

## Rollback and recovery

- If a repair migration fails, stop the deploy and restore from the verified backup if objects or data changed.
- If the backend fails after the owner switch, set `DB_SCHEMA_OWNER=legacy` only if the legacy files remain replay-safe on that schema. `002` is not replay-safe, so the safer rollback is restore plus the previous backend revision.
- Do not run `supabase db reset` against production.

## Data preservation checks

- Compare pre-change and post-change row counts.
- Confirm no backup table was dropped.
- Confirm Auth users and `profiles` still match.
- Confirm project ownership and document reads still succeed for a known owner.

## Health checks

- Backend `/health`
- Authenticated project list
- Document read for an owned project
- As-built file list for an owned project
- Excel import tables remain inaccessible to `anon`

## Expected downtime

History registration and additive repairs can be done with a short write pause. A restore would require a longer maintenance window. No production change is authorized yet.

## Approval gate

Stop here. Production schema changes, history registration, boot-mechanism disablement, and merge to production all require explicit approval.
