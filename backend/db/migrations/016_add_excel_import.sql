-- Migration 016: Excel import with retrieval (RAG)
-- Safe to run more than once.
-- Embeddings are stored as real[] so this migration applies on postgres:16
-- without the pgvector extension. Cosine ranking happens in the AI service.

CREATE TABLE IF NOT EXISTS excel_column_knowledge (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  form_type TEXT NOT NULL,
  field TEXT NOT NULL,
  content TEXT NOT NULL,
  embedding real[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT excel_column_knowledge_embedding_dims
    CHECK (embedding IS NULL OR cardinality(embedding) = 1536)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_excel_knowledge ON excel_column_knowledge (
  COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid), form_type, field, md5(content)
);

CREATE INDEX IF NOT EXISTS idx_excel_knowledge_user ON excel_column_knowledge (user_id);

-- One row per uploaded workbook. Nothing reaches the forms until status = 'imported'.
CREATE TABLE IF NOT EXISTS excel_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('review', 'imported')),
  tables JSONB NOT NULL,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  imported_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_excel_imports_project ON excel_imports (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_excel_imports_owner ON excel_imports (id, project_id, user_id);

-- Only the servers read these tables. With row security on and no policies,
-- browsers using the public Supabase key cannot.
ALTER TABLE excel_column_knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE excel_imports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE excel_column_knowledge FROM PUBLIC;
REVOKE ALL ON TABLE excel_imports FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE excel_column_knowledge FROM anon;
    REVOKE ALL ON TABLE excel_imports FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE excel_column_knowledge FROM authenticated;
    REVOKE ALL ON TABLE excel_imports FROM authenticated;
  END IF;
END $$;

-- Leave the pooled migration client on the default search path.
RESET search_path;
