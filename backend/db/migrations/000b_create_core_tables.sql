-- Phase 8: create the core application tables on an empty database.
-- Filename sorts after 000_create_migration_tracking and before 001_*.
-- Idempotent so existing production databases keep their current tables.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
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

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id),
  client VARCHAR(255),
  name TEXT NOT NULL,
  description TEXT,
  location TEXT,
  status VARCHAR(20) DEFAULT 'active',
  start_date TIMESTAMP,
  end_date TIMESTAMP,
  area DECIMAL,
  progress INTEGER DEFAULT 0,
  scale DECIMAL DEFAULT 1.0,
  layout_width INTEGER DEFAULT 15000,
  layout_height INTEGER DEFAULT 15000,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS panel_layouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  panels JSONB NOT NULL DEFAULT '[]',
  patches JSONB NOT NULL DEFAULT '[]',
  destructive_tests JSONB NOT NULL DEFAULT '[]',
  width DECIMAL NOT NULL DEFAULT 4000,
  height DECIMAL NOT NULL DEFAULT 4000,
  scale DECIMAL NOT NULL DEFAULT 1.0,
  last_updated TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_panel_layouts_project_id ON panel_layouts(project_id);
CREATE INDEX IF NOT EXISTS idx_panel_layouts_last_updated ON panel_layouts(last_updated);

CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id),
  name VARCHAR(255) NOT NULL,
  type VARCHAR(100) NOT NULL,
  size INTEGER NOT NULL,
  path TEXT NOT NULL,
  uploaded_at TIMESTAMP NOT NULL,
  uploaded_by VARCHAR(255) NOT NULL,
  text_content TEXT
);

CREATE TABLE IF NOT EXISTS qc_data (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id),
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
  created_by UUID REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id),
  message TEXT NOT NULL,
  type VARCHAR(50) NOT NULL,
  related_to VARCHAR(50),
  related_id UUID,
  read BOOLEAN DEFAULT false,
  date TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS panel_layout_requirements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  panel_specifications JSONB,
  material_requirements JSONB,
  roll_inventory JSONB,
  installation_notes JSONB,
  site_dimensions JSONB,
  confidence_score DECIMAL(5,2),
  last_updated TIMESTAMP DEFAULT NOW(),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_panel_requirements_project_id ON panel_layout_requirements(project_id);
