import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, PASSWORD, resetDb, signIn } from './helpers';

beforeEach(resetDb);

describe('Customer Portal Backend & Security (Phase 4A)', () => {
  it('returns authenticated customer profile without sensitive fields and supports safe self-service profile updates', async () => {
    const cust = await makeUser({ role: 'CUSTOMER' });
    await prisma.user.update({
      where: { id: cust.user.id },
      data: { fullName: 'Derrick Muriithi', phone: '+254712345678' },
    });
    const s = await signIn(cust.email);

    const me = await request(app).get('/api/auth/me').set('Cookie', s.cookie);
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({
      id: cust.user.id,
      email: cust.email,
      fullName: 'Derrick Muriithi',
      phone: '+254712345678',
      address: null,
      role: 'CUSTOMER',
      status: 'ACTIVE',
    });
    expect(me.body.user.createdAt).toBeTypeOf('string');
    expect(me.body.user.passwordHash).toBeUndefined();
    expect(me.body.user.tokenVersion).toBeUndefined();

    // Attempt privilege escalation fields in profile update; must be ignored
    const upd = await request(app)
      .patch('/api/auth/profile')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        fullName: 'Derrick K. Muriithi',
        phone: '+254799000111',
        address: 'Makutano, Meru',
        role: 'ADMIN',
        status: 'DISABLED',
        email: 'hacked@evil.test',
      });

    expect(upd.status).toBe(200);
    expect(upd.body.user).toMatchObject({
      id: cust.user.id,
      email: cust.email,
      fullName: 'Derrick K. Muriithi',
      phone: '+254799000111',
      address: 'Makutano, Meru',
      role: 'CUSTOMER',
      status: 'ACTIVE',
    });

    const auditRow = await prisma.auditLog.findFirst({
      where: { userId: cust.user.id, action: 'PROFILE_UPDATED' },
    });
    expect(auditRow).not.toBeNull();
  });

  it('rotates password securely, revokes prior sessions via tokenVersion, and issues a fresh session', async () => {
    const cust = await makeUser({ role: 'CUSTOMER' });
    const s1 = await signIn(cust.email);
    const s2 = await signIn(cust.email);

    const bad = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', s1.cookie)
      .set('X-CSRF-Token', s1.csrf)
      .send({ currentPassword: 'WrongPassword1!', newPassword: 'NewStrongPassword123!' });
    expect(bad.status).toBe(401);

    const ok = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', s1.cookie)
      .set('X-CSRF-Token', s1.csrf)
      .send({ currentPassword: PASSWORD, newPassword: 'NewStrongPassword123!' });
    expect(ok.status).toBe(200);
    expect(ok.body.csrfToken).toBeTypeOf('string');

    // Other existing session (s2) must now be revoked (401)
    const staleCheck = await request(app).get('/api/auth/me').set('Cookie', s2.cookie);
    expect(staleCheck.status).toBe(401);

    // New cookie from change-password response works
    const setCookieHeader = ok.headers['set-cookie'];
    const rawCookie = Array.isArray(setCookieHeader) ? setCookieHeader[0] : (setCookieHeader ?? '');
    const newCookie = rawCookie.split(';')[0] ?? '';
    const freshCheck = await request(app).get('/api/auth/me').set('Cookie', newCookie);
    expect(freshCheck.status).toBe(200);
  });

  it('enforces cross-customer isolation on notifications & profile and blocks internal farm/admin APIs (403)', async () => {
    const custA = await makeUser({ role: 'CUSTOMER' });
    const custB = await makeUser({ role: 'CUSTOMER' });
    const sA = await signIn(custA.email);
    const sB = await signIn(custB.email);

    const notifB = await prisma.notification.create({
      data: {
        userId: custB.user.id,
        type: 'ACCOUNT_NOTICE',
        title: 'Private notice for B',
        body: 'Confidential customer B message',
      },
    });

    // Customer A sees 0 notifications and cannot mark Customer B's notification read
    const listA = await request(app).get('/api/notifications').set('Cookie', sA.cookie);
    expect(listA.status).toBe(200);
    expect(listA.body.items).toHaveLength(0);

    const markB = await request(app)
      .patch(`/api/notifications/${notifB.id}/read`)
      .set('Cookie', sA.cookie)
      .set('X-CSRF-Token', sA.csrf);
    expect(markB.status).toBe(404);

    // Customer B still sees their unread notification
    const listB = await request(app).get('/api/notifications').set('Cookie', sB.cookie);
    expect(listB.status).toBe(200);
    expect(listB.body.unreadCount).toBe(1);

    // Customer A cannot access any internal farm or admin endpoints
    for (const ep of [
      '/api/dashboard/admin',
      '/api/dashboard/farm-overview',
      '/api/dashboard/health-operations',
      '/api/houses',
      '/api/flocks',
      '/api/eggs/summary',
      '/api/feed/summary',
      '/api/poultry-health/summary',
      '/api/users',
      '/api/audit-logs',
    ]) {
      const res = await request(app).get(ep).set('Cookie', sA.cookie);
      expect(res.status, `Expected 403 on ${ep}`).toBe(403);
    }
  });
});
