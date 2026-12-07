CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS transactions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID   NOT NULL REFERENCES tenants(id),
  provider       TEXT   NOT NULL,
  reference      TEXT   NOT NULL,
  amount_kobo    BIGINT NOT NULL CHECK (amount_kobo >= 0),
  fee_kobo       BIGINT NOT NULL DEFAULT 0,
  currency       TEXT   NOT NULL DEFAULT 'NGN',
  status         TEXT   NOT NULL,
  paid_at        TIMESTAMPTZ,
  customer_email TEXT,
  raw            JSONB  NOT NULL,
  received_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Per tenant: two merchants may legitimately have the same provider reference.
  UNIQUE (tenant_id, provider, reference)
);

CREATE INDEX IF NOT EXISTS transactions_tenant_received_idx ON transactions (tenant_id, received_at DESC);

-- Row-Level Security: a connection can only see/write rows for the tenant it has declared.
-- NULLIF handles the empty string Postgres leaves behind after a transaction-local setting.
-- No declared tenant => NULL => zero rows (fails closed).
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON transactions;
CREATE POLICY tenant_isolation ON transactions
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
