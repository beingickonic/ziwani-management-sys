// Local testing only. Creates one ACTIVE account per non-admin role, using DEMO_PASSWORD.
import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { passwordSchema, type Role } from '@ziwani/shared';

loadDotenv({ path: resolve(import.meta.dirname, '../.env'), quiet: true });

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to create demo accounts when NODE_ENV=production.');
  process.exit(1);
}

const prisma = new PrismaClient();
const demo: { role: Role; fullName: string }[] = [
  { role: 'MANAGER', fullName: 'Demo manager' },
  { role: 'WORKER', fullName: 'Demo worker' },
  { role: 'DISPATCHER', fullName: 'Demo dispatcher' },
  { role: 'DRIVER', fullName: 'Demo driver' },
  { role: 'CUSTOMER', fullName: 'Demo customer' },
];

async function main() {
  const password = passwordSchema.parse(process.env.DEMO_PASSWORD ?? '');
  const passwordHash = await bcrypt.hash(password, 12);
  for (const d of demo) {
    const email = `demo.${d.role.toLowerCase()}@ziwani.test`;
    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) {
      console.log(`Skipped ${email} (already exists)`);
      continue;
    }
    await prisma.user.create({ data: { email, fullName: d.fullName, passwordHash, role: d.role, status: 'ACTIVE' } });
    console.log(`Created ${email}`);
  }
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
