export type Provider = 'paystack' | 'flutterwave';

/** The one standard shape every adapter must produce. Amounts are in kobo (integers). */
export interface RawPayment {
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

/** A payment that belongs to exactly one tenant (merchant). Every record downstream carries this. */
export interface NormalizedPayment extends RawPayment {
  tenantId: string;
}

/** Anything that can accept a payment for background processing. */
export interface PaymentQueue {
  add(payment: NormalizedPayment): Promise<void>;
}

/** Looks up a tenant's own gateway secret (each merchant has their own Paystack account). */
export interface GatewaySecrets {
  getSecret(tenantId: string, provider: Provider): Promise<string | null>;
}
