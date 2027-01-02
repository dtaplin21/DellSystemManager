# Supabase migrations

This directory is the authoritative database migration system for empty and staging databases.

- Reviewed migrations live in `supabase/migrations/`.
- Historical custom migrations remain in `backend/db/migrations/` for traceability.
- Do not replay the baseline against the existing production schema.
- Do not copy production customer data into seed files.
- `supabase/.temp/` is local CLI state and must stay uncommitted.

See `docs/database/` for the discovery map, production discrepancies, and the production transition plan.
