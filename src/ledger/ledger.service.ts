import type { Prisma, PrismaClient } from '@prisma/client';
import type { NormalizedPayment } from '../types';
import { withTenant } from '../db/prisma';

const RFC3339_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;

const isLeapYear = (year: number): boolean =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

export const validateAndConvertPaidAt = (paidAt: unknown): Date | null => {
  if (paidAt === null) return null;
  if (typeof paidAt !== 'string') {
    throw new RangeError('paidAt must be an RFC 3339 timestamp with at most millisecond precision, or null');
  }

  const match = RFC3339_TIMESTAMP.exec(paidAt);
  if (!match) {
    throw new RangeError('paidAt must be an RFC 3339 timestamp with at most millisecond precision, or null');
  }

  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , zone] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const daysInMonth = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  if (
    year === 0 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth[month - 1] ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    throw new RangeError('paidAt must be an RFC 3339 timestamp with at most millisecond precision, or null');
  }

  if (zone !== 'Z') {
    const offsetMatch = /^[+-](\d{2}):(\d{2})$/.exec(zone);
    if (!offsetMatch || Number(offsetMatch[1]) > 23 || Number(offsetMatch[2]) > 59) {
      throw new RangeError('paidAt must be an RFC 3339 timestamp with at most millisecond precision, or null');
    }
  }

  const date = new Date(paidAt);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError('paidAt must be an RFC 3339 timestamp with at most millisecond precision, or null');
  }
  return date;
};

const toNestedPrismaJson = (
  value: unknown,
  ancestors: WeakSet<object>,
): Prisma.InputJsonValue | null => {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new TypeError('raw payment payload contains a non-finite number');
    }
    return value;
  }
  if (typeof value !== 'object') {
    throw new TypeError('raw payment payload contains an unsupported value');
  }
  if (ancestors.has(value)) {
    throw new TypeError('raw payment payload contains a circular reference');
  }

  ancestors.add(value);

  if (Array.isArray(value)) {
    const result = value.map((item) => toNestedPrismaJson(item, ancestors));
    ancestors.delete(value);
    return result;
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError('raw payment payload must contain only plain JSON objects');
  }

  const result: Record<string, Prisma.InputJsonValue | null> = {};
  for (const [key, nested] of Object.entries(value)) {
    result[key] = toNestedPrismaJson(nested, ancestors);
  }

  ancestors.delete(value);
  return result;
};

export const toPrismaJson = (value: unknown): Prisma.InputJsonObject => {
  const prototype = value !== null && typeof value === 'object'
    ? Object.getPrototypeOf(value)
    : null;

  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (prototype !== Object.prototype && prototype !== null)
  ) {
    throw new TypeError('raw payment payload must be a non-null plain JSON object');
  }

  const result: Record<string, Prisma.InputJsonValue | null> = {};
  for (const [key, nested] of Object.entries(value)) {
    result[key] = toNestedPrismaJson(nested, new WeakSet([value]));
  }
  return result;
};

export const validateLedgerPayment = (p: NormalizedPayment): {
  paidAt: Date | null;
  raw: Prisma.InputJsonObject;
} => {
  if (!Number.isSafeInteger(p.amountKobo) || p.amountKobo < 0) {
    throw new RangeError('amountKobo must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(p.feeKobo) || p.feeKobo < 0) {
    throw new RangeError('feeKobo must be a non-negative safe integer');
  }
  if (p.feeKobo > p.amountKobo) {
    throw new RangeError('feeKobo must not exceed amountKobo');
  }

  return {
    paidAt: validateAndConvertPaidAt(p.paidAt),
    raw: toPrismaJson(p.raw),
  };
};

export const createLedgerService = (prisma: PrismaClient) => ({
  /**
   * Writes the transaction and its ledger entry in ONE database transaction, pinned to the tenant.
   * Two safety nets sit in the database itself:
   *  - UNIQUE (tenant_id, provider, reference): a duplicate cannot be recorded twice, even if Redis is wiped.
   *  - Row-Level Security: this code physically cannot read or write another tenant's rows.
   */
  async recordPayment(p: NormalizedPayment): Promise<{ recorded: boolean; transactionId?: string }> {
    if (p.status !== 'success') return { recorded: false };

    const validated = validateLedgerPayment(p);

    return withTenant(prisma, p.tenantId, async (tx) => {
      const inserted = await tx.transaction.createMany({
        data: [
          {
            tenantId: p.tenantId,
            provider: p.provider,
            reference: p.reference,
            amountKobo: BigInt(p.amountKobo),
            feeKobo: BigInt(p.feeKobo),
            currency: p.currency,
            status: p.status,
            paidAt: validated.paidAt,
            customerEmail: p.customerEmail,
            raw: validated.raw,
          },
        ],
        skipDuplicates: true,
      });

      if (inserted.count === 0) {
        const existing = await tx.transaction.findUnique({
          where: {
            tenantId_provider_reference: {
              tenantId: p.tenantId,
              provider: p.provider,
              reference: p.reference,
            },
          },
          select: { id: true },
        });
        if (!existing) {
          throw new Error(
            `Ledger consistency error: duplicate transaction ${p.provider}/${p.reference} was not found for tenant ${p.tenantId}`,
          );
        }

        const creditEntry = await tx.ledgerEntry.findFirst({
          where: {
            tenantId: p.tenantId,
            transactionId: existing.id,
            entryType: 'credit',
          },
          select: { id: true },
        });
        if (!creditEntry) {
          throw new Error(
            `Ledger consistency error: transaction ${existing.id} has no credit ledger entry for tenant ${p.tenantId}`,
          );
        }

        return { recorded: false };
      }

      const row = await tx.transaction.findUniqueOrThrow({
        where: {
          tenantId_provider_reference: {
            tenantId: p.tenantId,
            provider: p.provider,
            reference: p.reference,
          },
        },
        select: { id: true },
      });
      await tx.ledgerEntry.create({
        data: {
          tenantId: p.tenantId,
          transactionId: row.id,
          entryType: 'credit',
          amountKobo: BigInt(p.amountKobo),
          feeKobo: BigInt(p.feeKobo),
          netKobo: BigInt(p.amountKobo - p.feeKobo),
        },
      });
      return { recorded: true, transactionId: row.id };
    });
  },
});
