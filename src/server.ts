import { config } from './config';
import { createRedis, asKeyStore } from './config/redis';
import { createWebhookQueue } from './queues/webhook.queue';
import { buildApp } from './app';

const redis = createRedis(config.redisUrl);
const app = buildApp({
  store: asKeyStore(redis),
  queue: createWebhookQueue(redis),
  secrets: { paystack: config.paystackSecret },
  idempotencyTtlSeconds: config.idempotencyTtlSeconds,
});

app.listen(config.port, () => console.log(`API listening on :${config.port}`));
