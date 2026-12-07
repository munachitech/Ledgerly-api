-- The API and workers connect as this role. It is NOT a superuser, so Row-Level Security applies to it.
-- DEV PASSWORD ONLY: change it (and DATABASE_URL) in any real environment.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'recon_app') THEN
    CREATE ROLE recon_app LOGIN PASSWORD 'recon_app_dev_only';
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO recon_app;

-- Tables/sequences created later by the migration owner are auto-granted SELECT/INSERT only.
-- Anything that needs UPDATE must be granted explicitly in its own migration.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT ON TABLES TO recon_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO recon_app;
