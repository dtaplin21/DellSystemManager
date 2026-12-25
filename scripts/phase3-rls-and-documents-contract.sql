-- =============================================================================
-- Architecture Phase 3: RLS and documents contract
--
-- NON-PRODUCTION ONLY. Do not run against production.
-- Live apply/verify is BLOCKED until a disposable non-production database is
-- available.
--
-- This file is an unapplied operator artifact.
-- It lives outside backend/db/migrations/ and MUST NOT be auto-applied by
-- backend/server.js or backend/scripts/migrate.js.
--
-- Do not DROP tables. Do not delete data. Do not disable RLS.
-- Do not ALTER documents.uploaded_by type. Do not ADD a foreign key.
-- Do not execute the commented backfill plan in this artifact.
-- Do not include or paste production connection strings or secrets.
--
-- Tenancy:
--   projects.user_id = auth.uid()
--   child tables via project_id
--   user tables via user_id / id
-- Canonical layout table is panel_layouts, not unused panels.
-- Canonical documents columns:
--   id, project_id, name, type, size, path, uploaded_at, uploaded_by, text_content
-- =============================================================================

SELECT 'NON-PRODUCTION ONLY: phase3 RLS and documents-contract artifact. Live apply/verify BLOCKED until a disposable non-production database is available.' AS warning;

BEGIN;

-- Fail closed unless this is a Supabase-style database that exposes auth.uid().
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'auth'
      AND p.proname = 'uid'
  ) THEN
    RAISE EXCEPTION
      'auth.uid() is required. Apply this artifact only to a disposable non-production Supabase database.';
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO authenticated;

-- -----------------------------------------------------------------------------
-- Helper pattern: enable RLS, replace policies, grant only DML needed by
-- authenticated users. Missing tables are skipped because live schema is unknown.
-- -----------------------------------------------------------------------------

