import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { expireOverdueReservationsInTx } from '../src/services/order.service';
import { app, makeUser, resetDb, signIn } from './helpers';

beforeEach(resetDb);

async function signInAgent(email: string) {
  const s = await signIn(email);
  return {
    get: (url: string) => request(app).get(url).set('Cookie', s.cookie),
    post: (url: string) => request(app).post(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    put: (url: string) => request(app).put(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    patch: (url: string) => request(app).patch(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    del: (url: string) => request(app).delete(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
  };
}

describe('Phase 4C.2 Cart, Order Creation & Stock Reservation Backend', () => {
  it('manages customer-scoped cart CRUD, enforces catalogue visibility & validation, and never reserves stock', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust1 = await makeUser({ role: 'CUSTOMER' });
    const cust2 = await makeUser({ role: 'CUSTOMER' });
    const worker = await makeUser({ role: 'WORKER' });

    const a = await signInAgent(admin.email);
    const c1 = await signInAgent(cust1.email);
    const c2 = await signInAgent(cust2.email);
    const w = await signInAgent(worker.email);

    const vis = (
      await a.post('/api/products').send({
        sku: 'CART-MAN-1',
        name: 'Manure Bag',
        category: 'MANURE',
        saleUnitLabel: 'Bag',
        baseUnitType: 'UNITS',
        unitPriceMinor: 25000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;

    await a.post(`/api/products/${vis.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 10,
      movementDate: '2026-12-14',
      idempotencyKey: 'cart-alloc-10',
      reason: 'Initial stock',
    });

    const hidden = (
      await a.post('/api/products').send({
        sku: 'CART-HID-1',
        name: 'Hidden Bag',
        category: 'MANURE',
        saleUnitLabel: 'Bag',
        baseUnitType: 'UNITS',
        unitPriceMinor: 20000,
        isActive: true,
        isCustomerVisible: false,
      })
    ).body.product;

    // WORKER cannot access /api/cart
    expect((await w.get('/api/cart')).status).toBe(403);

    // Hidden product rejected
    expect((await c1.put('/api/cart/items').send({ productId: hidden.id, quantityUnits: 1 })).status).toBe(404);

    // Invalid quantity & tampered price rejected
    expect((await c1.put('/api/cart/items').send({ productId: vis.id, quantityUnits: 1.5 })).status).toBe(400);
    expect((await c1.put('/api/cart/items').send({ productId: vis.id, quantityUnits: 2, unitPriceMinor: 1 })).status).toBe(400);

    // Valid add to cart: calculates from DB price, reservedUnits remains 0!
    const added = await c1.put('/api/cart/items').send({ productId: vis.id, quantityUnits: 3 });
    expect(added.status).toBe(200);
    expect(added.body.cart.subtotalMinor).toBe(75000);
    expect((await a.get(`/api/products/${vis.id}`)).body.product).toBeDefined();
    const dbProd = await prisma.product.findUniqueOrThrow({ where: { id: vis.id } });
    expect(dbProd.reservedUnits).toBe(0);

    // Customer 2 cart is isolated and cannot remove Customer 1's item
    expect((await c2.get('/api/cart')).body.cart.items).toHaveLength(0);
    expect((await c2.del(`/api/cart/items/${vis.id}`)).status).toBe(404);

    // Customer 1 removes item cleanly
    const removed = await c1.del(`/api/cart/items/${vis.id}`);
    expect(removed.status).toBe(200);
    expect(removed.body.cart.items).toHaveLength(0);
  });

  it('performs atomic multi-product checkout, rejects partial stock/tampering, enforces COD approval, and preserves price snapshots', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);
    const c = await signInAgent(cust.email);

    const zone = (
      await a.post('/api/delivery-zones').send({ name: 'Meru Town', feeMinor: 20000, isActive: true })
    ).body.zone;

    const p1 = (
      await a.post('/api/products').send({
        sku: 'CHK-P1',
        name: 'Product One',
        category: 'MANURE',
        saleUnitLabel: 'Bag',
        baseUnitType: 'UNITS',
        unitPriceMinor: 30000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;
    const p2 = (
      await a.post('/api/products').send({
        sku: 'CHK-P2',
        name: 'Product Two',
        category: 'OTHER',
        saleUnitLabel: 'Unit',
        baseUnitType: 'UNITS',
        unitPriceMinor: 15000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;

    await a.post(`/api/products/${p1.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 5,
      movementDate: '2026-12-14',
      idempotencyKey: 'chk-alloc-p1',
      reason: 'Stock P1',
    });
    await a.post(`/api/products/${p2.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 2,
      movementDate: '2026-12-14',
      idempotencyKey: 'chk-alloc-p2',
      reason: 'Stock P2',
    });

    await c.put('/api/cart/items').send({ productId: p1.id, quantityUnits: 2 });
    await c.put('/api/cart/items').send({ productId: p2.id, quantityUnits: 2 });

    // Reduce p2 stock to 1 so multi-product checkout fails atomically on p2!
    await a.post(`/api/products/${p2.id}/allocations`).send({
      movementType: 'DEALLOCATE_OUT',
      quantityUnits: 1,
      movementDate: '2026-12-14',
      idempotencyKey: 'chk-dealloc-p2',
      reason: 'Reduce P2',
    });

    const failCheckout = await c.post('/api/orders').send({
      fulfilmentMethod: 'FARM_COLLECTION',
      paymentMethod: 'MPESA_STK',
      idempotencyKey: 'chk-fail-multi',
    });
    expect(failCheckout.status).toBe(409);
    // p1 was NOT reserved, cart was NOT cleared, no order created
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p1.id } })).reservedUnits).toBe(0);
    expect((await c.get('/api/cart')).body.cart.items).toHaveLength(2);
    expect(await prisma.order.count()).toBe(0);

    // Fix p2 cart qty to 1, verify unapproved COD blocked (403), then checkout with FARM_DELIVERY + MPESA_STK
    await c.put('/api/cart/items').send({ productId: p2.id, quantityUnits: 1 });
    const unapprovedCod = await c.post('/api/orders').send({
      fulfilmentMethod: 'FARM_DELIVERY',
      paymentMethod: 'CASH',
      deliveryZoneId: zone.id,
      deliveryAddress: 'Makutano',
      deliveryPhone: '+254700000001',
      idempotencyKey: 'chk-cod-denied',
    });
    expect(unapprovedCod.status).toBe(403);

    const okOrder = await c.post('/api/orders').send({
      fulfilmentMethod: 'FARM_DELIVERY',
      paymentMethod: 'MPESA_STK',
      deliveryZoneId: zone.id,
      deliveryAddress: 'Makutano, Meru',
      deliveryPhone: '+254700000001',
      idempotencyKey: 'chk-ok-1',
    });
    expect(okOrder.status).toBe(201);
    expect(okOrder.body.order).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'UNPAID',
      subtotalMinor: 75000, // 2*30000 + 1*15000
      deliveryFeeMinor: 20000,
      totalMinor: 95000,
    });
    expect(okOrder.body.order.reservationExpiresAt).not.toBeNull();
    // Cart cleared after success, physical availableUnits unchanged, reservedUnits updated, zero fake movements!
    expect((await c.get('/api/cart')).body.cart.items).toHaveLength(0);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p1.id } })).availableUnits).toBe(5);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p1.id } })).reservedUnits).toBe(2);
    expect(await prisma.productAllocationMovement.count({ where: { orderId: okOrder.body.order.id } })).toBe(0);

    // Price change after checkout does not mutate OrderItem snapshot
    await a.patch(`/api/products/${p1.id}`).send({ unitPriceMinor: 99000 });
    const fetched = await c.get(`/api/orders/mine/${okOrder.body.order.id}`);
    expect(fetched.body.order.items[0].unitPriceMinorSnapshot).toBe(30000);

    // Admin reconciliation passes with active reservations
    const rec = await a.post('/api/products/reconcile').send({});
    expect(rec.body.isReconciled).toBe(true);
  });

  it('prevents concurrent overselling across two customers, handles same-key idempotency, and expires overdue reservations atomically', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust1 = await makeUser({ role: 'CUSTOMER' });
    const cust2 = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);
    const c1 = await signInAgent(cust1.email);
    const c2 = await signInAgent(cust2.email);

    const prod = (
      await a.post('/api/products').send({
        sku: 'CONC-4C2',
        name: 'Limited Tray',
        category: 'MANURE',
        saleUnitLabel: 'Unit',
        baseUnitType: 'UNITS',
        unitPriceMinor: 45000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;

    await a.post(`/api/products/${prod.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 3,
      movementDate: '2026-12-14',
      idempotencyKey: 'conc-4c2-alloc',
      reason: 'Limited stock',
    });

    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    await c2.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });

    // Concurrent checkouts for 2 units each against 3 available -> 1 succeeds (201), 1 conflicts (409)
    const [r1, r2] = await Promise.all([
      c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_STK',
        idempotencyKey: 'conc-c1-order',
      }),
      c2.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_STK',
        idempotencyKey: 'conc-c2-order',
      }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const dbAfterConc = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(dbAfterConc.reservedUnits).toBe(2);

    // Same-key concurrent idempotency by winner (or new order for 1 remaining unit)
    const loserAgent = r1.status === 409 ? c1 : c2;
    await loserAgent.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const sameKeyReplays = await Promise.all([
      loserAgent.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'idem-same-key-order',
      }),
      loserAgent.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'idem-same-key-order',
      }),
    ]);
    expect(sameKeyReplays.map((r) => r.status).sort()).toEqual([200, 201]);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(3);

    // Backdate the first order's reservationExpiresAt to the past and test concurrent expiry + new checkout
    const firstOrderId = r1.status === 201 ? r1.body.order.id : r2.body.order.id;
    await prisma.order.update({
      where: { id: firstOrderId },
      data: { reservationExpiresAt: new Date(Date.now() - 60_000) },
    });

    // Repeated concurrent expire-reservations + new checkout release expired 2 units exactly once
    const winnerAgent = r1.status === 201 ? c1 : c2;
    await winnerAgent.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    const [exp1, exp2, newOrder] = await Promise.all([
      a.post('/api/orders/expire-reservations').send({}),
      a.post('/api/orders/expire-reservations').send({}),
      winnerAgent.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'BANK_TRANSFER',
        idempotencyKey: 'after-expiry-order',
      }),
    ]);
    expect(exp1.status).toBe(200);
    expect(exp2.status).toBe(200);
    expect(newOrder.status).toBe(201);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: firstOrderId } })).status).toBe('EXPIRED');
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(3);
  });

  it('enforces order lifecycle transitions, status-based self-cancellation, IDOR protection, and 6-role RBAC', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const worker = await makeUser({ role: 'WORKER' });
    const cust1 = await makeUser({ role: 'CUSTOMER' });
    const cust2 = await makeUser({ role: 'CUSTOMER' });
    await prisma.user.update({ where: { id: cust1.user.id }, data: { codApproved: true } });

    const a = await signInAgent(admin.email);
    const w = await signInAgent(worker.email);
    const c1 = await signInAgent(cust1.email);
    const c2 = await signInAgent(cust2.email);

    const zone = (await a.post('/api/delivery-zones').send({ name: 'Kithoka', feeMinor: 15000 })).body.zone;
    const prod = (
      await a.post('/api/products').send({
        sku: 'LIFE-4C2',
        name: 'Broiler',
        category: 'POULTRY',
        saleUnitLabel: 'Bird',
        baseUnitType: 'BIRDS',
        unitPriceMinor: 65000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;
    await a.post(`/api/products/${prod.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 5,
      movementDate: '2026-12-14',
      idempotencyKey: 'life-alloc',
      reason: 'Ready',
    });

    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    const codOrder = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'CASH',
        deliveryZoneId: zone.id,
        deliveryAddress: 'Kithoka',
        deliveryPhone: '+254700000002',
        idempotencyKey: 'life-cod-order',
      })
    ).body.order;
    expect(codOrder.status).toBe('CONFIRMED');
    expect(codOrder.reservationExpiresAt).toBeNull();

    // IDOR: cust2 cannot read or cancel cust1's order
    expect((await c2.get(`/api/orders/mine/${codOrder.id}`)).status).toBe(404);
    expect((await c2.post(`/api/orders/mine/${codOrder.id}/cancel`).send({ reason: 'Not mine' })).status).toBe(404);

    // WORKER read-only on /api/orders, denied on transitions
    expect((await w.get('/api/orders')).status).toBe(200);
    expect((await w.patch(`/api/orders/${codOrder.id}/status`).send({ toStatus: 'PREPARING' })).status).toBe(403);

    // ADMIN moves CONFIRMED -> PREPARING; DELIVERED/COMPLETED blocked in 4C.2; customer cannot self-cancel after PREPARING
    expect((await a.patch(`/api/orders/${codOrder.id}/status`).send({ toStatus: 'DELIVERED' })).status).toBe(409);
    expect((await a.patch(`/api/orders/${codOrder.id}/status`).send({ toStatus: 'PREPARING' })).status).toBe(200);
    expect((await c1.post(`/api/orders/mine/${codOrder.id}/cancel`).send({ reason: 'Too late' })).status).toBe(409);

    // ADMIN cancels PREPARING order -> releases reservedUnits
    const cancelled = await a.patch(`/api/orders/${codOrder.id}/status`).send({
      toStatus: 'CANCELLED',
      reason: 'Customer requested phone cancel',
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.order.status).toBe('CANCELLED');
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(0);
    expect(cancelled.body.order.statusHistory).toHaveLength(3);
  });

  it('enforces full checkout idempotency across delivery fields, notes, cart quantities, and item order', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);
    const c = await signInAgent(cust.email);

    const zone = (await a.post('/api/delivery-zones').send({ name: 'Makutano', feeMinor: 10000 })).body.zone;
    const p1 = (
      await a.post('/api/products').send({
        sku: 'IDEM-A',
        name: 'Item A',
        category: 'MANURE',
        saleUnitLabel: 'Bag',
        baseUnitType: 'UNITS',
        unitPriceMinor: 20000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;
    const p2 = (
      await a.post('/api/products').send({
        sku: 'IDEM-B',
        name: 'Item B',
        category: 'MANURE',
        saleUnitLabel: 'Bag',
        baseUnitType: 'UNITS',
        unitPriceMinor: 30000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;

    await a.post(`/api/products/${p1.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 10,
      movementDate: '2026-12-14',
      idempotencyKey: 'idem-alloc-a',
      reason: 'Init A',
    });
    await a.post(`/api/products/${p2.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 10,
      movementDate: '2026-12-14',
      idempotencyKey: 'idem-alloc-b',
      reason: 'Init B',
    });

    // Add p2 before p1 so insertion order differs from productId ASC
    await c.put('/api/cart/items').send({ productId: p2.id, quantityUnits: 2 });
    await c.put('/api/cart/items').send({ productId: p1.id, quantityUnits: 1 });

    const basePayload = {
      fulfilmentMethod: 'FARM_DELIVERY',
      paymentMethod: 'MPESA_STK',
      deliveryZoneId: zone.id,
      deliveryAddress: 'Plot 12, Makutano',
      deliveryPhone: '+254711223344',
      notes: 'Call at gate',
      idempotencyKey: 'idem-full-payload-key',
    };

    const created = await c.post('/api/orders').send(basePayload);
    expect(created.status).toBe(201);

    // Identical replay (including trimmed whitespace) returns 200 with same order
    const replay = await c.post('/api/orders').send({
      ...basePayload,
      deliveryAddress: '  Plot 12, Makutano  ',
      notes: '  Call at gate ',
    });
    expect(replay.status).toBe(200);
    expect(replay.body.deduplicated).toBe(true);
    expect(replay.body.order.id).toBe(created.body.order.id);

    // Changed deliveryAddress, deliveryPhone, or notes must return 409 Conflict
    expect((await c.post('/api/orders').send({ ...basePayload, deliveryAddress: 'Plot 99, Other' })).status).toBe(409);
    expect((await c.post('/api/orders').send({ ...basePayload, deliveryPhone: '+254799999999' })).status).toBe(409);
    expect((await c.post('/api/orders').send({ ...basePayload, notes: 'Leave at reception' })).status).toBe(409);

    // Re-adding identical items in reverse order and replaying same key deduplicates (200)
    await c.put('/api/cart/items').send({ productId: p1.id, quantityUnits: 1 });
    await c.put('/api/cart/items').send({ productId: p2.id, quantityUnits: 2 });
    const reorderedReplay = await c.post('/api/orders').send(basePayload);
    expect(reorderedReplay.status).toBe(200);
    expect(reorderedReplay.body.order.id).toBe(created.body.order.id);

    // Changing product quantity in cart and reusing same key must return 409 Conflict
    await c.put('/api/cart/items').send({ productId: p1.id, quantityUnits: 3 });
    expect((await c.post('/api/orders').send(basePayload)).status).toBe(409);

    // Only 1 order and 1 set of reservations exist
    expect(await prisma.order.count({ where: { customerId: cust.user.id } })).toBe(1);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p1.id } })).reservedUnits).toBe(1);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p2.id } })).reservedUnits).toBe(2);
  });

  it('reflects overdue un-reaped reservations consistently in cart summary before and after expiry without mutating orders', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust1 = await makeUser({ role: 'CUSTOMER' });
    const cust2 = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);
    const c1 = await signInAgent(cust1.email);
    const c2 = await signInAgent(cust2.email);

    const prod = (
      await a.post('/api/products').send({
        sku: 'CART-OVERDUE-1',
        name: 'Overdue Check Bag',
        category: 'MANURE',
        saleUnitLabel: 'Bag',
        baseUnitType: 'UNITS',
        unitPriceMinor: 15000,
        lowStockThresholdUnits: 1,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;

    await a.post(`/api/products/${prod.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 2,
      movementDate: '2026-12-14',
      idempotencyKey: 'overdue-alloc-2',
      reason: 'Stock',
    });

    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    const ord = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_STK',
        idempotencyKey: 'overdue-ord-1',
      })
    ).body.order;

    // Backdate order reservationExpiresAt to past without running expiry
    await prisma.order.update({
      where: { id: ord.id },
      data: { reservationExpiresAt: new Date(Date.now() - 5_000) },
    });

    // Customer 2 adds 2 units and reads GET /api/cart BEFORE expiry runs -> both show available
    const putRes = await c2.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    expect(putRes.status).toBe(200);
    expect(putRes.body.cart.items[0].isAvailableForOrder).toBe(true);
    expect(putRes.body.cart.items[0].availabilityStatus).toBe('IN_STOCK');

    const getBefore = await c2.get('/api/cart');
    expect(getBefore.status).toBe(200);
    expect(getBefore.body.cart.items[0].isAvailableForOrder).toBe(true);
    expect(getBefore.body.cart.items[0].availabilityStatus).toBe('IN_STOCK');

    // Cart read must NOT mutate order status or reservedUnits
    expect((await prisma.order.findUniqueOrThrow({ where: { id: ord.id } })).status).toBe('PENDING_PAYMENT');
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(2);

    // Run expiry -> order becomes EXPIRED, reservedUnits becomes 0, GET /api/cart remains consistent
    const expRes = await a.post('/api/orders/expire-reservations').send({});
    expect(expRes.status).toBe(200);
    expect(expRes.body.expiredOrders).toBe(1);

    const getAfter = await c2.get('/api/cart');
    expect(getAfter.status).toBe(200);
    expect(getAfter.body.cart.items[0].isAvailableForOrder).toBe(true);
    expect(getAfter.body.cart.items[0].availabilityStatus).toBe('IN_STOCK');
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(0);
  });

  it('enforces exact deadline expiry, status-based customer cancellation, and concurrent cancel/release consistency', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);
    const m = await signInAgent(manager.email);
    const c = await signInAgent(cust.email);

    const prod = (
      await a.post('/api/products').send({
        sku: 'DEADLINE-1',
        name: 'Deadline Pack',
        category: 'MANURE',
        saleUnitLabel: 'Pack',
        baseUnitType: 'UNITS',
        unitPriceMinor: 12000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;

    await a.post(`/api/products/${prod.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 10,
      movementDate: '2026-12-14',
      idempotencyKey: 'deadline-alloc',
      reason: 'Init',
    });

    // 1) Exact deadline boundary test: 1ms before -> NOT expired; exact deadline -> EXPIRED
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 3 });
    const ord1 = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_STK',
        idempotencyKey: 'deadline-ord-1',
      })
    ).body.order;
    const deadline = new Date(ord1.reservationExpiresAt);
    const beforeRes = await prisma.$transaction((tx) =>
      expireOverdueReservationsInTx(tx, new Date(deadline.getTime() - 1)),
    );
    expect(beforeRes.expiredOrders).toBe(0);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: ord1.id } })).status).toBe('PENDING_PAYMENT');

    const atDeadlineRes = await prisma.$transaction((tx) => expireOverdueReservationsInTx(tx, deadline));
    expect(atDeadlineRes.expiredOrders).toBe(1);
    expect(atDeadlineRes.releasedUnits).toBe(3);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: ord1.id } })).status).toBe('EXPIRED');
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(0);

    // 2) Customer can cancel an old (>15m) PENDING_PAYMENT order because status is before PREPARING
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 4 });
    const ord2 = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'cancel-old-ord-2',
      })
    ).body.order;
    await prisma.order.update({
      where: { id: ord2.id },
      data: {
        createdAt: new Date(Date.now() - 2 * 60 * 60_000),
        reservationExpiresAt: new Date(Date.now() - 60_000),
      },
    });

    // Concurrent customer cancel + admin expire-reservations -> no duplicate release, no negative reservedUnits
    const [cancelRes, expRaceRes] = await Promise.all([
      c.post(`/api/orders/mine/${ord2.id}/cancel`).send({ reason: 'Changed mind after 2 hours' }),
      a.post('/api/orders/expire-reservations').send({}),
    ]);
    expect([cancelRes.status, expRaceRes.status].every((s) => s === 200 || s === 409)).toBe(true);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(0);

    // 3) Customer blocked at PREPARING and READY_FOR_DISPATCH; MANAGER can cancel READY_FOR_DISPATCH
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    const ord3 = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'CASH',
        idempotencyKey: 'ready-cancel-ord-3',
      })
    ).body.order;
    await prisma.order.update({ where: { id: ord3.id }, data: { status: 'CONFIRMED' } });
    expect((await a.patch(`/api/orders/${ord3.id}/status`).send({ toStatus: 'PREPARING' })).status).toBe(200);
    expect((await c.post(`/api/orders/mine/${ord3.id}/cancel`).send({ reason: 'Too late' })).status).toBe(409);
    expect((await a.patch(`/api/orders/${ord3.id}/status`).send({ toStatus: 'READY_FOR_DISPATCH' })).status).toBe(200);
    expect((await c.post(`/api/orders/mine/${ord3.id}/cancel`).send({ reason: 'Still too late' })).status).toBe(409);

    const mgrCancel = await m.patch(`/api/orders/${ord3.id}/status`).send({
      toStatus: 'CANCELLED',
      reason: 'Manager approved cancellation at dispatch bay',
    });
    expect(mgrCancel.status).toBe(200);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(0);

    // 4) Product ledger & reservation reconciliation remains 100% consistent
    const reconcile = await a.post('/api/products/reconcile').send({});
    expect(reconcile.status).toBe(200);
    expect(reconcile.body.isReconciled).toBe(true);
    expect(reconcile.body.mismatches).toHaveLength(0);
  });
});

describe('Phase 4C.3 Manual M-Pesa Payment Reporting & Cancellation Rules', () => {
  async function setupOrderFixture() {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust1 = await makeUser({ role: 'CUSTOMER' });
    const cust2 = await makeUser({ role: 'CUSTOMER' });
    await prisma.user.update({ where: { id: cust1.user.id }, data: { codApproved: true } });

    const a = await signInAgent(admin.email);
    const c1 = await signInAgent(cust1.email);
    const c2 = await signInAgent(cust2.email);

    const zone = (await a.post('/api/delivery-zones').send({ name: 'Nanyuki', feeMinor: 10000 })).body.zone;
    const prod = (
      await a.post('/api/products').send({
        sku: 'MPESA-4C3',
        name: 'Broiler Bird',
        category: 'POULTRY',
        saleUnitLabel: 'Bird',
        baseUnitType: 'BIRDS',
        baseUnitsPerSaleUnit: 1,
        unitPriceMinor: 45000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;

    await a.post(`/api/products/${prod.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 20,
      movementDate: '2026-12-15',
      idempotencyKey: `alloc-${Date.now()}-${Math.random()}`,
      reason: 'Init',
    });

    return { a, c1, c2, zone, prod };
  }

  it('blocks customer cancellation after farm confirmation (CONFIRMED) with 409', async () => {
    const { c1, zone, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const codOrder = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'CASH',
        deliveryZoneId: zone.id,
        deliveryAddress: 'Nanyuki Road',
        deliveryPhone: '+254700000010',
        idempotencyKey: 'cod-no-cancel',
      })
    ).body.order;

    const res = await c1.post(`/api/orders/mine/${codOrder.id}/cancel`).send({ reason: 'Changed mind' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('This order can no longer be cancelled online. Please call the farm.');
  });

  it('blocks customer cancellation after a payment is reported (PENDING with externalRef) with 409', async () => {
    const { c1, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'cancel-block-rep',
      })
    ).body.order;

    await c1.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'QWE1239ABC',
      amountMinor: 45000,
      idempotencyKey: 'rep-cancel-block',
    });

    const res = await c1.post(`/api/orders/mine/${ord.id}/cancel`).send({ reason: 'Cancel' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('This order can no longer be cancelled online. Please call the farm.');
  });

  it('allows customer cancellation for an unpaid, unconfirmed order and releases reservation', async () => {
    const { c1, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    const ord = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'allow-cancel-unpaid',
      })
    ).body.order;
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(2);

    const res = await c1.post(`/api/orders/mine/${ord.id}/cancel`).send({ reason: 'Ordered by mistake' });
    expect(res.status).toBe(200);
    expect(res.body.order.status).toBe('CANCELLED');
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(0);
  });

  it('rejects duplicate M-Pesa code with generic 409 message without leaking other customers', async () => {
    const { c1, c2, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord1 = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'dup-ord-1',
      })
    ).body.order;
    await c1.post(`/api/orders/mine/${ord1.id}/report-payment`).send({
      transactionCode: 'DUP1234567',
      amountMinor: 45000,
      idempotencyKey: 'dup-rep-1',
    });

    await c2.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord2 = (
      await c2.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'dup-ord-2',
      })
    ).body.order;
    const dupRes = await c2.post(`/api/orders/mine/${ord2.id}/report-payment`).send({
      transactionCode: 'DUP1234567',
      amountMinor: 45000,
      idempotencyKey: 'dup-rep-2',
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error).toBe('This code could not be used. Check it and try again.');
  });

  it('limits each order to 3 PENDING payment reports and rejects the 4th with 409', async () => {
    const { c1, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'limit3-ord',
      })
    ).body.order;

    for (const [idx, code] of ['AAA1110001', 'AAA1110002', 'AAA1110003'].entries()) {
      const r = await c1.post(`/api/orders/mine/${ord.id}/report-payment`).send({
        transactionCode: code,
        amountMinor: 45000,
        idempotencyKey: `lim-key-${idx}`,
      });
      expect(r.status).toBe(201);
    }

    const r4 = await c1.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'AAA1110004',
      amountMinor: 45000,
      idempotencyKey: 'lim-key-4',
    });
    expect(r4.status).toBe(409);
  });

  it('stores reported amount as submitted and leaves Order.paymentStatus unchanged', async () => {
    const { c1, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'amt-order-1',
      })
    ).body.order;

    const res = await c1.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'amt1239xyz',
      amountMinor: 30000,
      idempotencyKey: 'amt-report-1',
    });
    expect(res.status).toBe(201);
    expect(res.body.order.paymentStatus).toBe('UNPAID');
    expect(res.body.order.payments[0].amountMinor).toBe(30000);
    expect(res.body.order.payments[0].externalRef).toBe('AMT1239XYZ');
    expect(res.body.order.payments[0].status).toBe('PENDING');
  });

  it('rejects report-payment on non-MPESA_MANUAL orders with 400', async () => {
    const { c1, zone, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const codOrder = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'CASH',
        deliveryZoneId: zone.id,
        deliveryAddress: 'Nanyuki Road',
        deliveryPhone: '+254700000010',
        idempotencyKey: 'non-mpesa-cod',
      })
    ).body.order;

    const res = await c1.post(`/api/orders/mine/${codOrder.id}/report-payment`).send({
      transactionCode: 'QWE1234567',
      amountMinor: 55000,
      idempotencyKey: 'non-mpesa-rep',
    });
    expect(res.status).toBe(400);
  });

  it('writes masked audit log entries (last 4 chars only) on both report-payment success and failure', async () => {
    const { c1, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'audit-ord',
      })
    ).body.order;

    await c1.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'MASK127890',
      amountMinor: 45000,
      idempotencyKey: 'audit-ok-1',
    });
    const auditOk = await prisma.auditLog.findFirst({
      where: { entity: 'Order', entityId: String(ord.id), action: 'PAYMENT_REPORTED' },
      orderBy: { id: 'desc' },
    });
    expect(auditOk?.detail).toContain('******7890');
    expect(auditOk?.detail).not.toContain('MASK127890');

    // Trigger failure via idempotency mismatch
    await c1.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'FAIL994321',
      amountMinor: 45000,
      idempotencyKey: 'audit-ok-1',
    });
    const auditFail = await prisma.auditLog.findFirst({
      where: { entity: 'Order', entityId: String(ord.id), action: 'PAYMENT_REPORT_FAILED' },
      orderBy: { id: 'desc' },
    });
    expect(auditFail?.detail).toContain('******4321');
    expect(auditFail?.detail).not.toContain('FAIL994321');
  });

  it('replays report-payment idempotently on same idempotencyKey', async () => {
    const { c1, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'idem-rep-ord',
      })
    ).body.order;

    const r1 = await c1.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'IDEM123456',
      amountMinor: 45000,
      idempotencyKey: 'idem-rep-key',
    });
    expect(r1.status).toBe(201);

    const r2 = await c1.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'IDEM123456',
      amountMinor: 45000,
      idempotencyKey: 'idem-rep-key',
    });
    expect(r2.status).toBe(200);
    expect(r2.body.deduplicated).toBe(true);
    expect(r2.body.order.payments).toHaveLength(1);
  });

  it('returns 404 when a customer attempts to read or report payment on another customer order', async () => {
    const { c1, c2, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'idor-ord-1',
      })
    ).body.order;

    expect((await c2.get(`/api/orders/mine/${ord.id}`)).status).toBe(404);
    expect(
      (
        await c2.post(`/api/orders/mine/${ord.id}/report-payment`).send({
          transactionCode: 'IDOR123456',
          amountMinor: 45000,
          idempotencyKey: 'idor-rep-1',
        })
      ).status,
    ).toBe(404);
  });

  it('sets hasReportedPayment to true on OrderSummary after a payment report', async () => {
    const { c1, prod } = await setupOrderFixture();
    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'summary-rep-ord',
      })
    ).body.order;

    const beforeList = await c1.get('/api/orders/mine');
    expect(beforeList.body.items.find((o: { id: number }) => o.id === ord.id).hasReportedPayment).toBe(false);

    await c1.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'SUMM123456',
      amountMinor: 45000,
      idempotencyKey: 'summary-rep-key',
    });

    const afterList = await c1.get('/api/orders/mine');
    const item = afterList.body.items.find((o: { id: number }) => o.id === ord.id);
    expect(item.hasReportedPayment).toBe(true);
    expect(item.paymentStatus).toBe('UNPAID');
    expect(item.reservationExpiresAt).toBeTruthy();
  });
});
