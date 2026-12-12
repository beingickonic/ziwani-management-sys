import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, PASSWORD, resetDb, signIn } from './helpers';

beforeEach(resetDb);

describe('admin dashboard API', () => {
  it('returns live counts from the database and null for unbuilt modules', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    await makeUser({ role: 'WORKER', status: 'ACTIVE' });
    await makeUser({ role: 'CUSTOMER', status: 'PENDING' });
    await makeUser({ role: 'DRIVER', status: 'DISABLED' });
    await prisma.notification.create({
      data: { userId: admin.user.id, type: 'CUSTOMER_PENDING', title: 'Pending buyer' },
    });

    const s = await signIn(admin.email);
    const res = await request(app).get('/api/dashboard/admin').set('Cookie', s.cookie);
    expect(res.status).toBe(200);
    expect(res.body.systemHealth).toEqual({ status: 'ok', database: 'connected' });
    expect(res.body.users).toMatchObject({
      total: 4,
      active: 2,
      pendingCustomers: 1,
      disabled: 1,
      lockedOut: 0,
      byRole: { ADMIN: 1, WORKER: 1, CUSTOMER: 1, DRIVER: 1, MANAGER: 0, DISPATCHER: 0 },
    });
    expect(res.body.pendingCustomers).toHaveLength(1);
    expect(res.body.unreadNotifications).toBe(1);
    expect(res.body.recentActivity.length).toBeGreaterThanOrEqual(1);
    expect(res.body.pendingModules).toEqual({
      houses: null,
      flocks: null,
      eggs: null,
      feed: null,
      health: null,
      finance: null,
      orders: null,
      deliveries: null,
    });
  });

  it.each(['MANAGER', 'WORKER', 'DISPATCHER', 'DRIVER', 'CUSTOMER'] as const)(
    'returns 403 on /api/dashboard/admin for %s',
    async (role) => {
      const u = await makeUser({ role });
      const s = await signIn(u.email);
      const res = await request(app).get('/api/dashboard/admin').set('Cookie', s.cookie);
      expect(res.status).toBe(403);
    },
  );
});

describe('user directory, staff creation and updates', () => {
  it('lists and filters users without exposing password hashes', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    await makeUser({ role: 'WORKER', email: 'w1@ziwani.test' });
    await makeUser({ role: 'CUSTOMER', status: 'PENDING', email: 'c1@ziwani.test' });
    const s = await signIn(admin.email);

    const all = await request(app).get('/api/users').set('Cookie', s.cookie);
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(3);
    expect(all.body.items[0].passwordHash).toBeUndefined();

    const filtered = await request(app).get('/api/users?role=WORKER&search=w1').set('Cookie', s.cookie);
    expect(filtered.status).toBe(200);
    expect(filtered.body.items).toHaveLength(1);
    expect(filtered.body.items[0].email).toBe('w1@ziwani.test');
  });

  it('creates a staff account and rejects creating CUSTOMER via staff endpoint', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);

    const created = await request(app)
      .post('/api/users')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ fullName: 'Mary Manager', email: 'mary@ziwani.test', phone: '+254712345678', password: 'Strong-pass-1', role: 'MANAGER' });
    expect(created.status).toBe(201);
    expect(created.body.user).toMatchObject({ email: 'mary@ziwani.test', role: 'MANAGER', status: 'ACTIVE' });

    const invalidRole = await request(app)
      .post('/api/users')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ fullName: 'Bad', email: 'bad@ziwani.test', password: 'Strong-pass-1', role: 'CUSTOMER' });
    expect(invalidRole.status).toBe(400);
  });

  it('prevents self-disable and disabling the last active admin', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);

    const selfDisable = await request(app)
      .patch(`/api/users/${admin.user.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'DISABLED' });
    expect(selfDisable.status).toBe(400);

    const selfDemote = await request(app)
      .patch(`/api/users/${admin.user.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ role: 'MANAGER' });
    expect(selfDemote.status).toBe(400);
  });

  it('disabling a user or changing role immediately revokes their session', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const worker = await makeUser({ role: 'WORKER' });
    const adminS = await signIn(admin.email);
    const workerS = await signIn(worker.email);

    const patch = await request(app)
      .patch(`/api/users/${worker.user.id}`)
      .set('Cookie', adminS.cookie)
      .set('X-CSRF-Token', adminS.csrf)
      .send({ role: 'DISPATCHER' });
    expect(patch.status).toBe(200);
    expect(patch.body.user.role).toBe('DISPATCHER');

    expect((await request(app).get('/api/auth/me').set('Cookie', workerS.cookie)).status).toBe(401);

    const workerS2 = await signIn(worker.email, PASSWORD);
    const disable = await request(app)
      .patch(`/api/users/${worker.user.id}`)
      .set('Cookie', adminS.cookie)
      .set('X-CSRF-Token', adminS.csrf)
      .send({ status: 'DISABLED' });
    expect(disable.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Cookie', workerS2.cookie)).status).toBe(401);
  });

  it.each(['MANAGER', 'WORKER', 'DISPATCHER', 'DRIVER', 'CUSTOMER'] as const)(
    'returns 403 on /api/users for %s',
    async (role) => {
      const u = await makeUser({ role });
      const s = await signIn(u.email);
      expect((await request(app).get('/api/users').set('Cookie', s.cookie)).status).toBe(403);
      expect(
        (await request(app).post('/api/users').set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf).send({})).status,
      ).toBe(403);
    },
  );
});

