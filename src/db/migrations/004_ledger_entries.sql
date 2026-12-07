CREATE TABLE IF NOT EXISTS ledger_entries (
  id                BIGSERIAL PRIMARY KEY,
  tenant_id         UUID   NOT NULL REFERENCES tenants(id),
  transaction_id    UUID   NOT NULL REFERENCES transactions(id),
  entry_type        TEXT   NOT NULL CHECK (entry_type IN ('credit','debit','reversal')),
  amount_kobo       BIGINT NOT NULL,
  fee_kobo          BIGINT NOT NULL DEFAULT 0,
  net_kobo          BIGINT NOT NULL,
  reverses_entry_id BIGINT REFERENCES ledger_entries(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ledger_entries_tenant_created_idx ON ledger_entries (tenant_id, created_at DESC);

-- Append-only: corrections are made with a reversal entry, never an edit.
CREATE OR REPLACE FUNCTION forbid_ledger_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ledger_no_mutation ON ledger_entries;
CREATE TRIGGER ledger_no_mutation
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();

ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON ledger_entries;
CREATE POLICY tenant_isolation ON ledger_entries
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
