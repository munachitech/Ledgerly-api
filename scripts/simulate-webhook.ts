/**
 * Demo tool. Sends the SAME signed Paystack event several times at once.
 * Usage: npm run simulate -- [times] [reference]
 */
import crypto from 'crypto';
import 'dotenv/config';

const times = Number(process.argv[2] ?? 2);
const reference = process.argv[3] ?? `ref_${Date.now()}`;
const secret = process.env.PAYSTACK_SECRET_KEY ?? 'sk_test_replace_me';
const url = process.env.WEBHOOK_URL ?? 'http://localhost:3000/v1/webhooks/paystack';

const body = JSON.stringify({
  event: 'charge.success',
  data: {
    reference,
    amount: 1000000, // ₦10,000 in kobo
    fees: 15000, //     ₦150 in kobo
    currency: 'NGN',
    status: 'success',
    paid_at: new Date().toISOString(),
    customer: { email: 'customer@example.com' },
  },
});
const signature = crypto.createHmac('sha512', secret).update(body).digest('hex');

(async () => {
  console.log(`Sending ${times} identical events (reference: ${reference})\n`);
  const responses = await Promise.all(
    Array.from({ length: times }, () =>
      fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-paystack-signature': signature }, body })
        .then((r) => r.json()),
    ),
  );
  responses.forEach((r, i) => console.log(`#${i + 1}:`, JSON.stringify(r)));
})();
