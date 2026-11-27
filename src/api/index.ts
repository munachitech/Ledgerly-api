import { Router } from 'express';
import { createWebhookRouter, WebhookDeps } from './webhooks.routes';

export const createApiRouter = (deps: WebhookDeps) => {
  const router = Router();
  router.use(createWebhookRouter(deps));
  // orders, statements, exceptions, rules, reports routers mount here later
  return router;
};
