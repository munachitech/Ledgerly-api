import type { IncomingHttpHeaders } from 'http';
import type { NormalizedPayment, Provider } from '../types';

/** Every data source implements this. The rest of the system never sees provider-specific shapes. */
export interface PaymentAdapter {
  provider: Provider;
  /** Confirms the message really came from the gateway. */
  verifySignature(rawBody: Buffer, headers: IncomingHttpHeaders, secret: string): boolean;
  /** Converts the provider payload to the standard shape, or null for events we ignore. */
  normalize(body: unknown): NormalizedPayment | null;
}
