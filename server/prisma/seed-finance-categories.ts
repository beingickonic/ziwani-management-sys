import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { prisma } from '../src/lib/prisma';
import { ensureDefaultFinanceCategories } from '../src/services/finance.service';

loadDotenv({ path: resolve(import.meta.dirname, '../.env'), quiet: true });

async function main() {
  await ensureDefaultFinanceCategories();
  const count = await prisma.financeCategory.count();
  console.log(`Default finance categories ensured (${count} total categories).`);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
