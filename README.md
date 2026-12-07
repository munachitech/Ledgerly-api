# Payment Reconciliation API

> An API-first, multi-tenant service that automatically matches every payment a business receives (gateway webhooks, bank statements) against its orders, and flags anything that doesn't add up.

*(Working title. Rename once you pick the product name.)*

---

## The problem

Businesses collect money through Paystack, Flutterwave, bank transfers and virtual accounts. Reconciling it by hand breaks down because:

- **Webhooks fail silently.** A payment succeeds but the notification is lost, so the order is never fulfilled.
- **Webhooks arrive twice.** Retries inflate sales figures and trigger double fulfilment.
- **Banks are a black box.** Most have no API, so staff compare CSV statements line by line.
- **Fees and refunds hide the truth.** Gateway fees, chargebacks and partial refunds mean the money that lands is never the money expected.

## What this does

Collects payment data from every source, converts it to one standard format, records it exactly once in an append-only ledger, and matches it to orders. Anything unmatched becomes an exception for a human (or the AI analyst) to resolve.

**Status:** the ingestion core is built and tested end to end (webhook → verify → de-duplicate → queue → ledger, multi-tenant, on Prisma). The full data model (users, roles, API keys, orders, statements, matches, exceptions, alerts, audit) is defined in the schema; the APIs on top of it are on the roadmap.

## Architecture

```mermaid
flowchart LR
  G[Paystack / Flutterwave] -->|signed webhook| API
  API[Express API] --> V{Verify signature<br/>per tenant}
  V --> I{Redis idempotency<br/>SET NX}
  I -->|first copy| Q[(BullMQ queue)]
  I -->|duplicate| X[ignored]
  Q --> W[Worker]
  W --> L[(PostgreSQL ledger<br/>Row-Level Security)]
  L --> M[Matching engine*]
  M --> E[Exceptions*]
```
*\* planned*

**Request flow:** `api` receives → `middleware` checks → `adapters` translate → `queues` hold → `ledger` records.

## Key design decisions

| Concern | Decision |
|---|---|
| **Duplicate webhooks** | Three layers: atomic Redis `SET NX`, BullMQ job ID, and a database `UNIQUE (tenant_id, provider, reference)`. A duplicate cannot be recorded even if Redis is wiped, and 10 simultaneous copies record exactly once. |
| **Multi-tenancy** | Shared database; every tenant-owned row has `tenant_id`; PostgreSQL Row-Level Security makes the database refuse cross-tenant reads and writes. |
| **RLS actually enforced** | API and workers connect as a non-superuser role (`recon_app`). Superusers bypass RLS, so migrations and admin scripts use a separate owner role. |
| **RLS can't be forgotten** | `rlsCoverage.test.ts` fails if a table with `tenant_id` is added without RLS. |
| **Schema** | Prisma is the single source of truth for tables. What Prisma can't express (RLS, append-only triggers, grants, CHECK constraints) lives in the `tenancy_rls` migration. |
| **Secrets** | Each tenant's gateway secret is encrypted at rest (AES-256-GCM). API keys are stored as hashes only. |
| **Ledger integrity** | Append-only. A trigger blocks `UPDATE`/`DELETE` and the runtime role has no such privilege; corrections are reversal entries. |
| **Money** | Integer kobo (minor units) stored as `BigInt`. Never floats. |
| **Extensibility** | Adapter pattern: each source implements one interface and outputs one standard shape. |
| **Failure handling** | Fast acknowledgement, durable queue, retries with exponential backoff. If the queue fails, the duplicate claim is released so the gateway's retry succeeds. |

## Data model

Defined in [`prisma/schema.prisma`](prisma/schema.prisma) (18 models).

| Area | Models |
|---|---|
| **Business profile** | `Tenant` |
| **People and access** | `User`, `Membership` (role per tenant: owner, admin, finance, viewer), `ApiKey` |
| **Platform admin** | `PlatformAdmin` (our staff, separate from tenant users) |
| **Money sources** | `GatewayConnection`, `BankAccount`, `Statement`, `StatementLine` |
| **Expected vs actual** | `Order`, `Transaction`, `LedgerEntry` |
| **Reconciliation** | `Match`, `Exception`, `MatchingRules` |
| **Alerts and audit** | `WebhookEndpoint`, `WebhookDelivery`, `AuditLog` |

## Tech stack

Node.js · TypeScript · Express · PostgreSQL · Prisma 6 · Redis · BullMQ · Vitest · Supertest · Docker Compose

## Getting started

**Prerequisites:** Node.js 20+, Docker.

```bash
cp .env.example .env            # then set ENCRYPTION_KEY (see below)
docker compose up -d            # PostgreSQL + Redis
npm install                     # also runs `prisma generate`
npm run migrate                 # prisma migrate deploy, as the owner role
npm run create-tenant -- "Acme Ltd" sk_test_acme_secret   # prints the tenant id
npm run dev                     # terminal 1: API on :3000
npm run worker                  # terminal 2: background worker
```

Generate an encryption key:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### See the duplicate protection work

```bash
PAYSTACK_SECRET_KEY=sk_test_acme_secret npm run simulate -- <tenantId> 5
```
Expected: one `accepted`, four `duplicate_ignored`, one ledger row.

## Configuration

