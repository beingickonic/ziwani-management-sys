import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, PASSWORD, resetDb, signIn } from './helpers';

beforeEach(resetDb);

const register = (body: Record<string, unknown>) => request(app).post('/api/auth/register').send(body);
const validBody = {
  fullName: 'Jane Customer',
  email: 'jane@example.com',
  phone: '+254 712 345 678',
  password: 'long-enough-1',
};

describe('registration', () => {
  it('creates a CUSTOMER in PENDING status', async () => {
    const res = await register(validBody);
    expect(res.status).toBe(201);
    const row = await prisma.user.findUniqueOrThrow({ where: { email: 'jane@example.com' } });
    expect(row.role).toBe('CUSTOMER');
    expect(row.status).toBe('PENDING');
    expect(row.passwordHash).not.toContain('long-enough-1');
  });

  it('ignores a role or status supplied by the client', async () => {
    const res = await register({ ...validBody, role: 'ADMIN', status: 'ACTIVE' });
    expect(res.status).toBe(201);
    const row = await prisma.user.findUniqueOrThrow({ where: { email: 'jane@example.com' } });
    expect(row.role).toBe('CUSTOMER');
    expect(row.status).toBe('PENDING');
  });

  it('rejects short passwords, bad email and duplicates', async () => {
    expect((await register({ ...validBody, password: 'short' })).status).toBe(400);
    expect((await register({ ...validBody, email: 'nope' })).status).toBe(400);
    expect((await register(validBody)).status).toBe(201);
    expect((await register(validBody)).status).toBe(409);
  });

  it('cannot sign in until approved', async () => {
    await register(validBody);
    const res = await request(app).post('/api/auth/login').send({ email: 'jane@example.com', password: 'long-enough-1' });
    expect(res.status).toBe(403);
  });

  it('notifies active admins', async () => {
    const { user } = await makeUser({ role: 'ADMIN' });
    await register(validBody);
    expect(await prisma.notification.count({ where: { userId: user.id } })).toBe(1);
  });
});

describe('role guard', () => {
  it('returns 401 without a session', async () => {
    expect((await request(app).get('/api/users/pending-customers')).status).toBe(401);
  });

  it.each(['MANAGER', 'WORKER', 'DISPATCHER', 'DRIVER', 'CUSTOMER'] as const)('returns 403 for %s', async (role) => {
    const { email } = await makeUser({ role });
    const s = await signIn(email);
    const res = await request(app).get('/api/users/pending-customers').set('Cookie', s.cookie);
    expect(res.status).toBe(403);
  });

  it('allows ADMIN', async () => {
    const { email } = await makeUser({ role: 'ADMIN' });
    const s = await signIn(email);
    const res = await request(app).get('/api/users/pending-customers').set('Cookie', s.cookie);
    expect(res.status).toBe(200);
    expect(res.body.customers).toEqual([]);
  });

  it('uses the role in the database, not one claimed by the client', async () => {
    const { email } = await makeUser({ role: 'WORKER' });
    const s = await signIn(email);
    const res = await request(app)
      .get('/api/users/pending-customers')
      .set('Cookie', s.cookie)
      .set('X-Role', 'ADMIN');
    expect(res.status).toBe(403);
  });
});

describe('customer approval', () => {
  async function adminAndPending() {
    const admin = await makeUser({ role: 'ADMIN' });
    const customer = await makeUser({ role: 'CUSTOMER', status: 'PENDING' });
    return { session: await signIn(admin.email), customer, adminUser: admin.user };
  }

  it('lists pending customers', async () => {
    const { session, customer } = await adminAndPending();
    const res = await request(app).get('/api/users/pending-customers').set('Cookie', session.cookie);
    expect(res.body.customers.map((c: { id: number }) => c.id)).toEqual([customer.user.id]);
    expect(res.body.customers[0].passwordHash).toBeUndefined();
  });

  it('approves, after which the customer can sign in', async () => {
    const { session, customer } = await adminAndPending();
    const res = await request(app)
      .post(`/api/users/${customer.user.id}/approve`)
      .set('Cookie', session.cookie)
      .set('X-CSRF-Token', session.csrf);
    expect(res.status).toBe(204);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: customer.user.id } });
    expect(row.status).toBe('ACTIVE');
    expect(row.reviewedById).not.toBeNull();
    const signedIn = await request(app).post('/api/auth/login').send({ email: customer.email, password: PASSWORD });
    expect(signedIn.status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: 'CUSTOMER_APPROVED' } })).toBe(1);
  });

  it('rejects, after which the customer cannot sign in', async () => {
    const { session, customer } = await adminAndPending();
    const res = await request(app)
      .post(`/api/users/${customer.user.id}/reject`)
      .set('Cookie', session.cookie)
      .set('X-CSRF-Token', session.csrf)
      .send({ reason: 'Not a known buyer' });
    expect(res.status).toBe(204);
    const signedIn = await request(app).post('/api/auth/login').send({ email: customer.email, password: PASSWORD });
    expect(signedIn.status).toBe(403);
  });

  it('requires the CSRF token', async () => {
    const { session, customer } = await adminAndPending();
    const res = await request(app).post(`/api/users/${customer.user.id}/approve`).set('Cookie', session.cookie);
    expect(res.status).toBe(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: customer.user.id } })).status).toBe('PENDING');
  });

  it('cannot approve a non-pending user', async () => {
    const { session } = await adminAndPending();
    const worker = await makeUser({ role: 'WORKER' });
    const res = await request(app)
      .post(`/api/users/${worker.user.id}/approve`)
      .set('Cookie', session.cookie)
      .set('X-CSRF-Token', session.csrf);
    expect(res.status).toBe(404);
  });

  it('a manager cannot approve', async () => {
    const manager = await makeUser({ role: 'MANAGER' });
    const customer = await makeUser({ role: 'CUSTOMER', status: 'PENDING' });
    const s = await signIn(manager.email);
    const res = await request(app)
      .post(`/api/users/${customer.user.id}/approve`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf);
    expect(res.status).toBe(403);
  });
});

