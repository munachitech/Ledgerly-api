# Payment Reconciliation API (core slice)

## Descrption of the project, why and what it does  goes here

Webhook in -> signature check -> duplicate check (Redis) -> queue (BullMQ) -> worker -> ledger (PostgreSQL).

## Run it
```bash
cp .env.example .env        # set PAYSTACK_SECRET_KEY
docker compose up -d        # Postgres + Redis
npm install
npm run migrate
npm run dev                 # terminal 1: API
npm run worker              # terminal 2: background worker
npm run simulate -- 5       # terminal 3: send the same payment 5 times
```
Expected: one `accepted`, four `duplicate_ignored`, one ledger row.

## Test (no Docker needed)
```bash
npm test
```
