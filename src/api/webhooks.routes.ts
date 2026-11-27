import { Router, Request, Response, NextFunction } from 'express';
import { createVerifySignature } from '../middleware/verifySignature';
import { createIdempotency, idempotencyKey, KeyStore } from '../middleware/idempotency';
import type { PaymentAdapter } from '../adapters/baseAdapter';
import type { PaymentQueue, Provider } from '../types';

export interface WebhookDeps {
  store: KeyStore;
  queue: PaymentQueue;
  secrets: Partial<Record<Provider, string>>;
  idempotencyTtlSeconds: number;
}

export const createWebhookRouter = ({ store, queue, secrets, idempotencyTtlSeconds }: WebhookDeps) => {
  const router = Router();

  // Step 2: translate the provider payload into our standard shape.
  const parse = (req: Request, res: Response, next: NextFunction) => {
    const adapter = res.locals.adapter as PaymentAdapter;
    const payment = adapter.normalize(req.body);
    if (!payment) return res.status(200).json({ status: 'ignored' }); // event type we don't track
    res.locals.payment = payment;
    next();
  };

  router.post(
    '/webhooks/:provider',
    createVerifySignature(secrets), // 1. is it really from the gateway?
    parse, //                          2. translate
    createIdempotency(store, idempotencyTtlSeconds), // 3. first copy only
    async (_req, res, next) => {
      const payment = res.locals.payment;
      try {
        await queue.add(payment); //    4. hand off to the background
        res.status(200).json({ status: 'accepted' }); // reply fast
      } catch (err) {
        // Queue failed: release the claim so the gateway's retry can succeed.
        await store.del(idempotencyKey(payment));
        next(err);
      }
    },
  );

  return router;
};
