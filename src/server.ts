import { config } from './config';
import { createRedis, asKeyStore } from './config/redis';
import { createPrisma } from './db/prisma';
import { createWebhookQueue } from './queues/webhook.queue';
import { createGatewaySecrets } from './tenants/gatewaySecrets';
import { buildApp } from './app';

const redis = createRedis(config.redisUrl);
const prisma = createPrisma(config.databaseUrl);
const app = buildApp({
  store: asKeyStore(redis),
  queue: createWebhookQueue(redis),
  secrets: createGatewaySecrets(prisma, config.encryptionKey),
  idempotencyTtlSeconds: config.idempotencyTtlSeconds,
});

const server = app.listen(config.port, () => console.log(`API listening on :${config.port}`));
let shuttingDown = false;

const shutdown = (signal: string): void => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; shutting down API...`);

  server.close((serverError) => {
    if (serverError) {
      console.error('[server] HTTP shutdown failed:', serverError);
      process.exitCode = 1;
    }

    void (async () => {
      const results = await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
      for (const result of results) {
        if (result.status === 'rejected') {
          console.error('[server] resource shutdown failed:', result.reason);
          process.exitCode = 1;
        }
      }
    })();
  });
};

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
