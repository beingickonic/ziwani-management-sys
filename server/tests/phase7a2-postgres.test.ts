import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { ensureDefaultFinanceCategories } from '../src/services/finance.service';
import { app, makeUser, resetDb, signIn } from './helpers';

async function agentFor(role: 'ADMIN' | 'CUSTOMER', email?: string) {
  const u = await makeUser({ role, ...(email ? { email } : {}) });
  const s = await signIn(u.email);
  return {
    user: u.user,
    get: (url: string) => request(app).get(url).set('Cookie', s.cookie),
    post: (url: string) => request(app).post(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    put: (url: string) => request(app).put(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    patch: (url: string) => request(app).patch(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
  };
}

describe('Phase 7A-2 — PostgreSQL concurrency locking & case-insensitive search', () => {
  beforeEach(async () => {
    await resetDb();
    await ensureDefaultFinanceCategories();
  });

  it('prevents concurrent overselling across competing checkouts on PostgreSQL', async () => {
    const admin = await agentFor('ADMIN');
    const c1 = await agentFor('CUSTOMER');
    const c2 = await agentFor('CUSTOMER');

    const prod = (
      await admin.post('/api/products').send({
        sku: 'PG-LOCK-1',
        name: 'Layer Birds Pack',
        category: 'POULTRY',
        saleUnitLabel: 'Bird',
        baseUnitType: 'BIRDS',
        unitPriceMinor: 50_000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;

    await admin.post(`/api/products/${prod.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 5,
      movementDate: '2026-12-20',
      idempotencyKey: 'pg-lock-alloc-1',
      reason: 'Initial stock',
    });

    await c1.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 4 });
    await c2.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 4 });

    const [r1, r2] = await Promise.all([
      c1.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'pg-chk-1',
      }),
      c2.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'pg-chk-2',
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const after = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(after.availableUnits).toBe(5);
    expect(after.reservedUnits).toBe(4);
  });

  it('prevents concurrent supplier payments from exceeding outstanding balance on PostgreSQL', async () => {
    const admin = await agentFor('ADMIN');
    const sup = (await admin.post('/api/suppliers').send({ name: 'PG Lock Millers', category: 'FEED' })).body.supplier;

    await admin.post(`/api/suppliers/${sup.id}/deliveries`).send({
      deliveryDate: '2026-12-20',
      description: 'Layers mash',
      amountMinor: 100_000,
    });

    const [p1, p2] = await Promise.all([
      admin.post(`/api/suppliers/${sup.id}/payments`).send({
        paymentDate: '2026-12-20',
        amountMinor: 80_000,
        method: 'CASH',
      }),
      admin.post(`/api/suppliers/${sup.id}/payments`).send({
        paymentDate: '2026-12-20',
        amountMinor: 80_000,
        method: 'CASH',
      }),
    ]);

    const statuses = [p1.status, p2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const payments = await prisma.supplierPayment.findMany({ where: { supplierId: sup.id, voidedAt: null } });
    expect(payments).toHaveLength(1);
    expect(payments[0]!.amountMinor).toBe(80_000);
  });

  it('prevents concurrent payment verification from double-creating FinanceEntry rows on PostgreSQL', async () => {
    const admin = await agentFor('ADMIN');
    const cust = await agentFor('CUSTOMER');

    const ord = await prisma.order.create({
      data: {
        orderNumber: 'PG-VER-1',
        customerId: cust.user.id,
        status: 'PENDING_PAYMENT',
        paymentStatus: 'UNPAID',
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        subtotalMinor: 50_000,
        deliveryFeeMinor: 0,
        totalMinor: 50_000,
        idempotencyKey: 'pg-ver-ord-1',
      },
    });
    const pay = await prisma.paymentTransaction.create({
      data: {
        orderId: ord.id,
        method: 'MPESA_MANUAL',
        status: 'PENDING',
        amountMinor: 50_000,
        externalRef: 'PGVERIFY01',
        idempotencyKey: 'pg-ver-pay-1',
      },
    });

    const [v1, v2] = await Promise.all([
      admin.post(`/api/orders/${ord.id}/payments/${pay.id}/verify`).send({ amountReceivedMinor: 50_000 }),
      admin.post(`/api/orders/${ord.id}/payments/${pay.id}/verify`).send({ amountReceivedMinor: 50_000 }),
    ]);

    expect(v1.status).toBe(200);
    expect(v2.status).toBe(200);

    const entries = await prisma.financeEntry.findMany({
      where: { sourceType: 'ORDER_PAYMENT', sourceId: pay.id },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]!.amountMinor).toBe(50_000);
  });

  it('matches mixed-case search terms case-insensitively on PostgreSQL across products, suppliers, and houses', async () => {
    const admin = await agentFor('ADMIN');

    await admin.post('/api/products').send({
      sku: 'KIENY-01',
      name: 'Kienyeji Fresh Eggs',
      category: 'EGGS',
      saleUnitLabel: 'Tray',
      baseUnitType: 'EGG_PIECES',
      baseUnitsPerSaleUnit: 30,
      unitPriceMinor: 50_000,
      isActive: true,
      isCustomerVisible: true,
    });
    await admin.post('/api/suppliers').send({ name: 'Meru AgroFeeds Ltd', category: 'FEED' });
    await admin.post('/api/houses').send({ code: 'BRO-NORTH', name: 'North Broiler Barn', houseType: 'BROILER', capacity: 500 });

    const prodRes = await admin.get('/api/products?search=kIeNyEjI');
    expect(prodRes.status).toBe(200);
    expect(prodRes.body.products.some((p: { sku: string }) => p.sku === 'KIENY-01')).toBe(true);

    const supRes = await admin.get('/api/suppliers?search=aGrOfEeDs');
    expect(supRes.status).toBe(200);
    expect(supRes.body.items.some((s: { name: string }) => s.name === 'Meru AgroFeeds Ltd')).toBe(true);

    const houseRes = await admin.get('/api/houses?search=nOrTh%20bRoIlEr');
    expect(houseRes.status).toBe(200);
    expect(houseRes.body.items.some((h: { code: string }) => h.code === 'BRO-NORTH')).toBe(true);
  });

  it('prevents competing markDelivered and cancel calls from double-consuming stock on PostgreSQL', async () => {
    const admin = await agentFor('ADMIN');
    const cust = await agentFor('CUSTOMER');

    const zone = await prisma.deliveryZone.create({
      data: { name: 'PG Lock Zone', deliveryMode: 'BODA', feeMinor: 15_000, isActive: true },
    });
    const prod = (
      await admin.post('/api/products').send({
        sku: 'PG-DEL-1',
        name: 'Broiler Pack',
        category: 'POULTRY',
        saleUnitLabel: 'Bird',
        baseUnitType: 'BIRDS',
        unitPriceMinor: 60_000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;

    await admin.post(`/api/products/${prod.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 5,
      movementDate: '2026-12-20',
      idempotencyKey: 'pg-del-alloc-1',
      reason: 'Initial stock',
    });

    await cust.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 2 });
    const order = (
      await cust.post('/api/orders').send({
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'MPESA_MANUAL',
        deliveryZoneId: zone.id,
        deliveryAddress: 'Meru Town',
        deliveryPhone: '0712345678',
        idempotencyKey: 'pg-del-chk-1',
      })
    ).body.order;

    const payRes = await admin.post(`/api/orders/${order.id}/payments`).send({
      method: 'CASH',
      amountMinor: 120_000,
      idempotencyKey: 'pg-del-pay-1',
    });
    expect(payRes.status).toBe(201);
    const confirmRes = await admin.patch(`/api/orders/${order.id}/status`).send({ toStatus: 'CONFIRMED' });
    expect(confirmRes.status).toBe(200);

    const del = await prisma.delivery.findUniqueOrThrow({ where: { orderId: order.id } });
    const assignRes = await admin.post(`/api/deliveries/${del.id}/assign`).send({
      riderName: 'Rider Lock',
      riderPhone: '0722000111',
    });
    expect(assignRes.status).toBe(200);
    const startRes = await admin.post(`/api/deliveries/${del.id}/start`).send({});
    expect(startRes.status).toBe(200);

    const [d1, d2, cancelRes] = await Promise.all([
      admin.post(`/api/deliveries/${del.id}/deliver`).send({ recipientName: 'Customer A' }),
      admin.post(`/api/deliveries/${del.id}/deliver`).send({ recipientName: 'Customer B' }),
      admin.patch(`/api/orders/${order.id}/status`).send({
        toStatus: 'CANCELLED',
        reason: 'Competing cancel after dispatch, refund arranged',
        refundArranged: true,
      }),
    ]);

    expect([d1.status, d2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    expect(cancelRes.status).toBe(409);

    const afterProd = await prisma.product.findUniqueOrThrow({ where: { id: prod.id } });
    expect(afterProd.availableUnits).toBe(3);
    expect(afterProd.reservedUnits).toBe(0);

    const fulfilMovements = await prisma.productAllocationMovement.findMany({
      where: { productId: prod.id, orderId: order.id, movementType: 'DEALLOCATE_OUT' },
    });
    expect(fulfilMovements).toHaveLength(1);

    const afterOrder = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    const afterDel = await prisma.delivery.findUniqueOrThrow({ where: { id: del.id } });
    expect(afterOrder.status).toBe('DELIVERED');
    expect(afterDel.status).toBe('DELIVERED');
  });
});
