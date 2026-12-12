import bcrypt from 'bcryptjs';
import request from 'supertest';
import type { Role, UserStatus } from '@ziwani/shared';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';

if (!process.env.DATABASE_URL?.includes('test.db')) {
  throw new Error('Refusing to run tests against a database that is not test.db');
}

export const app = createApp();
export const PASSWORD = 'Correct-horse-9';

export async function resetDb() {
  await prisma.notification.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.loginAttempt.deleteMany();
  await prisma.user.deleteMany();
}

let counter = 0;
export async function makeUser(opts: { role?: Role; status?: UserStatus; email?: string; password?: string } = {}) {
  counter += 1;
  const email = opts.email ?? `user${counter}-${Date.now()}@example.com`;
  const user = await prisma.user.create({
    data: {
      email,
      fullName: `Test user ${counter}`,
      passwordHash: await bcrypt.hash(opts.password ?? PASSWORD, 4),
      role: opts.role ?? 'WORKER',
      status: opts.status ?? 'ACTIVE',
    },
  });
  return { user, email };
}

export interface Session {
  cookie: string;
  csrf: string;
}

export async function signIn(email: string, password = PASSWORD): Promise<Session> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Sign-in failed with ${res.status}: ${JSON.stringify(res.body)}`);
  const setCookie = res.headers['set-cookie'] as unknown as string[];
  const cookie = setCookie.map((c) => c.split(';')[0]).join('; ');
  return { cookie, csrf: (res.body as { csrfToken: string }).csrfToken };
}
