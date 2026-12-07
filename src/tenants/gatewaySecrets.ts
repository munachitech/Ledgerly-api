import type { PrismaClient } from '@prisma/client';
import type { GatewaySecrets } from '../types';
import { decryptSecret } from '../utils/secretBox';

/** Only ACTIVE tenants with an ACTIVE gateway connection resolve to a secret. */
export const createGatewaySecrets = (prisma: PrismaClient, encryptionKey: string): GatewaySecrets => ({
  async getSecret(tenantId, provider) {
    const row = await prisma.gatewayConnection.findFirst({
      where: {
        tenantId,
        provider,
        active: true,
        tenant: { status: 'active' },
      },
      select: { secretEnc: true },
    });
    return row ? decryptSecret(row.secretEnc, encryptionKey) : null;
  },
});
