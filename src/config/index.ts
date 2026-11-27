import 'dotenv/config';

const required = (key: string): string => {
  const v = process.env[key];
  if (!v) throw new Error(`Missing environment variable: ${key}`);
  return v;
};

export const config = {
  port: Number(process.env.PORT ?? 3000),
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  databaseUrl: required('DATABASE_URL'),
  paystackSecret: required('PAYSTACK_SECRET_KEY'),
  idempotencyTtlSeconds: 60 * 60 * 24 * 3, // remember event IDs for 3 days
};