-- users: user table via id
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'users'
  ) THEN
    EXECUTE 'ALTER TABLE public.users ENABLE ROW LEVEL SECURITY';

    EXECUTE 'DROP POLICY IF EXISTS "Users can view own user row" ON public.users';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert own user row" ON public.users';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update own user row" ON public.users';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete own user row" ON public.users';

    EXECUTE $p$
      CREATE POLICY "Users can view own user row" ON public.users
        FOR SELECT TO authenticated
        USING (auth.uid() = id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can insert own user row" ON public.users
        FOR INSERT TO authenticated
        WITH CHECK (auth.uid() = id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can update own user row" ON public.users
        FOR UPDATE TO authenticated
        USING (auth.uid() = id)
        WITH CHECK (auth.uid() = id)
    $p$;

    EXECUTE 'REVOKE ALL ON TABLE public.users FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON TABLE public.users FROM anon';
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.users FROM authenticated';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON TABLE public.users TO authenticated';
  END IF;
END $$;

-- profiles: user table via id
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'profiles'
  ) THEN
    EXECUTE 'ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY';

    EXECUTE 'DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete own profile" ON public.profiles';

    EXECUTE $p$
      CREATE POLICY "Users can view own profile" ON public.profiles
        FOR SELECT TO authenticated
        USING (auth.uid() = id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can insert own profile" ON public.profiles
        FOR INSERT TO authenticated
        WITH CHECK (auth.uid() = id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can update own profile" ON public.profiles
        FOR UPDATE TO authenticated
        USING (auth.uid() = id)
        WITH CHECK (auth.uid() = id)
    $p$;

    EXECUTE 'REVOKE ALL ON TABLE public.profiles FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON TABLE public.profiles FROM anon';
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.profiles FROM authenticated';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated';
  END IF;
END $$;

-- projects: projects.user_id = auth.uid()
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'projects'
  ) THEN
    EXECUTE 'ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY';

    EXECUTE 'DROP POLICY IF EXISTS "Users can view their own projects" ON public.projects';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert their own projects" ON public.projects';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update their own projects" ON public.projects';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete their own projects" ON public.projects';

    EXECUTE $p$
      CREATE POLICY "Users can view their own projects" ON public.projects
        FOR SELECT TO authenticated
        USING (auth.uid() = user_id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can insert their own projects" ON public.projects
        FOR INSERT TO authenticated
        WITH CHECK (auth.uid() = user_id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can update their own projects" ON public.projects
        FOR UPDATE TO authenticated
        USING (auth.uid() = user_id)
        WITH CHECK (auth.uid() = user_id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can delete their own projects" ON public.projects
        FOR DELETE TO authenticated
        USING (auth.uid() = user_id)
    $p$;

    EXECUTE 'REVOKE ALL ON TABLE public.projects FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON TABLE public.projects FROM anon';
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.projects FROM authenticated';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.projects TO authenticated';
  END IF;
END $$;

-- panel_layouts: child table via project_id. Canonical layout table.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'panel_layouts'
  ) THEN
    EXECUTE 'ALTER TABLE public.panel_layouts ENABLE ROW LEVEL SECURITY';

    EXECUTE 'DROP POLICY IF EXISTS "Users can view panel layouts from their projects" ON public.panel_layouts';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert panel layouts to their projects" ON public.panel_layouts';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update panel layouts from their projects" ON public.panel_layouts';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete panel layouts from their projects" ON public.panel_layouts';

    EXECUTE $p$
      CREATE POLICY "Users can view panel layouts from their projects" ON public.panel_layouts
        FOR SELECT TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = panel_layouts.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can insert panel layouts to their projects" ON public.panel_layouts
        FOR INSERT TO authenticated
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = panel_layouts.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can update panel layouts from their projects" ON public.panel_layouts
        FOR UPDATE TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = panel_layouts.project_id
              AND projects.user_id = auth.uid()
          )
        )
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = panel_layouts.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can delete panel layouts from their projects" ON public.panel_layouts
        FOR DELETE TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = panel_layouts.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;

    EXECUTE 'REVOKE ALL ON TABLE public.panel_layouts FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON TABLE public.panel_layouts FROM anon';
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.panel_layouts FROM authenticated';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.panel_layouts TO authenticated';
  END IF;
END $$;

-- documents: SELECT/INSERT/UPDATE/DELETE follow project ownership,
-- matching scripts/rls-policies.sql lines 80-116.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'documents'
  ) THEN
    EXECUTE 'ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY';

    EXECUTE 'DROP POLICY IF EXISTS "Users can view documents from their projects" ON public.documents';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert documents to their projects" ON public.documents';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update documents from their projects" ON public.documents';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete documents from their projects" ON public.documents';

    EXECUTE $p$
      CREATE POLICY "Users can view documents from their projects" ON public.documents
        FOR SELECT TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = documents.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can insert documents to their projects" ON public.documents
        FOR INSERT TO authenticated
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = documents.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can update documents from their projects" ON public.documents
        FOR UPDATE TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = documents.project_id
              AND projects.user_id = auth.uid()
          )
        )
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = documents.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can delete documents from their projects" ON public.documents
        FOR DELETE TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = documents.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;

    EXECUTE 'REVOKE ALL ON TABLE public.documents FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON TABLE public.documents FROM anon';
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.documents FROM authenticated';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.documents TO authenticated';
  END IF;
END $$;

