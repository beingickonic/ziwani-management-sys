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
      totalMinor: 75000, // Customer pays transport directly to rider/carrier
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

    // WORKER denied (403) on all /api/orders endpoints in Phase 4C.4
    expect((await w.get('/api/orders')).status).toBe(403);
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
    expect(
      (
        await a.patch(`/api/orders/${ord3.id}/status`).send({
          toStatus: 'READY_FOR_DISPATCH',
          paymentOverride: true,
          paymentOverrideReason: 'Cash on pickup approved',
        })
      ).status,
    ).toBe(200);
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

describe('Phase 4C.4 Admin Order Handling & Manual Payment Verification', () => {
  async function setup4c4Fixture() {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const dispatcher = await makeUser({ role: 'DISPATCHER' });
    const worker = await makeUser({ role: 'WORKER' });
    const cust = await makeUser({ role: 'CUSTOMER' });

    const a = await signInAgent(admin.email);
    const m = await signInAgent(manager.email);
    const d = await signInAgent(dispatcher.email);
    const w = await signInAgent(worker.email);
    const c = await signInAgent(cust.email);

    const zone = (await a.post('/api/delivery-zones').send({ name: 'Meru Town', feeMinor: 10000 })).body.zone;
    const prod = (
      await a.post('/api/products').send({
        sku: 'ADMIN-4C4',
        name: 'Broiler Pack',
        category: 'POULTRY',
        saleUnitLabel: 'Pack',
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
      idempotencyKey: `alloc-4c4-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      reason: 'Stock',
    });

    return { a, m, d, w, c, cust, zone, prod };
  }

  it('lists orders with waiting-for-action priority, paymentReported filter, and search', async () => {
    const { a, c, prod } = await setup4c4Fixture();

    // Order 1: confirmed
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord1 = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'list-ord-1',
      })
    ).body.order;
    await a.patch(`/api/orders/${ord1.id}/status`).send({ toStatus: 'CONFIRMED' });

    // Order 2: requested + payment reported
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord2 = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'list-ord-2',
      })
    ).body.order;
    await c.post(`/api/orders/mine/${ord2.id}/report-payment`).send({
      transactionCode: 'REP1234567',
      amountMinor: 45000,
      idempotencyKey: 'list-rep-2',
    });

    const list = await a.get('/api/orders');
    expect(list.status).toBe(200);
    expect(list.body.items[0].id).toBe(ord2.id);

    const reportedOnly = await a.get('/api/orders?paymentReported=true');
    expect(reportedOnly.status).toBe(200);
    expect(reportedOnly.body.items).toHaveLength(1);
    expect(reportedOnly.body.items[0].id).toBe(ord2.id);
  });

  it('enforces WORKER 403 on all order endpoints', async () => {
    const { w, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'worker-403-ord',
      })
    ).body.order;

    expect((await w.get('/api/orders')).status).toBe(403);
    expect((await w.get(`/api/orders/${ord.id}`)).status).toBe(403);
    expect((await w.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' })).status).toBe(403);
    expect((await w.post(`/api/orders/${ord.id}/payments`).send({ method: 'CASH', amountMinor: 45000, idempotencyKey: 'w-pay-1' })).status).toBe(403);
    expect((await w.post(`/api/orders/${ord.id}/payments/1/verify`).send({})).status).toBe(403);
    expect((await w.post(`/api/orders/${ord.id}/payments/1/reject`).send({ reason: 'No' })).status).toBe(403);
  });

  it('restricts DISPATCHER to Dispatched/Delivered + deliveryNote, masks M-Pesa codes, and blocks forbidden actions', async () => {
    const { a, d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'disp-ord-1',
      })
    ).body.order;
    const rep = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'DISP998877',
      amountMinor: 45000,
      idempotencyKey: 'disp-rep-1',
    });
    const payId = rep.body.order.payments[0].id;

    // Dispatcher sees masked M-Pesa code
    const dView = await d.get(`/api/orders/${ord.id}`);
    expect(dView.status).toBe(200);
    expect(dView.body.order.payments[0].externalRef).toBe('******8877');

    // Forbidden actions for DISPATCHER -> 403 each
    expect((await d.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' })).status).toBe(403);
    expect((await d.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CANCELLED', reason: 'Nope' })).status).toBe(403);
    expect((await d.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({})).status).toBe(403);
    expect((await d.post(`/api/orders/${ord.id}/payments/${payId}/reject`).send({ reason: 'No' })).status).toBe(403);
    expect((await d.post(`/api/orders/${ord.id}/payments`).send({ method: 'CASH', amountMinor: 45000, idempotencyKey: 'disp-cash' })).status).toBe(403);

    // Admin confirms and verifies payment; Dispatcher marks DISPATCHED with note and DELIVERED
    await a.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({ amountReceivedMinor: 45000 });
    await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' });
    const dispRes = await d.patch(`/api/orders/${ord.id}/status`).send({
      toStatus: 'DISPATCHED',
      deliveryNote: 'Ready at farm gate',
    });
    expect(dispRes.status).toBe(200);
    expect(dispRes.body.order.delivery).toBeNull();
    expect(
      dispRes.body.order.statusHistory.some((h: { reason: string | null }) => h.reason === 'Ready at farm gate'),
    ).toBe(true);

    const delRes = await d.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'DELIVERED' });
    expect(delRes.status).toBe(200);
    expect(delRes.body.order.status).toBe('DELIVERED');
  });

  it('blocks DISPATCHER from confirming an order (403)', async () => {
    const { d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'disp-forbid-confirm',
      })
    ).body.order;
    expect((await d.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' })).status).toBe(403);
  });

  it('blocks DISPATCHER from declining a pending order (403)', async () => {
    const { d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'disp-forbid-decline',
      })
    ).body.order;
    expect(
      (await d.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CANCELLED', reason: 'Decline attempt' })).status,
    ).toBe(403);
  });

  it('blocks DISPATCHER from cancelling a confirmed order (403)', async () => {
    const { a, d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'disp-forbid-cancel',
      })
    ).body.order;
    await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' });
    expect(
      (await d.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CANCELLED', reason: 'Cancel attempt' })).status,
    ).toBe(403);
  });

  it('blocks DISPATCHER from verifying a reported payment (403)', async () => {
    const { d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'disp-forbid-verify',
      })
    ).body.order;
    const rep = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'DISP112233',
      amountMinor: 45000,
      idempotencyKey: 'disp-forbid-verify-rep',
    });
    const payId = rep.body.order.payments[0].id;
    expect((await d.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({})).status).toBe(403);
  });

  it('blocks DISPATCHER from rejecting a reported payment (403)', async () => {
    const { d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'disp-forbid-reject',
      })
    ).body.order;
    const rep = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'DISP445566',
      amountMinor: 45000,
      idempotencyKey: 'disp-forbid-reject-rep',
    });
    const payId = rep.body.order.payments[0].id;
    expect((await d.post(`/api/orders/${ord.id}/payments/${payId}/reject`).send({ reason: 'No' })).status).toBe(403);
  });

  it('blocks DISPATCHER from recording an in-person payment (403)', async () => {
    const { d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'disp-forbid-rec',
      })
    ).body.order;
    expect(
      (
        await d
          .post(`/api/orders/${ord.id}/payments`)
          .send({ method: 'CASH', amountMinor: 45000, idempotencyKey: 'disp-forbid-rec-pay' })
      ).status,
    ).toBe(403);
  });

  it('blocks dispatch and handover for UNPAID orders (409)', async () => {
    const { a, d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'gate-unpaid-ord',
      })
    ).body.order;
    await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' });

    expect((await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'READY_FOR_DISPATCH' })).status).toBe(409);
    expect((await d.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'DISPATCHED' })).status).toBe(409);
  });

  it('blocks dispatch and handover for PARTIALLY_PAID orders (409)', async () => {
    const { a, d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 }); // 90000
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'gate-part-ord',
      })
    ).body.order;
    await a.post(`/api/orders/${ord.id}/payments`).send({
      method: 'CASH',
      amountMinor: 40000,
      idempotencyKey: 'gate-part-pay',
    });
    await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' });

    expect((await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'READY_FOR_DISPATCH' })).status).toBe(409);
    expect((await d.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'DISPATCHED' })).status).toBe(409);
  });

  it('allows dispatch and handover for PAID orders', async () => {
    const { a, d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'gate-paid-ord',
      })
    ).body.order;
    await a.post(`/api/orders/${ord.id}/payments`).send({
      method: 'CASH',
      amountMinor: 45000,
      idempotencyKey: 'gate-paid-pay',
    });
    await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' });
    expect((await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'READY_FOR_DISPATCH' })).status).toBe(200);
    expect((await d.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'DELIVERED' })).status).toBe(200);
  });

  it('allows ADMIN and MANAGER to override payment-before-dispatch with a written reason and writes an audit log', async () => {
    const { a, m, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'gate-override-ord',
      })
    ).body.order;
    await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' });

    // Missing reason -> 400
    expect(
      (
        await a.patch(`/api/orders/${ord.id}/status`).send({
          toStatus: 'DISPATCHED',
          paymentOverride: true,
        })
      ).status,
    ).toBe(400);

    const ov1 = await a.patch(`/api/orders/${ord.id}/status`).send({
      toStatus: 'DISPATCHED',
      paymentOverride: true,
      paymentOverrideReason: 'Approved credit customer',
    });
    expect(ov1.status).toBe(200);

    const ov2 = await m.patch(`/api/orders/${ord.id}/status`).send({
      toStatus: 'DELIVERED',
      paymentOverride: true,
      paymentOverrideReason: 'Manager approved collection on invoice',
    });
    expect(ov2.status).toBe(200);

    const audits = await prisma.auditLog.findMany({
      where: { entity: 'Order', entityId: String(ord.id), action: 'ORDER_DISPATCH_PAYMENT_OVERRIDE' },
    });
    expect(audits).toHaveLength(2);
    expect(audits.some((x) => x.detail?.includes('Approved credit customer'))).toBe(true);
  });

  it('rejects payment-before-dispatch override for DISPATCHER (403)', async () => {
    const { a, d, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'gate-disp-override-ord',
      })
    ).body.order;
    await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' });

    const res = await d.patch(`/api/orders/${ord.id}/status`).send({
      toStatus: 'DISPATCHED',
      paymentOverride: true,
      paymentOverrideReason: 'Dispatcher trying to override',
    });
    expect(res.status).toBe(403);
  });

  it('verifies partial payment using amountReceivedMinor and sets PARTIALLY_PAID', async () => {
    const { a, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 }); // 90000
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'sep-part-ord',
      })
    ).body.order;
    const rep = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'SEPPART123',
      amountMinor: 45000,
      idempotencyKey: 'sep-part-rep',
    });
    const payId = rep.body.order.payments[0].id;
    const ver = await a.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({ amountReceivedMinor: 40000 });
    expect(ver.status).toBe(200);
    expect(ver.body.order.paymentStatus).toBe('PARTIALLY_PAID');
    expect(ver.body.order.verifiedPaidMinor).toBe(40000);
    expect(ver.body.order.overpaidMinor).toBe(0);
  });

  it('verifies exact payment using amountReceivedMinor, sets PAID, and writes masked audits and notifications', async () => {
    const { a, c, cust, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 }); // 45000
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'sep-exact-ord',
      })
    ).body.order;
    const rep = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'SEPEXACT99',
      amountMinor: 45000,
      idempotencyKey: 'sep-exact-rep',
    });
    const payId = rep.body.order.payments[0].id;
    const ver = await a.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({ amountReceivedMinor: 45000 });
    expect(ver.status).toBe(200);
    expect(ver.body.order.paymentStatus).toBe('PAID');
    expect(ver.body.order.verifiedPaidMinor).toBe(45000);
    expect(ver.body.order.overpaidMinor).toBe(0);

    const audits = await prisma.auditLog.findMany({ where: { entity: 'Order', entityId: String(ord.id) } });
    expect(audits.some((x) => x.action === 'PAYMENT_VERIFIED' && x.detail?.includes('******CT99'))).toBe(true);
    expect(audits.every((x) => !x.detail?.includes('SEPEXACT99'))).toBe(true);

    const notifs = await prisma.notification.findMany({ where: { userId: cust.user.id } });
    expect(notifs.some((n) => n.type === 'PAYMENT_VERIFIED')).toBe(true);
    expect(notifs.every((n) => !(n.body ?? '').includes('SEPEXACT99'))).toBe(true);
  });

  it('records overpayment as PAID with overpaidMinor greater than zero', async () => {
    const { a, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 }); // 45000
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'sep-over-ord',
      })
    ).body.order;
    const over = await a.post(`/api/orders/${ord.id}/payments`).send({
      method: 'CASH',
      amountMinor: 55000,
      idempotencyKey: 'sep-over-cash',
    });
    expect(over.status).toBe(201);
    expect(over.body.order.paymentStatus).toBe('PAID');
    expect(over.body.order.verifiedPaidMinor).toBe(55000);
    expect(over.body.order.overpaidMinor).toBe(10000);
  });

  it('handles concurrent parallel payment verification idempotently with one effect', async () => {
    const { a, m, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'sep-conc-ord',
      })
    ).body.order;
    const rep = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'SEPCONC777',
      amountMinor: 45000,
      idempotencyKey: 'sep-conc-rep',
    });
    const payId = rep.body.order.payments[0].id;

    const [v1, v2] = await Promise.all([
      a.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({ amountReceivedMinor: 45000 }),
      m.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({ amountReceivedMinor: 45000 }),
    ]);
    expect(v1.status).toBe(200);
    expect(v2.status).toBe(200);
    expect(v1.body.deduplicated !== v2.body.deduplicated).toBe(true);
    const paidRows = await prisma.paymentTransaction.findMany({ where: { orderId: ord.id, status: 'VERIFIED' } });
    expect(paidRows).toHaveLength(1);
  });

  it('verifies partial, exact, and over payments with amountReceivedMinor, concurrent idempotency, and masked notifications/audits', async () => {
    const { a, m, c, cust, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 }); // total 90000
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'pay-multi-ord',
      })
    ).body.order;

    // Report 1: customer reports 45000, admin verifies 40000 -> PARTIALLY_PAID
    const r1 = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'PART112233',
      amountMinor: 45000,
      idempotencyKey: 'pay-part-1',
    });
    const p1Id = r1.body.order.payments[0].id;

    // Concurrent parallel verify requests -> one effect, both succeed
    const [v1a, v1b] = await Promise.all([
      a.post(`/api/orders/${ord.id}/payments/${p1Id}/verify`).send({ amountReceivedMinor: 40000 }),
      m.post(`/api/orders/${ord.id}/payments/${p1Id}/verify`).send({ amountReceivedMinor: 40000 }),
    ]);
    expect(v1a.status).toBe(200);
    expect(v1b.status).toBe(200);
    const verifiedOrder1 = v1a.body.deduplicated ? v1b.body.order : v1a.body.order;
    expect(verifiedOrder1.paymentStatus).toBe('PARTIALLY_PAID');
    expect(verifiedOrder1.verifiedPaidMinor).toBe(40000);
    expect(verifiedOrder1.overpaidMinor).toBe(0);

    // Report 2: exact remaining 50000 -> PAID
    const r2 = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'EXAC445566',
      amountMinor: 50000,
      idempotencyKey: 'pay-exact-2',
    });
    const p2Id = r2.body.order.payments.find((p: { externalRef: string }) => p.externalRef === 'EXAC445566').id;
    const v2 = await a.post(`/api/orders/${ord.id}/payments/${p2Id}/verify`).send({ amountReceivedMinor: 50000 });
    expect(v2.status).toBe(200);
    expect(v2.body.order.paymentStatus).toBe('PAID');
    expect(v2.body.order.verifiedPaidMinor).toBe(90000);
    expect(v2.body.order.overpaidMinor).toBe(0);

    // Overpayment via in-person payment -> PAID + overpaidMinor > 0
    const over = await a.post(`/api/orders/${ord.id}/payments`).send({
      method: 'CASH',
      amountMinor: 10000,
      idempotencyKey: 'pay-over-cash',
    });
    expect(over.status).toBe(201);
    expect(over.body.order.paymentStatus).toBe('PAID');
    expect(over.body.order.verifiedPaidMinor).toBe(100000);
    expect(over.body.order.overpaidMinor).toBe(10000);

    // Audit & notifications never expose full M-Pesa code
    const audits = await prisma.auditLog.findMany({ where: { entity: 'Order', entityId: String(ord.id) } });
    expect(audits.some((x) => x.action === 'PAYMENT_VERIFIED' && x.detail?.includes('******2233'))).toBe(true);
    expect(audits.every((x) => !x.detail?.includes('PART112233') && !x.detail?.includes('EXAC445566'))).toBe(true);

    const notifs = await prisma.notification.findMany({ where: { userId: cust.user.id } });
    expect(notifs.some((n) => n.type === 'PAYMENT_VERIFIED')).toBe(true);
    expect(notifs.every((n) => !(n.body ?? '').includes('PART112233') && !(n.body ?? '').includes('EXAC445566'))).toBe(true);
  });

  it('rejects reported payment with reason and blocks verifying/recording on EXPIRED or CANCELLED orders with 409', async () => {
    const { a, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'rej-exp-ord',
      })
    ).body.order;
    const rep = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'REJ1234567',
      amountMinor: 45000,
      idempotencyKey: 'rej-rep-1',
    });
    const payId = rep.body.order.payments[0].id;

    const rej = await a.post(`/api/orders/${ord.id}/payments/${payId}/reject`).send({
      reason: 'Code not found in M-Pesa statement',
    });
    expect(rej.status).toBe(200);
    expect(rej.body.order.payments[0].status).toBe('FAILED');
    expect(rej.body.order.paymentStatus).toBe('UNPAID');

    // Expire order -> verify & record return 409 "Order expired. Contact the customer."
    await prisma.order.update({ where: { id: ord.id }, data: { status: 'EXPIRED' } });
    const vExp = await a.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({});
    expect(vExp.status).toBe(409);
    expect(vExp.body.error).toBe('Order expired. Contact the customer.');

    const rExp = await a.post(`/api/orders/${ord.id}/payments`).send({
      method: 'CASH',
      amountMinor: 45000,
      idempotencyKey: 'exp-cash-1',
    });
    expect(rExp.status).toBe(409);
    expect(rExp.body.error).toBe('Order expired. Contact the customer.');
  });

  it('requires refundArranged when declining order with verified payment, and consumes stock once on DELIVERED for both pickup and delivery', async () => {
    const { a, c, zone, prod } = await setup4c4Fixture();

    // 1) Order with verified payment cannot be cancelled without refundArranged
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    const ordPaid = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'refund-req-ord',
      })
    ).body.order;
    await a.post(`/api/orders/${ordPaid.id}/payments`).send({
      method: 'CASH',
      amountMinor: 90000,
      idempotencyKey: 'refund-req-pay',
    });

    expect(
      (
        await a.patch(`/api/orders/${ordPaid.id}/status`).send({
          toStatus: 'CANCELLED',
          reason: 'Customer asked to cancel',
        })
      ).status,
    ).toBe(400);

    const cancelOk = await a.patch(`/api/orders/${ordPaid.id}/status`).send({
      toStatus: 'CANCELLED',
      reason: 'Customer asked to cancel',
      refundArranged: true,
    });
    expect(cancelOk.status).toBe(200);
    expect(cancelOk.body.order.payments).toHaveLength(1);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).reservedUnits).toBe(0);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: prod.id } })).availableUnits).toBe(20);

    // 2) Delivery & Pickup fulfilment both consume reserved stock exactly once at DELIVERED
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 3 });
    const ordDeliv = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'MPESA_MANUAL',
        deliveryZoneId: zone.id,
        deliveryAddress: 'Meru Road',
        deliveryPhone: '+254700111222',
        idempotencyKey: 'fulfil-deliv-ord',
      })
    ).body.order;
    await a.post(`/api/orders/${ordDeliv.id}/payments`).send({
      method: 'CASH',
      amountMinor: ordDeliv.totalMinor,
      idempotencyKey: 'fulfil-deliv-pay',
    });
    await a.patch(`/api/orders/${ordDeliv.id}/status`).send({ toStatus: 'CONFIRMED' });
    await a.patch(`/api/orders/${ordDeliv.id}/status`).send({ toStatus: 'DISPATCHED' });
    const delivered = await a.patch(`/api/orders/${ordDeliv.id}/status`).send({ toStatus: 'DELIVERED' });
    expect(delivered.status).toBe(200);

    const afterProd = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(afterProd.availableUnits).toBe(17);
    expect(afterProd.reservedUnits).toBe(0);

    // Repeating DELIVERED or cancelling afterward is blocked (409) and does not consume/release twice
    expect((await a.patch(`/api/orders/${ordDeliv.id}/status`).send({ toStatus: 'DELIVERED' })).status).toBe(409);
    expect(
      (
        await a.patch(`/api/orders/${ordDeliv.id}/status`).send({
          toStatus: 'CANCELLED',
          reason: 'Too late',
        })
      ).status,
    ).toBe(409);
    const stillProd = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(stillProd.availableUnits).toBe(17);
    expect(stillProd.reservedUnits).toBe(0);
  });

  it('prevents repeating DELIVERED or cancelling after DELIVERED from consuming or releasing stock a second time', async () => {
    const { a, c, prod } = await setup4c4Fixture();
    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'repeat-deliv-ord',
      })
    ).body.order;
    await a.post(`/api/orders/${ord.id}/payments`).send({
      method: 'CASH',
      amountMinor: ord.totalMinor,
      idempotencyKey: 'repeat-deliv-pay',
    });
    await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' });
    await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'READY_FOR_DISPATCH' });
    expect((await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'DELIVERED' })).status).toBe(200);

    const midProd = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(midProd.availableUnits).toBe(18);
    expect(midProd.reservedUnits).toBe(0);

    expect((await a.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'DELIVERED' })).status).toBe(409);
    expect(
      (
        await a.patch(`/api/orders/${ord.id}/status`).send({
          toStatus: 'CANCELLED',
          reason: 'Post delivery cancel',
          refundArranged: true,
        })
      ).status,
    ).toBe(409);

    const endProd = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(endProd.availableUnits).toBe(18);
    expect(endProd.reservedUnits).toBe(0);
    const movements = await prisma.productAllocationMovement.findMany({ where: { orderId: ord.id } });
    expect(movements).toHaveLength(1);
  });
});

describe('Phase 4C.5 Pochi la Biashara & payerPhone', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup4c5Order() {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const dispatcher = await makeUser({ role: 'DISPATCHER' });
    const worker = await makeUser({ role: 'WORKER' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const otherCust = await makeUser({ role: 'CUSTOMER' });

    const a = await signInAgent(admin.email);
    const m = await signInAgent(manager.email);
    const d = await signInAgent(dispatcher.email);
    const w = await signInAgent(worker.email);
    const c = await signInAgent(cust.email);
    const oc = await signInAgent(otherCust.email);

    const prod = (
      await a.post('/api/products').send({
        sku: 'POCHI-EGG-1',
        name: 'Broiler 4C5',
        category: 'POULTRY',
        saleUnitLabel: 'Bird',
        baseUnitType: 'BIRDS',
        unitPriceMinor: 45000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;
    await a.post(`/api/products/${prod.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 10,
      movementDate: '2026-12-15',
      idempotencyKey: '4c5-alloc',
      reason: 'Stock',
    });

    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: '4c5-order-1',
      })
    ).body.order;

    return { a, m, d, w, c, oc, cust, ord };
  }

  it('normalises valid Kenyan mobile payerPhone formats and rejects invalid ones with 400', async () => {
    const { c, ord } = await setup4c5Order();

    expect(
      (
        await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
          transactionCode: 'BADPHON001',
          amountMinor: 45000,
          payerPhone: '0812345678',
          idempotencyKey: '4c5-bad-phone-1',
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
          transactionCode: 'BADPHON002',
          amountMinor: 45000,
          payerPhone: '+254201234567',
          idempotencyKey: '4c5-bad-phone-2',
        })
      ).status,
    ).toBe(400);

    const r1 = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'GOODPHN001',
      amountMinor: 45000,
      payerPhone: '0728 097 596',
      idempotencyKey: '4c5-good-phone-1',
    });
    expect(r1.status).toBe(201);
    expect(r1.body.order.payments[0].payerPhone).toBe('254728097596');

    const r2 = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'GOODPHN002',
      amountMinor: 45000,
      payerPhone: '+254 110 123 456',
      idempotencyKey: '4c5-good-phone-2',
    });
    expect(r2.status).toBe(201);
    expect(r2.body.order.payments[1].payerPhone).toBe('254110123456');
  });

  it('allows report-payment without payerPhone', async () => {
    const { c, ord } = await setup4c5Order();
    const res = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'NOPHONE001',
      amountMinor: 45000,
      idempotencyKey: '4c5-no-phone',
    });
    expect(res.status).toBe(201);
    expect(res.body.order.payments[0].payerPhone).toBeNull();
  });

  it('exposes full payerPhone and code to ADMIN, MANAGER, and owning CUSTOMER, masks for DISPATCHER, blocks other customers (404) and WORKER (403)', async () => {
    const { a, m, d, w, c, oc, ord } = await setup4c5Order();
    await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'VISIBL0001',
      amountMinor: 45000,
      payerPhone: '0712345678',
      idempotencyKey: '4c5-vis-1',
    });

    const aDetail = await a.get(`/api/orders/${ord.id}`);
    expect(aDetail.body.order.payments[0].payerPhone).toBe('254712345678');
    expect(aDetail.body.order.payments[0].externalRef).toBe('VISIBL0001');

    const mList = await m.get('/api/orders');
    expect(mList.body.items[0].pendingPaymentCode).toBe('VISIBL0001');

    const dDetail = await d.get(`/api/orders/${ord.id}`);
    expect(dDetail.body.order.payments[0].payerPhone).toBe('*********678');
    expect(dDetail.body.order.payments[0].externalRef).toBe('******0001');

    const dList = await d.get('/api/orders');
    expect(dList.body.items[0].pendingPaymentCode).toBe('******0001');

    const cDetail = await c.get(`/api/orders/mine/${ord.id}`);
    expect(cDetail.body.order.payments[0].payerPhone).toBe('254712345678');

    expect((await oc.get(`/api/orders/mine/${ord.id}`)).status).toBe(404);
    expect((await w.get('/api/orders')).status).toBe(403);
    expect((await w.get(`/api/orders/${ord.id}`)).status).toBe(403);
  });

  it('masks payerPhone to last 3 digits in audit logs and never exposes full phone or code in notifications', async () => {
    const { a, c, cust, ord } = await setup4c5Order();
    const rep = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'AUDMASK999',
      amountMinor: 45000,
      payerPhone: '0798765432',
      idempotencyKey: '4c5-mask-1',
    });
    const payId = rep.body.order.payments[0].id;
    await a.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({ amountReceivedMinor: 45000 });

    const audits = await prisma.auditLog.findMany({ where: { entity: 'Order', entityId: String(ord.id) } });
    expect(audits.some((x) => x.action === 'PAYMENT_REPORTED' && x.detail?.includes('*********432'))).toBe(true);
    expect(audits.every((x) => !x.detail?.includes('254798765432') && !x.detail?.includes('AUDMASK999'))).toBe(true);

    const notifs = await prisma.notification.findMany({ where: { userId: cust.user.id } });
    expect(notifs.every((n) => !(n.body ?? '').includes('254798765432') && !(n.body ?? '').includes('AUDMASK999'))).toBe(
      true,
    );
  });

  it('returns 409 idempotency mismatch when replaying report-payment with a different payerPhone', async () => {
    const { c, ord } = await setup4c5Order();
    const first = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'IDEMPHN001',
      amountMinor: 45000,
      payerPhone: '0711111111',
      idempotencyKey: '4c5-idem-phone',
    });
    expect(first.status).toBe(201);

    const mismatch = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'IDEMPHN001',
      amountMinor: 45000,
      payerPhone: '0722222222',
      idempotencyKey: '4c5-idem-phone',
    });
    expect(mismatch.status).toBe(409);
  });
});

