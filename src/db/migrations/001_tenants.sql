CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- A tenant is one merchant / business account.
CREATE TABLE IF NOT EXISTS tenants (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  country          TEXT NOT NULL DEFAULT 'NG',
  default_currency TEXT NOT NULL DEFAULT 'NGN',
  timezone         TEXT NOT NULL DEFAULT 'Africa/Lagos',
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Each tenant connects their OWN gateway account, so each has their own webhook secret (encrypted).
CREATE TABLE IF NOT EXISTS gateway_connections (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id),
  provider    TEXT NOT NULL,
  secret_enc  TEXT NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, provider)
);

-- The runtime role may READ these but never create or change tenants or secrets.
REVOKE INSERT ON tenants, gateway_connections FROM recon_app;
