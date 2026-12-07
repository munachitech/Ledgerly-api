import { describe, expect, it } from 'vitest';
import type { NormalizedPayment } from '../../src/types';
import {
  toPrismaJson,
  validateAndConvertPaidAt,
  validateLedgerPayment,
} from '../../src/ledger/ledger.service';

const payment = (over: Partial<NormalizedPayment> = {}): NormalizedPayment => ({
  tenantId: '123e4567-e89b-12d3-a456-426614174000',
  provider: 'paystack',
  reference: 'validation_ref',
  amountKobo: 1000000,
  feeKobo: 15000,
  currency: 'NGN',
  status: 'success',
  paidAt: null,
  customerEmail: null,
  raw: { test: true },
  ...over,
});

describe('ledger payment validation', () => {
  it('rejects negative, fractional, and unsafe amounts', () => {
    expect(() => validateLedgerPayment(payment({ amountKobo: -1 }))).toThrow(RangeError);
    expect(() => validateLedgerPayment(payment({ amountKobo: 1.5 }))).toThrow(RangeError);
    expect(() =>
      validateLedgerPayment(payment({ amountKobo: Number.MAX_SAFE_INTEGER + 1 })),
    ).toThrow(RangeError);
  });

  it('rejects negative, fractional, and unsafe fees', () => {
    expect(() => validateLedgerPayment(payment({ feeKobo: -1 }))).toThrow(RangeError);
    expect(() => validateLedgerPayment(payment({ feeKobo: 1.5 }))).toThrow(RangeError);
    expect(() =>
      validateLedgerPayment(payment({ feeKobo: Number.MAX_SAFE_INTEGER + 1 })),
    ).toThrow(RangeError);
  });

  it('rejects fees greater than the amount', () => {
    expect(() =>
      validateLedgerPayment(payment({ amountKobo: 100, feeKobo: 101 })),
    ).toThrow(RangeError);
  });

  it('accepts RFC 3339 timestamps with Z and +01:30 offsets', () => {
    expect(validateAndConvertPaidAt('2026-01-01T00:00:00Z'))
      .toEqual(new Date('2026-01-01T00:00:00Z'));
    expect(validateAndConvertPaidAt('2026-01-01T00:00:00+01:30'))
      .toEqual(new Date('2026-01-01T00:00:00+01:30'));
    expect(validateAndConvertPaidAt('2026-01-01T00:00:00.123-05:00'))
      .toEqual(new Date('2026-01-01T00:00:00.123-05:00'));
  });

  it('preserves null and rejects invalid, non-string, and over-precision timestamps', () => {
    expect(validateAndConvertPaidAt(null)).toBeNull();
    for (const value of [
      123,
      'not-a-date',
      'January 1 2026',
      '2026-01-01',
      '2026-01-01 00:00:00Z',
      '2026-01-01T00:00:00+0130',
      '2026-01-01T00:00:00.1234Z',
      '2026-01-01T00:00:60Z',
    ]) {
      expect(() => validateAndConvertPaidAt(value)).toThrow(RangeError);
    }
  });

  it('rejects timezone offsets outside the supported range', () => {
    expect(() => validateAndConvertPaidAt('2026-01-01T00:00:00+25:00')).toThrow(RangeError);
    expect(() => validateAndConvertPaidAt('2026-01-01T00:00:00+01:60')).toThrow(RangeError);
  });

  it('validates Gregorian leap years without Date.UTC year coercion', () => {
    expect(validateAndConvertPaidAt('0096-02-29T00:00:00Z')).toBeInstanceOf(Date);
    expect(() => validateAndConvertPaidAt('0099-02-29T00:00:00Z')).toThrow(RangeError);
    expect(validateAndConvertPaidAt('2000-02-29T00:00:00Z')).toBeInstanceOf(Date);
    expect(() => validateAndConvertPaidAt('1900-02-29T00:00:00Z')).toThrow(RangeError);
  });

  it('preserves nested JSON null values', () => {
    expect(toPrismaJson({
      event: 'charge.success',
      data: { reference: null, items: [null, 'ok'] },
    })).toEqual({
      event: 'charge.success',
      data: { reference: null, items: [null, 'ok'] },
    });
  });

  it('rejects non-object or unsupported raw JSON payloads', () => {
    expect(() => toPrismaJson(null)).toThrow(TypeError);
    expect(() => toPrismaJson({ nested: undefined })).toThrow(TypeError);
    expect(() => toPrismaJson({ nested: 1n })).toThrow(TypeError);
    expect(() => toPrismaJson({ nested: new Date() })).toThrow(TypeError);
    expect(() => toPrismaJson({ nested: Number.NaN })).toThrow(TypeError);
    expect(() => toPrismaJson({ nested: Number.POSITIVE_INFINITY })).toThrow(TypeError);

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => toPrismaJson(circular)).toThrow(TypeError);
  });
});
