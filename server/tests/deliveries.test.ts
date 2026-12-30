import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, resetDb, signIn } from './helpers';

async function signInAgent(email: string) {
  const { cookie, csrf } = await signIn(email);
  return {
    get: (url: string) => request(app).get(url).set('Cookie', cookie),
    post: (url: string) => request(app).post(url).set('Cookie', cookie).set('X-CSRF-Token', csrf),
    put: (url: string) => request(app).put(url).set('Cookie', cookie).set('X-CSRF-Token', csrf),
    patch: (url: string) => request(app).patch(url).set('Cookie', cookie).set('X-CSRF-Token', csrf),
  };
}

async function setupDeliveryFixture() {
  const admin = await makeUser({ role: 'ADMIN' });
  const manager = await makeUser({ role: 'MANAGER' });
  const dispatcher = await makeUser({ role: 'DISPATCHER' });
  const worker = await makeUser({ role: 'WORKER' });
  const driver1 = await makeUser({ role: 'DRIVER' });
  await prisma.user.update({ where: { id: driver1.user.id }, data: { fullName: 'Peter Kamau', phone: '+254711222333' } });
  const driver2 = await makeUser({ role: 'DRIVER' });
  await prisma.user.update({ where: { id: driver2.user.id }, data: { fullName: 'John Mwenda', phone: '+254722333444' } });
  const cust = await makeUser({ role: 'CUSTOMER' });
  await prisma.user.update({ where: { id: cust.user.id }, data: { fullName: 'Grace Wanjiku', phone: '+254733444555' } });
  const otherCust = await makeUser({ role: 'CUSTOMER' });

  const a = await signInAgent(admin.email);
  const m = await signInAgent(manager.email);
  const d = await signInAgent(dispatcher.email);
  const w = await signInAgent(worker.email);
  const dr1 = await signInAgent(driver1.email);
  const dr2 = await signInAgent(driver2.email);
  const c = await signInAgent(cust.email);
  const oc = await signInAgent(otherCust.email);

  const bodaZone = (
    await a.post('/api/delivery-zones').send({
      name: 'Meru Town',
      deliveryMode: 'BODA',
      description: 'Boda delivery to your door. Pay rider KSh 150.',
      feeMinor: 15000,
      isActive: true,
    })
  ).body.zone;

  const parcelZone = (
    await a.post('/api/delivery-zones').send({
      name: 'Chuka',
      deliveryMode: 'PARCEL',
      description: 'Meru to Chuka parcel. Collect at stage.',
      feeMinor: 15000,
      isActive: true,
    })
  ).body.zone;

  const prod = (
    await a.post('/api/products').send({
      sku: 'DELIV-P1',
      name: 'Layer Tray',
      category: 'MANURE',
      saleUnitLabel: 'Bag',
      baseUnitType: 'UNITS',
      unitPriceMinor: 50000,
      isActive: true,
      isCustomerVisible: true,
    })
  ).body.product;

  await a.post(`/api/products/${prod.id}/allocations`).send({
    movementType: 'ALLOCATE_IN',
    quantityUnits: 20,
    movementDate: '2026-12-17',
    idempotencyKey: 'deliv-fixture-alloc',
    reason: 'Initial test stock',
  });

  async function createPaidDeliveryOrder(
    zoneId: number,
    keySuffix: string,
    paid = true,
  ): Promise<{ orderId: number; deliveryId: number }> {
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'MPESA_MANUAL',
        deliveryZoneId: zoneId,
        deliveryAddress: 'Makutano Junction',
        deliveryPhone: '+254733444555',
        idempotencyKey: `ord-${keySuffix}`,
      })
    ).body.order;

    if (paid) {
      await a.post(`/api/orders/${ord.id}/payments`).send({
        method: 'CASH',
        amountMinor: ord.totalMinor,
        idempotencyKey: `pay-${keySuffix}`,
      });
    }

    await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' });
    const deliv = await prisma.delivery.findUniqueOrThrow({ where: { orderId: ord.id } });
    return { orderId: ord.id, deliveryId: deliv.id };
  }

  return {
    admin,
    manager,
    dispatcher,
    worker,
    driver1,
    driver2,
    cust,
    otherCust,
    a,
    m,
    d,
    w,
    dr1,
    dr2,
    c,
    oc,
    bodaZone,
    parcelZone,
    prod,
    createPaidDeliveryOrder,
  };
}

