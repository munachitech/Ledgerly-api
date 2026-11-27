import crypto from 'crypto';
import type { PaymentAdapter } from './baseAdapter';

interface PaystackEvent {
  event?: string;
  data?: {
    reference?: string;
    amount?: number; // kobo
    fees?: number | null; // kobo
    currency?: string;
    status?: string;
    paid_at?: string | null;
    customer?: { email?: string | null };
  };
}

export const paystackAdapter: PaymentAdapter = {
  provider: 'paystack',

  verifySignature(rawBody, headers, secret) {
    const signature = headers['x-paystack-signature'];
    if (typeof signature !== 'string') return false;
    const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  },

  normalize(body) {
    const e = body as PaystackEvent;
    const d = e?.data;
    if (e?.event !== 'charge.success' || !d?.reference || typeof d.amount !== 'number') return null;
    return {
      provider: 'paystack',
      reference: d.reference,
      amountKobo: d.amount,
      feeKobo: d.fees ?? 0,
      currency: d.currency ?? 'NGN',
      status: d.status === 'success' ? 'success' : 'pending',
      paidAt: d.paid_at ?? null,
      customerEmail: d.customer?.email ?? null,
      raw: body,
    };
  },
};
