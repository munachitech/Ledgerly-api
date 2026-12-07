import type { Request, Response, NextFunction } from 'express';
import type { NormalizedPayment } from '../types';

/** The slice of Redis we need. Real Redis and the test fake both satisfy it. */
export interface KeyStore {
  set(key: string, value: string, mode: 'EX', ttlSeconds: number, flag: 'NX'): Promise<'OK' | null>;
  del(key: string): Promise<number>;
}

export const idempotencyKey = (p: NormalizedPayment): string => `idem:${p.tenantId}:${p.provider}:${p.reference}`;

/**
 * Claims the event ID with ONE atomic Redis command (SET ... NX).
 * Only the first copy gets 'OK'. Every concurrent copy gets null and is ignored.
 */
export const createIdempotency =
  (store: KeyStore, ttlSeconds: number) =>
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const payment = res.locals.payment as NormalizedPayment;
      const claimed = await store.set(idempotencyKey(payment), '1', 'EX', ttlSeconds, 'NX');
      if (claimed === null) return res.status(200).json({ status: 'duplicate_ignored' });
      next();
    } catch (err) {
      next(err);
    }
  };
