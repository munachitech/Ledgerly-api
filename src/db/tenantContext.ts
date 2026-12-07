import type { Pool, PoolClient } from 'pg';

/**
 * Runs `fn` inside a transaction pinned to one tenant.
 * Postgres Row-Level Security reads `app.tenant_id`, so inside `fn` the database
 * itself refuses to show or write any other tenant's rows, even if a query forgets a WHERE.
 * The setting is transaction-local (set_config(..., true)) so it can never leak to the next request.
 */
export async function withTenant<T>(pool: Pool, tenantId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
