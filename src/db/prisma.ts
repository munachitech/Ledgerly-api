import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

export type Tx = Prisma.TransactionClient;

/** One client per connection string. The API and worker use the RUNTIME role (RLS enforced). */
export const createPrisma = (connectionString: string): PrismaClient =>
  new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

/**
 * Runs `fn` in a transaction pinned to one tenant.
 * Postgres Row-Level Security reads `app.tenant_id`, so inside `fn` the database itself refuses to
 * show or write any other tenant's rows, even if a query forgets its tenant filter.
 * The setting is transaction-local (set_config(..., true)): it cannot leak to the next request.
 *
 * Every query on a tenant-owned table MUST go through this. Outside it, those tables look empty.
 */
export async function withTenant<T>(prisma: PrismaClient, tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return fn(tx);
  });
}
