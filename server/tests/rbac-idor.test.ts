import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, signIn, type Session } from './helpers';

/**
 * Runtime RBAC and IDOR regression tests (Security Audit Finding #10, Change 2).
 * Uses the verified isolated Neon PostgreSQL test branch via helpers.ts.
 *
 * Scoped cleanup only: tracks every fixture ID and unique email created in this run
 * and deletes only those records (plus indirect LoginAttempt/AuditLog/Notification rows
 * tied to them) in verified FK-safe order. Never calls resetDb() or truncates shared tables.
 */

function assertNoInternalLeak(body: unknown): void {
  const raw = JSON.stringify(body ?? {});
  expect(raw).not.toMatch(/stack|prisma|SELECT\s|INSERT\s|postgresql:\/\//i);
}

describe('Runtime RBAC & IDOR enforcement', () => {
  const runId = randomUUID();
  const createdUserIds: number[] = [];
  const createdEmails: string[] = [];
  const createdZoneIds: number[] = [];
  const createdOrderIds: number[] = [];
  const createdDeliveryIds: number[] = [];

  let adminSession: Session;
  let managerSession: Session;
  let workerSession: Session;
  let dispatcherSession: Session;
  let driverASession: Session;
  let driverBSession: Session;
  let customerASession: Session;
  let customerBSession: Session;

  let customerBOrderId: number;
  let driverBDeliveryId: number;

  let cleanupDone = false;

  async function cleanupFixtures(): Promise<void> {
    if (cleanupDone) return;

    await prisma.$transaction(async (tx) => {
      if (createdOrderIds.length > 0) {
        await tx.refund.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await tx.paymentTransaction.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await tx.orderStatusHistory.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await tx.orderItem.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await tx.stockReservation.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      }
      if (createdDeliveryIds.length > 0) {
        await tx.delivery.deleteMany({ where: { id: { in: createdDeliveryIds } } });
      }
      if (createdOrderIds.length > 0) {
        await tx.order.deleteMany({ where: { id: { in: createdOrderIds } } });
      }
      if (createdZoneIds.length > 0) {
        await tx.deliveryZone.deleteMany({ where: { id: { in: createdZoneIds } } });
      }
      if (createdUserIds.length > 0) {
        await tx.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
        await tx.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
      }
      if (createdUserIds.length > 0 || createdEmails.length > 0) {
        const loginFilters: Array<{ userId?: { in: number[] }; email?: { in: string[] } }> = [];
        if (createdUserIds.length > 0) loginFilters.push({ userId: { in: createdUserIds } });
        if (createdEmails.length > 0) loginFilters.push({ email: { in: createdEmails } });
        await tx.loginAttempt.deleteMany({ where: { OR: loginFilters } });
      }
      if (createdUserIds.length > 0) {
        // CartItem cascades from Cart (onDelete: Cascade in schema.prisma).
        await tx.cart.deleteMany({ where: { userId: { in: createdUserIds } } });
        await tx.user.deleteMany({ where: { id: { in: createdUserIds } } });
      }
    });

    cleanupDone = true;
  }

  async function settleAllOrThrow<const T extends readonly unknown[]>(
    promises: { [K in keyof T]: Promise<T[K]> },
  ): Promise<T> {
    const results = await Promise.allSettled(promises);
    const rejected = results.find(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );
    if (rejected) {
      throw rejected.reason;
    }
    return results.map((r) => (r as PromiseFulfilledResult<unknown>).value) as unknown as T;
  }

  async function createTrackedUser(
    role: 'ADMIN' | 'MANAGER' | 'WORKER' | 'DISPATCHER' | 'DRIVER' | 'CUSTOMER',
    label: string,
  ) {
    const email = `rbac-${label}-${runId}@example.com`;
    const created = await makeUser({ role, email });
    createdUserIds.push(created.user.id);
    createdEmails.push(created.email);
    return created;
  }

  beforeAll(async () => {
    try {
      const [admin, manager, worker, dispatcher, driverA, driverB, customerA, customerB] =
        await settleAllOrThrow([
          createTrackedUser('ADMIN', 'admin'),
          createTrackedUser('MANAGER', 'manager'),
          createTrackedUser('WORKER', 'worker'),
          createTrackedUser('DISPATCHER', 'dispatcher'),
          createTrackedUser('DRIVER', 'driver-a'),
          createTrackedUser('DRIVER', 'driver-b'),
          createTrackedUser('CUSTOMER', 'customer-a'),
          createTrackedUser('CUSTOMER', 'customer-b'),
        ]);

      [
        adminSession,
        managerSession,
        workerSession,
        dispatcherSession,
        driverASession,
        driverBSession,
        customerASession,
        customerBSession,
      ] = await settleAllOrThrow([
        signIn(admin.email),
        signIn(manager.email),
        signIn(worker.email),
        signIn(dispatcher.email),
        signIn(driverA.email),
        signIn(driverB.email),
        signIn(customerA.email),
        signIn(customerB.email),
      ]);

      const zone = await prisma.deliveryZone.create({
        data: {
          name: `RBAC Zone ${runId}`,
          deliveryMode: 'BODA',
          feeMinor: 20000,
          isActive: true,
        },
      });
      createdZoneIds.push(zone.id);

      const customerBOrder = await prisma.order.create({
        data: {
          orderNumber: `ORD-RBAC-${runId}-B`,
          customerId: customerB.user.id,
          status: 'PENDING_PAYMENT',
          paymentStatus: 'UNPAID',
          fulfilmentMethod: 'FARM_DELIVERY',
          paymentMethod: 'MPESA_MANUAL',
          subtotalMinor: 40000,
          deliveryFeeMinor: 20000,
          totalMinor: 60000,
          deliveryZoneId: zone.id,
          deliveryAddress: 'Customer B Gate',
          idempotencyKey: `rbac-order-b-${runId}`,
        },
      });
      createdOrderIds.push(customerBOrder.id);
      customerBOrderId = customerBOrder.id;

      const driverBOrder = await prisma.order.create({
        data: {
          orderNumber: `ORD-RBAC-${runId}-D`,
          customerId: customerA.user.id,
          status: 'DISPATCHED',
          paymentStatus: 'PAID',
          fulfilmentMethod: 'FARM_DELIVERY',
          paymentMethod: 'MPESA_MANUAL',
          subtotalMinor: 40000,
          deliveryFeeMinor: 20000,
          totalMinor: 60000,
          deliveryZoneId: zone.id,
          deliveryAddress: 'Driver B Route Stop',
          idempotencyKey: `rbac-order-d-${runId}`,
        },
      });
      createdOrderIds.push(driverBOrder.id);

      const delivery = await prisma.delivery.create({
        data: {
          orderId: driverBOrder.id,
          deliveryMode: 'BODA',
          status: 'ASSIGNED',
          driverId: driverB.user.id,
          assignedById: dispatcher.user.id,
          assignedAt: new Date(),
        },
      });
      createdDeliveryIds.push(delivery.id);
      driverBDeliveryId = delivery.id;
    } catch (err) {
      // Do not mask the original setup error if scoped cleanup also fails.
      try {
        await cleanupFixtures();
      } catch (cleanupErr) {
        console.error('RBAC/IDOR fixture cleanup failed after setup error:', cleanupErr);
      }
      throw err;
    }
  });

  afterAll(async () => {
    await cleanupFixtures();
  });

  it('returns 401 without internal details for unauthenticated requests across protected routers', async () => {
    const protectedEndpoints = [
      '/api/auth/me',
      '/api/notifications',
      '/api/users',
      '/api/audit-logs',
      '/api/dashboard/admin',
      '/api/houses',
      '/api/flocks',
      '/api/eggs/collections',
      '/api/feed/types',
      '/api/products',
      '/api/finance/entries',
      '/api/reports/overview',
      '/api/suppliers',
      '/api/orders',
      '/api/orders/mine',
      '/api/deliveries',
      '/api/driver/deliveries',
      '/api/cart',
    ];

    for (const path of protectedEndpoints) {
      const res = await request(app).get(path);
      expect(res.status, `expected 401 on GET ${path}`).toBe(401);
      assertNoInternalLeak(res.body);
    }
  });

  it('enforces 403 role boundaries and preserves 200 access for authorized roles', async () => {
    const forbiddenChecks: Array<{ label: string; session: Session; path: string }> = [
      // CUSTOMER
      { label: 'CUSTOMER -> houses', session: customerASession, path: '/api/houses' },
      { label: 'CUSTOMER -> finance', session: customerASession, path: '/api/finance/entries' },
      { label: 'CUSTOMER -> reports', session: customerASession, path: '/api/reports/overview' },
      { label: 'CUSTOMER -> suppliers', session: customerASession, path: '/api/suppliers' },
      { label: 'CUSTOMER -> internal orders', session: customerASession, path: '/api/orders' },
      { label: 'CUSTOMER -> deliveries', session: customerASession, path: '/api/deliveries' },
      { label: 'CUSTOMER -> users', session: customerASession, path: '/api/users' },
      { label: 'CUSTOMER -> audit-logs', session: customerASession, path: '/api/audit-logs' },
      { label: 'CUSTOMER -> admin dashboard', session: customerASession, path: '/api/dashboard/admin' },
      // WORKER
      { label: 'WORKER -> finance', session: workerSession, path: '/api/finance/entries' },
      { label: 'WORKER -> reports', session: workerSession, path: '/api/reports/overview' },
      { label: 'WORKER -> suppliers', session: workerSession, path: '/api/suppliers' },
      { label: 'WORKER -> orders', session: workerSession, path: '/api/orders' },
      { label: 'WORKER -> deliveries', session: workerSession, path: '/api/deliveries' },
      { label: 'WORKER -> users', session: workerSession, path: '/api/users' },
      { label: 'WORKER -> audit-logs', session: workerSession, path: '/api/audit-logs' },
      { label: 'WORKER -> admin dashboard', session: workerSession, path: '/api/dashboard/admin' },
      // DISPATCHER
      { label: 'DISPATCHER -> finance', session: dispatcherSession, path: '/api/finance/entries' },
      { label: 'DISPATCHER -> reports', session: dispatcherSession, path: '/api/reports/overview' },
      { label: 'DISPATCHER -> suppliers', session: dispatcherSession, path: '/api/suppliers' },
      { label: 'DISPATCHER -> users', session: dispatcherSession, path: '/api/users' },
      { label: 'DISPATCHER -> audit-logs', session: dispatcherSession, path: '/api/audit-logs' },
      { label: 'DISPATCHER -> admin dashboard', session: dispatcherSession, path: '/api/dashboard/admin' },
      // DRIVER
      { label: 'DRIVER -> internal orders', session: driverASession, path: '/api/orders' },
      { label: 'DRIVER -> deliveries', session: driverASession, path: '/api/deliveries' },
      { label: 'DRIVER -> finance', session: driverASession, path: '/api/finance/entries' },
      { label: 'DRIVER -> reports', session: driverASession, path: '/api/reports/overview' },
      { label: 'DRIVER -> suppliers', session: driverASession, path: '/api/suppliers' },
      { label: 'DRIVER -> users', session: driverASession, path: '/api/users' },
      { label: 'DRIVER -> audit-logs', session: driverASession, path: '/api/audit-logs' },
      { label: 'DRIVER -> admin dashboard', session: driverASession, path: '/api/dashboard/admin' },
      // MANAGER
      { label: 'MANAGER -> users', session: managerSession, path: '/api/users' },
      { label: 'MANAGER -> audit-logs', session: managerSession, path: '/api/audit-logs' },
      { label: 'MANAGER -> admin dashboard', session: managerSession, path: '/api/dashboard/admin' },
    ];

    for (const check of forbiddenChecks) {
      const res = await request(app).get(check.path).set('Cookie', check.session.cookie);
      expect(res.status, check.label).toBe(403);
      assertNoInternalLeak(res.body);
    }

    const allowedChecks: Array<{ label: string; session: Session; path: string }> = [
      { label: 'CUSTOMER -> own orders', session: customerASession, path: '/api/orders/mine' },
      { label: 'CUSTOMER -> cart', session: customerASession, path: '/api/cart' },
      { label: 'WORKER -> houses', session: workerSession, path: '/api/houses' },
      { label: 'DISPATCHER -> orders', session: dispatcherSession, path: '/api/orders' },
      { label: 'DISPATCHER -> deliveries', session: dispatcherSession, path: '/api/deliveries' },
      { label: 'DRIVER -> own deliveries', session: driverBSession, path: '/api/driver/deliveries' },
      { label: 'MANAGER -> finance', session: managerSession, path: '/api/finance/entries' },
      { label: 'MANAGER -> suppliers', session: managerSession, path: '/api/suppliers' },
      { label: 'ADMIN -> users', session: adminSession, path: '/api/users' },
      { label: 'ADMIN -> audit-logs', session: adminSession, path: '/api/audit-logs' },
      { label: 'ADMIN -> admin dashboard', session: adminSession, path: '/api/dashboard/admin' },
    ];

    for (const check of allowedChecks) {
      const res = await request(app).get(check.path).set('Cookie', check.session.cookie);
      expect(res.status, check.label).toBe(200);
    }
  });

  it('prevents Customer A from reading, cancelling, confirming, or paying Customer B order', async () => {
    const readRes = await request(app)
      .get(`/api/orders/mine/${customerBOrderId}`)
      .set('Cookie', customerASession.cookie);
    expect(readRes.status).toBe(404);
    assertNoInternalLeak(readRes.body);

    const cancelRes = await request(app)
      .post(`/api/orders/mine/${customerBOrderId}/cancel`)
      .set('Cookie', customerASession.cookie)
      .set('X-CSRF-Token', customerASession.csrf)
      .send({ reason: 'Unauthorized attempt' });
    expect(cancelRes.status).toBe(404);
    assertNoInternalLeak(cancelRes.body);

    const confirmRes = await request(app)
      .post(`/api/orders/mine/${customerBOrderId}/confirm-delivery`)
      .set('Cookie', customerASession.cookie)
      .set('X-CSRF-Token', customerASession.csrf)
      .send({});
    expect(confirmRes.status).toBe(404);
    assertNoInternalLeak(confirmRes.body);

    const payRes = await request(app)
      .post(`/api/orders/mine/${customerBOrderId}/report-payment`)
      .set('Cookie', customerASession.cookie)
      .set('X-CSRF-Token', customerASession.csrf)
      .send({
        transactionCode: 'QWE123RTY4',
        amountMinor: 60000,
        idempotencyKey: `rbac-pay-attempt-${runId}`,
      });
    expect(payRes.status).toBe(404);
    assertNoInternalLeak(payRes.body);

    const unchanged = await prisma.order.findUniqueOrThrow({ where: { id: customerBOrderId } });
    expect(unchanged.status).toBe('PENDING_PAYMENT');
    expect(unchanged.paymentStatus).toBe('UNPAID');
    const payments = await prisma.paymentTransaction.count({ where: { orderId: customerBOrderId } });
    expect(payments).toBe(0);

    // Owner can still read their own order
    const ownerRes = await request(app)
      .get(`/api/orders/mine/${customerBOrderId}`)
      .set('Cookie', customerBSession.cookie);
    expect(ownerRes.status).toBe(200);
  });

  it('prevents Driver A from reading, starting, delivering, or failing Driver B delivery', async () => {
    const readRes = await request(app)
      .get(`/api/driver/deliveries/${driverBDeliveryId}`)
      .set('Cookie', driverASession.cookie);
    expect(readRes.status).toBe(404);
    assertNoInternalLeak(readRes.body);

    const startRes = await request(app)
      .post(`/api/deliveries/${driverBDeliveryId}/start`)
      .set('Cookie', driverASession.cookie)
      .set('X-CSRF-Token', driverASession.csrf)
      .send({});
    expect(startRes.status).toBe(404);
    assertNoInternalLeak(startRes.body);

    const deliverRes = await request(app)
      .post(`/api/deliveries/${driverBDeliveryId}/deliver`)
      .set('Cookie', driverASession.cookie)
      .set('X-CSRF-Token', driverASession.csrf)
      .send({});
    expect(deliverRes.status).toBe(404);
    assertNoInternalLeak(deliverRes.body);

    const failRes = await request(app)
      .post(`/api/deliveries/${driverBDeliveryId}/fail`)
      .set('Cookie', driverASession.cookie)
      .set('X-CSRF-Token', driverASession.csrf)
      .send({ reason: 'CUSTOMER_UNREACHABLE', note: 'Unauthorized failure attempt' });
    expect(failRes.status).toBe(404);
    assertNoInternalLeak(failRes.body);

    const unchanged = await prisma.delivery.findUniqueOrThrow({ where: { id: driverBDeliveryId } });
    expect(unchanged.status).toBe('ASSIGNED');
    expect(unchanged.attemptCount).toBe(0);

    // Assigned driver can still read their own delivery
    const ownerRes = await request(app)
      .get(`/api/driver/deliveries/${driverBDeliveryId}`)
      .set('Cookie', driverBSession.cookie);
    expect(ownerRes.status).toBe(200);
  });
});
