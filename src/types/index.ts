export type Provider = 'paystack' | 'flutterwave';

/** The one standard shape every adapter must produce. Amounts are in kobo (integers). */
export interface NormalizedPayment {
  provider: Provider;
  reference: string;
  amountKobo: number;
  feeKobo: number;
  currency: string;
  status: 'success' | 'failed' | 'pending';
  paidAt: string | null;
  customerEmail: string | null;
  raw: unknown;
}

/** Anything that can accept a payment for background processing. */
export interface PaymentQueue {
  add(payment: NormalizedPayment): Promise<void>;
}