describe('Phase 6A Step 2 — Dispatch, Drivers & Parcel Confirmation', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('creates Delivery once on CONFIRMED for FARM_DELIVERY copying zone deliveryMode', async () => {
    const { a, c, bodaZone, parcelZone, prod } = await setupDeliveryFixture();

    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord1 = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'MPESA_MANUAL',
        deliveryZoneId: bodaZone.id,
        deliveryAddress: 'CBD',
        deliveryPhone: '+254733444555',
        idempotencyKey: 'create-boda-1',
      })
    ).body.order;
    expect(await prisma.delivery.findUnique({ where: { orderId: ord1.id } })).toBeNull();

    await a.patch(`/api/orders/${ord1.id}/status`).send({ toStatus: 'CONFIRMED' });
    const deliv1 = await prisma.delivery.findUnique({ where: { orderId: ord1.id } });
    expect(deliv1).toMatchObject({ deliveryMode: 'BODA', status: 'PENDING' });

    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord2 = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'MPESA_MANUAL',
        deliveryZoneId: parcelZone.id,
        deliveryAddress: 'Chuka',
        deliveryPhone: '+254733444555',
        idempotencyKey: 'create-parcel-1',
      })
    ).body.order;
    await a.patch(`/api/orders/${ord2.id}/status`).send({ toStatus: 'CONFIRMED' });
    const deliv2 = await prisma.delivery.findUnique({ where: { orderId: ord2.id } });
    expect(deliv2).toMatchObject({ deliveryMode: 'PARCEL', status: 'PENDING' });
  });

  it('never creates Delivery record for FARM_COLLECTION orders', async () => {
    const { a, c, prod } = await setupDeliveryFixture();

    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const pickup = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'pickup-no-deliv',
      })
    ).body.order;
    await a.post(`/api/orders/${pickup.id}/payments`).send({
      method: 'CASH',
      amountMinor: pickup.totalMinor,
      idempotencyKey: 'pickup-pay',
    });
    await a.patch(`/api/orders/${pickup.id}/status`).send({ toStatus: 'CONFIRMED' });
    await a.patch(`/api/orders/${pickup.id}/status`).send({ toStatus: 'DISPATCHED' });
    await a.patch(`/api/orders/${pickup.id}/status`).send({ toStatus: 'DELIVERED' });

    expect(await prisma.delivery.findUnique({ where: { orderId: pickup.id } })).toBeNull();
  });

  it('rejects outside riders on PARCEL deliveries and requires active DRIVER or valid outside rider', async () => {
    const { d, driver1, worker, parcelZone, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const parcel = await createPaidDeliveryOrder(parcelZone.id, 'assign-parcel');
    const boda = await createPaidDeliveryOrder(bodaZone.id, 'assign-boda');

    expect(
      (
        await d
          .post(`/api/deliveries/${parcel.deliveryId}/assign`)
          .send({ riderName: 'External Rider', riderPhone: '0712345678' })
      ).status,
    ).toBe(400);
    expect((await d.post(`/api/deliveries/${boda.deliveryId}/assign`).send({ driverId: worker.user.id })).status).toBe(400);
    expect(
      (
        await d
          .post(`/api/deliveries/${boda.deliveryId}/assign`)
          .send({ driverId: driver1.user.id, riderName: 'Both', riderPhone: '0712345678' })
      ).status,
    ).toBe(400);
  });

  it('allows reassigning BODA delivery until ON_ROUTE and blocks reassign once ON_ROUTE', async () => {
    const { d, driver1, driver2, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(bodaZone.id, 'reassign');

    expect((await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id })).status).toBe(200);
    const reassigned = await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver2.user.id });
    expect(reassigned.status).toBe(200);
    expect(reassigned.body.delivery.driverId).toBe(driver2.user.id);

    expect((await d.post(`/api/deliveries/${deliveryId}/start`).send({})).status).toBe(200);
    const blocked = await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });
    expect(blocked.status).toBe(409);
  });

  it('blocks disabling or changing role of a driver with ASSIGNED or ON_ROUTE deliveries and reports count', async () => {
    const { a, d, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(bodaZone.id, 'driver-lock');
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });

    const disableRes = await a.patch(`/api/users/${driver1.user.id}`).send({ status: 'DISABLED' });
    expect(disableRes.status).toBe(409);
    expect(disableRes.body.error).toMatch(/1 active delivery/i);

    const roleRes = await a.patch(`/api/users/${driver1.user.id}`).send({ role: 'WORKER' });
    expect(roleRes.status).toBe(409);
    expect(roleRes.body.error).toMatch(/1 active delivery/i);
  });

  it('blocks start delivery on unpaid order and allows ADMIN/MANAGER paymentOverride with audit', async () => {
    const { a, d, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(bodaZone.id, 'unpaid-gate', false);
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });

    const unpaidStart = await d.post(`/api/deliveries/${deliveryId}/start`).send({});
    expect(unpaidStart.status).toBe(409);

    const overrideStart = await a.post(`/api/deliveries/${deliveryId}/start`).send({
      paymentOverride: true,
      paymentOverrideReason: 'Approved credit customer',
    });
    expect(overrideStart.status).toBe(200);
    expect(overrideStart.body.delivery.orderStatus).toBe('DISPATCHED');

    const audits = await prisma.auditLog.findMany({
      where: { entity: 'Order', entityId: String(orderId), action: 'ORDER_PAYMENT_OVERRIDE_DISPATCH' },
    });
    expect(audits).toHaveLength(1);
  });

  it('blocks DISPATCHER and DRIVER from using paymentOverride (403)', async () => {
    const { d, dr1, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(bodaZone.id, 'no-override', false);
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });

    expect(
      (
        await d
          .post(`/api/deliveries/${deliveryId}/start`)
          .send({ paymentOverride: true, paymentOverrideReason: 'Try override' })
      ).status,
    ).toBe(403);
    expect(
      (
        await dr1
          .post(`/api/deliveries/${deliveryId}/start`)
          .send({ paymentOverride: true, paymentOverrideReason: 'Try override' })
      ).status,
    ).toBe(403);
  });

  it('handles parallel start delivery calls atomically with one effect', async () => {
    const { d, dr1, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(bodaZone.id, 'parallel-start');
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });

    const [r1, r2] = await Promise.all([
      dr1.post(`/api/deliveries/${deliveryId}/start`).send({}),
      d.post(`/api/deliveries/${deliveryId}/start`).send({}),
    ]);
    const statuses = [r1.status, r2.status].sort((x, y) => x - y);
    expect(statuses).toEqual([200, 409]);
  });

  it('handles parallel mark delivered calls atomically and consumes stock exactly once', async () => {
    const { d, dr1, driver1, prod, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(bodaZone.id, 'parallel-deliver');
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });
    await dr1.post(`/api/deliveries/${deliveryId}/start`).send({});

    const [r1, r2] = await Promise.all([
      dr1.post(`/api/deliveries/${deliveryId}/deliver`).send({}),
      d.post(`/api/deliveries/${deliveryId}/deliver`).send({}),
    ]);
    const statuses = [r1.status, r2.status].sort((x, y) => x - y);
    expect(statuses).toEqual([200, 409]);

    const afterProd = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(afterProd.availableUnits).toBe(18);
    expect(afterProd.reservedUnits).toBe(0);
    const movs = await prisma.productAllocationMovement.findMany({ where: { orderId } });
    expect(movs).toHaveLength(1);
  });

  it('driver sees only their own deliveries, gets 404 for others, and excludes prices, payments, and codes', async () => {
    const { d, dr1, dr2, driver1, driver2, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const d1 = await createPaidDeliveryOrder(bodaZone.id, 'drv-own');
    const d2 = await createPaidDeliveryOrder(bodaZone.id, 'drv-other');
    await d.post(`/api/deliveries/${d1.deliveryId}/assign`).send({ driverId: driver1.user.id });
    await d.post(`/api/deliveries/${d2.deliveryId}/assign`).send({ driverId: driver2.user.id });

    const listRes = await dr1.get('/api/driver/deliveries');
    expect(listRes.status).toBe(200);
    expect(listRes.body.deliveries).toHaveLength(1);

    const row = listRes.body.deliveries[0];
    expect(row).toMatchObject({
      id: d1.deliveryId,
      customerName: 'Grace Wanjiku',
      zoneName: 'Meru Town',
      deliveryAddress: 'Makutano Junction',
    });
    expect(row.items[0]).toEqual({ name: 'Layer Tray', saleUnitLabel: 'Bag', quantityUnits: 2 });
    expect(row).not.toHaveProperty('totalMinor');
    expect(row).not.toHaveProperty('subtotalMinor');
    expect(row).toHaveProperty('deliveryFeeMinor');
    expect(row).not.toHaveProperty('payments');
    expect(row).not.toHaveProperty('paymentStatus');
    expect(row.items[0]).not.toHaveProperty('unitPriceMinorSnapshot');

    expect((await dr1.get(`/api/driver/deliveries/${d2.deliveryId}`)).status).toBe(404);
    expect((await dr2.post(`/api/deliveries/${d1.deliveryId}/start`).send({})).status).toBe(404);
  });

  it('supports outside rider assignment, start, and deliver by dispatcher', async () => {
    const { d, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(bodaZone.id, 'outside-rider');

    const assign = await d.post(`/api/deliveries/${deliveryId}/assign`).send({
      riderName: 'Joseph Mutua',
      riderPhone: '0712 999 888',
    });
    expect(assign.status).toBe(200);
    expect(assign.body.delivery.riderName).toBe('Joseph Mutua');
    expect(assign.body.delivery.riderPhone).toBe('254712999888');

    expect((await d.post(`/api/deliveries/${deliveryId}/start`).send({})).status).toBe(200);
    const delivered = await d.post(`/api/deliveries/${deliveryId}/deliver`).send({ recipientName: 'Grace' });
    expect(delivered.status).toBe(200);
    expect(delivered.body.delivery.status).toBe('DELIVERED');
    expect(delivered.body.delivery.orderStatus).toBe('DELIVERED');
  });

  it('handles 1st failed attempt back to ASSIGNED and 2nd failed attempt to PROBLEM without cancelling order or releasing stock', async () => {
    const { d, dr1, driver1, prod, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(bodaZone.id, 'fail-twice');
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });
    await dr1.post(`/api/deliveries/${deliveryId}/start`).send({});

    const fail1 = await dr1.post(`/api/deliveries/${deliveryId}/fail`).send({ reason: 'CUSTOMER_UNREACHABLE' });
    expect(fail1.status).toBe(200);
    expect(fail1.body.delivery.attemptCount).toBe(1);
    expect(fail1.body.delivery.status).toBe('ASSIGNED');

    // Start again and fail a 2nd time -> PROBLEM
    await dr1.post(`/api/deliveries/${deliveryId}/start`).send({});
    const fail2 = await dr1.post(`/api/deliveries/${deliveryId}/fail`).send({
      reason: 'WRONG_ADDRESS',
      note: 'Gate locked',
    });
    expect(fail2.status).toBe(200);
    expect(fail2.body.delivery.attemptCount).toBe(2);
    expect(fail2.body.delivery.status).toBe('PROBLEM');

    const orderAfter = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(orderAfter.status).toBe('DISPATCHED');
    const prodAfter = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(prodAfter.reservedUnits).toBe(2);
  });

  it('after a first failed attempt returns the delivery to ASSIGNED, start delivery works again with no invalid order transition and the order stays DISPATCHED', async () => {
    const { d, dr1, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(bodaZone.id, 'retry-start');
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });
    expect((await dr1.post(`/api/deliveries/${deliveryId}/start`).send({})).status).toBe(200);

    const failRes = await dr1.post(`/api/deliveries/${deliveryId}/fail`).send({ reason: 'CUSTOMER_UNREACHABLE' });
    expect(failRes.status).toBe(200);
    expect(failRes.body.delivery.status).toBe('ASSIGNED');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe('DISPATCHED');

    const restartRes = await dr1.post(`/api/deliveries/${deliveryId}/start`).send({});
    expect(restartRes.status).toBe(200);
    expect(restartRes.body.delivery.status).toBe('ON_ROUTE');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe('DISPATCHED');
  });

  it('notifies customer without full phone numbers or M-Pesa codes', async () => {
    const { d, dr1, driver1, cust, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(bodaZone.id, 'notify-safe');
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });
    await dr1.post(`/api/deliveries/${deliveryId}/start`).send({});
    await dr1.post(`/api/deliveries/${deliveryId}/fail`).send({ reason: 'CUSTOMER_UNREACHABLE' });

    const notifications = await prisma.notification.findMany({ where: { userId: cust.user.id } });
    expect(notifications.length).toBeGreaterThanOrEqual(2);
    for (const n of notifications) {
      expect(n.body).not.toContain('254711222333');
      expect(n.body).not.toContain('254733444555');
    }
  });

  it('shows rider first name and phone to customer only while ON_ROUTE and hides dispatcherNote from customer', async () => {
    const { d, dr1, c, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(bodaZone.id, 'cust-visibility');
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({
      driverId: driver1.user.id,
      dispatcherNote: 'Internal dispatch note',
    });

    const beforeStart = (await c.get(`/api/orders/mine/${orderId}`)).body.order;
    expect(beforeStart.delivery.riderFirstName).toBeNull();
    expect(beforeStart.delivery.riderPhone).toBeNull();
    expect(beforeStart.delivery.dispatcherNote).toBeNull();
    expect(beforeStart.deliveryZoneDescription).toBe('Boda delivery to your door. Pay rider KSh 150.');

    await dr1.post(`/api/deliveries/${deliveryId}/start`).send({});
    const whileOnRoute = (await c.get(`/api/orders/mine/${orderId}`)).body.order;
    expect(whileOnRoute.delivery.riderFirstName).toBe('Peter');
    expect(whileOnRoute.delivery.riderPhone).toBe('+254711222333');
    expect(whileOnRoute.delivery.dispatcherNote).toBeNull();

    const farmDetail = (await d.get(`/api/orders/${orderId}`)).body.order;
    expect(farmDetail.delivery.dispatcherNote).toBe('Internal dispatch note');

    await dr1.post(`/api/deliveries/${deliveryId}/deliver`).send({});
    const afterDeliver = (await c.get(`/api/orders/mine/${orderId}`)).body.order;
    expect(afterDeliver.delivery.riderFirstName).toBeNull();
    expect(afterDeliver.delivery.riderPhone).toBeNull();
  });

  it('executes PARCEL hand-to-carrier and dispatcher mark-collected consuming stock once', async () => {
    const { d, prod, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(parcelZone.id, 'parcel-collect');

    const handed = await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({
      carrierName: 'Meru Shuttle',
      parcelReference: 'MS-441',
      stageName: 'Chuka CBD',
    });
    expect(handed.status).toBe(200);
    expect(handed.body.delivery).toMatchObject({
      status: 'HANDED_TO_CARRIER',
      orderStatus: 'DISPATCHED',
      carrierName: 'Meru Shuttle',
      parcelReference: 'MS-441',
      stageName: 'Chuka CBD',
    });

    const collected = await d.post(`/api/deliveries/${deliveryId}/collect`).send({});
    expect(collected.status).toBe(200);
    expect(collected.body.delivery.status).toBe('COLLECTED');
    expect(collected.body.delivery.orderStatus).toBe('DELIVERED');

    const afterProd = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(afterProd.availableUnits).toBe(18);
    expect(afterProd.reservedUnits).toBe(0);
    expect(await prisma.productAllocationMovement.count({ where: { orderId } })).toBe(1);
  });

  it('allows parcel owner to confirm receipt once after HANDED_TO_CARRIER and prevents later mark-collected from changing stock twice', async () => {
    const { d, c, oc, prod, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(parcelZone.id, 'parcel-cust-confirm');

    // Cannot confirm before HANDED_TO_CARRIER
    expect((await c.post(`/api/orders/mine/${orderId}/confirm-delivery`).send({})).status).toBe(409);

    await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({
      carrierName: 'Kukena',
      parcelReference: 'KK-88',
      stageName: 'Chuka',
    });

    // Other customer gets 404
    expect((await oc.post(`/api/orders/mine/${orderId}/confirm-delivery`).send({})).status).toBe(404);

    // Owner confirms
    const confirmed = await c.post(`/api/orders/mine/${orderId}/confirm-delivery`).send({});
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.order.status).toBe('DELIVERED');
    expect(confirmed.body.order.delivery.status).toBe('COLLECTED');
    expect(confirmed.body.order.delivery.customerConfirmedAt).toBeTruthy();

    // Duplicate customer confirmation blocked
    expect((await c.post(`/api/orders/mine/${orderId}/confirm-delivery`).send({})).status).toBe(409);

    // Later dispatcher mark-collected does not consume stock twice
    const lateCollect = await d.post(`/api/deliveries/${deliveryId}/collect`).send({});
    expect(lateCollect.status).toBe(200);
    expect(await prisma.productAllocationMovement.count({ where: { orderId } })).toBe(1);
    const afterProd = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(afterProd.availableUnits).toBe(18);
  });

  it('enforces RBAC: WORKER 403, CUSTOMER blocked from farm endpoints, DRIVER blocked from dispatcher endpoints', async () => {
    const { w, c, dr1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(bodaZone.id, 'rbac-check');

    expect((await w.get('/api/deliveries')).status).toBe(403);
    expect((await w.get('/api/driver/deliveries')).status).toBe(403);
    expect((await c.get('/api/deliveries')).status).toBe(403);
    expect((await c.post(`/api/deliveries/${deliveryId}/assign`).send({ riderName: 'X', riderPhone: '0712345678' })).status).toBe(403);
    expect((await dr1.get('/api/deliveries')).status).toBe(403);
    expect((await dr1.post(`/api/deliveries/${deliveryId}/assign`).send({ riderName: 'X', riderPhone: '0712345678' })).status).toBe(403);
  });

  it('blocks unpaid order from reaching DELIVERED via assign, start, and deliver', async () => {
    const { d, dr1, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(bodaZone.id, 'unpaid-boda-flow', false);
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });

    expect((await dr1.post(`/api/deliveries/${deliveryId}/start`).send({})).status).toBe(409);
    expect((await dr1.post(`/api/deliveries/${deliveryId}/deliver`).send({})).status).toBe(409);
    const ord = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(ord.status).toBe('CONFIRMED');
  });

  it('blocks unpaid order from reaching DELIVERED via hand-to-carrier and collect', async () => {
    const { d, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(parcelZone.id, 'unpaid-parcel-collect', false);

    const handRes = await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({
      carrierName: 'Meru Shuttle',
      parcelReference: 'MS-1',
      stageName: 'Chuka',
    });
    expect(handRes.status).toBe(409);
    expect((await d.post(`/api/deliveries/${deliveryId}/collect`).send({})).status).toBe(409);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe('CONFIRMED');
  });

  it('blocks unpaid order from reaching DELIVERED via hand-to-carrier and customer confirm-delivery', async () => {
    const { d, c, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(parcelZone.id, 'unpaid-parcel-confirm', false);

    expect(
      (
        await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({
          carrierName: 'Kukena',
          parcelReference: 'KK-1',
          stageName: 'Chuka',
        })
      ).status,
    ).toBe(409);
    expect((await c.post(`/api/orders/mine/${orderId}/confirm-delivery`).send({})).status).toBe(409);
  });

  it('blocks partly paid order from starting delivery or handing to carrier unless ADMIN overrides with audit', async () => {
    const { a, d, dr1, driver1, bodaZone, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const boda = await createPaidDeliveryOrder(bodaZone.id, 'part-paid-boda', false);
    const parcel = await createPaidDeliveryOrder(parcelZone.id, 'part-paid-parcel', false);

    // Record partial payment (10000 out of 100000)
    await a.post(`/api/orders/${boda.orderId}/payments`).send({
      method: 'CASH',
      amountMinor: 10000,
      idempotencyKey: 'part-pay-1',
    });
    await a.post(`/api/orders/${parcel.orderId}/payments`).send({
      method: 'CASH',
      amountMinor: 10000,
      idempotencyKey: 'part-pay-2',
    });

    await d.post(`/api/deliveries/${boda.deliveryId}/assign`).send({ driverId: driver1.user.id });
    expect((await dr1.post(`/api/deliveries/${boda.deliveryId}/start`).send({})).status).toBe(409);
    expect(
      (
        await d.post(`/api/deliveries/${parcel.deliveryId}/hand-to-carrier`).send({
          carrierName: 'Shuttle',
          parcelReference: 'SH-1',
          stageName: 'Chuka',
        })
      ).status,
    ).toBe(409);

    const overrideRes = await a.post(`/api/deliveries/${boda.deliveryId}/start`).send({
      paymentOverride: true,
      paymentOverrideReason: 'Part paid with balance on delivery',
    });
    expect(overrideRes.status).toBe(200);
    const audits = await prisma.auditLog.findMany({
      where: { entity: 'Order', entityId: String(boda.orderId), action: 'ORDER_PAYMENT_OVERRIDE_DISPATCH' },
    });
    expect(audits).toHaveLength(1);
  });

  it('cancelling an order sets Delivery to CANCELLED, removes it from driver list, releases stock, and returns 409 on delivery transitions', async () => {
    const { a, d, dr1, driver1, prod, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(bodaZone.id, 'cancel-deliv');
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });

    expect((await dr1.get('/api/driver/deliveries')).body.deliveries).toHaveLength(1);

    const cancelRes = await a.patch(`/api/orders/${orderId}/status`).send({
      toStatus: 'CANCELLED',
      reason: 'Customer cancelled',
      refundArranged: true,
    });
    expect(cancelRes.status).toBe(200);

    const deliv = await prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } });
    expect(deliv.status).toBe('CANCELLED');
    expect((await dr1.get('/api/driver/deliveries')).body.deliveries).toHaveLength(0);
    expect((await dr1.get(`/api/driver/deliveries/${deliveryId}`)).status).toBe(404);
    expect((await d.post(`/api/deliveries/${deliveryId}/start`).send({})).status).toBe(409);
    expect((await d.post(`/api/deliveries/${deliveryId}/deliver`).send({})).status).toBe(409);
    expect((await d.post(`/api/deliveries/${deliveryId}/collect`).send({})).status).toBe(409);

    const prodAfter = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(prodAfter.reservedUnits).toBe(0);
  });

  it('blocks cancelling an order while its Delivery is ON_ROUTE with a recall-rider message', async () => {
    const { a, d, dr1, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId, orderId } = await createPaidDeliveryOrder(bodaZone.id, 'cancel-on-route');
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });
    await dr1.post(`/api/deliveries/${deliveryId}/start`).send({});

    const cancelRes = await a.patch(`/api/orders/${orderId}/status`).send({
      toStatus: 'CANCELLED',
      reason: 'Customer requested cancel',
      refundArranged: true,
    });
    expect(cancelRes.status).toBe(409);
    expect(cancelRes.body.error).toMatch(/recall the rider first/i);
  });

  it('returns 400 when hand-to-carrier is missing carrierName, parcelReference, or stageName', async () => {
    const { d, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(parcelZone.id, 'parcel-missing-fields');

    expect(
      (await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({ parcelReference: 'R1', stageName: 'S1' }))
        .status,
    ).toBe(400);
    expect(
      (await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({ carrierName: 'C1', stageName: 'S1' }))
        .status,
    ).toBe(400);
    expect(
      (await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({ carrierName: 'C1', parcelReference: 'R1' }))
        .status,
    ).toBe(400);
  });

  it('writes audit entries for assign, reassign, start, deliver, fail, hand-over, collect, and customer confirm', async () => {
    const { d, dr1, c, driver1, driver2, bodaZone, parcelZone, createPaidDeliveryOrder } =
      await setupDeliveryFixture();

    const boda = await createPaidDeliveryOrder(bodaZone.id, 'audit-boda');
    await d.post(`/api/deliveries/${boda.deliveryId}/assign`).send({ driverId: driver1.user.id });
    await d.post(`/api/deliveries/${boda.deliveryId}/assign`).send({ driverId: driver2.user.id });
    await dr1.post(`/api/deliveries/${boda.deliveryId}/start`).send({}); // 404 (not driver2)
    const dr2 = await signInAgent(driver2.email);
    await dr2.post(`/api/deliveries/${boda.deliveryId}/start`).send({});
    await dr2.post(`/api/deliveries/${boda.deliveryId}/fail`).send({ reason: 'CUSTOMER_UNREACHABLE' });
    await dr2.post(`/api/deliveries/${boda.deliveryId}/start`).send({});
    await dr2.post(`/api/deliveries/${boda.deliveryId}/deliver`).send({});

    const parcel1 = await createPaidDeliveryOrder(parcelZone.id, 'audit-parcel-1');
    await d.post(`/api/deliveries/${parcel1.deliveryId}/hand-to-carrier`).send({
      carrierName: 'Shuttle',
      parcelReference: 'A1',
      stageName: 'Chuka',
    });
    await d.post(`/api/deliveries/${parcel1.deliveryId}/collect`).send({});

    const parcel2 = await createPaidDeliveryOrder(parcelZone.id, 'audit-parcel-2');
    await d.post(`/api/deliveries/${parcel2.deliveryId}/hand-to-carrier`).send({
      carrierName: 'Shuttle',
      parcelReference: 'A2',
      stageName: 'Chuka',
    });
    await c.post(`/api/orders/mine/${parcel2.orderId}/confirm-delivery`).send({});

    const actions = (
      await prisma.auditLog.findMany({
        where: { entity: 'Delivery' },
        select: { action: true },
      })
    ).map((x) => x.action);

    expect(actions.filter((x) => x === 'DELIVERY_ASSIGNED')).toHaveLength(2);
    expect(actions).toContain('DELIVERY_STARTED');
    expect(actions).toContain('DELIVERY_FAILED_ATTEMPT');
    expect(actions).toContain('DELIVERY_MARKED_DELIVERED');
    expect(actions).toContain('DELIVERY_HANDED_TO_CARRIER');
    expect(actions).toContain('DELIVERY_COLLECTED');
    expect(actions).toContain('DELIVERY_CUSTOMER_CONFIRMED');
  });

  it('GET /api/deliveries/drivers returns only id, fullName, and phone for active drivers', async () => {
    const { d, driver1 } = await setupDeliveryFixture();
    const res = await d.get('/api/deliveries/drivers');
    expect(res.status).toBe(200);
    expect(res.body.drivers.length).toBeGreaterThanOrEqual(2);
    const found = res.body.drivers.find((x: { id: number }) => x.id === driver1.user.id);
    expect(Object.keys(found).sort()).toEqual(['fullName', 'id', 'phone']);
    expect(found).toEqual({ id: driver1.user.id, fullName: 'Peter Kamau', phone: '+254711222333' });
  });

  it('stale=true and tab=PROBLEMS return PARCEL deliveries in HANDED_TO_CARRIER for more than 3 days', async () => {
    const { d, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(parcelZone.id, 'stale-parcel');
    await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({
      carrierName: 'Shuttle',
      parcelReference: 'ST-1',
      stageName: 'Chuka',
    });

    // Fresh parcel is NOT stale
    expect((await d.get('/api/deliveries?stale=true')).body.items).toHaveLength(0);

    // Backdate dispatchedAt to 4 days ago
    const fourDaysAgo = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);
    await prisma.delivery.update({ where: { id: deliveryId }, data: { dispatchedAt: fourDaysAgo } });

    const staleRes = await d.get('/api/deliveries?stale=true');
    expect(staleRes.status).toBe(200);
    expect(staleRes.body.items).toHaveLength(1);
    expect(staleRes.body.items[0].id).toBe(deliveryId);

    const problemsRes = await d.get('/api/deliveries?tab=PROBLEMS');
    expect(problemsRes.status).toBe(200);
    expect(problemsRes.body.items.some((x: { id: number }) => x.id === deliveryId)).toBe(true);
  });

  it('payment rejected after DISPATCHED flags audit entry, warns dispatcher, and allows delivery to complete', async () => {
    const { a, d, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { orderId, deliveryId } = await createPaidDeliveryOrder(bodaZone.id, 'rev-after-dispatch');

    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });
    const startRes = await d.post(`/api/deliveries/${deliveryId}/start`).send({});
    expect(startRes.status).toBe(200);

    const verifiedPayment = await prisma.paymentTransaction.findFirstOrThrow({
      where: { orderId, status: 'VERIFIED' },
    });

    const rejectRes = await a.post(`/api/orders/${orderId}/payments/${verifiedPayment.id}/reject`).send({
      reason: 'Bank reversed M-Pesa settlement',
    });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.order.paymentStatus).toBe('UNPAID');

    const auditEntry = await prisma.auditLog.findFirst({
      where: { entity: 'Order', entityId: String(orderId), action: 'PAYMENT_REJECTED' },
      orderBy: { id: 'desc' },
    });
    expect(auditEntry?.detail).toContain('payment reversed after dispatch');

    const dispatchRes = await d.get(`/api/deliveries/${deliveryId}`);
    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.delivery.paymentReversedAfterDispatch).toBe(true);

    const deliverRes = await d.post(`/api/deliveries/${deliveryId}/deliver`).send({});
    expect(deliverRes.status).toBe(200);
    expect(deliverRes.body.delivery.status).toBe('DELIVERED');
  });

  it('driver deliveries include transport info and dispatcher note while excluding prices and payment codes', async () => {
    const { d, dr1, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(bodaZone.id, 'driver-fields');

    await d.post(`/api/deliveries/${deliveryId}/assign`).send({
      driverId: driver1.user.id,
      dispatcherNote: 'Call on arrival at gate',
    });

    const listRes = await dr1.get('/api/driver/deliveries');
    expect(listRes.status).toBe(200);
    const item = listRes.body.deliveries.find((x: { id: number }) => x.id === deliveryId);
    expect(item).toBeDefined();
    expect(item.zoneDescription).toBeDefined();
    expect(item.deliveryFeeMinor).toBe(15000);
    expect(item.dispatcherNote).toBe('Call on arrival at gate');
    expect(item.customerFirstName).toBeTruthy();
    expect(item.totalMinor).toBeUndefined();
    expect(item.subtotalMinor).toBeUndefined();
    expect(item.paymentStatus).toBeUndefined();
    expect(item.payments).toBeUndefined();
    expect(item.items[0].unitPriceMinorSnapshot).toBeUndefined();
  });

  it('driver completed deliveries hide phone and address and exclude items older than 30 days', async () => {
    const { d, dr1, driver1, bodaZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const recent = await createPaidDeliveryOrder(bodaZone.id, 'drv-recent');
    const old = await createPaidDeliveryOrder(bodaZone.id, 'drv-old');

    await d.post(`/api/deliveries/${recent.deliveryId}/assign`).send({ driverId: driver1.user.id });
    await dr1.post(`/api/deliveries/${recent.deliveryId}/start`).send({});
    await dr1.post(`/api/deliveries/${recent.deliveryId}/deliver`).send({});

    await d.post(`/api/deliveries/${old.deliveryId}/assign`).send({ driverId: driver1.user.id });
    await dr1.post(`/api/deliveries/${old.deliveryId}/start`).send({});
    await dr1.post(`/api/deliveries/${old.deliveryId}/deliver`).send({});

    const fortyDaysAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    await prisma.delivery.update({ where: { id: old.deliveryId }, data: { completedAt: fortyDaysAgo } });

    const listRes = await dr1.get('/api/driver/deliveries');
    expect(listRes.status).toBe(200);
    const recentItem = listRes.body.deliveries.find((x: { id: number }) => x.id === recent.deliveryId);
    expect(recentItem).toBeDefined();
    expect(recentItem.status).toBe('DELIVERED');
    expect(recentItem.customerPhone).toBeNull();
    expect(recentItem.deliveryAddress).toBeNull();
    expect(recentItem.customerFirstName).toBeTruthy();

    const oldItem = listRes.body.deliveries.find((x: { id: number }) => x.id === old.deliveryId);
    expect(oldItem).toBeUndefined();
  });

  it('blocks marking a PARCEL order DISPATCHED before handing it to a carrier', async () => {
    const { a, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { orderId, deliveryId } = await createPaidDeliveryOrder(parcelZone.id, 'parcel-block-dispatch');

    const res = await a.patch(`/api/orders/${orderId}/status`).send({ toStatus: 'DISPATCHED' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/hand the parcel to a carrier/i);

    const delivery = await prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } });
    expect(delivery.status).toBe('PENDING');
  });

  it('allows assigning an active DRIVER to PARCEL, rejects outside riders, and rejects driver start/deliver on PARCEL', async () => {
    const { d, dr1, driver1, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(parcelZone.id, 'parcel-assign-driver');

    const outsideRes = await d.post(`/api/deliveries/${deliveryId}/assign`).send({
      riderName: 'External Rider',
      riderPhone: '+254700111222',
    });
    expect(outsideRes.status).toBe(400);

    const assignRes = await d.post(`/api/deliveries/${deliveryId}/assign`).send({
      driverId: driver1.user.id,
      dispatcherNote: 'Take to Chuka stage',
    });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.delivery.status).toBe('ASSIGNED');
    expect(assignRes.body.delivery.driverId).toBe(driver1.user.id);

    const startRes = await dr1.post(`/api/deliveries/${deliveryId}/start`).send({});
    expect(startRes.status).toBe(400);

    const deliverRes = await dr1.post(`/api/deliveries/${deliveryId}/deliver`).send({});
    expect(deliverRes.status).toBe(400);
  });

  it('refuses unpaid PARCEL handover for both drivers and dispatchers, and forbids driver paymentOverride', async () => {
    const { d, dr1, driver1, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { deliveryId } = await createPaidDeliveryOrder(parcelZone.id, 'parcel-unpaid', false);

    const assignRes = await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });
    expect(assignRes.status).toBe(200);

    const payload = {
      carrierName: 'Meru Shuttle',
      parcelReference: 'MS-UNPAID',
      stageName: 'Chuka Stage',
    };

    const dispUnpaid = await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send(payload);
    expect(dispUnpaid.status).toBe(409);

    const drvUnpaid = await dr1.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send(payload);
    expect(drvUnpaid.status).toBe(409);

    const drvOverride = await dr1
      .post(`/api/deliveries/${deliveryId}/hand-to-carrier`)
      .send({ ...payload, paymentOverride: true, paymentOverrideReason: 'Trying override' });
    expect(drvOverride.status).toBe(403);
  });

  it('lets assigned driver hand PARCEL to carrier, notifies ADMIN/MANAGER without phone numbers, and keeps driver payload free of prices/codes', async () => {
    const { admin, manager, d, dr1, driver1, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { orderId, deliveryId } = await createPaidDeliveryOrder(parcelZone.id, 'parcel-driver-hand');

    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });

    const handRes = await dr1.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({
      carrierName: 'Meru Shuttle KCA 123A',
      parcelReference: 'MS-4821',
      stageName: 'Chuka Stage',
    });
    expect(handRes.status).toBe(200);
    expect(handRes.body.delivery.status).toBe('HANDED_TO_CARRIER');

    const ord = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(ord.status).toBe('DISPATCHED');

    const notes = await prisma.notification.findMany({
      where: { type: 'PARCEL_HANDED_TO_CARRIER', userId: { in: [admin.user.id, manager.user.id] } },
    });
    expect(notes).toHaveLength(2);
    for (const n of notes) {
      expect(n.title).not.toMatch(/\+?254\d{7,}|0[17]\d{8}/);
      expect(n.body).not.toMatch(/\+?254\d{7,}|0[17]\d{8}/);
    }

    const listRes = await dr1.get('/api/driver/deliveries');
    expect(listRes.status).toBe(200);
    const item = listRes.body.deliveries.find((x: { id: number }) => x.id === deliveryId);
    expect(item).toBeDefined();
    expect(item.status).toBe('HANDED_TO_CARRIER');
    expect(item.totalMinor).toBeUndefined();
    expect(item.subtotalMinor).toBeUndefined();
    expect(item.paymentStatus).toBeUndefined();
    expect(item.payments).toBeUndefined();
    expect(item.items[0].unitPriceMinorSnapshot).toBeUndefined();
  });

  it('removes previous driver access after reassigning a PARCEL delivery and keeps direct dispatcher handover working', async () => {
    const { d, dr1, dr2, driver1, driver2, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const reassigned = await createPaidDeliveryOrder(parcelZone.id, 'parcel-reassign');
    const direct = await createPaidDeliveryOrder(parcelZone.id, 'parcel-direct');

    await d.post(`/api/deliveries/${reassigned.deliveryId}/assign`).send({ driverId: driver1.user.id });
    await d.post(`/api/deliveries/${reassigned.deliveryId}/assign`).send({ driverId: driver2.user.id });

    const prevList = await dr1.get('/api/driver/deliveries');
    expect(prevList.status).toBe(200);
    expect(prevList.body.deliveries.some((x: { id: number }) => x.id === reassigned.deliveryId)).toBe(false);

    const prevHand = await dr1.post(`/api/deliveries/${reassigned.deliveryId}/hand-to-carrier`).send({
      carrierName: 'Meru Shuttle',
      parcelReference: 'MS-OLD',
      stageName: 'Chuka Stage',
    });
    expect(prevHand.status).toBe(404);

    const newHand = await dr2.post(`/api/deliveries/${reassigned.deliveryId}/hand-to-carrier`).send({
      carrierName: 'Meru Shuttle',
      parcelReference: 'MS-NEW',
      stageName: 'Chuka Stage',
    });
    expect(newHand.status).toBe(200);
    expect(newHand.body.delivery.status).toBe('HANDED_TO_CARRIER');

    const directHand = await d.post(`/api/deliveries/${direct.deliveryId}/hand-to-carrier`).send({
      carrierName: 'Direct Carrier',
      parcelReference: 'DC-01',
      stageName: 'Meru Stage',
    });
    expect(directHand.status).toBe(200);
    expect(directHand.body.delivery.status).toBe('HANDED_TO_CARRIER');
  });

  it('recovers a pre-fix DISPATCHED/ON_ROUTE PARCEL via fail -> assign -> driver handover and supports a second handover after fail without double stock change', async () => {
    const { d, dr1, driver1, parcelZone, prod, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { orderId, deliveryId } = await createPaidDeliveryOrder(parcelZone.id, 'parcel-recover-dispatched');

    // Simulate legacy pre-fix state where order was DISPATCHED while delivery was ON_ROUTE.
    await prisma.order.update({ where: { id: orderId }, data: { status: 'DISPATCHED' } });
    await prisma.delivery.update({ where: { id: deliveryId }, data: { status: 'ON_ROUTE' } });

    const stockBefore = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });

    // Recover via Could not deliver -> PROBLEM -> Assign driver -> ASSIGNED -> driver Hand to carrier.
    const fail1 = await d.post(`/api/deliveries/${deliveryId}/fail`).send({ reason: 'OTHER', note: 'Pre-fix recovery' });
    expect(fail1.status).toBe(200);
    expect(fail1.body.delivery.status).toBe('PROBLEM');

    const assign1 = await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });
    expect(assign1.status).toBe(200);
    expect(assign1.body.delivery.status).toBe('ASSIGNED');

    const hand1 = await dr1.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({
      carrierName: 'Meru Shuttle KCA 111A',
      parcelReference: 'MS-REC-1',
      stageName: 'Chuka Stage',
    });
    expect(hand1.status).toBe(200);
    expect(hand1.body.delivery.status).toBe('HANDED_TO_CARRIER');

    const orderAfter1 = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(orderAfter1.status).toBe('DISPATCHED');

    const stockAfter1 = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(stockAfter1.availableUnits).toBe(stockBefore.availableUnits);
    expect(stockAfter1.reservedUnits).toBe(stockBefore.reservedUnits);

    // Second handover after a failed parcel delivery works for driver and dispatcher.
    const fail2 = await d.post(`/api/deliveries/${deliveryId}/fail`).send({ reason: 'CUSTOMER_UNREACHABLE' });
    expect(fail2.status).toBe(200);
    expect(fail2.body.delivery.status).toBe('PROBLEM');

    const hand2Drv = await dr1.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({
      carrierName: 'Meru Shuttle KCA 222B',
      parcelReference: 'MS-REC-2',
      stageName: 'Chuka Stage',
    });
    expect(hand2Drv.status).toBe(200);
    expect(hand2Drv.body.delivery.status).toBe('HANDED_TO_CARRIER');

    const fail3 = await d.post(`/api/deliveries/${deliveryId}/fail`).send({ reason: 'OTHER', note: 'Retry dispatcher' });
    expect(fail3.status).toBe(200);
    expect(fail3.body.delivery.status).toBe('PROBLEM');

    const hand3Disp = await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send({
      carrierName: 'Direct Shuttle',
      parcelReference: 'DS-REC-3',
      stageName: 'Chuka Stage',
    });
    expect(hand3Disp.status).toBe(200);
    expect(hand3Disp.body.delivery.status).toBe('HANDED_TO_CARRIER');

    // Collect once: stock consumed exactly once (no double deduction).
    const collectRes = await d.post(`/api/deliveries/${deliveryId}/collect`).send({});
    expect(collectRes.status).toBe(200);
    expect(collectRes.body.delivery.status).toBe('COLLECTED');

    const stockFinal = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(stockFinal.availableUnits).toBe(stockBefore.availableUnits - 2);
    expect(stockFinal.reservedUnits).toBe(stockBefore.reservedUnits - 2);
  });

  it('refuses handover on an already DISPATCHED but unpaid PARCEL order with no partial changes', async () => {
    const { d, dr1, driver1, parcelZone, createPaidDeliveryOrder } = await setupDeliveryFixture();
    const { orderId, deliveryId } = await createPaidDeliveryOrder(parcelZone.id, 'parcel-dispatched-unpaid', false);

    await prisma.order.update({ where: { id: orderId }, data: { status: 'DISPATCHED' } });
    await d.post(`/api/deliveries/${deliveryId}/assign`).send({ driverId: driver1.user.id });

    const payload = {
      carrierName: 'Meru Shuttle',
      parcelReference: 'MS-NO-PAY',
      stageName: 'Chuka Stage',
    };

    const drvRes = await dr1.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send(payload);
    expect(drvRes.status).toBe(409);

    const dispRes = await d.post(`/api/deliveries/${deliveryId}/hand-to-carrier`).send(payload);
    expect(dispRes.status).toBe(409);

    const drvOverride = await dr1
      .post(`/api/deliveries/${deliveryId}/hand-to-carrier`)
      .send({ ...payload, paymentOverride: true, paymentOverrideReason: 'Trying override' });
    expect(drvOverride.status).toBe(403);

    const unchanged = await prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } });
    expect(unchanged.status).toBe('ASSIGNED');
    expect(unchanged.carrierName).toBeNull();
    expect(unchanged.parcelReference).toBeNull();
    expect(unchanged.stageName).toBeNull();
    expect(unchanged.dispatchedAt).toBeNull();
  });
});
