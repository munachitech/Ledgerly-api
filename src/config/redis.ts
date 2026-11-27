import IORedis, { Redis } from 'ioredis';
import type { KeyStore } from '../middleware/idempotency';

/** BullMQ requires maxRetriesPerRequest: null */
export const createRedis = (url: string): Redis =>
  new IORedis(url, { maxRetriesPerRequest: null });

export const asKeyStore = (r: Redis): KeyStore => ({
  set: (key, value, mode, ttl, flag) => r.set(key, value, mode, ttl, flag),
  del: (key) => r.del(key),
});
