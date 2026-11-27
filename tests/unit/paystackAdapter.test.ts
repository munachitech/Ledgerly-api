import crypto from 'crypto';
import { describe, it, expect } from 'vitest';
import { paystackAdapter } from '../../src/adapters/paystack.adapter';

describe('paystackAdapter.normalize', () => {
  it('converts a charge.success event to the standard shape (kobo)', () => {
    const p = paystackAdapter.normalize({
      event: 'charge.success',
      data: { reference: 'r1', amount: 500000, fees: 7500, currency: 'NGN', status: 'success', customer: { email: 'x@y.com' } },
    });
    expect(p).toMatchObject({ provider: 'paystack', reference: 'r1', amountKobo: 500000, feeKobo: 7500, status: 'success' });
  });

  it('returns null for events it does not track', () => {
    expect(paystackAdapter.normalize({ event: 'transfer.failed', data: {} })).toBeNull();
  });
});

describe('paystackAdapter.verifySignature', () => {
  const body = Buffer.from('{"a":1}');
  const good = crypto.createHmac('sha512', 'secret').update(body).digest('hex');

  it('accepts a correct signature', () => {
    expect(paystackAdapter.verifySignature(body, { 'x-paystack-signature': good }, 'secret')).toBe(true);
  });
  it('rejects a wrong or missing signature', () => {
    expect(paystackAdapter.verifySignature(body, { 'x-paystack-signature': 'bad' }, 'secret')).toBe(false);
    expect(paystackAdapter.verifySignature(body, {}, 'secret')).toBe(false);
  });
});
