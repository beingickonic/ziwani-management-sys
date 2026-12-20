import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import {
  ensureDefaultFinanceCategories,
  recordSupplierPaymentFinanceEntryInTx,
  toNairobiDateString,
} from '../src/services/finance.service';
import { app, makeUser, resetDb, signIn } from './helpers';

function shiftDays(dateStr: string, deltaDays: number): string {
  const dt = new Date(`${dateStr}T12:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

async function makeAuthedAgent(role: 'ADMIN' | 'MANAGER' | 'WORKER' | 'DISPATCHER' | 'DRIVER' | 'CUSTOMER') {
  const u = await makeUser({ role });
  const s = await signIn(u.email);
  const req = {
    get: (url: string) => request(app).get(url).set('Cookie', s.cookie),
    post: (url: string) => request(app).post(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    patch: (url: string) => request(app).patch(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    del: (url: string) => request(app).delete(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
  };
  return { user: u.user, req };
}

async function createSupplierAndDelivery(
  adminReq: Awaited<ReturnType<typeof makeAuthedAgent>>['req'],
  opts: {
    name?: string;
    category?: 'FEED' | 'MEDICATION' | 'EQUIPMENT' | 'CHICKS' | 'OTHER';
    amountMinor?: number;
    deliveryDate?: string;
    rating?: number;
  } = {},
) {
  const today = toNairobiDateString(new Date());
  const supRes = await adminReq.post('/api/suppliers').send({
    name: opts.name ?? 'Meru Millers',
    category: opts.category ?? 'FEED',
    phone: '0712345678',
  });
  expect(supRes.status).toBe(201);
  const supplierId = supRes.body.supplier.id as number;

  const delRes = await adminReq.post(`/api/suppliers/${supplierId}/deliveries`).send({
    deliveryDate: opts.deliveryDate ?? today,
    reference: 'INV-001',
    description: 'Layers mash delivery',
    amountMinor: opts.amountMinor ?? 100_000,
    ...(opts.rating !== undefined ? { rating: opts.rating } : {}),
  });
  expect(delRes.status).toBe(201);
  return { supplierId, deliveryId: delRes.body.delivery.id as number, today };
}

describe('Phase 5B — Suppliers, Deliveries, Payments & Statements', () => {
  beforeEach(async () => {
    await resetDb();
    await ensureDefaultFinanceCategories();
  });

  it('allows ADMIN and MANAGER and returns 403 for WORKER, DISPATCHER, DRIVER, and CUSTOMER across all supplier endpoints (and 401 unauthenticated)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const manager = await makeAuthedAgent('MANAGER');
    const worker = await makeAuthedAgent('WORKER');
    const dispatcher = await makeAuthedAgent('DISPATCHER');
    const driver = await makeAuthedAgent('DRIVER');
    const customer = await makeAuthedAgent('CUSTOMER');

    const { supplierId, deliveryId, today } = await createSupplierAndDelivery(admin.req);
    const payRes = await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 20_000,
      method: 'MPESA',
    });
    const paymentId = payRes.body.payment.id as number;

    expect((await manager.req.get('/api/suppliers')).status).toBe(200);
    expect((await manager.req.get(`/api/suppliers/${supplierId}`)).status).toBe(200);
    expect((await request(app).get('/api/suppliers')).status).toBe(401);

    const endpoints: Array<[method: 'get' | 'post' | 'patch', url: string, body?: object]> = [
      ['get', '/api/suppliers'],
      ['post', '/api/suppliers', { name: 'Blocked', category: 'FEED' }],
      ['get', `/api/suppliers/${supplierId}`],
      ['patch', `/api/suppliers/${supplierId}`, { notes: 'no' }],
      ['post', `/api/suppliers/${supplierId}/deactivate`, {}],
      ['post', `/api/suppliers/${supplierId}/reactivate`, {}],
      ['get', `/api/suppliers/${supplierId}/deliveries`],
      ['post', `/api/suppliers/${supplierId}/deliveries`, { deliveryDate: today, description: 'Test', amountMinor: 100 }],
      ['patch', `/api/suppliers/${supplierId}/deliveries/${deliveryId}`, { notes: 'no' }],
      ['post', `/api/suppliers/${supplierId}/deliveries/${deliveryId}/void`, { reason: 'no access' }],
      ['get', `/api/suppliers/${supplierId}/payments`],
      ['post', `/api/suppliers/${supplierId}/payments`, { paymentDate: today, amountMinor: 100, method: 'CASH' }],
      ['post', `/api/suppliers/${supplierId}/payments/${paymentId}/void`, { reason: 'no access' }],
      ['get', `/api/suppliers/${supplierId}/statement`],
      ['get', `/api/suppliers/${supplierId}/statement.csv`],
    ];

    for (const actor of [worker, dispatcher, driver, customer]) {
      for (const [method, url, body] of endpoints) {
        const res = body ? await actor.req[method](url).send(body) : await actor.req[method](url);
        expect(res.status).toBe(403);
      }
    }
  });

  it('creates a supplier with audit log and returns zero balance', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const res = await admin.req.post('/api/suppliers').send({
      name: '  Unga   Farm Feeds  ',
      category: 'FEED',
      contactPerson: 'Jane Mwangi',
      phone: '0722 333 444',
      email: 'Orders@Unga.co.ke',
      address: 'Meru Town',
      notes: 'Weekly supply',
    });
    expect(res.status).toBe(201);
    expect(res.body.supplier.name).toBe('Unga Farm Feeds');
    expect(res.body.supplier.phone).toBe('254722333444');
    expect(res.body.supplier.email).toBe('orders@unga.co.ke');
    expect(res.body.supplier.outstandingBalanceMinor).toBe(0);
    expect(res.body.supplier.isActive).toBe(true);

    const log = await prisma.auditLog.findFirst({
      where: { action: 'SUPPLIER_CREATED', entityId: String(res.body.supplier.id) },
    });
    expect(log).not.toBeNull();
  });

  it('edits a supplier and writes an audit log entry', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const created = await admin.req.post('/api/suppliers').send({
      name: 'VetCare Kenya',
      category: 'MEDICATION',
    });
    const id = created.body.supplier.id as number;

    const res = await admin.req.patch(`/api/suppliers/${id}`).send({
      name: 'VetCare East Africa',
      contactPerson: 'Dr. Kamau',
      category: 'EQUIPMENT',
    });
    expect(res.status).toBe(200);
    expect(res.body.supplier.name).toBe('VetCare East Africa');
    expect(res.body.supplier.contactPerson).toBe('Dr. Kamau');
    expect(res.body.supplier.category).toBe('EQUIPMENT');

    const log = await prisma.auditLog.findFirst({
      where: { action: 'SUPPLIER_UPDATED', entityId: String(id) },
    });
    expect(log).not.toBeNull();
  });

  it('rejects duplicate supplier names differing only by case or extra spaces on create (409)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    expect(
      (await admin.req.post('/api/suppliers').send({ name: 'Meru Feeds Ltd', category: 'FEED' })).status,
    ).toBe(201);

    const dup = await admin.req
      .post('/api/suppliers')
      .send({ name: '  meru   FEEDS   ltd  ', category: 'OTHER' });
    expect(dup.status).toBe(409);
  });

  it('rejects duplicate supplier names differing only by case or extra spaces on edit (409)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    await admin.req.post('/api/suppliers').send({ name: 'Meru Feeds Ltd', category: 'FEED' });
    const other = await admin.req.post('/api/suppliers').send({ name: 'Chuka Supplies', category: 'OTHER' });

    const dup = await admin.req
      .patch(`/api/suppliers/${other.body.supplier.id}`)
      .send({ name: '  MERU   feeds   LTD ' });
    expect(dup.status).toBe(409);
  });

  it('normalises Kenyan mobile phone numbers (07XX, 01XX, +254...) on save', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const s1 = await admin.req.post('/api/suppliers').send({ name: 'S1', category: 'FEED', phone: '0712 345 678' });
    const s2 = await admin.req.post('/api/suppliers').send({ name: 'S2', category: 'FEED', phone: '0112345678' });
    const s3 = await admin.req.post('/api/suppliers').send({ name: 'S3', category: 'FEED', phone: '+254798765432' });

    expect(s1.body.supplier.phone).toBe('254712345678');
    expect(s2.body.supplier.phone).toBe('254112345678');
    expect(s3.body.supplier.phone).toBe('254798765432');
  });

  it('accepts plain 7 to 15 digit supplier phone numbers (optional leading +) as typed and rejects invalid phones (400)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const landline = await admin.req.post('/api/suppliers').send({ name: 'Landline', category: 'OTHER', phone: '06431234' });
    const intl = await admin.req.post('/api/suppliers').send({ name: 'Intl', category: 'OTHER', phone: '+441234567890' });
    const badShort = await admin.req.post('/api/suppliers').send({ name: 'Bad1', category: 'OTHER', phone: '12345' });
    const badAlpha = await admin.req.post('/api/suppliers').send({ name: 'Bad2', category: 'OTHER', phone: 'phone-xyz' });

    expect(landline.status).toBe(201);
    expect(landline.body.supplier.phone).toBe('06431234');
    expect(intl.status).toBe(201);
    expect(intl.body.supplier.phone).toBe('+441234567890');
    expect(badShort.status).toBe(400);
    expect(badAlpha.status).toBe(400);
  });

  it('blocks deactivating a supplier while outstanding balance is above zero (409)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId } = await createSupplierAndDelivery(admin.req, { amountMinor: 50_000 });

    const res = await admin.req.post(`/api/suppliers/${supplierId}/deactivate`).send({});
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('balance');
  });

  it('deactivating a supplier with zero balance blocks new deliveries and payments while preserving history', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 50_000 });
    await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 50_000,
      method: 'CASH',
    });

    const deact = await admin.req.post(`/api/suppliers/${supplierId}/deactivate`).send({});
    expect(deact.status).toBe(200);
    expect(deact.body.supplier.isActive).toBe(false);

    const delAttempt = await admin.req.post(`/api/suppliers/${supplierId}/deliveries`).send({
      deliveryDate: today,
      description: 'Should fail',
      amountMinor: 10_000,
    });
    expect(delAttempt.status).toBe(409);

    const payAttempt = await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 100,
      method: 'CASH',
    });
    expect(payAttempt.status).toBe(409);

    expect((await admin.req.get(`/api/suppliers/${supplierId}/deliveries`)).body.deliveries).toHaveLength(1);
    expect((await admin.req.get(`/api/suppliers/${supplierId}/payments`)).body.payments).toHaveLength(1);
  });

  it('reactivates a deactivated supplier and allows new deliveries again', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const sup = await admin.req.post('/api/suppliers').send({ name: 'Toggle Sup', category: 'CHICKS' });
    const id = sup.body.supplier.id as number;
    await admin.req.post(`/api/suppliers/${id}/deactivate`).send({});

    const react = await admin.req.post(`/api/suppliers/${id}/reactivate`).send({});
    expect(react.status).toBe(200);
    expect(react.body.supplier.isActive).toBe(true);

    const del = await admin.req.post(`/api/suppliers/${id}/deliveries`).send({
      deliveryDate: toNairobiDateString(new Date()),
      description: 'Day-old chicks',
      amountMinor: 35_000,
    });
    expect(del.status).toBe(201);
  });

  it('creates, edits with audit log, and voids a delivery with reason and audit log', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, deliveryId } = await createSupplierAndDelivery(admin.req, {
      amountMinor: 80_000,
      rating: 4,
    });

    const editRes = await admin.req.patch(`/api/suppliers/${supplierId}/deliveries/${deliveryId}`).send({
      description: 'Updated mash description',
      amountMinor: 85_000,
      rating: 5,
      ratingNote: 'On time',
    });
    expect(editRes.status).toBe(200);
    expect(editRes.body.delivery.description).toBe('Updated mash description');
    expect(editRes.body.delivery.amountMinor).toBe(85_000);
    expect(editRes.body.delivery.rating).toBe(5);

    const voidRes = await admin.req
      .post(`/api/suppliers/${supplierId}/deliveries/${deliveryId}/void`)
      .send({ reason: 'Duplicate invoice entry' });
    expect(voidRes.status).toBe(200);
    expect(voidRes.body.delivery.voidedAt).not.toBeNull();
    expect(voidRes.body.delivery.voidReason).toBe('Duplicate invoice entry');

    const actions = (
      await prisma.auditLog.findMany({
        where: { entity: 'SupplierDelivery', entityId: String(deliveryId) },
        select: { action: true },
      })
    ).map((a) => a.action);
    expect(actions).toContain('SUPPLIER_DELIVERY_CREATED');
    expect(actions).toContain('SUPPLIER_DELIVERY_UPDATED');
    expect(actions).toContain('SUPPLIER_DELIVERY_VOIDED');
  });

  it('enforces delivery rating bounds (1..5 accepted, 0 and 6 rejected with 400)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const sup = await admin.req.post('/api/suppliers').send({ name: 'Rate Test', category: 'FEED' });
    const id = sup.body.supplier.id as number;
    const today = toNairobiDateString(new Date());

    expect(
      (await admin.req.post(`/api/suppliers/${id}/deliveries`).send({ deliveryDate: today, description: 'r1', amountMinor: 1000, rating: 1 })).status,
    ).toBe(201);
    expect(
      (await admin.req.post(`/api/suppliers/${id}/deliveries`).send({ deliveryDate: today, description: 'r5', amountMinor: 1000, rating: 5 })).status,
    ).toBe(201);
    expect(
      (await admin.req.post(`/api/suppliers/${id}/deliveries`).send({ deliveryDate: today, description: 'r0', amountMinor: 1000, rating: 0 })).status,
    ).toBe(400);
    expect(
      (await admin.req.post(`/api/suppliers/${id}/deliveries`).send({ deliveryDate: today, description: 'r6', amountMinor: 1000, rating: 6 })).status,
    ).toBe(400);
  });

  it('computes average rating ignoring voided and unrated deliveries in the suppliers list aggregate', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const sup = await admin.req.post('/api/suppliers').send({ name: 'Avg Rating', category: 'FEED' });
    const id = sup.body.supplier.id as number;
    const today = toNairobiDateString(new Date());

    await admin.req.post(`/api/suppliers/${id}/deliveries`).send({ deliveryDate: today, description: 'd4', amountMinor: 1000, rating: 4 });
    await admin.req.post(`/api/suppliers/${id}/deliveries`).send({ deliveryDate: today, description: 'd5', amountMinor: 1000, rating: 5 });
    await admin.req.post(`/api/suppliers/${id}/deliveries`).send({ deliveryDate: today, description: 'unrated', amountMinor: 1000 });
    const dVoid = await admin.req.post(`/api/suppliers/${id}/deliveries`).send({ deliveryDate: today, description: 'voided', amountMinor: 1000, rating: 1 });
    await admin.req.post(`/api/suppliers/${id}/deliveries/${dVoid.body.delivery.id}/void`).send({ reason: 'Wrong entry' });

    const listRes = await admin.req.get('/api/suppliers');
    expect(listRes.status).toBe(200);
    const item = listRes.body.items.find((x: { id: number }) => x.id === id);
    expect(item.averageRating).toBe(4.5);
    expect(item.ratingCount).toBe(2);
    expect(item.outstandingBalanceMinor).toBe(3000);
  });

  it('rejects delivery and payment dates later than today in Africa/Nairobi (400)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, today } = await createSupplierAndDelivery(admin.req);
    const tomorrow = shiftDays(today, 1);

    const delRes = await admin.req.post(`/api/suppliers/${supplierId}/deliveries`).send({
      deliveryDate: tomorrow,
      description: 'Future delivery',
      amountMinor: 1000,
    });
    expect(delRes.status).toBe(400);

    const payRes = await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: tomorrow,
      amountMinor: 1000,
      method: 'CASH',
    });
    expect(payRes.status).toBe(400);
  });

  it('blocks voiding a delivery when resulting balance would be negative (409)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, deliveryId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 100_000 });
    await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 40_000,
      method: 'BANK',
    });

    const res = await admin.req
      .post(`/api/suppliers/${supplierId}/deliveries/${deliveryId}/void`)
      .send({ reason: 'Attempting invalid void' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(
      'Payments already recorded exceed this amount. Void or reduce the payments first.',
    );
  });

  it('blocks editing a delivery amount downward when resulting balance would be negative (409)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, deliveryId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 100_000 });
    await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 80_000,
      method: 'MPESA',
    });

    const res = await admin.req
      .patch(`/api/suppliers/${supplierId}/deliveries/${deliveryId}`)
      .send({ amountMinor: 70_000 });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(
      'Payments already recorded exceed this amount. Void or reduce the payments first.',
    );
  });

  it('excludes voided deliveries and voided payments from the outstanding balance', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 100_000 });
    const d2 = await admin.req.post(`/api/suppliers/${supplierId}/deliveries`).send({
      deliveryDate: today,
      description: 'Void me',
      amountMinor: 50_000,
    });
    await admin.req
      .post(`/api/suppliers/${supplierId}/deliveries/${d2.body.delivery.id}/void`)
      .send({ reason: 'Wrong supplier' });

    const p1 = await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 30_000,
      method: 'CASH',
    });
    await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 20_000,
      method: 'MPESA',
    });
    await admin.req
      .post(`/api/suppliers/${supplierId}/payments/${p1.body.payment.id}/void`)
      .send({ reason: 'Entered twice' });

    const detail = await admin.req.get(`/api/suppliers/${supplierId}`);
    expect(detail.body.supplier.outstandingBalanceMinor).toBe(80_000);
  });

  it('blocks a payment that exceeds the supplier current outstanding balance (409)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 50_000 });

    const res = await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 50_001,
      method: 'MPESA',
    });
    expect(res.status).toBe(409);
  });

  it('creates exactly one EXPENSE finance entry per payment with default category by supplier category and Nairobi date', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const cases: Array<{ category: 'FEED' | 'MEDICATION' | 'EQUIPMENT' | 'CHICKS' | 'OTHER'; expectedCat: string }> = [
      { category: 'FEED', expectedCat: 'Feed purchases' },
      { category: 'MEDICATION', expectedCat: 'Medication and vaccines' },
      { category: 'EQUIPMENT', expectedCat: 'Equipment and repairs' },
      { category: 'CHICKS', expectedCat: 'Other expenses' },
      { category: 'OTHER', expectedCat: 'Other expenses' },
    ];

    for (const c of cases) {
      const { supplierId, today } = await createSupplierAndDelivery(admin.req, {
        name: `Sup ${c.category}`,
        category: c.category,
        amountMinor: 25_000,
      });
      const payRes = await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
        paymentDate: today,
        amountMinor: 10_000,
        method: 'BANK',
        reference: `REF-${c.category}`,
      });
      expect(payRes.status).toBe(201);
      const paymentId = payRes.body.payment.id as number;

      const entries = await prisma.financeEntry.findMany({
        where: { sourceType: 'SUPPLIER_PAYMENT', sourceId: paymentId },
        include: { category: true },
      });
      expect(entries).toHaveLength(1);
      expect(entries[0]!.type).toBe('EXPENSE');
      expect(entries[0]!.category.name).toBe(c.expectedCat);
      expect(toNairobiDateString(entries[0]!.entryDate)).toBe(today);
    }
  });

  it('rejects inactive or INCOME financeCategoryId on payment and does not allow editing or un-voiding payments', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 50_000 });

    const incomeCat = await prisma.financeCategory.findFirstOrThrow({ where: { type: 'INCOME' } });
    const inactiveCat = await prisma.financeCategory.create({
      data: { name: 'Old Expense Cat', type: 'EXPENSE', isActive: false },
    });

    expect(
      (
        await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
          paymentDate: today,
          amountMinor: 10_000,
          method: 'CASH',
          financeCategoryId: incomeCat.id,
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
          paymentDate: today,
          amountMinor: 10_000,
          method: 'CASH',
          financeCategoryId: inactiveCat.id,
        })
      ).status,
    ).toBe(400);

    const pay = await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 10_000,
      method: 'CASH',
    });
    const paymentId = pay.body.payment.id as number;

    const patchRes = await admin.req.patch(`/api/suppliers/${supplierId}/payments/${paymentId}`).send({
      amountMinor: 5_000,
    });
    expect(patchRes.status).toBe(404);

    expect(
      (await admin.req.post(`/api/suppliers/${supplierId}/payments/${paymentId}/void`).send({ reason: 'First void' })).status,
    ).toBe(200);
    expect(
      (await admin.req.post(`/api/suppliers/${supplierId}/payments/${paymentId}/void`).send({ reason: 'Second void' })).status,
    ).toBe(409);
  });

  it('voiding a supplier payment voids its linked finance entry in the same transaction', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 50_000 });
    const pay = await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 25_000,
      method: 'MPESA',
    });
    const paymentId = pay.body.payment.id as number;

    const voidRes = await admin.req
      .post(`/api/suppliers/${supplierId}/payments/${paymentId}/void`)
      .send({ reason: 'Reversal confirmed' });
    expect(voidRes.status).toBe(200);
    expect(voidRes.body.payment.voidedAt).not.toBeNull();

    const entry = await prisma.financeEntry.findUniqueOrThrow({
      where: { sourceType_sourceId: { sourceType: 'SUPPLIER_PAYMENT', sourceId: paymentId } },
    });
    expect(entry.voidedAt).not.toBeNull();
    expect(entry.voidReason).toBe('Reversal confirmed');
  });

  it('blocks voiding a SUPPLIER_PAYMENT finance entry directly from Finance endpoints (409)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 50_000 });
    const pay = await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 15_000,
      method: 'BANK',
    });
    const paymentId = pay.body.payment.id as number;
    const entry = await prisma.financeEntry.findUniqueOrThrow({
      where: { sourceType_sourceId: { sourceType: 'SUPPLIER_PAYMENT', sourceId: paymentId } },
    });

    const res = await admin.req
      .post(`/api/finance/entries/${entry.id}/void`)
      .send({ reason: 'Trying direct void' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Void the supplier payment instead.');
  });

  it('prevents concurrent parallel payments from overpaying the supplier balance', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 100_000 });

    const [r1, r2] = await Promise.all([
      admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
        paymentDate: today,
        amountMinor: 70_000,
        method: 'MPESA',
      }),
      admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
        paymentDate: today,
        amountMinor: 70_000,
        method: 'CASH',
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const detail = await admin.req.get(`/api/suppliers/${supplierId}`);
    expect(detail.body.supplier.outstandingBalanceMinor).toBe(30_000);
  });

  it('prevents a concurrent payment and delivery void from leaving a negative balance', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, deliveryId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 100_000 });

    const [payRes, voidRes] = await Promise.all([
      admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
        paymentDate: today,
        amountMinor: 80_000,
        method: 'MPESA',
      }),
      admin.req
        .post(`/api/suppliers/${supplierId}/deliveries/${deliveryId}/void`)
        .send({ reason: 'Race test void' }),
    ]);

    expect([payRes.status, voidRes.status].sort()).toEqual(
      payRes.status === 201 ? [201, 409] : [200, 409],
    );

    const detail = await admin.req.get(`/api/suppliers/${supplierId}`);
    expect(detail.body.supplier.outstandingBalanceMinor).toBeGreaterThanOrEqual(0);
  });

  it('creates exactly one finance entry when recordSupplierPaymentFinanceEntryInTx runs concurrently for the same payment', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const { supplierId, today } = await createSupplierAndDelivery(admin.req, { amountMinor: 50_000 });
    const pay = await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: today,
      amountMinor: 20_000,
      method: 'CASH',
    });
    const paymentId = pay.body.payment.id as number;
    const cat = await prisma.financeCategory.findFirstOrThrow({ where: { type: 'EXPENSE' } });

    const [a, b] = await Promise.all([
      prisma.$transaction((tx) =>
        recordSupplierPaymentFinanceEntryInTx(tx, {
          supplierPaymentId: paymentId,
          financeCategoryId: cat.id,
          amountMinor: 20_000,
          entryDate: new Date(),
          description: 'Dup attempt 1',
          actorId: admin.user.id,
        }),
      ),
      prisma.$transaction((tx) =>
        recordSupplierPaymentFinanceEntryInTx(tx, {
          supplierPaymentId: paymentId,
          financeCategoryId: cat.id,
          amountMinor: 20_000,
          entryDate: new Date(),
          description: 'Dup attempt 2',
          actorId: admin.user.id,
        }),
      ),
    ]);

    expect(a.entryId).toBe(b.entryId);
    const count = await prisma.financeEntry.count({
      where: { sourceType: 'SUPPLIER_PAYMENT', sourceId: paymentId },
    });
    expect(count).toBe(1);
  });

  it('computes statement opening balance, marks voided rows without affecting running balance, and closing matches current balance when ending today', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const today = toNairobiDateString(new Date());
    const tenDaysAgo = shiftDays(today, -10);
    const fiveDaysAgo = shiftDays(today, -5);
    const threeDaysAgo = shiftDays(today, -3);

    const { supplierId } = await createSupplierAndDelivery(admin.req, {
      amountMinor: 100_000,
      deliveryDate: tenDaysAgo,
    });
    await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: tenDaysAgo,
      amountMinor: 25_000,
      method: 'CASH',
    });

    await admin.req.post(`/api/suppliers/${supplierId}/deliveries`).send({
      deliveryDate: fiveDaysAgo,
      reference: 'INV-2',
      description: 'Second delivery',
      amountMinor: 40_000,
    });
    const dVoid = await admin.req.post(`/api/suppliers/${supplierId}/deliveries`).send({
      deliveryDate: fiveDaysAgo,
      reference: 'INV-VOID',
      description: 'Voided delivery',
      amountMinor: 90_000,
    });
    await admin.req
      .post(`/api/suppliers/${supplierId}/deliveries/${dVoid.body.delivery.id}/void`)
      .send({ reason: 'Cancelled' });

    await admin.req.post(`/api/suppliers/${supplierId}/payments`).send({
      paymentDate: threeDaysAgo,
      amountMinor: 15_000,
      method: 'MPESA',
    });

    const stmtRes = await admin.req.get(`/api/suppliers/${supplierId}/statement?from=${fiveDaysAgo}&to=${today}`);
    expect(stmtRes.status).toBe(200);
    expect(stmtRes.body.openingBalanceMinor).toBe(75_000);
    expect(stmtRes.body.closingBalanceMinor).toBe(100_000);

    const voidRow = stmtRes.body.rows.find((r: { status: string; reference: string }) => r.reference === 'INV-VOID');
    expect(voidRow).toBeDefined();
    expect(voidRow.status).toBe('Voided');
    expect(voidRow.runningBalanceMinor).toBe(115_000);

    const detail = await admin.req.get(`/api/suppliers/${supplierId}`);
    expect(stmtRes.body.closingBalanceMinor).toBe(detail.body.supplier.outstandingBalanceMinor);
  });

  it('handles balance and statement totals exceeding 2,147,483,647 minor units without overflow', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const today = toNairobiDateString(new Date());
    const sup = await admin.req.post('/api/suppliers').send({ name: 'Big Totals', category: 'FEED' });
    const supplierId = sup.body.supplier.id as number;

    await admin.req.post(`/api/suppliers/${supplierId}/deliveries`).send({
      deliveryDate: today,
      description: 'Large batch 1',
      amountMinor: 1_500_000_000,
    });
    await admin.req.post(`/api/suppliers/${supplierId}/deliveries`).send({
      deliveryDate: today,
      description: 'Large batch 2',
      amountMinor: 1_000_000_000,
    });

    const detail = await admin.req.get(`/api/suppliers/${supplierId}`);
    expect(detail.body.supplier.outstandingBalanceMinor).toBe(2_500_000_000);

    const stmt = await admin.req.get(`/api/suppliers/${supplierId}/statement?from=${today}&to=${today}`);
    expect(stmt.body.closingBalanceMinor).toBe(2_500_000_000);
    expect(stmt.body.totalDeliveriesMinor).toBe(2_500_000_000);
  });

  it('escapes quotes and leading = + - @ formula characters in statement CSV export', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const today = toNairobiDateString(new Date());
    const sup = await admin.req.post('/api/suppliers').send({ name: 'CSV Sup', category: 'OTHER' });
    const supplierId = sup.body.supplier.id as number;

    await admin.req.post(`/api/suppliers/${supplierId}/deliveries`).send({
      deliveryDate: today,
      reference: '+REF',
      description: '=SUM(A1:A2) "quoted"',
      amountMinor: 10_000,
    });
    await admin.req.post(`/api/suppliers/${supplierId}/deliveries`).send({
      deliveryDate: today,
      reference: '@cmd',
      description: '-minus note',
      amountMinor: 5_000,
    });

    const csvRes = await admin.req.get(`/api/suppliers/${supplierId}/statement.csv?from=${today}&to=${today}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('"\'=SUM(A1:A2) ""quoted"""');
    expect(csvRes.text).toContain('"\'+REF"');
    expect(csvRes.text).toContain('"\'@cmd"');
    expect(csvRes.text).toContain('"\'-minus note"');
  });
});
