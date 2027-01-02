-- Reviewed application schema baseline for empty databases.
-- This file is the Supabase-owned starting schema. It is not a concatenation of
-- backend/db/migrations. Historical custom migrations remain in that directory
-- for traceability and are not replayed by this baseline.
--
-- Safe targets: empty local, CI, and staging databases.
-- Do not apply this file to the existing production schema.
--
-- Application-owned objects only. Supabase-managed schemas (auth, storage,
-- realtime, vault, extensions) are not created here.
-- Production customer rows, credentials, and the asbuilt backup table are omitted.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums used by the live application
-- ---------------------------------------------------------------------------

DO $$ BEGIN
  CREATE TYPE public.asbuilt_domain AS ENUM (
    'panel_placement',
    'panel_seaming',
    'non_destructive',
    'trial_weld',
    'repairs',
    'destructive'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.cardinal_direction AS ENUM ('north', 'south', 'east', 'west');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.form_source AS ENUM ('mobile', 'web', 'import');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.form_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.operation_risk_level AS ENUM ('low', 'medium', 'high', 'critical');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.operation_status AS ENUM (
    'pending',
    'approved',
    'rejected',
    'applied',
    'rolled_back'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.transform_method AS ENUM ('anchor_points', 'boundary_fit', 'manual');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- Legacy tracking table retained during the transition so existing boot code
-- can still read history. Supabase migration history is the new authority.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.schema_migrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  migration_name VARCHAR(255) UNIQUE NOT NULL,
  migration_file VARCHAR(255) NOT NULL,
  applied_at TIMESTAMPTZ DEFAULT NOW(),
  applied_by VARCHAR(100) DEFAULT 'system',
  checksum VARCHAR(64),
  execution_time_ms INTEGER,
  success BOOLEAN DEFAULT true,
  error_message TEXT,
  retry_count INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_schema_migrations_name
  ON public.schema_migrations (migration_name);
CREATE INDEX IF NOT EXISTS idx_schema_migrations_applied_at
  ON public.schema_migrations (applied_at DESC);

-- ---------------------------------------------------------------------------
-- Identity and tenancy roots
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password TEXT,
  display_name TEXT,
  company TEXT,
  position TEXT,
  subscription VARCHAR(20) DEFAULT 'basic',
  is_admin BOOLEAN DEFAULT false,
  profile_image_url TEXT,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id),
  client TEXT,
  name TEXT NOT NULL,
  description TEXT,
  location TEXT,
  status VARCHAR(20) DEFAULT 'active',
  start_date TIMESTAMP,
  end_date TIMESTAMP,
  area DECIMAL,
  progress INTEGER DEFAULT 0,
  subscription VARCHAR DEFAULT 'basic',
  scale DECIMAL DEFAULT 0.0025,
  layout_width INTEGER DEFAULT 10000,
  layout_height INTEGER DEFAULT 15000,
  cardinal_direction public.cardinal_direction DEFAULT 'north',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_projects_cardinal_direction
  ON public.projects (cardinal_direction);
CREATE INDEX IF NOT EXISTS idx_projects_user_id
  ON public.projects (user_id);

-- profiles is created without an auth.users foreign key so this baseline can
-- initialize plain Postgres. The auth hook migration adds the Supabase FK.
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY,
  display_name TEXT,
  company TEXT,
  position TEXT,
  subscription TEXT DEFAULT 'basic',
  profile_image_url TEXT,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  auto_create_from_forms BOOLEAN DEFAULT true,
  auto_create_project_ids JSONB DEFAULT '[]'::jsonb,
  automation_trigger_timing VARCHAR(20) DEFAULT 'approval',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT check_automation_trigger_timing
    CHECK (automation_trigger_timing IN ('upload', 'approval'))
);

CREATE INDEX IF NOT EXISTS idx_user_settings_user_id
  ON public.user_settings (user_id);
CREATE INDEX IF NOT EXISTS idx_user_settings_auto_create
  ON public.user_settings (auto_create_from_forms);

-- ---------------------------------------------------------------------------
-- Project documents, layouts, and QC records
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.documents (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES public.projects(id),
  name VARCHAR(255) NOT NULL,
  type VARCHAR(100) NOT NULL,
  size INTEGER NOT NULL,
  path TEXT NOT NULL,
  uploaded_at TIMESTAMP NOT NULL,
  uploaded_by VARCHAR(255) NOT NULL,
  text_content TEXT
);

