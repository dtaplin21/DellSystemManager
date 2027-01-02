-- Tenant isolation for new empty databases.
-- Production currently leaves most tables without RLS and grants anon full
-- access. This migration does not change production. It establishes the
-- isolation contract for local, CI, and staging databases.
--
-- Backend DATABASE_URL connections use the table owner and continue to work.
-- User-scoped Data API access is limited to the tables the application reads
-- with the caller JWT.

DO $$
DECLARE
  rel_name text;
  app_tables text[] := ARRAY[
    'schema_migrations',
    'users',
    'projects',
    'profiles',
    'user_settings',
    'documents',
    'qc_data',
    'notifications',
    'panel_layouts',
    'panel_layout_requirements',
    'asbuilt_records',
    'uploaded_files',
    'file_metadata',
    'automation_jobs',
    'ai_jobs',
    'prompt_performance',
    'import_patterns',
    'ai_accuracy_log',
    'ml_models',
    'ml_predictions',
    'ml_audit_log',
    'cost_metrics',
    'error_logs',
    'analytics_events',
    'performance_metrics',
    'plan_geometry_models',
    'layout_transforms',
    'compliance_operations',
    'compliance_validations',
    'excel_column_knowledge',
    'excel_imports'
  ];
BEGIN
  FOREACH rel_name IN ARRAY app_tables LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND information_schema.tables.table_name = rel_name
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', rel_name);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', rel_name);
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', rel_name);
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', rel_name);
      END IF;
    END IF;
  END LOOP;
END $$;

-- Policies require auth.uid(). Plain Postgres CI skips policy creation and
-- leaves RLS enabled so only the table owner can read application tables.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'auth'
      AND p.proname = 'uid'
  ) THEN
    RAISE NOTICE 'auth.uid() is absent; RLS remains enabled without Data API policies';
    RETURN;
  END IF;

  GRANT USAGE ON SCHEMA public TO authenticated;

  -- profiles
  DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
  DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
  DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
  CREATE POLICY "Users can view own profile" ON public.profiles
    FOR SELECT TO authenticated
    USING (auth.uid() = id);
  CREATE POLICY "Users can insert own profile" ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = id);
  CREATE POLICY "Users can update own profile" ON public.profiles
    FOR UPDATE TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);
  GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;

  -- users
  DROP POLICY IF EXISTS "Users can view own user row" ON public.users;
  CREATE POLICY "Users can view own user row" ON public.users
    FOR SELECT TO authenticated
    USING (auth.uid() = id);
  GRANT SELECT ON TABLE public.users TO authenticated;

  -- projects
  DROP POLICY IF EXISTS "Users can view their own projects" ON public.projects;
  DROP POLICY IF EXISTS "Users can insert their own projects" ON public.projects;
  DROP POLICY IF EXISTS "Users can update their own projects" ON public.projects;
  DROP POLICY IF EXISTS "Users can delete their own projects" ON public.projects;
  CREATE POLICY "Users can view their own projects" ON public.projects
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);
  CREATE POLICY "Users can insert their own projects" ON public.projects
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);
  CREATE POLICY "Users can update their own projects" ON public.projects
    FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
  CREATE POLICY "Users can delete their own projects" ON public.projects
    FOR DELETE TO authenticated
    USING (auth.uid() = user_id);
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.projects TO authenticated;

  -- documents belong to a project owned by the caller
  DROP POLICY IF EXISTS "Users can view documents in owned projects" ON public.documents;
  DROP POLICY IF EXISTS "Users can insert documents in owned projects" ON public.documents;
  DROP POLICY IF EXISTS "Users can update documents in owned projects" ON public.documents;
  DROP POLICY IF EXISTS "Users can delete documents in owned projects" ON public.documents;
  CREATE POLICY "Users can view documents in owned projects" ON public.documents
    FOR SELECT TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = documents.project_id
          AND projects.user_id = auth.uid()
      )
    );
  CREATE POLICY "Users can insert documents in owned projects" ON public.documents
    FOR INSERT TO authenticated
    WITH CHECK (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = documents.project_id
          AND projects.user_id = auth.uid()
      )
    );
  CREATE POLICY "Users can update documents in owned projects" ON public.documents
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
    );
  CREATE POLICY "Users can delete documents in owned projects" ON public.documents
    FOR DELETE TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = documents.project_id
          AND projects.user_id = auth.uid()
      )
    );
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.documents TO authenticated;

  -- file_metadata
  DROP POLICY IF EXISTS "Users can view file metadata in owned projects" ON public.file_metadata;
  DROP POLICY IF EXISTS "Users can insert file metadata in owned projects" ON public.file_metadata;
  DROP POLICY IF EXISTS "Users can update file metadata in owned projects" ON public.file_metadata;
  DROP POLICY IF EXISTS "Users can delete file metadata in owned projects" ON public.file_metadata;
  CREATE POLICY "Users can view file metadata in owned projects" ON public.file_metadata
    FOR SELECT TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = file_metadata.project_id
          AND projects.user_id = auth.uid()
      )
    );
  CREATE POLICY "Users can insert file metadata in owned projects" ON public.file_metadata
    FOR INSERT TO authenticated
    WITH CHECK (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = file_metadata.project_id
          AND projects.user_id = auth.uid()
      )
    );
  CREATE POLICY "Users can update file metadata in owned projects" ON public.file_metadata
    FOR UPDATE TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = file_metadata.project_id
          AND projects.user_id = auth.uid()
      )
    )
    WITH CHECK (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = file_metadata.project_id
          AND projects.user_id = auth.uid()
      )
    );
  CREATE POLICY "Users can delete file metadata in owned projects" ON public.file_metadata
    FOR DELETE TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = file_metadata.project_id
          AND projects.user_id = auth.uid()
      )
    );
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.file_metadata TO authenticated;

  -- asbuilt_records
  DROP POLICY IF EXISTS "Users can view asbuilt records in owned projects" ON public.asbuilt_records;
  DROP POLICY IF EXISTS "Users can insert asbuilt records in owned projects" ON public.asbuilt_records;
  DROP POLICY IF EXISTS "Users can update asbuilt records in owned projects" ON public.asbuilt_records;
  DROP POLICY IF EXISTS "Users can delete asbuilt records in owned projects" ON public.asbuilt_records;
  CREATE POLICY "Users can view asbuilt records in owned projects" ON public.asbuilt_records
    FOR SELECT TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = asbuilt_records.project_id
          AND projects.user_id = auth.uid()
      )
    );
  CREATE POLICY "Users can insert asbuilt records in owned projects" ON public.asbuilt_records
    FOR INSERT TO authenticated
    WITH CHECK (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = asbuilt_records.project_id
          AND projects.user_id = auth.uid()
      )
    );
  CREATE POLICY "Users can update asbuilt records in owned projects" ON public.asbuilt_records
    FOR UPDATE TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = asbuilt_records.project_id
          AND projects.user_id = auth.uid()
      )
    )
    WITH CHECK (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = asbuilt_records.project_id
          AND projects.user_id = auth.uid()
      )
    );
  CREATE POLICY "Users can delete asbuilt records in owned projects" ON public.asbuilt_records
    FOR DELETE TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE projects.id = asbuilt_records.project_id
          AND projects.user_id = auth.uid()
      )
    );
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.asbuilt_records TO authenticated;
END $$;

-- Excel tables stay server-only, matching migration 016.
ALTER TABLE public.excel_column_knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.excel_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.excel_column_knowledge FROM PUBLIC;
REVOKE ALL ON TABLE public.excel_imports FROM PUBLIC;
