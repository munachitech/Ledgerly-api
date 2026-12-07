import crypto from 'crypto';
import request from 'supertest';
import { describe, it, expect, vi } from 'vitest';
import { buildApp } from '../../src/app';
import type { KeyStore } from '../../src/middleware/idempotency';
import type { GatewaySecrets, PaymentQueue, Provider } from '../../src/types';

const SECRET = 'sk_test_secret';
const TEST_TENANT_ID = '123e4567-e89b-12d3-a456-426614174000';
const secrets: GatewaySecrets = {
  async getSecret(tenantId: string, provider: Provider): Promise<string | null> {
    return tenantId === TEST_TENANT_ID && provider === 'paystack' ? SECRET : null;
  },
};

/** In-memory stand-in for Redis. SET NX is all-or-nothing, just like the real thing. */
class FakeStore implements KeyStore {
  private m = new Map<string, string>();
  async set(key: string, value: string) {
    if (this.m.has(key)) return null;
    this.m.set(key, value);
    return 'OK' as const;
  }
  async del(key: string) {
    return this.m.delete(key) ? 1 : 0;
  }
}

const makeEvent = (reference: string) =>
  JSON.stringify({
    event: 'charge.success',
    data: { reference, amount: 1000000, fees: 15000, currency: 'NGN', status: 'success', customer: { email: 'a@b.com' } },
  });

const sign = (body: string) => crypto.createHmac('sha512', SECRET).update(body).digest('hex');

const setup = (queue?: PaymentQueue) => {
  const q: PaymentQueue = queue ?? { add: vi.fn().mockResolvedValue(undefined) };
  const app = buildApp({ store: new FakeStore(), queue: q, secrets, idempotencyTtlSeconds: 60 });
  const send = (body: string, signature = sign(body)) =>
    request(app).post(`/v1/webhooks/paystack/${TEST_TENANT_ID}`).set('content-type', 'application/json').set('x-paystack-signature', signature).send(body);
  return { q, send };
};

describe('webhook failure drills', () => {
  it('queues exactly one job when the same event arrives 10 times at once', async () => {
    const { q, send } = setup();
    const body = makeEvent('ref_dup_1');

    const results = await Promise.all(Array.from({ length: 10 }, () => send(body)));
    const statuses = results.map((r) => r.body.status);

    expect(q.add).toHaveBeenCalledTimes(1);
    expect(statuses.filter((s) => s === 'accepted')).toHaveLength(1);
    expect(statuses.filter((s) => s === 'duplicate_ignored')).toHaveLength(9);
  });

  it('treats different references as different payments', async () => {
    const { q, send } = setup();
    await send(makeEvent('ref_a'));
    await send(makeEvent('ref_b'));
    expect(q.add).toHaveBeenCalledTimes(2);
  });

  it('rejects a bad signature and queues nothing', async () => {
    const { q, send } = setup();
    const res = await send(makeEvent('ref_x'), 'not-a-real-signature');
    expect(res.status).toBe(401);
    expect(q.add).not.toHaveBeenCalled();
  });

  it('releases the claim if the queue fails, so the gateway retry succeeds', async () => {
    const add = vi.fn().mockRejectedValueOnce(new Error('redis down')).mockResolvedValue(undefined);
    const { send } = setup({ add });
    const body = makeEvent('ref_retry');

    const first = await send(body);
    const second = await send(body);

    expect(first.status).toBe(500);
    expect(second.body.status).toBe('accepted');
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('ignores event types we do not track', async () => {
    const { q, send } = setup();
    const body = JSON.stringify({ event: 'transfer.success', data: { reference: 'ref_t' } });
    const res = await send(body);
    expect(res.body.status).toBe('ignored');
    expect(q.add).not.toHaveBeenCalled();
  });
});