-- Remaining project-owned tenant tables reachable with a user JWT.
DO $$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'asbuilt_records',
    'file_metadata',
    'uploaded_files',
    'panel_layout_requirements',
    'plan_geometry_models',
    'layout_transforms',
    'compliance_operations',
    'compliance_validations',
    'automation_jobs',
    'import_sessions',
    'import_analyses',
    'panels'
  ];
  select_name text;
  insert_name text;
  update_name text;
  delete_name text;
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.%I FROM authenticated', t);

      IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'projects'
      ) OR NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = t AND column_name = 'project_id'
      ) THEN
        CONTINUE;
      END IF;

      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);

      -- Drop known legacy policy names where they exist.
      IF t = 'panels' THEN
        EXECUTE 'DROP POLICY IF EXISTS "Users can view panels from their projects" ON public.panels';
        EXECUTE 'DROP POLICY IF EXISTS "Users can insert panels to their projects" ON public.panels';
        EXECUTE 'DROP POLICY IF EXISTS "Users can update panels from their projects" ON public.panels';
        EXECUTE 'DROP POLICY IF EXISTS "Users can delete panels from their projects" ON public.panels';
      ELSIF t = 'import_sessions' THEN
        EXECUTE 'DROP POLICY IF EXISTS "Users can view import sessions for their projects" ON public.import_sessions';
        EXECUTE 'DROP POLICY IF EXISTS "Users can insert import sessions for their projects" ON public.import_sessions';
      ELSIF t = 'import_analyses' THEN
        EXECUTE 'DROP POLICY IF EXISTS "Users can view import analyses for their projects" ON public.import_analyses';
        EXECUTE 'DROP POLICY IF EXISTS "Users can insert import analyses for their projects" ON public.import_analyses';
      END IF;

      select_name := format('Users can view %s from their projects', t);
      insert_name := format('Users can insert %s to their projects', t);
      update_name := format('Users can update %s from their projects', t);
      delete_name := format('Users can delete %s from their projects', t);

      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', select_name, t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', insert_name, t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', update_name, t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', delete_name, t);

      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR SELECT TO authenticated
          USING (
            EXISTS (
              SELECT 1 FROM public.projects
              WHERE projects.id = %I.project_id
                AND projects.user_id = auth.uid()
            )
          )
      $p$, select_name, t, t);

      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR INSERT TO authenticated
          WITH CHECK (
            EXISTS (
              SELECT 1 FROM public.projects
              WHERE projects.id = %I.project_id
                AND projects.user_id = auth.uid()
            )
          )
      $p$, insert_name, t, t);

      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR UPDATE TO authenticated
          USING (
            EXISTS (
              SELECT 1 FROM public.projects
              WHERE projects.id = %I.project_id
                AND projects.user_id = auth.uid()
            )
          )
          WITH CHECK (
            EXISTS (
              SELECT 1 FROM public.projects
              WHERE projects.id = %I.project_id
                AND projects.user_id = auth.uid()
            )
          )
      $p$, update_name, t, t, t);

      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR DELETE TO authenticated
          USING (
            EXISTS (
              SELECT 1 FROM public.projects
              WHERE projects.id = %I.project_id
                AND projects.user_id = auth.uid()
            )
          )
      $p$, delete_name, t, t);

    END IF;
  END LOOP;
END $$;

-- qc_data: child table via project_id, using the historical policy names from
-- scripts/rls-policies.sql.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'qc_data'
  ) THEN
    EXECUTE 'ALTER TABLE public.qc_data ENABLE ROW LEVEL SECURITY';

    EXECUTE 'DROP POLICY IF EXISTS "Users can view qc_data from their projects" ON public.qc_data';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert qc_data to their projects" ON public.qc_data';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update qc_data from their projects" ON public.qc_data';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete qc_data from their projects" ON public.qc_data';
    EXECUTE 'DROP POLICY IF EXISTS "Users can view QC data from their projects" ON public.qc_data';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert QC data to their projects" ON public.qc_data';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update QC data from their projects" ON public.qc_data';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete QC data from their projects" ON public.qc_data';

    EXECUTE $p$
      CREATE POLICY "Users can view QC data from their projects" ON public.qc_data
        FOR SELECT TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = qc_data.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can insert QC data to their projects" ON public.qc_data
        FOR INSERT TO authenticated
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = qc_data.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can update QC data from their projects" ON public.qc_data
        FOR UPDATE TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = qc_data.project_id
              AND projects.user_id = auth.uid()
          )
        )
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = qc_data.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can delete QC data from their projects" ON public.qc_data
        FOR DELETE TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.projects
            WHERE projects.id = qc_data.project_id
              AND projects.user_id = auth.uid()
          )
        )
    $p$;

    EXECUTE 'REVOKE ALL ON TABLE public.qc_data FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON TABLE public.qc_data FROM anon';
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.qc_data FROM authenticated';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.qc_data TO authenticated';
  END IF;
END $$;

