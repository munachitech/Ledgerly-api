import { Worker } from 'bullmq';
import { config } from '../../config';
import { createRedis } from '../../config/redis';
import { createPrisma } from '../../db/prisma';
import { createLedgerService } from '../../ledger/ledger.service';
import { WEBHOOK_QUEUE } from '../webhook.queue';
import type { NormalizedPayment } from '../../types';

const prisma = createPrisma(config.databaseUrl);
const ledger = createLedgerService(prisma);
const redis = createRedis(config.redisUrl);

const worker = new Worker<NormalizedPayment>(
  WEBHOOK_QUEUE,
  async (job) => {
    const result = await ledger.recordPayment(job.data);
    console.log(`[worker] ${job.data.reference}: ${result.recorded ? 'recorded' : 'already recorded, skipped'}`);
  },
  { connection: redis, concurrency: 5 },
);

worker.on('failed', (job, err) => console.error(`[worker] job ${job?.id} failed:`, err.message));
console.log('[worker] waiting for jobs...');

let shuttingDown = false;

const shutdown = async (signal: string): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[worker] received ${signal}; shutting down...`);

  try {
    await worker.close();
  } catch (error) {
    console.error('[worker] shutdown failed:', error);
    process.exitCode = 1;
  }

  try {
    await redis.quit();
  } catch (error) {
    console.error('[worker] Redis disconnect failed:', error);
    process.exitCode = 1;
  }

  try {
    await prisma.$disconnect();
  } catch (error) {
    console.error('[worker] Prisma disconnect failed:', error);
    process.exitCode = 1;
  }
};

process.once('SIGINT', () => {
  void shutdown('SIGINT');
});
process.once('SIGTERM', () => {
  void shutdown('SIGTERM');
});
