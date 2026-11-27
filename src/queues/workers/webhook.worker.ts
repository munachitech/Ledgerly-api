import { Worker } from 'bullmq';
import { config } from '../../config';
import { createRedis } from '../../config/redis';
import { createPool } from '../../config/database';
import { createLedgerService } from '../../ledger/ledger.service';
import { WEBHOOK_QUEUE } from '../webhook.queue';
import type { NormalizedPayment } from '../../types';

const ledger = createLedgerService(createPool(config.databaseUrl));

const worker = new Worker<NormalizedPayment>(
  WEBHOOK_QUEUE,
  async (job) => {
    const result = await ledger.recordPayment(job.data);
    console.log(`[worker] ${job.data.reference}: ${result.recorded ? 'recorded' : 'already recorded, skipped'}`);
  },
  { connection: createRedis(config.redisUrl), concurrency: 5 },
);

worker.on('failed', (job, err) => console.error(`[worker] job ${job?.id} failed:`, err.message));
console.log('[worker] waiting for jobs...');
