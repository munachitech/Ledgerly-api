import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { NormalizedPayment, PaymentQueue } from '../types';

export const WEBHOOK_QUEUE = 'webhook-events';

export const createWebhookQueue = (connection: Redis): PaymentQueue => {
  const queue = new Queue<NormalizedPayment>(WEBHOOK_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    },
  });

  return {
    async add(payment) {
      // Same jobId = BullMQ refuses a second copy (extra safety layer).
      const jobId = `${payment.tenantId}_${payment.provider}_${payment.reference}`.replace(/:/g, '_');
      await queue.add('process-payment', payment, { jobId });
    },
  };
};
