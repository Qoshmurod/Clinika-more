-- Extensions used by the application (uuid generation, case/accent-insensitive search)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
CREATE EXTENSION IF NOT EXISTS "unaccent";

-- Role the API works under (no login, no superuser), so row-level security between branches always applies.
-- Created here as well as in the Branches migration, so a backup can be restored into a new server.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinika_app') THEN CREATE ROLE clinika_app NOLOGIN; END IF;
END $$;
