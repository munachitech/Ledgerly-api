/**
 * Admin script: creates a tenant and connects their Paystack account.
 * Usage: npm run create-tenant -- "Acme Ltd" sk_test_their_paystack_secret
 */
import { Prisma } from '@prisma/client';
import { config } from '../src/config';
import { createPrisma } from '../src/db/prisma';
import { encryptSecret } from '../src/utils/secretBox';

const slugify = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'tenant';

const main = async (): Promise<void> => {
  const prisma = createPrisma(config.migrationDatabaseUrl);

  try {
    const [name, paystackSecret] = process.argv.slice(2);
    if (!name || !paystackSecret) {
      console.error('Usage: npm run create-tenant -- "<business name>" <paystack_secret_key>');
      process.exitCode = 1;
      return;
    }

    const slug = slugify(name);
    const secretEnc = encryptSecret(paystackSecret, config.encryptionKey);
    const tenant = await prisma.$transaction((tx) =>
      tx.tenant.create({
        data: {
          name,
          slug,
          gatewayConnections: {
            create: {
              provider: 'paystack',
              secretEnc,
            },
          },
        },
        select: { id: true },
      }),
    ).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new Error(`Tenant slug "${slug}" already exists; use a different business name.`);
      }
      throw error;
    });

    console.log(`Tenant created: ${tenant.id}`);
    console.log(`Paystack webhook URL path: /v1/webhooks/paystack/${tenant.id}`);
  } finally {
    await prisma.$disconnect();
  }
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
