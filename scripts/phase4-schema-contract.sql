-- =============================================================================
-- Architecture Phase 4: schema contract inspection
--
-- NON-PRODUCTION ONLY. Do not run against production.
-- UNAPPLIED. This file is an operator inspection artifact.
-- It lives outside backend/db/migrations/ and MUST NOT be auto-applied by
-- backend/server.js or backend/scripts/migrate.js.
--
-- Live apply/verify is BLOCKED until a disposable non-production database is
-- available. Do not execute this file against any live, shared, or production
-- database.
--
-- This artifact is inspection-only:
--   - Do not ALTER tables.
--   - Do not ADD unique constraints or foreign keys.
--   - Do not DROP panel_layouts.
--   - Do not DROP panels.
--   - Do not delete data.
--   - Do not execute the commented provisional DDL at the bottom.
--
-- Canonical layout table is panel_layouts. Unused panels is inspected only.
-- Source contract:
--   panel_layouts exists
--   panel_layouts.project_id is unique (one layout row per project)
--   panel_layouts.project_id references projects(id) ON DELETE CASCADE
-- Live existence, uniqueness, and FK/cascade remain UNKNOWN until this
-- inspection runs on a disposable non-production database.
-- =============================================================================

SELECT 'NON-PRODUCTION ONLY: phase4 schema-contract inspection artifact. UNAPPLIED. Live apply/verify BLOCKED until a disposable non-production database is available.' AS warning;

-- -----------------------------------------------------------------------------
-- 1. Table existence: panel_layouts, unused panels, projects
-- -----------------------------------------------------------------------------

SELECT
  t.table_name,
  t.table_type
FROM information_schema.tables t
WHERE t.table_schema = 'public'
  AND t.table_name IN ('panel_layouts', 'panels', 'projects')
ORDER BY t.table_name;

SELECT
  EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'panel_layouts'
  ) AS panel_layouts_exists,
  EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'panels'
  ) AS unused_panels_exists,
  EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'projects'
  ) AS projects_exists;

-- -----------------------------------------------------------------------------
-- 2. panel_layouts columns. No ALTER.
-- -----------------------------------------------------------------------------

SELECT
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable,
  c.column_default
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'panel_layouts'
ORDER BY c.ordinal_position;

-- -----------------------------------------------------------------------------
-- 3. Unique project_id: constraints, unique indexes, primary key
-- -----------------------------------------------------------------------------

SELECT
  tc.constraint_name,
  tc.constraint_type,
  kcu.column_name,
  kcu.ordinal_position
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
 AND tc.table_schema = kcu.table_schema
WHERE tc.table_schema = 'public'
  AND tc.table_name = 'panel_layouts'
ORDER BY tc.constraint_type, tc.constraint_name, kcu.ordinal_position;

SELECT
  i.relname AS index_name,
  ix.indisunique AS is_unique,
  ix.indisprimary AS is_primary,
  pg_get_indexdef(ix.indexrelid) AS index_def
FROM pg_index ix
JOIN pg_class t ON t.oid = ix.indrelid
JOIN pg_class i ON i.oid = ix.indexrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND t.relname = 'panel_layouts'
ORDER BY i.relname;

-- Unique index or unique/primary constraint whose only key is project_id.
SELECT
  i.relname AS unique_project_id_index,
  pg_get_indexdef(ix.indexrelid) AS index_def
FROM pg_index ix
JOIN pg_class t ON t.oid = ix.indrelid
JOIN pg_class i ON i.oid = ix.indexrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
JOIN pg_attribute a
  ON a.attrelid = t.oid
 AND a.attnum = ix.indkey[0]
WHERE n.nspname = 'public'
  AND t.relname = 'panel_layouts'
  AND ix.indisunique
  AND ix.indnkeyatts = 1
  AND a.attname = 'project_id';

