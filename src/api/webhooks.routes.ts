import { Router, Request, Response, NextFunction } from 'express';
import { createVerifySignature } from '../middleware/verifySignature';
import { createIdempotency, idempotencyKey, KeyStore } from '../middleware/idempotency';
import type { PaymentAdapter } from '../adapters/baseAdapter';
import type { GatewaySecrets, NormalizedPayment, PaymentQueue } from '../types';

export interface WebhookDeps {
  store: KeyStore;
  queue: PaymentQueue;
  secrets: GatewaySecrets;
  idempotencyTtlSeconds: number;
}

export const createWebhookRouter = ({ store, queue, secrets, idempotencyTtlSeconds }: WebhookDeps) => {
  const router = Router();

  // Step 2: translate the provider payload and stamp it with the tenant it belongs to.
  const parse = (req: Request, res: Response, next: NextFunction) => {
    const adapter = res.locals.adapter as PaymentAdapter;
    const raw = adapter.normalize(req.body);
    if (!raw) return res.status(200).json({ status: 'ignored' }); // event type we don't track
    const payment: NormalizedPayment = { ...raw, tenantId: res.locals.tenantId };
    res.locals.payment = payment;
    next();
  };

  router.post(
    '/webhooks/:provider/:tenantId',
    createVerifySignature(secrets), // 1. whose webhook is this, and is it genuine?
    parse, //                          2. translate + stamp tenant
    createIdempotency(store, idempotencyTtlSeconds), // 3. first copy only (per tenant)
    async (_req, res, next) => {
      const payment = res.locals.payment as NormalizedPayment;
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
