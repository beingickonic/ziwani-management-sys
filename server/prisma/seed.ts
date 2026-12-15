import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { emailSchema, passwordSchema } from '@ziwani/shared';
import { ensureDefaultFinanceCategoriesInTx } from '../src/services/finance.service';

loadDotenv({ path: resolve(import.meta.dirname, '../.env'), quiet: true });

const prisma = new PrismaClient();

async function main() {
  await prisma.$transaction((tx) => ensureDefaultFinanceCategoriesInTx(tx));
  const existing = await prisma.user.count({ where: { role: 'ADMIN' } });
  if (existing > 0) {
    console.log('An administrator already exists. Nothing to do.');
    return;
  }
  const rawEmail = process.env.SEED_ADMIN_EMAIL;
  const rawPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!rawEmail || !rawPassword) {
    throw new Error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in server/.env, then run the seed again.');
  }
  const email = emailSchema.parse(rawEmail);
  const password = passwordSchema.parse(rawPassword);
  const admin = await prisma.user.create({
    data: {
      email,
      fullName: process.env.SEED_ADMIN_NAME?.trim() || 'Farm administrator',
      passwordHash: await bcrypt.hash(password, 12),
      role: 'ADMIN',
      status: 'ACTIVE',
    },
  });
  await prisma.auditLog.create({ data: { userId: admin.id, action: 'ADMIN_SEEDED', entity: 'User', entityId: String(admin.id) } });
  console.log(`Created administrator ${email}.`);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
