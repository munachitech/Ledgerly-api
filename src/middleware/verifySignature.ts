import type { Request, Response, NextFunction } from 'express';
import { getAdapter } from '../adapters';
import type { GatewaySecrets } from '../types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const createVerifySignature =
  (secrets: GatewaySecrets) => async (req: Request, res: Response, next: NextFunction) => {
    try {
      const adapter = getAdapter(String(req.params.provider));
      const tenantId = String(req.params.tenantId);
      if (!adapter || !UUID.test(tenantId)) return res.status(404).json({ error: 'unknown_endpoint' });

      const secret = await secrets.getSecret(tenantId, adapter.provider);
      if (!secret) return res.status(404).json({ error: 'unknown_endpoint' });

      if (!req.rawBody || !adapter.verifySignature(req.rawBody, req.headers, secret)) {
        return res.status(401).json({ error: 'invalid_signature' });
      }
      res.locals.adapter = adapter;
      res.locals.tenantId = tenantId;
      next();
    } catch (err) {
      next(err);
    }
  };