-- notifications: user table via user_id
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'notifications'
  ) THEN
    EXECUTE 'ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY';

    EXECUTE 'DROP POLICY IF EXISTS "Users can view their own notifications" ON public.notifications';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert their own notifications" ON public.notifications';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update their own notifications" ON public.notifications';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete their own notifications" ON public.notifications';

    EXECUTE $p$
      CREATE POLICY "Users can view their own notifications" ON public.notifications
        FOR SELECT TO authenticated
        USING (auth.uid() = user_id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can insert their own notifications" ON public.notifications
        FOR INSERT TO authenticated
        WITH CHECK (auth.uid() = user_id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can update their own notifications" ON public.notifications
        FOR UPDATE TO authenticated
        USING (auth.uid() = user_id)
        WITH CHECK (auth.uid() = user_id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can delete their own notifications" ON public.notifications
        FOR DELETE TO authenticated
        USING (auth.uid() = user_id)
    $p$;

    EXECUTE 'REVOKE ALL ON TABLE public.notifications FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON TABLE public.notifications FROM anon';
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.notifications FROM authenticated';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notifications TO authenticated';
  END IF;
END $$;

-- user_settings: user table via user_id
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'user_settings'
  ) THEN
    EXECUTE 'ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY';

    EXECUTE 'DROP POLICY IF EXISTS "Users can view own user_settings" ON public.user_settings';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert own user_settings" ON public.user_settings';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update own user_settings" ON public.user_settings';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete own user_settings" ON public.user_settings';

    EXECUTE $p$
      CREATE POLICY "Users can view own user_settings" ON public.user_settings
        FOR SELECT TO authenticated
        USING (auth.uid() = user_id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can insert own user_settings" ON public.user_settings
        FOR INSERT TO authenticated
        WITH CHECK (auth.uid() = user_id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can update own user_settings" ON public.user_settings
        FOR UPDATE TO authenticated
        USING (auth.uid() = user_id)
        WITH CHECK (auth.uid() = user_id)
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can delete own user_settings" ON public.user_settings
        FOR DELETE TO authenticated
        USING (auth.uid() = user_id)
    $p$;

    EXECUTE 'REVOKE ALL ON TABLE public.user_settings FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON TABLE public.user_settings FROM anon';
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.user_settings FROM authenticated';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_settings TO authenticated';
  END IF;
END $$;

-- Other user-owned tables via user_id. user_id may be uuid or varchar; compare as text.
DO $$
DECLARE
  t text;
  user_tables text[] := ARRAY[
    'import_patterns',
    'prompt_performance',
    'ml_predictions',
    'ml_audit_log',
    'cost_metrics',
    'error_logs',
    'performance_metrics'
  ];
  select_name text;
  insert_name text;
  update_name text;
  delete_name text;
BEGIN
  FOREACH t IN ARRAY user_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t AND column_name = 'user_id'
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

      select_name := format('Users can view own %s', t);
      insert_name := format('Users can insert own %s', t);
      update_name := format('Users can update own %s', t);
      delete_name := format('Users can delete own %s', t);

      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', select_name, t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', insert_name, t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', update_name, t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', delete_name, t);

      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR SELECT TO authenticated
          USING (user_id::text = auth.uid()::text)
      $p$, select_name, t);

      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR INSERT TO authenticated
          WITH CHECK (user_id::text = auth.uid()::text)
      $p$, insert_name, t);

      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR UPDATE TO authenticated
          USING (user_id::text = auth.uid()::text)
          WITH CHECK (user_id::text = auth.uid()::text)
      $p$, update_name, t);

      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR DELETE TO authenticated
          USING (user_id::text = auth.uid()::text)
      $p$, delete_name, t);

      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.%I FROM authenticated', t);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    END IF;
  END LOOP;
END $$;

