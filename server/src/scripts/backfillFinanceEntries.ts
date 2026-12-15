import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { prisma } from '../lib/prisma';
import { backfillVerifiedOrderPaymentEntries } from '../services/finance.service';

loadDotenv({ path: resolve(import.meta.dirname, '../../.env'), quiet: true });

async function main() {
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' }, orderBy: { id: 'asc' } });
  const result = await backfillVerifiedOrderPaymentEntries(admin?.id);
  console.log(
    `Finance backfill complete: scanned=${result.scanned}, created=${result.created}, alreadyPresent=${result.alreadyPresent}`,
  );
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
