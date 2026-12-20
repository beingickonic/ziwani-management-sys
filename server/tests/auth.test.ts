import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, PASSWORD, resetDb, signIn } from './helpers';

beforeEach(resetDb);

const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password });

describe('login', () => {
  it('signs in with correct credentials and sets an httpOnly cookie', async () => {
    const { email } = await makeUser({ role: 'ADMIN' });
    const res = await login(email, PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email, role: 'ADMIN', status: 'ACTIVE' });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(typeof res.body.csrfToken).toBe('string');
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('rejects a wrong password with a generic message', async () => {
    const { email } = await makeUser();
    const res = await login(email, 'wrong-password');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Wrong email or password.');
  });

  it('gives the same message for an unknown email', async () => {
    const res = await login('nobody@example.com', 'whatever123');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Wrong email or password.');
  });

  it('rejects invalid input with a 400 error message', async () => {
    const res = await login('not-an-email', 'x');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Enter a valid email address');
  });

  it('locks the account after five failed attempts, even for the correct password', async () => {
    const { email, user } = await makeUser();
    for (let i = 1; i <= 4; i++) {
      expect((await login(email, 'bad-password')).status).toBe(401);
    }
    const fifth = await login(email, 'bad-password');
    expect(fifth.status).toBe(423);
    expect(fifth.body.lockedUntil).toBeTruthy();
    expect(fifth.body.error).toMatch(/locked/i);

    const correct = await login(email, PASSWORD);
    expect(correct.status).toBe(423);

    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.lockedUntil!.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
  });

  it('allows sign-in again once the lock has expired and resets the counter', async () => {
    const { email, user } = await makeUser();
    await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 5, lockedUntil: new Date(Date.now() - 1000) } });
    const res = await login(email, PASSWORD);
    expect(res.status).toBe(200);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.failedLogins).toBe(0);
    expect(row.lockedUntil).toBeNull();
  });

  it('resets the failure counter after a successful sign-in', async () => {
    const { email, user } = await makeUser();
    await login(email, 'bad-password');
    await login(email, 'bad-password');
    expect((await login(email, PASSWORD)).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).failedLogins).toBe(0);
  });

  it('blocks a PENDING account with its own message', async () => {
    const { email } = await makeUser({ role: 'CUSTOMER', status: 'PENDING' });
    const res = await login(email, PASSWORD);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/waiting for approval/i);
  });

  it('blocks a DISABLED account with its own message', async () => {
    const { email } = await makeUser({ status: 'DISABLED' });
    const res = await login(email, PASSWORD);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/disabled/i);
  });

  it('blocks a REJECTED account', async () => {
    const { email } = await makeUser({ role: 'CUSTOMER', status: 'REJECTED' });
    const res = await login(email, PASSWORD);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/not approved/i);
  });
});

describe('session', () => {
  it('GET /api/auth/me needs a session', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });

  it('GET /api/auth/me returns the signed-in user', async () => {
    const { email } = await makeUser({ role: 'MANAGER' });
    const s = await signIn(email);
    const res = await request(app).get('/api/auth/me').set('Cookie', s.cookie);
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('MANAGER');
    expect(res.body.csrfToken).toBe(s.csrf);
  });

  it('logout revokes the session', async () => {
    const { email } = await makeUser();
    const s = await signIn(email);
    const out = await request(app).post('/api/auth/logout').set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf);
    expect(out.status).toBe(204);
    const after = await request(app).get('/api/auth/me').set('Cookie', s.cookie);
    expect(after.status).toBe(401);
  });

  it('logout without a CSRF token is rejected and the session stays valid', async () => {
    const { email } = await makeUser();
    const s = await signIn(email);
    const out = await request(app).post('/api/auth/logout').set('Cookie', s.cookie);
    expect(out.status).toBe(403);
    expect((await request(app).get('/api/auth/me').set('Cookie', s.cookie)).status).toBe(200);
  });

  it('a disabled account loses access immediately', async () => {
    const { email, user } = await makeUser();
    const s = await signIn(email);
    await prisma.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } });
    expect((await request(app).get('/api/auth/me').set('Cookie', s.cookie)).status).toBe(401);
  });

  it('rejects a forged token', async () => {
    const res = await request(app).get('/api/auth/me').set('Authorization', 'Bearer not.a.token');
    expect(res.status).toBe(401);
  });
});

describe('health', () => {
  it('reports app health without DB and database connectivity on /api/health/db', async () => {
    const appRes = await request(app).get('/api/health');
    expect(appRes.status).toBe(200);
    expect(appRes.body).toEqual({ ok: true });

    const dbRes = await request(app).get('/api/health/db');
    expect(dbRes.status).toBe(200);
    expect(dbRes.body).toEqual({ ok: true });
  });
});