-- import_duplicates: child of import_sessions, then projects.user_id
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'import_duplicates'
  ) THEN
    EXECUTE 'ALTER TABLE public.import_duplicates ENABLE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE ALL ON TABLE public.import_duplicates FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON TABLE public.import_duplicates FROM anon';
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.import_duplicates FROM authenticated';

    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'import_sessions'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'projects'
    ) THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.import_duplicates TO authenticated';

    EXECUTE 'DROP POLICY IF EXISTS "Users can view import duplicates for their projects" ON public.import_duplicates';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert import duplicates for their projects" ON public.import_duplicates';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update import duplicates for their projects" ON public.import_duplicates';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete import duplicates for their projects" ON public.import_duplicates';

    EXECUTE $p$
      CREATE POLICY "Users can view import duplicates for their projects" ON public.import_duplicates
        FOR SELECT TO authenticated
        USING (
          EXISTS (
            SELECT 1
            FROM public.import_sessions s
            JOIN public.projects p ON p.id = s.project_id
            WHERE s.id = import_duplicates.import_session_id
              AND p.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can insert import duplicates for their projects" ON public.import_duplicates
        FOR INSERT TO authenticated
        WITH CHECK (
          EXISTS (
            SELECT 1
            FROM public.import_sessions s
            JOIN public.projects p ON p.id = s.project_id
            WHERE s.id = import_duplicates.import_session_id
              AND p.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can update import duplicates for their projects" ON public.import_duplicates
        FOR UPDATE TO authenticated
        USING (
          EXISTS (
            SELECT 1
            FROM public.import_sessions s
            JOIN public.projects p ON p.id = s.project_id
            WHERE s.id = import_duplicates.import_session_id
              AND p.user_id = auth.uid()
          )
        )
        WITH CHECK (
          EXISTS (
            SELECT 1
            FROM public.import_sessions s
            JOIN public.projects p ON p.id = s.project_id
            WHERE s.id = import_duplicates.import_session_id
              AND p.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can delete import duplicates for their projects" ON public.import_duplicates
        FOR DELETE TO authenticated
        USING (
          EXISTS (
            SELECT 1
            FROM public.import_sessions s
            JOIN public.projects p ON p.id = s.project_id
            WHERE s.id = import_duplicates.import_session_id
              AND p.user_id = auth.uid()
          )
        )
    $p$;
    END IF;

  END IF;
END $$;

-- ai_accuracy_log: child of asbuilt_records via import_id
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'ai_accuracy_log'
  ) THEN
    EXECUTE 'ALTER TABLE public.ai_accuracy_log ENABLE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE ALL ON TABLE public.ai_accuracy_log FROM PUBLIC';
    EXECUTE 'REVOKE ALL ON TABLE public.ai_accuracy_log FROM anon';
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.ai_accuracy_log FROM authenticated';

    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'asbuilt_records'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'projects'
    ) THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_accuracy_log TO authenticated';

    EXECUTE 'DROP POLICY IF EXISTS "Users can view ai_accuracy_log from their projects" ON public.ai_accuracy_log';
    EXECUTE 'DROP POLICY IF EXISTS "Users can insert ai_accuracy_log to their projects" ON public.ai_accuracy_log';
    EXECUTE 'DROP POLICY IF EXISTS "Users can update ai_accuracy_log from their projects" ON public.ai_accuracy_log';
    EXECUTE 'DROP POLICY IF EXISTS "Users can delete ai_accuracy_log from their projects" ON public.ai_accuracy_log';

    EXECUTE $p$
      CREATE POLICY "Users can view ai_accuracy_log from their projects" ON public.ai_accuracy_log
        FOR SELECT TO authenticated
        USING (
          EXISTS (
            SELECT 1
            FROM public.asbuilt_records ar
            JOIN public.projects p ON p.id = ar.project_id
            WHERE ar.id = ai_accuracy_log.import_id
              AND p.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can insert ai_accuracy_log to their projects" ON public.ai_accuracy_log
        FOR INSERT TO authenticated
        WITH CHECK (
          EXISTS (
            SELECT 1
            FROM public.asbuilt_records ar
            JOIN public.projects p ON p.id = ar.project_id
            WHERE ar.id = ai_accuracy_log.import_id
              AND p.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can update ai_accuracy_log from their projects" ON public.ai_accuracy_log
        FOR UPDATE TO authenticated
        USING (
          EXISTS (
            SELECT 1
            FROM public.asbuilt_records ar
            JOIN public.projects p ON p.id = ar.project_id
            WHERE ar.id = ai_accuracy_log.import_id
              AND p.user_id = auth.uid()
          )
        )
        WITH CHECK (
          EXISTS (
            SELECT 1
            FROM public.asbuilt_records ar
            JOIN public.projects p ON p.id = ar.project_id
            WHERE ar.id = ai_accuracy_log.import_id
              AND p.user_id = auth.uid()
          )
        )
    $p$;
    EXECUTE $p$
      CREATE POLICY "Users can delete ai_accuracy_log from their projects" ON public.ai_accuracy_log
        FOR DELETE TO authenticated
        USING (
          EXISTS (
            SELECT 1
            FROM public.asbuilt_records ar
            JOIN public.projects p ON p.id = ar.project_id
            WHERE ar.id = ai_accuracy_log.import_id
              AND p.user_id = auth.uid()
          )
        )
    $p$;
    END IF;

  END IF;
END $$;

-- Operational tables: enable RLS and deny authenticated DML. No policies.
DO $$
DECLARE
  t text;
  locked_tables text[] := ARRAY[
    'schema_migrations',
    'analytics_events',
    'ml_models'
  ];
BEGIN
  FOREACH t IN ARRAY locked_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', t);
    END IF;
  END LOOP;
END $$;

-- Serial sequences used by telemetry tables, if those tables exist.
DO $$
DECLARE
  seq text;
  seqs text[] := ARRAY[
    'cost_metrics_id_seq',
    'error_logs_id_seq',
    'performance_metrics_id_seq'
  ];
BEGIN
  FOREACH seq IN ARRAY seqs LOOP
    IF EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'S' AND c.relname = seq
    ) THEN
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO authenticated', seq);
    END IF;
  END LOOP;
END $$;

COMMIT;

-- =============================================================================
-- Documents contract inspection. Read-only. Does not ALTER TYPE or ADD FK.
-- Live uploaded_by type remains UNKNOWN until this inspection runs on a
-- disposable non-production database.
-- =============================================================================

SELECT
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable,
  c.character_maximum_length,
  c.column_default
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'documents'
ORDER BY c.ordinal_position;

SELECT
  tc.constraint_name,
  tc.constraint_type,
  kcu.column_name,
  ccu.table_schema AS foreign_table_schema,
  ccu.table_name AS foreign_table_name,
  ccu.column_name AS foreign_column_name
FROM information_schema.table_constraints tc
LEFT JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
 AND tc.table_schema = kcu.table_schema
LEFT JOIN information_schema.constraint_column_usage ccu
  ON tc.constraint_name = ccu.constraint_name
 AND tc.table_schema = ccu.table_schema
WHERE tc.table_schema = 'public'
  AND tc.table_name = 'documents'
ORDER BY tc.constraint_type, tc.constraint_name, kcu.column_name;

-- uploaded_by type, nullability, and foreign keys only. No ALTER.
SELECT
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable,
  c.character_maximum_length
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'documents'
  AND c.column_name = 'uploaded_by';

SELECT
  tc.constraint_name,
  tc.constraint_type,
  kcu.column_name,
  ccu.table_schema AS foreign_table_schema,
  ccu.table_name AS foreign_table_name,
  ccu.column_name AS foreign_column_name
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
 AND tc.table_schema = kcu.table_schema
LEFT JOIN information_schema.constraint_column_usage ccu
  ON tc.constraint_name = ccu.constraint_name
 AND tc.table_schema = ccu.table_schema
WHERE tc.table_schema = 'public'
  AND tc.table_name = 'documents'
  AND kcu.column_name = 'uploaded_by';

-- Value-shape counts only. Does not print uploaded_by values.
DO $$
DECLARE
  uploaded_by_type text;
  total_rows bigint;
  uuid_shaped bigint;
  email_shaped bigint;
  other_shaped bigint;
  null_rows bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'documents'
      AND column_name = 'uploaded_by'
  ) THEN
    RAISE NOTICE 'documents.uploaded_by is absent; inspection skipped';
  ELSE
    SELECT c.data_type
      INTO uploaded_by_type
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'documents'
      AND c.column_name = 'uploaded_by';

    EXECUTE $q$
      SELECT
        COUNT(*)::bigint,
        COUNT(*) FILTER (
          WHERE uploaded_by IS NOT NULL
            AND uploaded_by::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        )::bigint,
        COUNT(*) FILTER (
          WHERE uploaded_by IS NOT NULL
            AND uploaded_by::text LIKE '%@%'
        )::bigint,
        COUNT(*) FILTER (
          WHERE uploaded_by IS NOT NULL
            AND uploaded_by::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            AND uploaded_by::text NOT LIKE '%@%'
        )::bigint,
        COUNT(*) FILTER (WHERE uploaded_by IS NULL)::bigint
      FROM public.documents
    $q$
    INTO total_rows, uuid_shaped, email_shaped, other_shaped, null_rows;

    RAISE NOTICE
      'documents.uploaded_by inspection: type=%, total=%, uuid_shaped=%, email_shaped=%, other_shaped=%, null_rows=%',
      uploaded_by_type, total_rows, uuid_shaped, email_shaped, other_shaped, null_rows;
  END IF;
END $$;

-- Ambiguity counts for display-name / email backfill candidates.
-- Fail closed later if unmatched_or_ambiguous > 0. Does not print names or emails.
DO $$
DECLARE
  unmatched_or_ambiguous bigint := 0;
  users_ready boolean := false;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'documents'
      AND column_name = 'uploaded_by'
  ) THEN
    RAISE NOTICE 'documents.uploaded_by is absent; ambiguity inspection skipped';
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'email'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'display_name'
    ) INTO users_ready;

    IF NOT users_ready THEN
      EXECUTE $q$
        SELECT COUNT(*)::bigint
        FROM public.documents d
        WHERE d.uploaded_by IS NOT NULL
          AND d.uploaded_by::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      $q$
      INTO unmatched_or_ambiguous;
    ELSE
      EXECUTE $q$
        WITH src AS (
          SELECT d.id, d.uploaded_by::text AS uploaded_by
          FROM public.documents d
          WHERE d.uploaded_by IS NOT NULL
            AND d.uploaded_by::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        ),
        email_matches AS (
          SELECT s.id, COUNT(DISTINCT u.id) AS match_count, MIN(u.id::text) AS matched_id
          FROM src s
          LEFT JOIN public.users u ON lower(u.email) = lower(s.uploaded_by)
          GROUP BY s.id
        ),
        display_matches AS (
          SELECT s.id, COUNT(DISTINCT u.id) AS match_count, MIN(u.id::text) AS matched_id
          FROM src s
          LEFT JOIN public.users u ON u.display_name = s.uploaded_by
          GROUP BY s.id
        )
        SELECT COUNT(*)::bigint
        FROM src s
        JOIN email_matches e ON e.id = s.id
        JOIN display_matches d ON d.id = s.id
        WHERE e.match_count > 1
           OR d.match_count > 1
           OR (e.match_count <> 1 AND d.match_count <> 1)
           OR (
             e.match_count = 1
             AND d.match_count = 1
             AND e.matched_id IS DISTINCT FROM d.matched_id
           )
      $q$
      INTO unmatched_or_ambiguous;
    END IF;

    RAISE NOTICE
      'documents.uploaded_by non-uuid unmatched_or_ambiguous=% (fail closed if > 0)',
      unmatched_or_ambiguous;
  END IF;
END $$;

-- Read-only policy listing for a later operator. This is not live verification.
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'users',
    'profiles',
    'projects',
    'panel_layouts',
    'documents',
    'qc_data',
    'notifications',
    'asbuilt_records',
    'file_metadata',
    'uploaded_files',
    'panel_layout_requirements',
    'plan_geometry_models',
    'layout_transforms',
    'compliance_operations',
    'compliance_validations',
    'automation_jobs',
    'import_sessions',
    'import_analyses',
    'import_duplicates',
    'user_settings',
    'panels'
  )
ORDER BY tablename, policyname;

-- =============================================================================
-- COMMENTED BACKFILL PLAN. DO NOT EXECUTE.
-- UUID conversion and FK remain BLOCKED pending non-production inspection.
-- This artifact does not ALTER TYPE and does not ADD a foreign key.
--
-- Fail closed:
--   1. Confirm documents.uploaded_by live type from the inspection queries above.
--   2. If any uploaded_by value is not already a UUID belonging to exactly one
--      auth.users.id / public.users.id, classify remaining values as email or
--      display name.
--   3. STOP if any value is unmatched, matches more than one user, or matches
--      a display_name shared by more than one user. Do not guess.
--   4. STOP if email and display_name resolve to different user ids.
--   5. Only after a clean disposable-database inspection may a later operator
--      rewrite uploaded_by to the authenticated user UUID string, then consider
--      UUID conversion and FK. That later change is out of scope here.
--
-- Example fail-closed checks (commented, not executed):
--
-- -- Ambiguous display names must abort the backfill.
-- -- SELECT display_name, COUNT(*)
-- -- FROM public.users
-- -- WHERE display_name IS NOT NULL
-- -- GROUP BY display_name
-- -- HAVING COUNT(*) > 1;
--
-- -- Unmatched non-uuid uploaded_by values must abort the backfill.
-- -- SELECT COUNT(*)
-- -- FROM public.documents d
-- -- WHERE d.uploaded_by::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
-- --   AND NOT EXISTS (
-- --     SELECT 1 FROM public.users u
-- --     WHERE lower(u.email) = lower(d.uploaded_by::text)
-- --   )
-- --   AND NOT EXISTS (
-- --     SELECT 1 FROM public.users u
-- --     WHERE u.display_name = d.uploaded_by::text
-- --   );
--
-- -- Do not run:
-- -- ALTER TABLE public.documents ALTER COLUMN uploaded_by TYPE uuid USING uploaded_by::uuid;
-- -- ALTER TABLE public.documents
-- --   ADD CONSTRAINT documents_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id);
-- =============================================================================