-- Duplicate project_id counts only. Does not print project ids.
DO $$
DECLARE
  duplicate_project_groups bigint;
  duplicate_extra_rows bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'panel_layouts'
  ) THEN
    RAISE NOTICE 'panel_layouts is absent; duplicate project_id inspection skipped';
  ELSIF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'panel_layouts'
      AND column_name = 'project_id'
  ) THEN
    RAISE NOTICE 'panel_layouts.project_id is absent; duplicate inspection skipped';
  ELSE
    SELECT COUNT(*)
      INTO duplicate_project_groups
    FROM (
      SELECT project_id
      FROM public.panel_layouts
      GROUP BY project_id
      HAVING COUNT(*) > 1
    ) duplicates;

    SELECT COALESCE(SUM(row_count - 1), 0)
      INTO duplicate_extra_rows
    FROM (
      SELECT COUNT(*) AS row_count
      FROM public.panel_layouts
      GROUP BY project_id
      HAVING COUNT(*) > 1
    ) extras;

    RAISE NOTICE
      'panel_layouts duplicate project_id groups=% extra_rows=% (fail closed if > 0 before any unique constraint)',
      duplicate_project_groups,
      duplicate_extra_rows;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 4. Child FK / ON DELETE behavior for panel_layouts.project_id
-- -----------------------------------------------------------------------------

SELECT
  tc.constraint_name,
  tc.constraint_type,
  kcu.column_name,
  ccu.table_schema AS foreign_table_schema,
  ccu.table_name AS foreign_table_name,
  ccu.column_name AS foreign_column_name,
  rc.update_rule,
  rc.delete_rule
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
 AND tc.table_schema = kcu.table_schema
LEFT JOIN information_schema.constraint_column_usage ccu
  ON tc.constraint_name = ccu.constraint_name
 AND tc.table_schema = ccu.table_schema
LEFT JOIN information_schema.referential_constraints rc
  ON rc.constraint_name = tc.constraint_name
 AND rc.constraint_schema = tc.table_schema
WHERE tc.table_schema = 'public'
  AND tc.table_name = 'panel_layouts'
  AND tc.constraint_type = 'FOREIGN KEY'
ORDER BY tc.constraint_name, kcu.column_name;

SELECT
  c.conname AS constraint_name,
  pg_get_constraintdef(c.oid) AS constraint_def,
  CASE c.confdeltype
    WHEN 'a' THEN 'NO ACTION'
    WHEN 'r' THEN 'RESTRICT'
    WHEN 'c' THEN 'CASCADE'
    WHEN 'n' THEN 'SET NULL'
    WHEN 'd' THEN 'SET DEFAULT'
    ELSE c.confdeltype::text
  END AS on_delete
FROM pg_constraint c
JOIN pg_class t ON t.oid = c.conrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND t.relname = 'panel_layouts'
  AND c.contype = 'f'
ORDER BY c.conname;

-- -----------------------------------------------------------------------------
-- 5. Other project child FKs. Delete integrity depends on these live rules.
--    Inspection only. Do not ADD or DROP constraints here.
-- -----------------------------------------------------------------------------

SELECT
  tc.table_name AS child_table,
  tc.constraint_name,
  kcu.column_name,
  ccu.table_name AS parent_table,
  ccu.column_name AS parent_column,
  rc.update_rule,
  rc.delete_rule
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
 AND tc.table_schema = kcu.table_schema
JOIN information_schema.constraint_column_usage ccu
  ON tc.constraint_name = ccu.constraint_name
 AND tc.table_schema = ccu.table_schema
JOIN information_schema.referential_constraints rc
  ON rc.constraint_name = tc.constraint_name
 AND rc.constraint_schema = tc.table_schema
WHERE tc.table_schema = 'public'
  AND tc.constraint_type = 'FOREIGN KEY'
  AND ccu.table_schema = 'public'
  AND ccu.table_name = 'projects'
ORDER BY tc.table_name, tc.constraint_name, kcu.column_name;

-- -----------------------------------------------------------------------------
-- 6. Fail-closed inspection notices. Read-only. Does not ALTER.
-- -----------------------------------------------------------------------------

