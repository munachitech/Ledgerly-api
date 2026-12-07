-- =============================================================================
-- Things Prisma cannot express: runtime role + grants, Row-Level Security,
-- append-only triggers, integrity constraints.
--
-- This SAME SQL is committed as the migration
--   prisma/migrations/20261129000100_tenancy_rls/migration.sql
-- Never edit an applied migration. To change any of this later (for example to add
-- a new tenant-owned table to the RLS list), create a NEW migration:
--   npx prisma migrate dev --create-only --name <what_changed>
-- Safe to re-run.
-- =============================================================================

-- 1. Runtime role. The API and workers connect as this. NOT a superuser, so RLS applies.
--    DEV PASSWORD ONLY: change it in any real environment.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'recon_app') THEN
    CREATE ROLE recon_app LOGIN PASSWORD 'recon_app_dev_only';
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO recon_app;
GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA public TO recon_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO recon_app;

-- Tables added by FUTURE migrations (run as the owner) are auto-granted read/insert only.
-- They are NOT auto-protected by RLS: add any new tenant-owned table to the list in section 2.
-- (tests/integration/rlsCoverage.test.ts fails if you forget.)
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT ON TABLES TO recon_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO recon_app;

-- Prisma's own bookkeeping table must never be writable by the app.
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON public._prisma_migrations FROM recon_app;
  END IF;
END
$$;

-- Tables whose rows the app may UPDATE. Everything else is insert/read only, and nothing is deletable.
GRANT UPDATE ON orders, exceptions, statements, matching_rules,
                webhook_endpoints, webhook_deliveries, api_keys, memberships, users
  TO recon_app;

-- Tenant profile edits: column-level grant, so the app can never change status or plan.
GRANT UPDATE (name, legal_name, contact_email, website, timezone, settings, updated_at)
  ON tenants TO recon_app;

-- Provisioning tenants and connecting gateway secrets is a privileged action (admin script / platform admin).
-- Later, to let merchants connect gateways themselves: add this table to the RLS list below and
-- change tenants/gatewaySecrets.ts to read inside withTenant().
REVOKE INSERT ON tenants, gateway_connections FROM recon_app;

-- 2. Row-Level Security on every tenant-owned table.
--    Fails closed: no declared tenant => NULL => zero rows.
--    NULLIF handles the empty string Postgres leaves after a transaction-local setting.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'bank_accounts', 'orders', 'transactions', 'ledger_entries', 'statements',
    'statement_lines', 'matches', 'exceptions', 'matching_rules',
    'webhook_endpoints', 'webhook_deliveries', 'audit_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$
      CREATE POLICY tenant_isolation ON %I
        USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    $p$, t);
  END LOOP;
END
$$;

-- 3. Append-only tables: block UPDATE and DELETE. Corrections are new rows (reversals).
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ledger_entries', 'audit_logs'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_append_only', t);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_mutation()',
      t || '_append_only', t);
  END LOOP;
END
$$;

-- 4. Data-integrity rules Prisma cannot declare.
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_amount_nonneg;
ALTER TABLE transactions ADD  CONSTRAINT transactions_amount_nonneg CHECK (amount_kobo >= 0);

ALTER TABLE matches DROP CONSTRAINT IF EXISTS matches_confidence_range;
ALTER TABLE matches ADD  CONSTRAINT matches_confidence_range CHECK (confidence BETWEEN 0 AND 100);

ALTER TABLE matches DROP CONSTRAINT IF EXISTS matches_has_target;
ALTER TABLE matches ADD  CONSTRAINT matches_has_target
  CHECK (order_id IS NOT NULL OR transaction_id IS NOT NULL OR statement_line_id IS NOT NULL);
