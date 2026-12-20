import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as typeof globalThis & {
  __ziwaniPrisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.__ziwaniPrisma ??
  new PrismaClient({
    transactionOptions: {
      maxWait: 15_000,
      timeout: 30_000,
    },
  });

if (process.env.NODE_ENV !== 'test') {
  globalForPrisma.__ziwaniPrisma = prisma;
}
