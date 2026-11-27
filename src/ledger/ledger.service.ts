import type { Pool } from 'pg';
import type { NormalizedPayment } from '../types';

export const createLedgerService = (pool: Pool) => ({
  /**
   * Writes the transaction and its ledger entry in ONE database transaction.
   * The UNIQUE (provider, reference) constraint is the last line of defence:
   * even if Redis were wiped, a duplicate cannot be recorded twice.
   */
  async recordPayment(p: NormalizedPayment): Promise<{ recorded: boolean; transactionId?: string }> {
    if (p.status !== 'success') return { recorded: false };

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tx = await client.query(
        `INSERT INTO transactions
           (provider, reference, amount_kobo, fee_kobo, currency, status, paid_at, customer_email, raw)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (provider, reference) DO NOTHING
         RETURNING id`,
        [p.provider, p.reference, p.amountKobo, p.feeKobo, p.currency, p.status, p.paidAt, p.customerEmail, JSON.stringify(p.raw)],
      );
      if (tx.rows.length === 0) {
        await client.query('ROLLBACK');
        return { recorded: false };
      }
      await client.query(
        `INSERT INTO ledger_entries (transaction_id, entry_type, amount_kobo, fee_kobo, net_kobo)
         VALUES ($1, 'credit', $2, $3, $4)`,
        [tx.rows[0].id, p.amountKobo, p.feeKobo, p.amountKobo - p.feeKobo],
      );
      await client.query('COMMIT');
      return { recorded: true, transactionId: tx.rows[0].id };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },
});
