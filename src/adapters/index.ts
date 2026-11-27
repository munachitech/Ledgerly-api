import type { PaymentAdapter } from './baseAdapter';
import { paystackAdapter } from './paystack.adapter';

// Add flutterwave.adapter, mono.adapter, csv.adapter here as they are built.
const adapters: Record<string, PaymentAdapter> = {
  paystack: paystackAdapter,
};

export const getAdapter = (provider: string): PaymentAdapter | undefined => adapters[provider];