describe('password reset and session revocation', () => {
  it('admin reset revokes existing sessions, clears lockout and sets the new password', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const worker = await makeUser({ role: 'WORKER' });
    const adminSession = await signIn(admin.email);
    const workerSession = await signIn(worker.email);
    expect((await request(app).get('/api/auth/me').set('Cookie', workerSession.cookie)).status).toBe(200);

    await prisma.user.update({ where: { id: worker.user.id }, data: { failedLogins: 5, lockedUntil: new Date(Date.now() + 600_000) } });

    const res = await request(app)
      .post(`/api/users/${worker.user.id}/reset-password`)
      .set('Cookie', adminSession.cookie)
      .set('X-CSRF-Token', adminSession.csrf)
      .send({ newPassword: 'brand-new-pass-1' });
    expect(res.status).toBe(204);

    expect((await request(app).get('/api/auth/me').set('Cookie', workerSession.cookie)).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: worker.email, password: PASSWORD })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: worker.email, password: 'brand-new-pass-1' })).status).toBe(200);
  });

  it('rejects a weak new password', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const worker = await makeUser({ role: 'WORKER' });
    const s = await signIn(admin.email);
    const res = await request(app)
      .post(`/api/users/${worker.user.id}/reset-password`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ newPassword: 'short' });
    expect(res.status).toBe(400);
  });

  it('edits user fullName, phone, and role and writes an audit log entry', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const worker = await makeUser({ role: 'WORKER' });
    const s = await signIn(admin.email);

    const res = await request(app)
      .patch(`/api/users/${worker.user.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ fullName: 'Updated Worker Name', phone: '+254712345678', role: 'DISPATCHER' });
    expect(res.status).toBe(200);
    expect(res.body.user.fullName).toBe('Updated Worker Name');
    expect(res.body.user.phone).toBe('+254712345678');
    expect(res.body.user.role).toBe('DISPATCHER');

    const auditRow = await prisma.auditLog.findFirst({
      where: { entity: 'User', entityId: String(worker.user.id), action: 'USER_UPDATED' },
      orderBy: { id: 'desc' },
    });
    expect(auditRow?.detail).toContain('fullName');
    expect(auditRow?.detail).toContain('phone');
    expect(auditRow?.detail).toContain('role:WORKER->DISPATCHER');
  });

  it('unlocks a locked active user and writes an audit log entry', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const worker = await makeUser({ role: 'WORKER' });
    const s = await signIn(admin.email);

    await prisma.user.update({
      where: { id: worker.user.id },
      data: { failedLogins: 5, lockedUntil: new Date(Date.now() + 600_000) },
    });
    expect((await request(app).post('/api/auth/login').send({ email: worker.email, password: PASSWORD })).status).toBe(423);

    const res = await request(app)
      .patch(`/api/users/${worker.user.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ unlock: true });
    expect(res.status).toBe(200);
    expect(res.body.user.failedLogins).toBe(0);
    expect(res.body.user.lockedUntil).toBeNull();

    const auditRow = await prisma.auditLog.findFirst({
      where: { entity: 'User', entityId: String(worker.user.id), action: 'USER_UPDATED' },
      orderBy: { id: 'desc' },
    });
    expect(auditRow?.detail).toContain('unlocked');
    expect((await request(app).post('/api/auth/login').send({ email: worker.email, password: PASSWORD })).status).toBe(200);
  });
});
