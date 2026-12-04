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

-- Lock down all tables from Supabase public/anon/authenticated PostgREST roles
ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage_objects ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE schema_migrations FROM anon, authenticated;
REVOKE ALL ON TABLE auth_login_attempts FROM anon, authenticated;
REVOKE ALL ON TABLE storage_objects FROM anon, authenticated;
