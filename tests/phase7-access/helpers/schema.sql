CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'cardinal_direction') THEN
    CREATE TYPE cardinal_direction AS ENUM ('north', 'south', 'east', 'west');
  END IF;
END $$;

CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password text,
  display_name text,
  company text,
  position text,
  subscription varchar(20) DEFAULT 'basic',
  is_admin boolean DEFAULT false,
  profile_image_url text,
  stripe_customer_id text,
  stripe_subscription_id text,
  created_at timestamp DEFAULT NOW(),
  updated_at timestamp DEFAULT NOW()
);

CREATE TABLE projects (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  client varchar(255),
  name text NOT NULL,
  description text,
  location text,
  status varchar(20) DEFAULT 'active',
  start_date timestamp,
  end_date timestamp,
  area decimal,
  progress integer DEFAULT 0,
  scale decimal DEFAULT '1.0',
  layout_width integer DEFAULT 15000,
  layout_height integer DEFAULT 15000,
  cardinal_direction cardinal_direction DEFAULT 'north',
  created_at timestamp DEFAULT NOW(),
  updated_at timestamp DEFAULT NOW()
);

CREATE TABLE panel_layouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  panels jsonb NOT NULL DEFAULT '[]',
  patches jsonb NOT NULL DEFAULT '[]',
  destructive_tests jsonb NOT NULL DEFAULT '[]',
  width decimal NOT NULL DEFAULT 4000,
  height decimal NOT NULL DEFAULT 4000,
  scale decimal NOT NULL DEFAULT 1.0,
  cardinal_direction cardinal_direction,
  last_updated timestamp NOT NULL DEFAULT NOW()
);
