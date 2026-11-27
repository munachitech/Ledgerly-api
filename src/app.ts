import express, { Request } from 'express';
import { createApiRouter } from './api';
import { errorHandler } from './middleware/errorHandler';
import type { WebhookDeps } from './api/webhooks.routes';

export const buildApp = (deps: WebhookDeps) => {
  const app = express();
  // Keep the exact raw bytes: the signature is computed over them, not over parsed JSON.
  app.use(express.json({ verify: (req, _res, buf) => { (req as Request).rawBody = buf; } }));
  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/v1', createApiRouter(deps));
  app.use(errorHandler);
  return app;
};
