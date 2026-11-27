import type { Request, Response, NextFunction } from 'express';
import { getAdapter } from '../adapters';
import type { Provider } from '../types';

export const createVerifySignature =
  (secrets: Partial<Record<Provider, string>>) =>
  (req: Request, res: Response, next: NextFunction) => {
    const adapter = getAdapter(String(req.params.provider));
    const secret = adapter ? secrets[adapter.provider] : undefined;
    if (!adapter || !secret) return res.status(404).json({ error: 'unknown_provider' });

    if (!req.rawBody || !adapter.verifySignature(req.rawBody, req.headers, secret)) {
      return res.status(401).json({ error: 'invalid_signature' });
    }
    res.locals.adapter = adapter;
    next();
  };