| Variable | Purpose |
|---|---|
| `PORT` | API port (default `3000`) |
| `REDIS_URL` | Redis connection |
| `DATABASE_URL` | **Runtime** role (`recon_app`, non-superuser). Used by API and worker |
| `MIGRATION_DATABASE_URL` | **Owner** role. Used by `prisma migrate` (as `directUrl`) and `create-tenant` |
| `ENCRYPTION_KEY` | 64 hex chars (32 bytes). Encrypts tenants' gateway secrets |
| `PAYSTACK_SECRET_KEY` | Used only by the `simulate` script |

## Working with Prisma and Row-Level Security

- **Tenant tables only work inside `withTenant`.** It sets `app.tenant_id` for the transaction. Outside it, tenant tables look empty (by design).
  ```ts
  const orders = await withTenant(prisma, tenantId, (tx) => tx.order.findMany());
  ```
- **Adding a tenant-owned table:** add the model, then create a new migration that adds the table to the RLS list in `prisma/rls.sql`'s pattern. `rlsCoverage.test.ts` fails until you do.
- **Never edit an applied migration.** Create a new one: `npm run migrate:dev -- --create-only --name <change>`.
- **`BigInt`:** Prisma returns amounts as JavaScript `bigint`. Convert before sending JSON.
- **Runtime role can't delete** and can only update the tables listed in the grants. Widen deliberately, in a migration.

## API

Base path: `/v1`

### `POST /v1/webhooks/:provider/:tenantId`

Receives a gateway webhook for one tenant. Each merchant points their gateway dashboard at their own URL, e.g. `/v1/webhooks/paystack/<tenantId>`.

| Response | Meaning |
|---|---|
| `200 {"status":"accepted"}` | First copy; queued for processing |
| `200 {"status":"duplicate_ignored"}` | Already received; nothing done |
| `200 {"status":"ignored"}` | Event type we don't track |
| `401 {"error":"invalid_signature"}` | Signature doesn't match this tenant's secret |
| `404 {"error":"unknown_endpoint"}` | Unknown provider, tenant, or no connection (deliberately identical, so callers can't probe) |

### `GET /health`
Liveness check.

**Planned:** orders, statements, exceptions, rules, reports, API-key authentication, outbound alert webhooks, OpenAPI spec and generated SDKs.

## Project structure

```
prisma/
  schema.prisma        the data model (single source of truth for tables)
  rls.sql              readable copy of the tenancy_rls migration
  migrations/          init (generated by Prisma) + tenancy_rls (RLS, triggers, grants, checks)
src/
  server.ts, app.ts
  config/        env and Redis connection
  api/           routes (webhooks today; orders, statements, exceptions next)
  middleware/    verifySignature, idempotency, errorHandler
  adapters/      baseAdapter, paystack (flutterwave, mono, csv planned)
  queues/        BullMQ queue + workers/
  ledger/        append-only ledger service
  tenants/       per-tenant gateway secret lookup
  db/            prisma client + withTenant (RLS helper)
  utils/         secretBox (encryption)
  types/         shared types
scripts/         create-tenant, simulate-webhook
tests/           unit/, integration/, failure-drills/
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API with auto-reload |
| `npm run worker` | Background worker |
| `npm run migrate` | Apply migrations (`prisma migrate deploy`, owner role) |
| `npm run migrate:dev` | Create and apply a migration during development |
| `npm run generate` | Regenerate the Prisma client |
| `npm run create-tenant -- "<name>" <paystack_secret>` | Create a merchant and connect Paystack |
| `npm run simulate -- <tenantId> [times] [reference]` | Send identical signed webhooks |
| `npm test` | Run tests |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Compile to `dist/` |

## Testing

```bash
npm test                        # no infrastructure needed (17 tests)
```
Covers duplicate storms (10 simultaneous copies queue exactly one job), bad signatures, queue-failure recovery, cross-tenant isolation at the API level, and encryption.

Database tests need Postgres with migrations applied:
```bash
TEST_DATABASE_URL=postgres://recon_app:recon_app_dev_only@localhost:5432/recon \
TEST_MIGRATION_DATABASE_URL=postgres://recon:recon@localhost:5432/recon \
npm test
```
These prove: same reference for two tenants is allowed; a tenant sees only its own rows even with an unfiltered query; no declared tenant sees nothing; cross-tenant writes are rejected; 10 concurrent identical payments record exactly once; ledger entries can't be edited or deleted; the runtime role can't create tenants or change a plan; every tenant table has RLS.

## Security notes

- Webhook signatures are verified against the **raw request bytes** with a constant-time comparison.
- The development password for `recon_app` in the `tenancy_rls` migration is for local use only. Change it in any real environment.
- Never store card data. This service handles references and amounts only.

## Roadmap

- [x] Webhook ingestion with signature verification
- [x] Redis idempotency and BullMQ queue
- [x] Append-only, multi-tenant ledger with Row-Level Security
- [x] Encrypted per-tenant gateway secrets
- [x] Prisma schema, migrations, tenant-aware client
- [ ] Orders API and API-key authentication
- [ ] Tenant users, roles and the merchant admin API
- [ ] Platform admin API
- [ ] Matching engine (exact, fee-tolerant, fuzzy) with confidence and reasons
- [ ] CSV statement upload (Node streams) and Mono bank-feed adapter
- [ ] Exceptions API and resolution workflow
- [ ] Outbound alert webhooks
- [ ] AI discrepancy analyst
- [ ] OpenAPI spec and generated SDKs
- [ ] Flutterwave adapter

## License

TBD
