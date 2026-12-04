-- Foundation schema for Fillings Cafe Web POS (Supabase Postgres)
-- Run via privileged DIRECT_URL (scripts/migrate.ts), never via runtime DATABASE_URL.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Cross-instance login abuse protection for single-owner auth
CREATE TABLE IF NOT EXISTS auth_login_attempts (
  attempt_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ
);

-- Metadata registry for files stored in private Supabase Storage (PDFs/photos stay out of Postgres)
CREATE TABLE IF NOT EXISTS storage_objects (
  id TEXT PRIMARY KEY,
  owning_module TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size >= 0),
  mime_type TEXT NOT NULL,
  retained_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Restricted server-only runtime role (owner sets LOGIN + rotated password directly in Supabase SQL Editor)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fillings_runtime') THEN
    CREATE ROLE fillings_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO fillings_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE auth_login_attempts TO fillings_runtime;
GRANT SELECT ON TABLE storage_objects TO fillings_runtime;

-- Lock down all tables from Supabase public/anon/authenticated PostgREST roles
ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage_objects ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE schema_migrations FROM anon, authenticated;
REVOKE ALL ON TABLE auth_login_attempts FROM anon, authenticated;
REVOKE ALL ON TABLE storage_objects FROM anon, authenticated;

-- Allow only the restricted runtime role through RLS on its permitted tables
DROP POLICY IF EXISTS runtime_auth_login_attempts_all ON auth_login_attempts;
CREATE POLICY runtime_auth_login_attempts_all
  ON auth_login_attempts
  FOR ALL
  TO fillings_runtime
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS runtime_storage_objects_select ON storage_objects;
CREATE POLICY runtime_storage_objects_select
  ON storage_objects
  FOR SELECT
  TO fillings_runtime
  USING (true);
