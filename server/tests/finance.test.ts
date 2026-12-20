import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import {
  backfillVerifiedOrderPaymentEntries,
  ensureDefaultFinanceCategories,
  recordOrderPaymentFinanceEntryInTx,
} from '../src/services/finance.service';
import { app, makeUser, resetDb, signIn } from './helpers';

async function signInAgent(email: string) {
  const s = await signIn(email);
  return {
    get: (url: string) => request(app).get(url).set('Cookie', s.cookie),
    post: (url: string) => request(app).post(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    put: (url: string) => request(app).put(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    patch: (url: string) => request(app).patch(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
  };
}

describe('Phase 5A Finance Backend', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('seeds default finance categories idempotently twice with zero duplicates and no demo data', async () => {
    await ensureDefaultFinanceCategories();
    await ensureDefaultFinanceCategories();
    const cats = await prisma.financeCategory.findMany({ orderBy: { name: 'asc' } });
    expect(cats).toHaveLength(9);
    expect(cats.map((c) => c.name)).toContain('Product sales');
    expect(cats.map((c) => c.name)).toContain('Feed purchases');
    expect(await prisma.financeEntry.count()).toBe(0);
    expect(await prisma.user.count()).toBe(0);
  });

  it('enforces ADMIN and MANAGER access and returns 403 for WORKER, DISPATCHER, DRIVER, and CUSTOMER on every finance endpoint', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const worker = await makeUser({ role: 'WORKER' });
    const dispatcher = await makeUser({ role: 'DISPATCHER' });
    const driver = await makeUser({ role: 'DRIVER' });
    const customer = await makeUser({ role: 'CUSTOMER' });

    const a = await signInAgent(admin.email);
    const m = await signInAgent(manager.email);
    expect((await a.get('/api/finance/categories')).status).toBe(200);
    expect((await m.get('/api/finance/summary')).status).toBe(200);

    for (const u of [worker, dispatcher, driver, customer]) {
      const ag = await signInAgent(u.email);
      expect((await ag.get('/api/finance/categories')).status).toBe(403);
      expect((await ag.post('/api/finance/categories').send({ name: 'X', type: 'INCOME' })).status).toBe(403);
      expect((await ag.patch('/api/finance/categories/1').send({ isActive: false })).status).toBe(403);
      expect((await ag.get('/api/finance/entries')).status).toBe(403);
      expect(
        (
          await ag.post('/api/finance/entries').send({
            entryDate: '2026-12-15',
            type: 'INCOME',
            categoryId: 1,
            amountMinor: 100,
            description: 'Nope',
          })
        ).status,
      ).toBe(403);
      expect((await ag.patch('/api/finance/entries/1').send({ description: 'Nope' })).status).toBe(403);
      expect((await ag.post('/api/finance/entries/1/void').send({ reason: 'Nope' })).status).toBe(403);
      expect((await ag.get('/api/finance/summary')).status).toBe(403);
    }
  });

  it('creates, edits, and voids manual finance entries, validates amountMinor > 0, and prevents category type changes once entries exist', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const a = await signInAgent(admin.email);

    const catRes = await a.post('/api/finance/categories').send({ name: 'Manure sales', type: 'INCOME' });
    expect(catRes.status).toBe(201);
    const catId = catRes.body.category.id;

    // Zero & negative rejected
    expect(
      (
        await a.post('/api/finance/entries').send({
          entryDate: '2026-12-15',
          type: 'INCOME',
          categoryId: catId,
          amountMinor: 0,
          description: 'Zero',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await a.post('/api/finance/entries').send({
          entryDate: '2026-12-15',
          type: 'INCOME',
          categoryId: catId,
          amountMinor: -500,
          description: 'Negative',
        })
      ).status,
    ).toBe(400);

    const createRes = await a.post('/api/finance/entries').send({
      entryDate: '2026-12-15',
      type: 'INCOME',
      categoryId: catId,
      amountMinor: 150000,
      description: 'Sold 10 bags manure',
    });
    expect(createRes.status).toBe(201);
    expect(createRes.body.entry.sourceType).toBeNull();
    const entryId = createRes.body.entry.id;

    // Type cannot change once category has entries
    expect((await a.patch(`/api/finance/categories/${catId}`).send({ type: 'EXPENSE' })).status).toBe(409);

    // Edit manual entry
    const editRes = await a.patch(`/api/finance/entries/${entryId}`).send({
      amountMinor: 175000,
      description: 'Sold 12 bags manure',
    });
    expect(editRes.status).toBe(200);
    expect(editRes.body.entry.amountMinor).toBe(175000);

    // Void entry
    const voidRes = await a.post(`/api/finance/entries/${entryId}/void`).send({ reason: 'Entered twice' });
    expect(voidRes.status).toBe(200);
    expect(voidRes.body.entry.voidReason).toBe('Entered twice');
    expect((await a.patch(`/api/finance/entries/${entryId}`).send({ description: 'After void' })).status).toBe(409);
  });

  it('blocks editing source-linked entries, enforces uniqueness by (sourceType, sourceId), and handles concurrent creation', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const a = await signInAgent(admin.email);

    const [r1, r2] = await Promise.all([
      prisma.$transaction((tx) =>
        recordOrderPaymentFinanceEntryInTx(tx, {
          paymentId: 901,
          orderNumber: 'ZWN-CONC-01',
          amountMinor: 45000,
          entryDate: new Date('2026-12-15T10:00:00Z'),
          actorId: admin.user.id,
        }),
      ),
      prisma.$transaction((tx) =>
        recordOrderPaymentFinanceEntryInTx(tx, {
          paymentId: 901,
          orderNumber: 'ZWN-CONC-01',
          amountMinor: 45000,
          entryDate: new Date('2026-12-15T10:00:00Z'),
          actorId: admin.user.id,
        }),
      ),
    ]);
    expect(r1.entryId).toBe(r2.entryId);

    const rows = await prisma.financeEntry.findMany({ where: { sourceType: 'ORDER_PAYMENT', sourceId: 901 } });
    expect(rows).toHaveLength(1);

    // Editing source-linked entry is blocked (409)
    expect((await a.patch(`/api/finance/entries/${r1.entryId}`).send({ amountMinor: 50000 })).status).toBe(409);
  });

  it('creates income entry on payment verify using verified amount (including overpayment), voids on reject, and restores on re-verify', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);
    const c = await signInAgent(cust.email);

    const prod = (
      await a.post('/api/products').send({
        sku: 'FIN-EGG-30',
        name: 'Broiler Bird',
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
      idempotencyKey: 'fin-alloc-1',
      reason: 'Stock',
    });

    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'fin-ord-1',
      })
    ).body.order;

    // Customer reports 45000, admin verifies 50000 (overpayment)
    const rep = await c.post(`/api/orders/mine/${ord.id}/report-payment`).send({
      transactionCode: 'FINPAY1234',
      amountMinor: 45000,
      idempotencyKey: 'fin-rep-1',
    });
    const payId = rep.body.order.payments[0].id;

    const v1 = await a.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({ amountReceivedMinor: 50000 });
    expect(v1.status).toBe(200);

    let entry = await prisma.financeEntry.findUniqueOrThrow({
      where: { sourceType_sourceId: { sourceType: 'ORDER_PAYMENT', sourceId: payId } },
    });
    expect(entry.amountMinor).toBe(50000);
    expect(entry.voidedAt).toBeNull();

    // Reject verified payment -> voids entry
    const rej = await a.post(`/api/orders/${ord.id}/payments/${payId}/reject`).send({ reason: 'Reversed by bank' });
    expect(rej.status).toBe(200);
    entry = await prisma.financeEntry.findUniqueOrThrow({
      where: { sourceType_sourceId: { sourceType: 'ORDER_PAYMENT', sourceId: payId } },
    });
    expect(entry.voidedAt).not.toBeNull();

    // Verify again -> restores same entry instead of inserting a duplicate
    const v2 = await a.post(`/api/orders/${ord.id}/payments/${payId}/verify`).send({ amountReceivedMinor: 45000 });
    expect(v2.status).toBe(200);
    const allForPay = await prisma.financeEntry.findMany({
      where: { sourceType: 'ORDER_PAYMENT', sourceId: payId },
    });
    expect(allForPay).toHaveLength(1);
    expect(allForPay[0]!.voidedAt).toBeNull();
    expect(allForPay[0]!.amountMinor).toBe(45000);
  });

  it('shows Order cancelled, refund arranged flag without auto-voiding income when an order with verified payment is cancelled', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);
    const c = await signInAgent(cust.email);

    const prod = (
      await a.post('/api/products').send({
        sku: 'FIN-CANCEL-1',
        name: 'Broiler Bird 2',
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
      quantityUnits: 5,
      movementDate: '2026-12-15',
      idempotencyKey: 'fin-can-alloc',
      reason: 'Stock',
    });

    await c.put('/api/cart/items').send({ productId: prod.id, quantityUnits: 1 });
    const ord = (
      await c.post('/api/orders').send({
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        idempotencyKey: 'fin-can-ord',
      })
    ).body.order;
    await a.post(`/api/orders/${ord.id}/payments`).send({
      method: 'CASH',
      amountMinor: 45000,
      idempotencyKey: 'fin-can-pay',
    });

    await a.patch(`/api/orders/${ord.id}/status`).send({
      toStatus: 'CANCELLED',
      reason: 'Customer cancelled',
      refundArranged: true,
    });

    const listRes = await a.get('/api/finance/entries?source=ORDER_PAYMENT');
    expect(listRes.status).toBe(200);
    expect(listRes.body.items).toHaveLength(1);
    expect(listRes.body.items[0].voidedAt).toBeNull();
    expect(listRes.body.items[0].orderCancelledRefundArranged).toBe(true);
  });

  it('runs backfillVerifiedOrderPaymentEntries idempotently with zero duplicates on repeated runs', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const order = await prisma.order.create({
      data: {
        orderNumber: 'ZWN-BACKFILL-1',
        customerId: cust.user.id,
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'CASH',
        subtotalMinor: 30000,
        deliveryFeeMinor: 0,
        totalMinor: 30000,
        idempotencyKey: 'bf-ord-1',
      },
    });
    await prisma.paymentTransaction.create({
      data: {
        orderId: order.id,
        method: 'CASH',
        status: 'VERIFIED',
        amountMinor: 30000,
        idempotencyKey: 'bf-pay-1',
        verifiedById: admin.user.id,
        verifiedAt: new Date('2026-12-10T09:00:00Z'),
      },
    });

    const first = await backfillVerifiedOrderPaymentEntries(admin.user.id);
    const second = await backfillVerifiedOrderPaymentEntries(admin.user.id);
    expect(first).toEqual({ scanned: 1, created: 1, alreadyPresent: 0 });
    expect(second).toEqual({ scanned: 1, created: 0, alreadyPresent: 1 });
    expect(await prisma.financeEntry.count()).toBe(1);
  });

  it('computes summary totals excluding voided entries, handles totals above 2,147,483,647 minor units, and groups Africa/Nairobi boundary timestamps accurately', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const a = await signInAgent(admin.email);
    await ensureDefaultFinanceCategories();
    const cats = await prisma.financeCategory.findMany();
    const salesCat = cats.find((c) => c.name === 'Product sales')!;
    const feedCat = cats.find((c) => c.name === 'Feed purchases')!;

    // Two large entries summing above 32-bit int max (2,147,483,647)
    await prisma.financeEntry.createMany({
      data: [
        {
          entryDate: new Date('2026-11-30T23:30:00.000Z'), // 2026-12-01 02:30 EAT -> December!
          type: 'INCOME',
          categoryId: salesCat.id,
          amountMinor: 1_500_000_000,
          description: 'Large batch 1',
          createdById: admin.user.id,
        },
        {
          entryDate: new Date('2026-12-01T00:30:00.000+03:00'), // 2026-11-30 21:30 UTC -> 2026-12-01 EAT -> December!
          type: 'INCOME',
          categoryId: salesCat.id,
          amountMinor: 1_000_000_000,
          description: 'Large batch 2',
          createdById: admin.user.id,
        },
        {
          entryDate: new Date('2026-11-30T20:30:00.000Z'), // 2026-11-30 23:30 EAT -> November!
          type: 'EXPENSE',
          categoryId: feedCat.id,
          amountMinor: 250_000,
          description: 'November feed',
          createdById: admin.user.id,
        },
        {
          entryDate: new Date('2026-12-10T10:00:00.000+03:00'),
          type: 'INCOME',
          categoryId: salesCat.id,
          amountMinor: 500_000,
          description: 'Voided income',
          createdById: admin.user.id,
          voidedAt: new Date(),
          voidedById: admin.user.id,
          voidReason: 'Mistake',
        },
      ],
    });

    const decSummary = await a.get('/api/finance/summary?from=2026-12-01&to=2026-12-31&year=2026');
    expect(decSummary.status).toBe(200);
    expect(decSummary.body.totalIncomeMinor).toBe(2_500_000_000);
    expect(decSummary.body.totalExpenseMinor).toBe(0);
    expect(decSummary.body.netProfitMinor).toBe(2_500_000_000);

    const novBucket = decSummary.body.monthlyByYear.find((m: { month: string }) => m.month === '2026-11');
    const decBucket = decSummary.body.monthlyByYear.find((m: { month: string }) => m.month === '2026-12');
    expect(novBucket.expenseMinor).toBe(250_000);
    expect(decBucket.incomeMinor).toBe(2_500_000_000);
  });

  it('refuses direct void of an ORDER_PAYMENT finance entry with 409 "Void or reject the payment from the order instead."', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const a = await signInAgent(admin.email);
    await ensureDefaultFinanceCategories();
    const salesCat = await prisma.financeCategory.findUniqueOrThrow({ where: { name: 'Product sales' } });

    const entry = await prisma.financeEntry.create({
      data: {
        entryDate: new Date(),
        type: 'INCOME',
        categoryId: salesCat.id,
        amountMinor: 50_000,
        description: 'Order payment entry',
        sourceType: 'ORDER_PAYMENT',
        sourceId: 9901,
        createdById: admin.user.id,
      },
    });

    const res = await a.post(`/api/finance/entries/${entry.id}/void`).send({ reason: 'Try direct void' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Void or reject the payment from the order instead.');

    const after = await prisma.financeEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(after.voidedAt).toBeNull();
  });

  it('still voids an ORDER_PAYMENT finance entry when the payment is rejected through the order payment-reject path', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const cust = await makeUser({ role: 'CUSTOMER' });
    const a = await signInAgent(admin.email);

    const ord = await prisma.order.create({
      data: {
        orderNumber: 'ZWN-REJ-PATH-1',
        customerId: cust.user.id,
        status: 'PENDING_PAYMENT',
        paymentStatus: 'UNPAID',
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        subtotalMinor: 45_000,
        deliveryFeeMinor: 0,
        totalMinor: 45_000,
        idempotencyKey: 'ord-rej-path-key-1',
      },
    });
    const pay = await prisma.paymentTransaction.create({
      data: {
        orderId: ord.id,
        amountMinor: 45_000,
        method: 'MPESA_MANUAL',
        status: 'PENDING',
        externalRef: 'REJPATH01A',
        idempotencyKey: 'rej-path-key-1',
      },
    });

    const vRes = await a
      .post(`/api/orders/${ord.id}/payments/${pay.id}/verify`)
      .send({ amountReceivedMinor: 45_000 });
    expect(vRes.status).toBe(200);

    const rejRes = await a
      .post(`/api/orders/${ord.id}/payments/${pay.id}/reject`)
      .send({ reason: 'Reversed after verification' });
    expect(rejRes.status).toBe(200);

    const entry = await prisma.financeEntry.findUniqueOrThrow({
      where: { sourceType_sourceId: { sourceType: 'ORDER_PAYMENT', sourceId: pay.id } },
    });
    expect(entry.voidedAt).not.toBeNull();
    expect(entry.voidReason).toContain('Reversed after verification');
  });

  it('enforces PostgreSQL INT4 max (2,147,483,647) on POST /api/finance/entries', async () => {
    await ensureDefaultFinanceCategories();
    const admin = await makeUser({ role: 'ADMIN' });
    const a = await signInAgent(admin.email);
    const salesCat = await prisma.financeCategory.findUniqueOrThrow({ where: { name: 'Product sales' } });

    const okRes = await a.post('/api/finance/entries').send({
      entryDate: '2026-12-15',
      type: 'INCOME',
      categoryId: salesCat.id,
      amountMinor: 2_147_483_647,
      description: 'Exact INT4 max',
    });
    expect(okRes.status).toBe(201);
    expect(okRes.body.entry.amountMinor).toBe(2_147_483_647);

    const overRes = await a.post('/api/finance/entries').send({
      entryDate: '2026-12-15',
      type: 'INCOME',
      categoryId: salesCat.id,
      amountMinor: 2_147_483_648,
      description: 'Over INT4 max',
    });
    expect(overRes.status).toBe(400);
    expect(overRes.body.error).toContain('Amount exceeds maximum limit');
  });
});
