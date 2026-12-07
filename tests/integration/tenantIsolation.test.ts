/**
 * Needs Postgres with Prisma migrations applied. Skipped automatically otherwise.
 * TEST_DATABASE_URL            -> runtime role (recon_app, RLS enforced)
 * TEST_MIGRATION_DATABASE_URL  -> owner role (creates tenants)
 */
import { PrismaClient } from '@prisma/client';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createPrisma, withTenant } from '../../src/db/prisma';
import { createLedgerService } from '../../src/ledger/ledger.service';
import type { NormalizedPayment } from '../../src/types';

const appUrl = process.env.TEST_DATABASE_URL;
const ownerUrl = process.env.TEST_MIGRATION_DATABASE_URL;

describe.skipIf(!appUrl || !ownerUrl)('tenant isolation (real Postgres via Prisma)', () => {
  let app: PrismaClient | undefined;
  let owner: PrismaClient | undefined;
  let tenantA: string;
  let tenantB: string;
  let ledger: ReturnType<typeof createLedgerService>;
  const run = Date.now();
  const ref = `ref_${run}`;

  const runtime = (): PrismaClient => {
    if (!app) throw new Error('Runtime Prisma client was not initialized');
    return app;
  };

  const payment = (
    tenantId: string,
    reference = ref,
    over: Partial<NormalizedPayment> = {},
  ): NormalizedPayment => ({
    tenantId,
    provider: 'paystack',
    reference,
    amountKobo: 1000000,
    feeKobo: 15000,
    currency: 'NGN',
    status: 'success',
    paidAt: null,
    customerEmail: null,
    raw: { test: true },
    ...over,
  });

  beforeAll(async () => {
    app = createPrisma(appUrl!);
    owner = createPrisma(ownerUrl!);
    ledger = createLedgerService(runtime());
    tenantA = (
      await owner.tenant.create({
        data: { name: 'Tenant A', slug: `tenant-a-${run}` },
      })
    ).id;
    tenantB = (
      await owner.tenant.create({
        data: { name: 'Tenant B', slug: `tenant-b-${run}` },
      })
    ).id;
  });
  afterAll(async () => {
    const clients = [app, owner].filter(
      (client): client is PrismaClient => client !== undefined,
    );
    const results = await Promise.allSettled(
      clients.map((client) => client.$disconnect()),
    );
    const errors = results
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      .map((result) => result.reason);
    if (errors.length > 0) {
      throw new AggregateError(errors, 'Failed to disconnect integration-test Prisma clients');
    }
  });

  it('records the same provider reference for two different tenants', async () => {
    expect((await ledger.recordPayment(payment(tenantA))).recorded).toBe(true);
    expect((await ledger.recordPayment(payment(tenantB))).recorded).toBe(true);
  });

  it('refuses a second copy for the same tenant (database-level duplicate protection)', async () => {
    expect((await ledger.recordPayment(payment(tenantA))).recorded).toBe(false);
  });

  it('creates exactly one initial credit ledger entry', async () => {
    const reference = `initial_${run}`;
    const result = await ledger.recordPayment(
      payment(tenantA, reference, { amountKobo: 500000, feeKobo: 7500 }),
    );
    expect(result.recorded).toBe(true);

    const entries = await withTenant(runtime(), tenantA, (tx) =>
      tx.ledgerEntry.findMany({ where: { transaction: { reference } } }),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].entryType).toBe('credit');
    expect(entries[0].amountKobo).toBe(500000n);
    expect(entries[0].feeKobo).toBe(7500n);
    expect(entries[0].netKobo).toBe(492500n);
  });

  it('a duplicate with an existing credit entry is treated as already recorded', async () => {
    const reference = `credit_duplicate_${run}`;
    expect((await ledger.recordPayment(payment(tenantA, reference))).recorded).toBe(true);
    expect((await ledger.recordPayment(payment(tenantA, reference))).recorded).toBe(false);
  });

  it('raises a consistency error when a duplicate has no credit entry', async () => {
    const reference = `missing_credit_${run}`;
    await withTenant(runtime(), tenantA, (tx) =>
      tx.transaction.create({
        data: {
          tenantId: tenantA,
          provider: 'paystack',
          reference,
          amountKobo: 1000000n,
          feeKobo: 15000n,
          status: 'success',
          raw: { test: true },
        },
      }),
    );

    await expect(ledger.recordPayment(payment(tenantA, reference))).rejects.toThrow(
      'Ledger consistency error',
    );
  });

  it('does not treat a reversal-only entry as the original credit', async () => {
    const reference = `reversal_only_${run}`;
    const transaction = await withTenant(runtime(), tenantA, (tx) =>
      tx.transaction.create({
        data: {
          tenantId: tenantA,
          provider: 'paystack',
          reference,
          amountKobo: 1000000n,
          feeKobo: 15000n,
          status: 'success',
          raw: { test: true },
        },
      }),
    );
    await withTenant(runtime(), tenantA, (tx) =>
      tx.ledgerEntry.create({
        data: {
          tenantId: tenantA,
          transactionId: transaction.id,
          entryType: 'reversal',
          amountKobo: 1000000n,
          feeKobo: 15000n,
          netKobo: -985000n,
        },
      }),
    );

    await expect(ledger.recordPayment(payment(tenantA, reference))).rejects.toThrow(
      'Ledger consistency error',
    );
  });

  it('10 simultaneous identical payments record exactly once', async () => {
    const reference = `race_${run}`;
    const results = await Promise.all(
      Array.from({ length: 10 }, () => ledger.recordPayment(payment(tenantA, reference))),
    );
    expect(results.filter((result) => result.recorded)).toHaveLength(1);

    const transactionCount = await withTenant(runtime(), tenantA, (tx) =>
      tx.transaction.count({ where: { reference } }),
    );
    expect(transactionCount).toBe(1);

    const creditCount = await withTenant(runtime(), tenantA, (tx) =>
      tx.ledgerEntry.count({ where: { transaction: { reference }, entryType: 'credit' } }),
    );
    expect(creditCount).toBe(1);
  });

  it('a tenant only sees its own rows, even with a query that has no WHERE on tenant', async () => {
    const rows = await withTenant(runtime(), tenantA, (tx) =>
      tx.transaction.findMany({ where: { reference: ref } }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].tenantId).toBe(tenantA);
  });

  it('with no tenant declared, nothing is visible (fails closed)', async () => {
    expect(await runtime().transaction.findMany({ where: { reference: ref } })).toHaveLength(0);
    expect(await runtime().ledgerEntry.count()).toBe(0);
  });

  it('a tenant cannot write a row that belongs to another tenant', async () => {
    await expect(
      withTenant(runtime(), tenantA, (tx) =>
        tx.transaction.create({
          data: {
            tenantId: tenantB,
            provider: 'paystack',
            reference: 'ref_forged',
            amountKobo: 1n,
            status: 'success',
            raw: {},
          },
        }),
      ),
    ).rejects.toThrow();
  });

  it('ledger entries cannot be edited or deleted', async () => {
    await expect(
      withTenant(runtime(), tenantA, (tx) => tx.ledgerEntry.updateMany({ data: { amountKobo: 1n } })),
    ).rejects.toThrow();
    await expect(
      withTenant(runtime(), tenantA, (tx) => tx.ledgerEntry.deleteMany()),
    ).rejects.toThrow();
  });

  it('the runtime role cannot create tenants or change tenant plans', async () => {
    await expect(
      runtime().tenant.create({ data: { name: 'hacker', slug: `hacker-${run}` } }),
    ).rejects.toThrow();
    await expect(
      runtime().tenant.update({ where: { id: tenantA }, data: { plan: 'enterprise' } }),
    ).rejects.toThrow();
  });

  it('the runtime role only sees the selected tenant ledger entries', async () => {
    const rows = await withTenant(runtime(), tenantB, (tx) => tx.ledgerEntry.findMany());
    expect(rows.every((row) => row.tenantId === tenantB)).toBe(true);
  });

  it('non-success payments are not recorded', async () => {
    expect((await ledger.recordPayment(payment(tenantA, `pending_${run}`, { status: 'pending' }))).recorded).toBe(false);
  });
});