CREATE INDEX IF NOT EXISTS idx_documents_project_id
  ON public.documents (project_id);
CREATE INDEX IF NOT EXISTS idx_documents_text_content
  ON public.documents USING gin (to_tsvector('english', text_content));

CREATE TABLE IF NOT EXISTS public.qc_data (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES public.projects(id),
  type VARCHAR(50) NOT NULL,
  panel_id VARCHAR(255) NOT NULL,
  date TIMESTAMP NOT NULL,
  result VARCHAR(50) NOT NULL,
  technician VARCHAR(255),
  temperature DECIMAL,
  pressure DECIMAL,
  speed DECIMAL,
  notes TEXT,
  created_at TIMESTAMP NOT NULL,
  created_by UUID REFERENCES public.users(id)
);

CREATE INDEX IF NOT EXISTS idx_qc_data_project_id
  ON public.qc_data (project_id);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id),
  message TEXT NOT NULL,
  type VARCHAR(50) NOT NULL,
  related_to VARCHAR(50),
  related_id UUID,
  read BOOLEAN DEFAULT false,
  date TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id
  ON public.notifications (user_id);

CREATE TABLE IF NOT EXISTS public.panel_layouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL UNIQUE REFERENCES public.projects(id) ON DELETE CASCADE,
  panels JSONB NOT NULL DEFAULT '[]'::jsonb,
  patches JSONB NOT NULL DEFAULT '[]'::jsonb,
  destructive_tests JSONB NOT NULL DEFAULT '[]'::jsonb,
  width DECIMAL NOT NULL DEFAULT 4000,
  height DECIMAL NOT NULL DEFAULT 4000,
  scale DECIMAL NOT NULL DEFAULT 1.0,
  cardinal_direction public.cardinal_direction,
  last_updated TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_panel_layouts_project_id
  ON public.panel_layouts (project_id);
CREATE INDEX IF NOT EXISTS idx_panel_layouts_last_updated
  ON public.panel_layouts (last_updated);
CREATE INDEX IF NOT EXISTS idx_panel_layouts_cardinal_direction
  ON public.panel_layouts (cardinal_direction);

CREATE TABLE IF NOT EXISTS public.panel_layout_requirements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  panel_specifications JSONB,
  material_requirements JSONB,
  roll_inventory JSONB,
  installation_notes JSONB,
  site_dimensions JSONB,
  confidence_score DECIMAL(5,2),
  last_updated TIMESTAMP DEFAULT NOW(),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_panel_requirements_project_id
  ON public.panel_layout_requirements (project_id);
CREATE INDEX IF NOT EXISTS idx_panel_requirements_confidence
  ON public.panel_layout_requirements (confidence_score);

