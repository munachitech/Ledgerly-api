import 'dotenv/config';

const required = (key: string): string => {
  const v = process.env[key];
  if (!v) throw new Error(`Missing environment variable: ${key}`);
  return v;
};

export const config = {
  port: Number(process.env.PORT ?? 3000),
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  /** Runtime connection: a NON-superuser role, so Row-Level Security is actually enforced. */
  databaseUrl: required('DATABASE_URL'),
  /** Owner connection: used only by migrations and admin scripts. Never by the API or workers. */
  migrationDatabaseUrl: required('MIGRATION_DATABASE_URL'),
  /** 32 random bytes as 64 hex chars. Encrypts tenants' gateway secrets at rest. */
  encryptionKey: required('ENCRYPTION_KEY'),
  idempotencyTtlSeconds: 60 * 60 * 24 * 3, // remember event IDs for 3 days
};