DO $$
DECLARE
  panel_layouts_exists boolean;
  project_id_exists boolean;
  unique_project_id boolean;
  fk_to_projects boolean;
  fk_on_delete_cascade boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'panel_layouts'
  ) INTO panel_layouts_exists;

  IF NOT panel_layouts_exists THEN
    RAISE NOTICE 'FAIL-CLOSED: public.panel_layouts is absent. Canonical layout table is missing.';
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'panel_layouts'
      AND column_name = 'project_id'
  ) INTO project_id_exists;

  IF NOT project_id_exists THEN
    RAISE NOTICE 'FAIL-CLOSED: panel_layouts.project_id is absent.';
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_index ix
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a
      ON a.attrelid = t.oid
     AND a.attnum = ix.indkey[0]
    WHERE n.nspname = 'public'
      AND t.relname = 'panel_layouts'
      AND ix.indisunique
      AND ix.indnkeyatts = 1
      AND a.attname = 'project_id'
  ) INTO unique_project_id;

  IF NOT unique_project_id THEN
    RAISE NOTICE 'FAIL-CLOSED: panel_layouts.project_id has no single-column unique index or unique constraint.';
  ELSE
    RAISE NOTICE 'panel_layouts.project_id has a single-column unique index or unique constraint.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
     AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu
      ON tc.constraint_name = ccu.constraint_name
     AND tc.table_schema = ccu.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'panel_layouts'
      AND tc.constraint_type = 'FOREIGN KEY'
      AND kcu.column_name = 'project_id'
      AND ccu.table_name = 'projects'
      AND ccu.column_name = 'id'
  ) INTO fk_to_projects;

  IF NOT fk_to_projects THEN
    RAISE NOTICE 'FAIL-CLOSED: panel_layouts.project_id has no foreign key to projects.id.';
  ELSE
    RAISE NOTICE 'panel_layouts.project_id has a foreign key to projects.id.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_class p ON p.oid = c.confrelid
    JOIN pg_attribute a
      ON a.attrelid = t.oid
     AND a.attnum = c.conkey[1]
    WHERE n.nspname = 'public'
      AND t.relname = 'panel_layouts'
      AND c.contype = 'f'
      AND p.relname = 'projects'
      AND a.attname = 'project_id'
      AND c.confdeltype = 'c'
      AND array_length(c.conkey, 1) = 1
  ) INTO fk_on_delete_cascade;

  IF NOT fk_on_delete_cascade THEN
    RAISE NOTICE 'FAIL-CLOSED: panel_layouts.project_id FK is missing ON DELETE CASCADE.';
  ELSE
    RAISE NOTICE 'panel_layouts.project_id FK uses ON DELETE CASCADE.';
  END IF;
END $$;

-- Unused panels is inspected only. This artifact does not DROP panels.
SELECT
  c.column_name,
  c.data_type,
  c.is_nullable
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'panels'
ORDER BY c.ordinal_position;

-- =============================================================================
-- COMMENTED PROVISIONAL DDL. DO NOT EXECUTE.
-- Unique project_id and FK/cascade remain BLOCKED pending non-production
-- inspection. This artifact does not ALTER, ADD CONSTRAINT, or DROP.
--
-- Fail closed:
--   1. Confirm public.panel_layouts exists.
--   2. Confirm panel_layouts.project_id exists and is NOT NULL.
--   3. STOP if any project_id is duplicated. Do not delete extras here.
--   4. Confirm whether a unique constraint/index on project_id already exists.
--   5. Confirm whether project_id already references projects(id).
--   6. Confirm ON DELETE behavior. Source contract expects CASCADE.
--   7. Only after a clean disposable-database inspection may a later operator
--      add uniqueness or FK/cascade. That later change is out of scope here.
--   8. Do not DROP unused panels as part of this inspection.
--
-- Example fail-closed checks (commented, not executed):
--
-- -- Duplicate layouts must abort any unique-constraint plan.
-- -- SELECT project_id, COUNT(*)
-- -- FROM public.panel_layouts
-- -- GROUP BY project_id
-- -- HAVING COUNT(*) > 1;
--
-- -- Do not run:
-- -- ALTER TABLE public.panel_layouts
-- --   ADD CONSTRAINT panel_layouts_project_id_key UNIQUE (project_id);
-- -- ALTER TABLE public.panel_layouts
-- --   ADD CONSTRAINT panel_layouts_project_id_fkey
-- --   FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
-- -- DROP TABLE public.panels;
-- =============================================================================