-- Live production stores asbuilt_records.domain as varchar with a check
-- constraint. The unused asbuilt_domain enum is retained for compatibility.
CREATE TABLE IF NOT EXISTS public.asbuilt_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  panel_id UUID NOT NULL,
  domain VARCHAR NOT NULL,
  source_doc_id UUID,
  raw_data JSONB NOT NULL,
  mapped_data JSONB NOT NULL,
  ai_confidence DECIMAL(3,2) CHECK (ai_confidence >= 0 AND ai_confidence <= 1),
  requires_review BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID,
  status public.form_status DEFAULT 'pending',
  source public.form_source DEFAULT 'import',
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  review_notes TEXT,
  location_description TEXT,
  placement_type VARCHAR(20),
  location_distance DECIMAL,
  location_direction VARCHAR(10),
  CONSTRAINT asbuilt_records_domain_check CHECK (
    domain IN (
      'panel_placement',
      'panel_seaming',
      'non_destructive',
      'trial_weld',
      'repairs',
      'destructive'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_asbuilt_project_panel
  ON public.asbuilt_records (project_id, panel_id);
CREATE INDEX IF NOT EXISTS idx_asbuilt_domain
  ON public.asbuilt_records (domain);
CREATE INDEX IF NOT EXISTS idx_asbuilt_confidence
  ON public.asbuilt_records (ai_confidence);
CREATE INDEX IF NOT EXISTS idx_asbuilt_requires_review
  ON public.asbuilt_records (requires_review);
CREATE INDEX IF NOT EXISTS idx_asbuilt_created_at
  ON public.asbuilt_records (created_at);
CREATE INDEX IF NOT EXISTS idx_asbuilt_status
  ON public.asbuilt_records (status);
CREATE INDEX IF NOT EXISTS idx_asbuilt_source
  ON public.asbuilt_records (source);
CREATE INDEX IF NOT EXISTS idx_asbuilt_project_status
  ON public.asbuilt_records (project_id, status);
CREATE INDEX IF NOT EXISTS idx_asbuilt_project_source
  ON public.asbuilt_records (project_id, source);
CREATE INDEX IF NOT EXISTS idx_asbuilt_project_source_status
  ON public.asbuilt_records (project_id, source, status);
CREATE INDEX IF NOT EXISTS idx_asbuilt_approved_by
  ON public.asbuilt_records (approved_by);
CREATE INDEX IF NOT EXISTS idx_asbuilt_project_domain
  ON public.asbuilt_records (project_id, domain);
CREATE INDEX IF NOT EXISTS idx_asbuilt_panel_id
  ON public.asbuilt_records (panel_id);
CREATE INDEX IF NOT EXISTS idx_asbuilt_placement_type
  ON public.asbuilt_records (placement_type);
CREATE INDEX IF NOT EXISTS idx_asbuilt_location_direction
  ON public.asbuilt_records (location_direction);
CREATE INDEX IF NOT EXISTS idx_asbuilt_location_distance
  ON public.asbuilt_records (location_distance);
CREATE INDEX IF NOT EXISTS idx_asbuilt_location_description
  ON public.asbuilt_records USING gin (to_tsvector('english', location_description));

CREATE TABLE IF NOT EXISTS public.uploaded_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  file_path TEXT NOT NULL,
  domain VARCHAR(50),
  upload_date TIMESTAMPTZ DEFAULT NOW(),
  uploader_id UUID REFERENCES public.users(id),
  file_size INTEGER NOT NULL,
  panel_count INTEGER DEFAULT 0,
  record_count INTEGER DEFAULT 0,
  ai_confidence DECIMAL(3,2),
  status VARCHAR(20) DEFAULT 'completed',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_uploaded_files_project
  ON public.uploaded_files (project_id);
CREATE INDEX IF NOT EXISTS idx_uploaded_files_domain
  ON public.uploaded_files (domain);
CREATE INDEX IF NOT EXISTS idx_uploaded_files_upload_date
  ON public.uploaded_files (upload_date);
CREATE INDEX IF NOT EXISTS idx_uploaded_files_status
  ON public.uploaded_files (status);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_asbuilt_source_file'
  ) THEN
    ALTER TABLE public.asbuilt_records
      ADD CONSTRAINT fk_asbuilt_source_file
      FOREIGN KEY (source_doc_id) REFERENCES public.uploaded_files(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.file_metadata (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name TEXT NOT NULL,
  file_type VARCHAR(50) NOT NULL,
  file_size INTEGER NOT NULL,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  uploaded_by UUID,
  domain VARCHAR(50),
  panel_id UUID,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_file_metadata_project_id
  ON public.file_metadata (project_id);
CREATE INDEX IF NOT EXISTS idx_file_metadata_panel_id
  ON public.file_metadata (panel_id);
CREATE INDEX IF NOT EXISTS idx_file_metadata_domain
  ON public.file_metadata (domain);
CREATE INDEX IF NOT EXISTS idx_file_metadata_created_at
  ON public.file_metadata (created_at);

CREATE TABLE IF NOT EXISTS public.automation_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id VARCHAR(255) UNIQUE NOT NULL,
  asbuilt_record_id UUID REFERENCES public.asbuilt_records(id) ON DELETE SET NULL,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  upload_id UUID,
  status VARCHAR(50) NOT NULL DEFAULT 'queued',
  progress INTEGER DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  result JSONB,
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  retry_count INTEGER DEFAULT 0,
  metadata JSONB
);

CREATE INDEX IF NOT EXISTS idx_automation_jobs_record
  ON public.automation_jobs (asbuilt_record_id);
CREATE INDEX IF NOT EXISTS idx_automation_jobs_status
  ON public.automation_jobs (status);
CREATE INDEX IF NOT EXISTS idx_automation_jobs_project
  ON public.automation_jobs (project_id);
CREATE INDEX IF NOT EXISTS idx_automation_jobs_job_id
  ON public.automation_jobs (job_id);
CREATE INDEX IF NOT EXISTS idx_automation_jobs_created
  ON public.automation_jobs (created_at DESC);

-- Present in production and unused by current application code. Included so a
-- fresh database matches the verified live table set without the backup table.
CREATE TABLE IF NOT EXISTS public.ai_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  status TEXT DEFAULT 'idle',
  created_at TIMESTAMP DEFAULT NOW(),
  completed_at TIMESTAMP,
  UNIQUE (project_id, type)
);

-- ---------------------------------------------------------------------------
-- ML, telemetry, geometry, compliance, and Excel import
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.prompt_performance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prompt_id VARCHAR(100) NOT NULL,
  version VARCHAR(20) NOT NULL,
  success BOOLEAN,
  user_corrections JSONB,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  user_id UUID REFERENCES public.users(id)
);