describe('Phase 6A Delivery Zones Checkout Guard', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('returns active zones with deliveryMode, excludes inactive zones for CUSTOMER, and blocks checkout on unconfigured fee zones', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);
    const c = await signInAgent(cust.email);

    const { importDeliveryZones } = await import('../scripts/import-delivery-zones');
    await importDeliveryZones({ nodeEnv: 'development', force: false });

    const custRes = await c.get('/api/delivery-zones');
    expect(custRes.status).toBe(200);
    // Only Chuka has a configured fee (15000); the 8 null-fee zones are hidden from CUSTOMER checkout
    expect(custRes.body.zones).toHaveLength(1);

    const chuka = custRes.body.zones[0];
    expect(chuka).toMatchObject({ name: 'Chuka', deliveryMode: 'PARCEL', feeMinor: 15000, isActive: true });

    // Deactivate Chuka -> excluded for CUSTOMER, still visible to ADMIN
    await a.patch(`/api/delivery-zones/${chuka.id}`).send({ isActive: false });
    const custAfterDeactivate = await c.get('/api/delivery-zones');
    expect(custAfterDeactivate.body.zones).toHaveLength(0);

    const adminZones = await a.get('/api/delivery-zones');
    expect(adminZones.body.zones).toHaveLength(9);

    // Checkout against an unconfigured zone (feeMinor = null) is rejected with 400
    const nkubu = adminZones.body.zones.find((z: { name: string }) => z.name === 'Nkubu');
    const prod = (
      await a.post('/api/products').send({
        sku: 'ZONE-CHK-1',
        name: 'Manure Pack',
        category: 'MANURE',
        saleUnitLabel: 'Bag',
        baseUnitType: 'UNITS',
        unitPriceMinor: 45000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;
    const allocRes = await a.post(`/api/products/${prod.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 5,
      movementDate: '2026-12-14',
      idempotencyKey: 'zone-chk-alloc',
      reason: 'Zone test stock',
    });
    expect(allocRes.status).toBe(201);
    const cartRes = await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    expect(cartRes.status).toBe(200);

    const badCheckout = await c.post('/api/orders').send({
      fulfilmentMethod: 'FARM_DELIVERY',
      paymentMethod: 'MPESA_MANUAL',
      deliveryZoneId: nkubu.id,
      deliveryAddress: 'Nkubu Stage',
      deliveryPhone: '+254712345678',
      idempotencyKey: 'zone-chk-unconfigured',
    });
    expect(badCheckout.status).toBe(400);
    expect(badCheckout.body.error).toMatch(/not configured yet/i);
  });

  it('prevents activating a delivery zone without a fee', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const a = await signInAgent(admin.email);
    const m = await signInAgent(manager.email);

    const activeNoFee = await a.post('/api/delivery-zones').send({
      name: 'Gitoro',
      deliveryMode: 'BODA',
      feeMinor: null,
      isActive: true,
    });
    expect(activeNoFee.status).toBe(400);

    const inactiveNoFee = await a.post('/api/delivery-zones').send({
      name: 'Gitoro',
      deliveryMode: 'BODA',
      description: 'Boda delivery to your door.',
      feeMinor: null,
      isActive: false,
    });
    expect(inactiveNoFee.status).toBe(201);

    const activateNoFee = await m.patch(`/api/delivery-zones/${inactiveNoFee.body.zone.id}`).send({ isActive: true });
    expect(activateNoFee.status).toBe(400);
  });

  it('hides delivery zones with no fee from customer checkout', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);
    const c = await signInAgent(cust.email);

    await a.post('/api/delivery-zones').send({
      name: 'Gitoro',
      deliveryMode: 'BODA',
      feeMinor: null,
      isActive: false,
    });

    const custZones = await c.get('/api/delivery-zones');
    expect(custZones.status).toBe(200);
    expect(custZones.body.zones).toHaveLength(0);
  });

  it('lets ADMIN and MANAGER rename a zone and enforces case-insensitive uniqueness', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const a = await signInAgent(admin.email);
    const m = await signInAgent(manager.email);

    const created = await a.post('/api/delivery-zones').send({
      name: 'Gitoro',
      deliveryMode: 'BODA',
      feeMinor: 20000,
      isActive: true,
    });
    expect(created.status).toBe(201);

    const renamed = await m.patch(`/api/delivery-zones/${created.body.zone.id}`).send({ name: 'Gitoro Area' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.zone.name).toBe('Gitoro Area');

    const dup = await a.post('/api/delivery-zones').send({
      name: 'gitoro area',
      feeMinor: 10000,
      isActive: true,
    });
    expect(dup.status).toBe(409);
  });

  it('lets ADMIN and MANAGER set a zone fee and activate it for checkout', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);
    const m = await signInAgent(manager.email);
    const c = await signInAgent(cust.email);

    const created = await a.post('/api/delivery-zones').send({
      name: 'Kithoka',
      deliveryMode: 'BODA',
      feeMinor: null,
      isActive: false,
    });
    expect(created.status).toBe(201);

    const updated = await m.patch(`/api/delivery-zones/${created.body.zone.id}`).send({
      feeMinor: 25000,
      isActive: true,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.zone).toMatchObject({ feeMinor: 25000, isActive: true });

    const custZones = await c.get('/api/delivery-zones');
    expect(custZones.body.zones).toHaveLength(1);
    expect(custZones.body.zones[0].name).toBe('Kithoka');
  });

  it('keeps DISPATCHER read-only on delivery zones', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const dispatcher = await makeUser({ role: 'DISPATCHER' });
    const a = await signInAgent(admin.email);
    const d = await signInAgent(dispatcher.email);

    const created = await a.post('/api/delivery-zones').send({
      name: 'Ruiri',
      feeMinor: 20000,
      isActive: true,
    });
    expect((await d.get('/api/delivery-zones')).status).toBe(200);
    expect((await d.post('/api/delivery-zones').send({ name: 'New', feeMinor: 10000 })).status).toBe(403);
    expect((await d.patch(`/api/delivery-zones/${created.body.zone.id}`).send({ feeMinor: 30000 })).status).toBe(403);
  });

  it('returns 403 for WORKER on all delivery zone endpoints', async () => {
    const worker = await makeUser({ role: 'WORKER' });
    const w = await signInAgent(worker.email);

    expect((await w.get('/api/delivery-zones')).status).toBe(403);
    expect((await w.post('/api/delivery-zones').send({ name: 'Nope', feeMinor: 10000 })).status).toBe(403);
    expect((await w.patch('/api/delivery-zones/1').send({ feeMinor: 10000 })).status).toBe(403);
  });
});