describe('audit logs and notifications', () => {
  it('lists audit logs only for ADMIN and supports filtering', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const worker = await makeUser({ role: 'WORKER' });
    const adminS = await signIn(admin.email);
    const workerS = await signIn(worker.email);

    expect((await request(app).get('/api/audit-logs').set('Cookie', workerS.cookie)).status).toBe(403);

    const res = await request(app).get('/api/audit-logs?action=LOGIN_SUCCESS').set('Cookie', adminS.cookie);
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBe(2);
    expect(res.body.items[0].action).toBe('LOGIN_SUCCESS');
  });

  it('scopes notifications to the signed-in user and marks them read', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const worker = await makeUser({ role: 'WORKER' });
    const n1 = await prisma.notification.create({
      data: { userId: admin.user.id, type: 'CUSTOMER_PENDING', title: 'For admin' },
    });
    const n2 = await prisma.notification.create({
      data: { userId: worker.user.id, type: 'INFO', title: 'For worker' },
    });

    const adminS = await signIn(admin.email);
    const workerS = await signIn(worker.email);

    const list = await request(app).get('/api/notifications').set('Cookie', adminS.cookie);
    expect(list.status).toBe(200);
    expect(list.body.unreadCount).toBe(1);
    expect(list.body.items.map((n: { id: number }) => n.id)).toEqual([n1.id]);

    // Worker cannot mark admin's notification as read
    const cross = await request(app)
      .patch(`/api/notifications/${n1.id}/read`)
      .set('Cookie', workerS.cookie)
      .set('X-CSRF-Token', workerS.csrf);
    expect(cross.status).toBe(404);

    // Admin marks own notification read
    const read = await request(app)
      .patch(`/api/notifications/${n1.id}/read`)
      .set('Cookie', adminS.cookie)
      .set('X-CSRF-Token', adminS.csrf);
    expect(read.status).toBe(200);
    expect(read.body.notification.readAt).toBeTruthy();

    // Worker marks all own notifications read
    const readAll = await request(app)
      .post('/api/notifications/read-all')
      .set('Cookie', workerS.cookie)
      .set('X-CSRF-Token', workerS.csrf);
    expect(readAll.status).toBe(204);
    const row2 = await prisma.notification.findUniqueOrThrow({ where: { id: n2.id } });
    expect(row2.readAt).not.toBeNull();
  });
});