CREATE INDEX IF NOT EXISTS idx_prompt_performance_prompt
  ON public.prompt_performance (prompt_id, version);
CREATE INDEX IF NOT EXISTS idx_prompt_performance_created
  ON public.prompt_performance (created_at);

CREATE TABLE IF NOT EXISTS public.import_patterns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.users(id),
  domain VARCHAR(50) NOT NULL,
  header_mapping JSONB,
  success_rate DECIMAL,
  last_used_at TIMESTAMPTZ,
  corrections JSONB,
  UNIQUE (user_id, domain)
);

CREATE TABLE IF NOT EXISTS public.ai_accuracy_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_id UUID REFERENCES public.asbuilt_records(id),
  predicted_value JSONB,
  user_corrected_value JSONB,
  domain VARCHAR(50),
  was_accepted BOOLEAN,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_accuracy_log_domain
  ON public.ai_accuracy_log (domain, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ml_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL,
  version VARCHAR(20) NOT NULL,
  model_type VARCHAR(50) NOT NULL,
  file_path TEXT,
  accuracy DECIMAL,
  baseline_accuracy DECIMAL,
  trained_at TIMESTAMPTZ,
  training_data_size INTEGER,
  last_retrained_at TIMESTAMPTZ,
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ml_predictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id UUID REFERENCES public.ml_models(id),
  user_id UUID REFERENCES public.users(id),
  input_data JSONB,
  prediction JSONB,
  confidence DECIMAL,
  actual_outcome JSONB,
  was_correct BOOLEAN,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ml_predictions_user
  ON public.ml_predictions (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ml_predictions_model
  ON public.ml_predictions (model_id, created_at);

CREATE TABLE IF NOT EXISTS public.ml_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id UUID REFERENCES public.ml_models(id),
  action VARCHAR(50) NOT NULL,
  user_id UUID REFERENCES public.users(id),
  data_snapshot JSONB,
  result JSONB,
  confidence DECIMAL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ml_audit_user
  ON public.ml_audit_log (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ml_audit_action
  ON public.ml_audit_log (action, created_at);

CREATE TABLE IF NOT EXISTS public.cost_metrics (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  user_tier VARCHAR(50) NOT NULL,
  service VARCHAR(100) NOT NULL,
  model VARCHAR(100),
  cost DECIMAL(10, 6) NOT NULL,
  tokens INTEGER,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cost_metrics_user_id ON public.cost_metrics (user_id);
CREATE INDEX IF NOT EXISTS idx_cost_metrics_user_tier ON public.cost_metrics (user_tier);
CREATE INDEX IF NOT EXISTS idx_cost_metrics_created_at ON public.cost_metrics (created_at);
CREATE INDEX IF NOT EXISTS idx_cost_metrics_service ON public.cost_metrics (service);
CREATE INDEX IF NOT EXISTS idx_cost_metrics_user_date ON public.cost_metrics (user_id, created_at);

CREATE TABLE IF NOT EXISTS public.error_logs (
  id SERIAL PRIMARY KEY,
  error_message TEXT NOT NULL,
  error_stack TEXT,
  error_name VARCHAR(255),
  context JSONB,
  environment VARCHAR(50) DEFAULT 'production',
  user_id VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_error_logs_error_name ON public.error_logs (error_name);
CREATE INDEX IF NOT EXISTS idx_error_logs_created_at ON public.error_logs (created_at);
CREATE INDEX IF NOT EXISTS idx_error_logs_user_id ON public.error_logs (user_id);
CREATE INDEX IF NOT EXISTS idx_error_logs_environment ON public.error_logs (environment);
CREATE INDEX IF NOT EXISTS idx_error_logs_name_date ON public.error_logs (error_name, created_at);

CREATE TABLE IF NOT EXISTS public.analytics_events (
  id SERIAL PRIMARY KEY,
  event_name VARCHAR(255) NOT NULL,
  properties JSONB,
  environment VARCHAR(50) DEFAULT 'production',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_event_name ON public.analytics_events (event_name);
CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at ON public.analytics_events (created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_environment ON public.analytics_events (environment);

CREATE TABLE IF NOT EXISTS public.performance_metrics (
  id SERIAL PRIMARY KEY,
  metric_name VARCHAR(255) NOT NULL,
  metric_value DECIMAL(10, 2) NOT NULL,
  metric_unit VARCHAR(20) NOT NULL,
  tags JSONB,
  user_id VARCHAR(255),
  component VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_performance_metrics_name ON public.performance_metrics (metric_name);
CREATE INDEX IF NOT EXISTS idx_performance_metrics_created_at ON public.performance_metrics (created_at);
CREATE INDEX IF NOT EXISTS idx_performance_metrics_user_id ON public.performance_metrics (user_id);
CREATE INDEX IF NOT EXISTS idx_performance_metrics_component ON public.performance_metrics (component);

CREATE TABLE IF NOT EXISTS public.plan_geometry_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  document_id UUID REFERENCES public.documents(id) ON DELETE SET NULL,
  site_boundary JSONB NOT NULL,
  reference_points JSONB DEFAULT '[]'::jsonb,
  site_width DECIMAL NOT NULL,
  site_height DECIMAL NOT NULL,
  units VARCHAR(20) DEFAULT 'feet',
  scale_factor DECIMAL,
  no_go_zones JSONB DEFAULT '[]'::jsonb,
  key_features JSONB DEFAULT '[]'::jsonb,
  panel_map_requirements JSONB DEFAULT '{}'::jsonb,
  confidence_score DECIMAL(5,2) CHECK (confidence_score >= 0 AND confidence_score <= 1),
  extraction_method VARCHAR(50),
  extracted_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (project_id, document_id)
);

CREATE INDEX IF NOT EXISTS idx_pgm_project ON public.plan_geometry_models (project_id);
CREATE INDEX IF NOT EXISTS idx_pgm_document ON public.plan_geometry_models (document_id);

CREATE TABLE IF NOT EXISTS public.layout_transforms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  plan_geometry_model_id UUID NOT NULL REFERENCES public.plan_geometry_models(id) ON DELETE CASCADE,
  translation_x DECIMAL DEFAULT 0,
  translation_y DECIMAL DEFAULT 0,
  rotation_degrees DECIMAL DEFAULT 0,
  scale_x DECIMAL DEFAULT 1,
  scale_y DECIMAL DEFAULT 1,
  skew_x DECIMAL DEFAULT 0,
  skew_y DECIMAL DEFAULT 0,
  method public.transform_method NOT NULL,
  anchor_points JSONB DEFAULT '[]'::jsonb,
  confidence_score DECIMAL(5,2) CHECK (confidence_score >= 0 AND confidence_score <= 1),
  residual_error DECIMAL,
  max_error DECIMAL,
  scale_delta_percent DECIMAL,
  is_uniform_scale BOOLEAN DEFAULT true,
  tolerance_pass BOOLEAN DEFAULT false,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES public.users(id),
  applied_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS layout_transforms_project_pgm_active_unique
  ON public.layout_transforms (project_id, plan_geometry_model_id)
  WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_layout_transform_project
  ON public.layout_transforms (project_id);
CREATE INDEX IF NOT EXISTS idx_layout_transform_pgm
  ON public.layout_transforms (plan_geometry_model_id);
CREATE INDEX IF NOT EXISTS idx_layout_transform_active
  ON public.layout_transforms (project_id, is_active);

CREATE TABLE IF NOT EXISTS public.compliance_operations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  operation_type VARCHAR(50) NOT NULL,
  operation_data JSONB NOT NULL,
  risk_level public.operation_risk_level NOT NULL,
  status public.operation_status DEFAULT 'pending',
  requires_approval BOOLEAN DEFAULT true,
  change_plan JSONB,
  execution_result JSONB,
  before_snapshot JSONB,
  after_snapshot JSONB,
  proposed_by UUID REFERENCES public.users(id),
  proposed_at TIMESTAMPTZ DEFAULT NOW(),
  approved_by UUID REFERENCES public.users(id),
  approved_at TIMESTAMPTZ,
  rejected_by UUID REFERENCES public.users(id),
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  rolled_back_at TIMESTAMPTZ,
  rolled_back_by UUID REFERENCES public.users(id),
  rollback_reason TEXT,
  evidence_references JSONB DEFAULT '[]'::jsonb,
  agent_run_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_compliance_ops_project ON public.compliance_operations (project_id);
CREATE INDEX IF NOT EXISTS idx_compliance_ops_status ON public.compliance_operations (status);
CREATE INDEX IF NOT EXISTS idx_compliance_ops_risk ON public.compliance_operations (risk_level);
CREATE INDEX IF NOT EXISTS idx_compliance_ops_type ON public.compliance_operations (operation_type);

CREATE TABLE IF NOT EXISTS public.compliance_validations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  plan_geometry_model_id UUID REFERENCES public.plan_geometry_models(id) ON DELETE SET NULL,
  layout_transform_id UUID REFERENCES public.layout_transforms(id) ON DELETE SET NULL,
  validation_type VARCHAR(50) NOT NULL,
  passed BOOLEAN NOT NULL,
  compliance_score DECIMAL(5,2) CHECK (compliance_score >= 0 AND compliance_score <= 1),
  issues JSONB DEFAULT '[]'::jsonb,
  warnings JSONB DEFAULT '[]'::jsonb,
  recommendations JSONB DEFAULT '[]'::jsonb,
  scale_delta_percent DECIMAL,
  boundary_violations_count INTEGER DEFAULT 0,
  shape_mismatches_count INTEGER DEFAULT 0,
  validated_at TIMESTAMPTZ DEFAULT NOW(),
  validated_by UUID REFERENCES public.users(id),
  UNIQUE (project_id, validation_type, validated_at)
);

CREATE INDEX IF NOT EXISTS idx_compliance_validations_project
  ON public.compliance_validations (project_id);
CREATE INDEX IF NOT EXISTS idx_compliance_validations_type
  ON public.compliance_validations (validation_type);
CREATE INDEX IF NOT EXISTS idx_compliance_validations_passed
  ON public.compliance_validations (passed);

CREATE TABLE IF NOT EXISTS public.excel_column_knowledge (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  form_type TEXT NOT NULL,
  field TEXT NOT NULL,
  content TEXT NOT NULL,
  embedding real[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT excel_column_knowledge_embedding_dims
    CHECK (embedding IS NULL OR cardinality(embedding) = 1536)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_excel_knowledge ON public.excel_column_knowledge (
  COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid),
  form_type,
  field,
  md5(content)
);
CREATE INDEX IF NOT EXISTS idx_excel_knowledge_user
  ON public.excel_column_knowledge (user_id);

CREATE TABLE IF NOT EXISTS public.excel_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('review', 'imported')),
  tables JSONB NOT NULL,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  imported_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_excel_imports_project
  ON public.excel_imports (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_excel_imports_owner
  ON public.excel_imports (id, project_id, user_id);

-- ---------------------------------------------------------------------------
-- Application functions and triggers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_asbuilt_records_updated_at ON public.asbuilt_records;
CREATE TRIGGER update_asbuilt_records_updated_at
  BEFORE UPDATE ON public.asbuilt_records
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

COMMENT ON TABLE public.schema_migrations IS
  'Legacy custom migration tracking retained during the Supabase transition';
COMMENT ON TABLE public.asbuilt_records IS
  'Stores as-built information across the six QC domains';
COMMENT ON COLUMN public.asbuilt_records.domain IS
  'Domain category stored as varchar to match the live production column';
