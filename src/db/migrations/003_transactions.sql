CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS transactions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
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
  UNIQUE (provider, reference)
);
