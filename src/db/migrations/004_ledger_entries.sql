CREATE TABLE IF NOT EXISTS ledger_entries (
  id                BIGSERIAL PRIMARY KEY,
  transaction_id    UUID   NOT NULL REFERENCES transactions(id),
  entry_type        TEXT   NOT NULL CHECK (entry_type IN ('credit','debit','reversal')),
  amount_kobo       BIGINT NOT NULL,
  fee_kobo          BIGINT NOT NULL DEFAULT 0,
  net_kobo          BIGINT NOT NULL,
  reverses_entry_id BIGINT REFERENCES ledger_entries(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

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
