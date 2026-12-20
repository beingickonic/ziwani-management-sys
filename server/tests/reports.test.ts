import { REPORT_CSV_MAX_ROWS, REPORT_SLUGS, type ReportResponse } from '@ziwani/shared';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { getEggSummary } from '../src/services/eggs.service';
import { getFeedSummary } from '../src/services/feed.service';
import {
  ensureDefaultFinanceCategories,
  getFinanceSummary,
  toNairobiDateString,
} from '../src/services/finance.service';
import { buildReportCsv, generateReport } from '../src/services/reports.service';
import { getSupplierById } from '../src/services/supplier.service';
import { app, makeUser, resetDb, signIn } from './helpers';

function shiftDays(dateStr: string, deltaDays: number): string {
  const dt = new Date(`${dateStr}T12:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

async function makeAuthedAgent(
  role: 'ADMIN' | 'MANAGER' | 'WORKER' | 'DISPATCHER' | 'DRIVER' | 'CUSTOMER',
) {
  const u = await makeUser({ role });
  const s = await signIn(u.email);
  return {
    user: u.user,
    get: (url: string) => request(app).get(url).set('Cookie', s.cookie),
    post: (url: string) => request(app).post(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    patch: (url: string) => request(app).patch(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
  };
}

describe('Phase 8 Part A — Server-Only Reporting', () => {
  beforeEach(async () => {
    await resetDb();
    await ensureDefaultFinanceCategories();
  });

  it('allows ADMIN and MANAGER and returns 403 for WORKER, DISPATCHER, DRIVER, and CUSTOMER across all 7 JSON and 7 CSV endpoints (and 401 unauthenticated)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const manager = await makeAuthedAgent('MANAGER');
    const worker = await makeAuthedAgent('WORKER');
    const dispatcher = await makeAuthedAgent('DISPATCHER');
    const driver = await makeAuthedAgent('DRIVER');
    const customer = await makeAuthedAgent('CUSTOMER');

    for (const slug of REPORT_SLUGS) {
      expect((await request(app).get(`/api/reports/${slug}`)).status).toBe(401);
      expect((await request(app).get(`/api/reports/${slug}.csv`)).status).toBe(401);
      expect((await admin.get(`/api/reports/${slug}`)).status).toBe(200);
      expect((await manager.get(`/api/reports/${slug}`)).status).toBe(200);
      expect((await admin.get(`/api/reports/${slug}.csv`)).status).toBe(200);
      for (const denied of [worker, dispatcher, driver, customer]) {
        expect((await denied.get(`/api/reports/${slug}`)).status).toBe(403);
        expect((await denied.get(`/api/reports/${slug}.csv`)).status).toBe(403);
      }
    }
  });

  it('validates date ranges: rejects from > to (400), > 366 days (400), and defaults to last 30 days', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const today = toNairobiDateString(new Date());

    const def = await admin.get('/api/reports/egg-production');
    expect(def.status).toBe(200);
    expect(def.body.range.days).toBe(30);
    expect(def.body.range.to).toBe(today);
    expect(def.body.range.from).toBe(shiftDays(today, -29));

    const badOrder = await admin.get('/api/reports/egg-production?from=2026-12-10&to=2026-12-05');
    expect(badOrder.status).toBe(400);

    const tooLong = await admin.get(
      `/api/reports/egg-production?from=${shiftDays(today, -400)}&to=${today}`,
    );
    expect(tooLong.status).toBe(400);
  });

  it('clamps future dates beyond today (Africa/Nairobi) to today with a note', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const today = toNairobiDateString(new Date());
    const tomorrow = shiftDays(today, 2);

    const res = await admin.get(`/api/reports/sales?from=${shiftDays(today, -5)}&to=${tomorrow}`);
    expect(res.status).toBe(200);
    expect(res.body.range.to).toBe(today);
    expect(res.body.range.clampedToToday).toBe(true);
    expect(res.body.notes.some((n: string) => /clamped/i.test(n))).toBe(true);
  });

  it('switches granularity from daily (<= 62 days) to monthly (> 62 days)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const today = toNairobiDateString(new Date());

    const daily = await admin.get(
      `/api/reports/finance-pnl?from=${shiftDays(today, -61)}&to=${today}`,
    );
    expect(daily.body.granularity).toBe('daily');
    expect(daily.body.series.granularity).toBe('daily');
    expect(daily.body.series.points.length).toBe(62);

    const monthly = await admin.get(
      `/api/reports/finance-pnl?from=${shiftDays(today, -90)}&to=${today}`,
    );
    expect(monthly.body.granularity).toBe('monthly');
    expect(monthly.body.series.granularity).toBe('monthly');
  });

  it('computes equal-length previous comparison period when compare=true', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const today = toNairobiDateString(new Date());
    const from = shiftDays(today, -6);

    const res = await admin.get(`/api/reports/finance-pnl?from=${from}&to=${today}&compare=true`);
    expect(res.status).toBe(200);
    expect(res.body.range.days).toBe(7);
    expect(res.body.comparisonRange).toEqual({
      from: shiftDays(from, -7),
      to: shiftDays(from, -1),
      days: 7,
    });
  });

  it('returns null rates (no NaN/Infinity) and empty tables on zero-data ranges across all 7 reports', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    for (const slug of REPORT_SLUGS) {
      const res = await admin.get(`/api/reports/${slug}?from=2025-01-01&to=2025-01-10&compare=true`);
      expect(res.status).toBe(200);
      expect(res.body.rows).toEqual([]);
      const raw = JSON.stringify(res.body);
      expect(raw).not.toContain('NaN');
      expect(raw).not.toContain('Infinity');
      for (const m of res.body.summary) {
        if (m.format === 'percent') {
          expect(m.value).toBeNull();
        }
      }
    }
  });

  it('computes exact egg-production figures and reconciles totals with getEggSummary', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const today = toNairobiDateString(new Date());
    const house = await prisma.house.create({
      data: { code: 'H-EGG', name: 'Egg House', capacity: 500, houseType: 'LAYERS', status: 'ACTIVE' },
    });
    const flock = await prisma.flock.create({
      data: {
        reference: 'LYR-EGG-1',
        name: 'Layers 1',
        poultryType: 'LAYER',
        purpose: 'EGG_PRODUCTION',
        initialPopulation: 100,
        currentPopulation: 100,
        arrivalDate: new Date(`${shiftDays(today, -10)}T00:00:00.000Z`),
        houseId: house.id,
        status: 'ACTIVE',
      },
    });
    await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'PLACEMENT',
        quantityDelta: 100,
        populationBefore: 0,
        populationAfter: 100,
        toHouseId: house.id,
        eventDate: new Date(`${shiftDays(today, -10)}T00:00:00.000Z`),
        recordedById: admin.user.id,
      },
    });
    await prisma.eggPackagingUnit.create({
      data: { code: 'TRAY-30', name: '30-Egg Tray', eggsPerUnit: 30, isDefault: true, isActive: true },
    });
    await prisma.eggCollection.createMany({
      data: [
        {
          collectionDate: new Date(`${shiftDays(today, -1)}T00:00:00.000Z`),
          flockId: flock.id,
          houseId: house.id,
          normalEggs: 70,
          smallEggs: 10,
          crackedEggs: 3,
          damagedEggs: 2,
          totalEggs: 85,
          liveBirdsAtCollection: 100,
          recordedById: admin.user.id,
        },
        {
          collectionDate: new Date(`${today}T00:00:00.000Z`),
          flockId: flock.id,
          houseId: house.id,
          normalEggs: 75,
          smallEggs: 5,
          crackedEggs: 2,
          damagedEggs: 3,
          totalEggs: 85,
          liveBirdsAtCollection: 100,
          recordedById: admin.user.id,
        },
      ],
    });

    const report = await generateReport('egg-production', {
      from: shiftDays(today, -6),
      to: today,
      compare: false,
    });
    const eggSummary = await getEggSummary({ days: 7 });

    const totalMetric = report.summary.find((m) => m.key === 'totalEggs')!;
    const layingMetric = report.summary.find((m) => m.key === 'layingRatePct')!;
    expect(totalMetric.value).toBe(170);
    expect(totalMetric.value).toBe(eggSummary.period.totalEggs);
    expect(layingMetric.value).toBe(85);
    expect(layingMetric.value).toBe(eggSummary.period.layingRatePct);
  });

  it('computes exact mortality figures, tracks health-linked deaths without double-counting, and handles adjustments, closures, and house transfers', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const h1 = await prisma.house.create({ data: { code: 'H1', name: 'H1', capacity: 200, houseType: 'LAYERS', status: 'ACTIVE' } });
    const h2 = await prisma.house.create({ data: { code: 'H2', name: 'H2', capacity: 200, houseType: 'LAYERS', status: 'ACTIVE' } });
    const flock = await prisma.flock.create({
      data: {
        reference: 'MORT-1',
        name: 'Mort Flock',
        poultryType: 'LAYER',
        purpose: 'EGG_PRODUCTION',
        initialPopulation: 100,
        currentPopulation: 0,
        arrivalDate: new Date('2026-11-01T00:00:00.000Z'),
        houseId: h2.id,
        status: 'COMPLETED',
        closedAt: new Date('2026-12-10T00:00:00.000Z'),
      },
    });
    await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'PLACEMENT',
        quantityDelta: 100,
        populationBefore: 0,
        populationAfter: 100,
        toHouseId: h1.id,
        eventDate: new Date('2026-11-01T00:00:00.000Z'),
        recordedById: admin.user.id,
      },
    });
    // House transfer (0 delta)
    await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'HOUSE_TRANSFER',
        quantityDelta: 0,
        populationBefore: 100,
        populationAfter: 100,
        fromHouseId: h1.id,
        toHouseId: h2.id,
        eventDate: new Date('2026-12-02T00:00:00.000Z'),
        recordedById: admin.user.id,
      },
    });
    // Positive adjustment (+20 -> birds at risk = 100 + 20 = 120)
    await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'ADJUSTMENT',
        quantityDelta: 20,
        populationBefore: 100,
        populationAfter: 120,
        toHouseId: h2.id,
        eventDate: new Date('2026-12-03T00:00:00.000Z'),
        reason: 'Recount correction',
        recordedById: admin.user.id,
      },
    });
    // Health-linked mortality event (-6)
    const mortEv = await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'MORTALITY',
        quantityDelta: -6,
        populationBefore: 120,
        populationAfter: 114,
        toHouseId: h2.id,
        eventDate: new Date('2026-12-05T00:00:00.000Z'),
        reason: 'Respiratory illness',
        recordedById: admin.user.id,
      },
    });
    const inc = await prisma.healthIncident.create({
      data: {
        reference: 'INC-1',
        flockId: flock.id,
        houseId: h2.id,
        incidentDate: new Date('2026-12-05T00:00:00.000Z'),
        title: 'Coughing',
        observedSymptoms: 'Sneezing',
        confirmedDiagnosis: 'Coryza',
        severity: 'HIGH',
        status: 'OPEN',
        recordedById: admin.user.id,
      },
    });
    await prisma.healthObservation.create({
      data: {
        incidentId: inc.id,
        observationDate: new Date('2026-12-05T00:00:00.000Z'),
        observedSymptoms: 'Sneezing',
        flockCondition: 'Weak',
        severity: 'HIGH',
        deceasedCount: 6,
        flockEventId: mortEv.id,
        recordedById: admin.user.id,
      },
    });
    await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'CLOSURE',
        quantityDelta: -114,
        populationBefore: 114,
        populationAfter: 0,
        toHouseId: h2.id,
        eventDate: new Date('2026-12-10T00:00:00.000Z'),
        recordedById: admin.user.id,
      },
    });

    const report = await generateReport('mortality', {
      from: '2026-12-01',
      to: '2026-12-12',
      compare: false,
    });
    expect(report.summary.find((m) => m.key === 'totalDeaths')!.value).toBe(6);
    expect(report.summary.find((m) => m.key === 'healthLinkedDeaths')!.value).toBe(6);
    expect(report.summary.find((m) => m.key === 'birdsAtRisk')!.value).toBe(120);
    expect(report.summary.find((m) => m.key === 'mortalityRatePct')!.value).toBe(5);
    expect(report.rows[0]!.closingBirds).toBe(0);
  });

  it('replays backdated flock events chronologically so population is accurate on every day', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const h = await prisma.house.create({ data: { code: 'H-BD', name: 'BD', capacity: 500, houseType: 'LAYERS', status: 'ACTIVE' } });
    const flock = await prisma.flock.create({
      data: {
        reference: 'BD-1',
        name: 'Backdated',
        poultryType: 'LAYER',
        purpose: 'EGG_PRODUCTION',
        initialPopulation: 100,
        currentPopulation: 90,
        arrivalDate: new Date('2026-11-01T00:00:00.000Z'),
        houseId: h.id,
        status: 'ACTIVE',
      },
    });
    await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'PLACEMENT',
        quantityDelta: 100,
        populationBefore: 0,
        populationAfter: 100,
        toHouseId: h.id,
        eventDate: new Date('2026-11-01T00:00:00.000Z'),
        recordedById: admin.user.id,
      },
    });
    // Inserted BEFORE the backdated mortality event with stale write-order populationAfter
    await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'ADDITION',
        quantityDelta: 20,
        populationBefore: 100,
        populationAfter: 120,
        toHouseId: h.id,
        eventDate: new Date('2026-12-08T00:00:00.000Z'),
        recordedById: admin.user.id,
      },
    });
    await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'MORTALITY',
        quantityDelta: -30,
        populationBefore: 120,
        populationAfter: 90,
        toHouseId: h.id,
        eventDate: new Date('2026-11-20T00:00:00.000Z'),
        recordedById: admin.user.id,
      },
    });

    const report = await generateReport('mortality', {
      from: '2026-12-01',
      to: '2026-12-10',
      compare: false,
    });
    expect(report.rows[0]!.openingBirds).toBe(70);
    expect(report.rows[0]!.closingBirds).toBe(90);
    expect(report.rows[0]!.deaths).toBe(0);
  });

  it('computes exact flock-performance metrics for laying vs meat flocks (null laying metrics for broilers)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const h = await prisma.house.create({ data: { code: 'H-PF', name: 'PF', capacity: 500, houseType: 'LAYERS', status: 'ACTIVE' } });
    const layer = await prisma.flock.create({
      data: {
        reference: 'PERF-L',
        name: 'Layer Perf',
        poultryType: 'LAYER',
        purpose: 'EGG_PRODUCTION',
        initialPopulation: 100,
        currentPopulation: 100,
        arrivalDate: new Date('2026-12-01T00:00:00.000Z'),
        houseId: h.id,
        status: 'ACTIVE',
      },
    });
    const broiler = await prisma.flock.create({
      data: {
        reference: 'PERF-B',
        name: 'Broiler Perf',
        poultryType: 'BROILER',
        purpose: 'MEAT',
        initialPopulation: 100,
        currentPopulation: 100,
        arrivalDate: new Date('2026-12-01T00:00:00.000Z'),
        houseId: h.id,
        status: 'ACTIVE',
      },
    });
    await prisma.flockEvent.createMany({
      data: [
        { flockId: layer.id, eventType: 'PLACEMENT', quantityDelta: 100, populationBefore: 0, populationAfter: 100, toHouseId: h.id, eventDate: new Date('2026-12-01T00:00:00.000Z'), recordedById: admin.user.id },
        { flockId: broiler.id, eventType: 'PLACEMENT', quantityDelta: 100, populationBefore: 0, populationAfter: 100, toHouseId: h.id, eventDate: new Date('2026-12-01T00:00:00.000Z'), recordedById: admin.user.id },
      ],
    });
    const ft = await prisma.feedType.create({
      data: { code: 'F-MASH', name: 'Mash', currentStockGrams: 50000, isActive: true },
    });
    await prisma.feedStockMovement.create({
      data: {
        feedTypeId: ft.id,
        movementType: 'FEED_ISSUED',
        quantityDeltaGrams: -10000,
        balanceBeforeGrams: 60000,
        balanceAfterGrams: 50000,
        movementDate: new Date('2026-12-02T00:00:00.000Z'),
        flockId: layer.id,
        houseId: h.id,
        idempotencyKey: 'perf-feed-1',
        recordedById: admin.user.id,
      },
    });
    await prisma.eggCollection.create({
      data: {
        collectionDate: new Date('2026-12-02T00:00:00.000Z'),
        flockId: layer.id,
        houseId: h.id,
        normalEggs: 80,
        smallEggs: 0,
        crackedEggs: 0,
        damagedEggs: 0,
        totalEggs: 80,
        liveBirdsAtCollection: 100,
        recordedById: admin.user.id,
      },
    });

    const report = await generateReport('flock-performance', {
      from: '2026-12-01',
      to: '2026-12-02',
      compare: false,
    });
    const layerRow = report.rows.find((r) => r.flockReference === 'PERF-L')!;
    const broilerRow = report.rows.find((r) => r.flockReference === 'PERF-B')!;
    expect(layerRow.totalEggs).toBe(80);
    expect(layerRow.feedPerEggGrams).toBe(125);
    expect(broilerRow.totalEggs).toBeNull();
    expect(broilerRow.layingRatePct).toBeNull();
    expect(broilerRow.feedPerEggGrams).toBeNull();
  });

  it('computes exact sales booked order value vs verified cash received, excludes transport fees, and reconciles verifiedAt with ORDER_PAYMENT entryDate', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const cust = await makeAuthedAgent('CUSTOMER');
    const prod = (
      await admin.post('/api/products').send({
        sku: 'RPT-EGG-1',
        name: 'Tray Eggs',
        category: 'POULTRY',
        saleUnitLabel: 'Tray',
        baseUnitType: 'BIRDS',
        unitPriceMinor: 50_000,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;
    await admin.post(`/api/products/${prod.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 10,
      movementDate: '2026-12-10',
      idempotencyKey: 'rpt-alloc-1',
      reason: 'Stock',
    });
    const zone = await prisma.deliveryZone.create({
      data: { name: 'Rpt Zone', deliveryMode: 'BODA', feeMinor: 25_000, isActive: true },
    });

    const ord = await prisma.order.create({
      data: {
        orderNumber: 'ZWN-RPT-1',
        customerId: cust.user.id,
        status: 'PENDING_PAYMENT',
        paymentStatus: 'UNPAID',
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'MPESA_MANUAL',
        deliveryZoneId: zone.id,
        deliveryPhone: '254799111222',
        subtotalMinor: 100_000,
        deliveryFeeMinor: 25_000,
        totalMinor: 100_000,
        idempotencyKey: 'rpt-ord-1',
        items: {
          create: {
            productId: prod.id,
            skuSnapshot: prod.sku,
            nameSnapshot: prod.name,
            saleUnitLabelSnapshot: prod.saleUnitLabel,
            unitPriceMinorSnapshot: 50_000,
            quantityUnits: 2,
            lineTotalMinor: 100_000,
          },
        },
      },
    });
    const pay = await prisma.paymentTransaction.create({
      data: {
        orderId: ord.id,
        method: 'MPESA_MANUAL',
        status: 'PENDING',
        amountMinor: 100_000,
        externalRef: 'SECRETMPES',
        payerPhone: '254788000111',
        idempotencyKey: 'rpt-pay-1',
      },
    });
    const vRes = await admin.post(`/api/orders/${ord.id}/payments/${pay.id}/verify`).send({ amountReceivedMinor: 100_000 });
    expect(vRes.status).toBe(200);
    const cRes = await admin.patch(`/api/orders/${ord.id}/status`).send({ toStatus: 'CONFIRMED' });
    expect(cRes.status).toBe(200);

    const today = toNairobiDateString(new Date());
    const sales = await generateReport('sales', { from: today, to: today, compare: false });
    const finance = await getFinanceSummary({ from: today, to: today });

    const payAfter = await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: pay.id } });
    const finEntry = await prisma.financeEntry.findUniqueOrThrow({
      where: { sourceType_sourceId: { sourceType: 'ORDER_PAYMENT', sourceId: pay.id } },
    });
    expect(toNairobiDateString(payAfter.verifiedAt!)).toBe(toNairobiDateString(finEntry.entryDate));
    expect(sales.summary.find((m) => m.key === 'bookedOrderValueMinor')!.value).toBe(100_000);
    expect(sales.summary.find((m) => m.key === 'verifiedCashReceivedMinor')!.value).toBe(100_000);
    expect(sales.summary.find((m) => m.key === 'verifiedCashReceivedMinor')!.value).toBe(finance.totalIncomeMinor);
  });

  it('does not double-deduct a payment that is both REVERSED and linked to a PROCESSED Refund', async () => {
    const cust = await makeAuthedAgent('CUSTOMER');
    const admin = await makeAuthedAgent('ADMIN');
    const ord = await prisma.order.create({
      data: {
        orderNumber: 'ZWN-RPT-REV',
        customerId: cust.user.id,
        status: 'CONFIRMED',
        paymentStatus: 'UNPAID',
        fulfilmentMethod: 'FARM_COLLECTION',
        paymentMethod: 'MPESA_MANUAL',
        subtotalMinor: 60_000,
        deliveryFeeMinor: 0,
        totalMinor: 60_000,
        confirmedAt: new Date('2026-12-10T10:00:00.000+03:00'),
        idempotencyKey: 'rpt-ord-rev',
      },
    });
    const revPay = await prisma.paymentTransaction.create({
      data: {
        orderId: ord.id,
        method: 'MPESA_MANUAL',
        status: 'REVERSED',
        amountMinor: 60_000,
        verifiedAt: new Date('2026-12-10T11:00:00.000+03:00'),
        idempotencyKey: 'rpt-pay-rev',
      },
    });
    await prisma.refund.create({
      data: {
        orderId: ord.id,
        paymentTransactionId: revPay.id,
        amountMinor: 60_000,
        status: 'PROCESSED',
        reason: 'Reversed',
        idempotencyKey: 'rpt-ref-rev',
        requestedById: admin.user.id,
        processedAt: new Date('2026-12-11T10:00:00.000+03:00'),
      },
    });

    const sales = await generateReport('sales', { from: '2026-12-01', to: '2026-12-15', compare: false });
    expect(sales.summary.find((m) => m.key === 'processedRefundsDeductedMinor')!.value).toBe(0);
    expect(sales.summary.find((m) => m.key === 'verifiedCashReceivedMinor')!.value).toBe(0);
    expect(sales.notes.some((n) => /REVERSED/.test(n))).toBe(true);
  });

  it('reconciles finance-pnl totals exactly with getFinanceSummary and excludes voided entries', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const salesCat = await prisma.financeCategory.findUniqueOrThrow({ where: { name: 'Product sales' } });
    const feedCat = await prisma.financeCategory.findUniqueOrThrow({ where: { name: 'Feed purchases' } });

    await prisma.financeEntry.createMany({
      data: [
        { entryDate: new Date('2026-12-10T09:00:00.000+03:00'), type: 'INCOME', categoryId: salesCat.id, amountMinor: 200_000, description: 'Inc', createdById: admin.user.id },
        { entryDate: new Date('2026-12-11T09:00:00.000+03:00'), type: 'EXPENSE', categoryId: feedCat.id, amountMinor: 80_000, description: 'Exp', createdById: admin.user.id },
        { entryDate: new Date('2026-12-12T09:00:00.000+03:00'), type: 'EXPENSE', categoryId: feedCat.id, amountMinor: 50_000, description: 'Voided', createdById: admin.user.id, voidedAt: new Date(), voidedById: admin.user.id, voidReason: 'Mistake' },
      ],
    });

    const report = await generateReport('finance-pnl', { from: '2026-12-01', to: '2026-12-15', compare: false });
    const fin = await getFinanceSummary({ from: '2026-12-01', to: '2026-12-15' });

    expect(report.summary.find((m) => m.key === 'totalIncomeMinor')!.value).toBe(fin.totalIncomeMinor);
    expect(report.summary.find((m) => m.key === 'totalExpenseMinor')!.value).toBe(fin.totalExpenseMinor);
    expect(report.summary.find((m) => m.key === 'netProfitMinor')!.value).toBe(fin.netProfitMinor);
  });

  it('reconciles suppliers report period payments and closing balances with live supplier balances and excludes voided records', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const today = toNairobiDateString(new Date());
    const supRes = await admin.post('/api/suppliers').send({ name: 'Sup Rec', category: 'FEED' });
    const supplierId = supRes.body.supplier.id as number;
    await admin.post(`/api/suppliers/${supplierId}/deliveries`).send({ deliveryDate: today, description: 'Bags', amountMinor: 100_000 });
    const voidDel = await admin.post(`/api/suppliers/${supplierId}/deliveries`).send({ deliveryDate: today, description: 'Void', amountMinor: 50_000 });
    await admin.post(`/api/suppliers/${supplierId}/deliveries/${voidDel.body.delivery.id}/void`).send({ reason: 'Err' });
    await admin.post(`/api/suppliers/${supplierId}/payments`).send({ paymentDate: today, amountMinor: 35_000, method: 'CASH' });

    const report = await generateReport('suppliers', { from: shiftDays(today, -5), to: today, compare: false });
    const live = await getSupplierById(supplierId);

    expect(report.summary.find((m) => m.key === 'periodPaymentsMinor')!.value).toBe(35_000);
    expect(report.summary.find((m) => m.key === 'closingBalanceMinor')!.value).toBe(live.outstandingBalanceMinor);
    expect(report.summary.find((m) => m.key === 'closingBalanceMinor')!.value).toBe(65_000);
  });

  it('excludes reversed feed movements in feed-use report and documents the difference vs getFeedSummary', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const today = toNairobiDateString(new Date());
    const ft = await prisma.feedType.create({
      data: { code: 'F-REV', name: 'Rev Mash', currentStockGrams: 8000, isActive: true },
    });
    const issued = await prisma.feedStockMovement.create({
      data: {
        feedTypeId: ft.id,
        movementType: 'FEED_ISSUED',
        quantityDeltaGrams: -5000,
        balanceBeforeGrams: 13000,
        balanceAfterGrams: 8000,
        movementDate: new Date(`${today}T00:00:00.000Z`),
        idempotencyKey: 'feed-rpt-iss',
        recordedById: admin.user.id,
      },
    });
    await prisma.feedStockMovement.create({
      data: {
        feedTypeId: ft.id,
        movementType: 'STOCK_REVERSAL',
        quantityDeltaGrams: 5000,
        balanceBeforeGrams: 8000,
        balanceAfterGrams: 13000,
        movementDate: new Date(`${today}T00:00:00.000Z`),
        reversedMovementId: issued.id,
        idempotencyKey: 'feed-rpt-rev',
        recordedById: admin.user.id,
      },
    });
    await prisma.feedStockMovement.create({
      data: {
        feedTypeId: ft.id,
        movementType: 'FEED_ISSUED',
        quantityDeltaGrams: -2000,
        balanceBeforeGrams: 13000,
        balanceAfterGrams: 11000,
        movementDate: new Date(`${today}T00:00:00.000Z`),
        idempotencyKey: 'feed-rpt-valid',
        recordedById: admin.user.id,
      },
    });

    const report = await generateReport('feed-use', { from: shiftDays(today, -6), to: today, compare: false });
    const feedSummary = await getFeedSummary({ days: 7 });

    // Report excludes the reversed 5kg issue -> net 2kg. Untouched getFeedSummary sums raw FEED_ISSUED -> 7kg.
    expect(report.summary.find((m) => m.key === 'netFeedIssuedKg')!.value).toBe(2);
    expect(feedSummary.periodConsumedGrams).toBe(7000);
    expect(report.notes.some((n) => /getFeedSummary/.test(n))).toBe(true);
  });

  it('groups Finance, Sales, and Supplier entries using Africa/Nairobi midnight boundaries (23:30 EAT vs 00:30 EAT)', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const salesCat = await prisma.financeCategory.findUniqueOrThrow({ where: { name: 'Product sales' } });

    await prisma.financeEntry.createMany({
      data: [
        // 2026-12-10 23:30 EAT -> belongs to 2026-12-10
        { entryDate: new Date('2026-12-10T20:30:00.000Z'), type: 'INCOME', categoryId: salesCat.id, amountMinor: 10_000, description: 'Late night', createdById: admin.user.id },
        // 2026-12-11 00:30 EAT -> belongs to 2026-12-11
        { entryDate: new Date('2026-12-10T21:30:00.000Z'), type: 'INCOME', categoryId: salesCat.id, amountMinor: 25_000, description: 'Early morning', createdById: admin.user.id },
      ],
    });

    const day10 = await generateReport('finance-pnl', { from: '2026-12-10', to: '2026-12-10', compare: false });
    const day11 = await generateReport('finance-pnl', { from: '2026-12-11', to: '2026-12-11', compare: false });
    expect(day10.summary.find((m) => m.key === 'totalIncomeMinor')!.value).toBe(10_000);
    expect(day11.summary.find((m) => m.key === 'totalIncomeMinor')!.value).toBe(25_000);
  });

  it('handles monetary totals above 2,147,483,647 minor units without overflow in finance-pnl, sales, and suppliers', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const salesCat = await prisma.financeCategory.findUniqueOrThrow({ where: { name: 'Product sales' } });
    const sup = await prisma.supplier.create({
      data: { name: 'Big Sup', nameNormalized: 'big sup', category: 'FEED', isActive: true, createdById: admin.user.id },
    });
    const cust = await makeAuthedAgent('CUSTOMER');

    await prisma.financeEntry.createMany({
      data: [
        { entryDate: new Date('2026-12-10T09:00:00.000+03:00'), type: 'INCOME', categoryId: salesCat.id, amountMinor: 1_500_000_000, description: 'B1', createdById: admin.user.id },
        { entryDate: new Date('2026-12-10T10:00:00.000+03:00'), type: 'INCOME', categoryId: salesCat.id, amountMinor: 1_000_000_000, description: 'B2', createdById: admin.user.id },
      ],
    });
    await prisma.supplierDelivery.createMany({
      data: [
        { supplierId: sup.id, deliveryDate: new Date('2026-12-10T00:00:00.000+03:00'), description: 'D1', amountMinor: 1_500_000_000, createdById: admin.user.id },
        { supplierId: sup.id, deliveryDate: new Date('2026-12-10T00:00:00.000+03:00'), description: 'D2', amountMinor: 1_000_000_000, createdById: admin.user.id },
      ],
    });
    await prisma.order.createMany({
      data: [
        { orderNumber: 'BIG-1', customerId: cust.user.id, status: 'CONFIRMED', paymentStatus: 'PAID', fulfilmentMethod: 'FARM_COLLECTION', paymentMethod: 'BANK_TRANSFER', subtotalMinor: 1_500_000_000, deliveryFeeMinor: 0, totalMinor: 1_500_000_000, confirmedAt: new Date('2026-12-10T09:00:00.000+03:00'), idempotencyKey: 'big-ord-1' },
        { orderNumber: 'BIG-2', customerId: cust.user.id, status: 'CONFIRMED', paymentStatus: 'PAID', fulfilmentMethod: 'FARM_COLLECTION', paymentMethod: 'BANK_TRANSFER', subtotalMinor: 1_000_000_000, deliveryFeeMinor: 0, totalMinor: 1_000_000_000, confirmedAt: new Date('2026-12-10T10:00:00.000+03:00'), idempotencyKey: 'big-ord-2' },
      ],
    });

    const fin = await generateReport('finance-pnl', { from: '2026-12-10', to: '2026-12-10', compare: false });
    const supRpt = await generateReport('suppliers', { from: '2026-12-10', to: '2026-12-10', compare: false });
    const salesRpt = await generateReport('sales', { from: '2026-12-10', to: '2026-12-10', compare: false });
    expect(fin.summary.find((m) => m.key === 'totalIncomeMinor')!.value).toBe(2_500_000_000);
    expect(supRpt.summary.find((m) => m.key === 'periodDeliveriesMinor')!.value).toBe(2_500_000_000);
    expect(salesRpt.summary.find((m) => m.key === 'bookedOrderValueMinor')!.value).toBe(2_500_000_000);
  });

  it('never leaks customer phone numbers or M-Pesa externalRef codes in any report JSON or CSV response', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const cust = await makeAuthedAgent('CUSTOMER');
    const ord = await prisma.order.create({
      data: {
        orderNumber: 'PRIV-1',
        customerId: cust.user.id,
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'MPESA_MANUAL',
        deliveryPhone: '254777888999',
        subtotalMinor: 10_000,
        deliveryFeeMinor: 5_000,
        totalMinor: 10_000,
        confirmedAt: new Date('2026-12-10T10:00:00.000+03:00'),
        idempotencyKey: 'priv-ord-1',
      },
    });
    await prisma.paymentTransaction.create({
      data: {
        orderId: ord.id,
        method: 'MPESA_MANUAL',
        status: 'VERIFIED',
        amountMinor: 10_000,
        externalRef: 'SECRETCODE9',
        payerPhone: '254766555444',
        verifiedAt: new Date('2026-12-10T10:00:00.000+03:00'),
        idempotencyKey: 'priv-pay-1',
      },
    });

    for (const slug of REPORT_SLUGS) {
      const jsonRes = await admin.get(`/api/reports/${slug}?from=2026-12-01&to=2026-12-15`);
      const csvRes = await admin.get(`/api/reports/${slug}.csv?from=2026-12-01&to=2026-12-15`);
      for (const body of [JSON.stringify(jsonRes.body), csvRes.text]) {
        expect(body).not.toContain('254777888999');
        expect(body).not.toContain('254766555444');
        expect(body).not.toContain('SECRETCODE9');
      }
    }
  });

  it('exports CSV with UTF-8 BOM, title, range, generatedAt, KSh with 2 decimals, totals row, and formula-injection escaping', () => {
    const fakeReport: ReportResponse = {
      slug: 'suppliers',
      title: 'Supplier payments and balances',
      range: { from: '2026-12-01', to: '2026-12-10', days: 10, clampedToToday: false },
      comparisonRange: null,
      granularity: 'daily',
      generatedAt: '2026-12-10T12:00:00.000Z',
      queryCount: 3,
      summary: [],
      series: { granularity: 'daily', unit: 'KES_minor', series: [], points: [] },
      columns: [
        { key: 'name', label: 'Supplier', format: 'text' },
        { key: 'amountMinor', label: 'Total', format: 'currency_minor' },
      ],
      rows: [
        { name: '=SUM(A1) "bad"', amountMinor: 123456 },
        { name: '+plus', amountMinor: 100 },
        { name: '-minus', amountMinor: 200 },
        { name: '@at', amountMinor: 300 },
      ],
      totals: { name: 'Total', amountMinor: 124056 },
      notes: [],
      definitions: { slug: 'suppliers', title: 'T', summary: 'S', metrics: [], limitations: [], cannotTellYou: [] },
    };

    const csv = buildReportCsv(fakeReport);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"Supplier payments and balances"');
    expect(csv).toContain('"2026-12-01 to 2026-12-10"');
    expect(csv).toContain('"2026-12-10T12:00:00.000Z"');
    expect(csv).toContain('"\'=SUM(A1) ""bad"""');
    expect(csv).toContain('"\'+plus"');
    expect(csv).toContain('"\'-minus"');
    expect(csv).toContain('"\'@at"');
    expect(csv).toContain('"1234.56"');
    expect(csv).toContain('"1240.56"');
  });

  it('caps CSV export at 5000 rows and appends a truncation notice', () => {
    const manyRows = Array.from({ length: REPORT_CSV_MAX_ROWS + 25 }, (_, i) => ({
      name: `Row ${i}`,
      amountMinor: 100,
    }));
    const fakeReport: ReportResponse = {
      slug: 'suppliers',
      title: 'Big CSV',
      range: { from: '2026-12-01', to: '2026-12-10', days: 10, clampedToToday: false },
      comparisonRange: null,
      granularity: 'daily',
      generatedAt: '2026-12-10T12:00:00.000Z',
      queryCount: 3,
      summary: [],
      series: { granularity: 'daily', unit: 'KES_minor', series: [], points: [] },
      columns: [
        { key: 'name', label: 'Name', format: 'text' },
        { key: 'amountMinor', label: 'Total', format: 'currency_minor' },
      ],
      rows: manyRows,
      totals: { name: 'Total', amountMinor: manyRows.length * 100 },
      notes: [],
      definitions: { slug: 'suppliers', title: 'T', summary: 'S', metrics: [], limitations: [], cannotTellYou: [] },
    };

    const csv = buildReportCsv(fakeReport);
    expect(csv).toContain(`Export capped at ${REPORT_CSV_MAX_ROWS} rows`);
    expect(csv).toContain(`Row ${REPORT_CSV_MAX_ROWS - 1}`);
    expect(csv).not.toContain(`Row ${REPORT_CSV_MAX_ROWS}"`);
  });

  it('writes a REPORT_EXPORTED audit log entry for every CSV export', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const res = await admin.get('/api/reports/finance-pnl.csv?from=2026-12-01&to=2026-12-15');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');

    const log = await prisma.auditLog.findFirst({
      where: {
        userId: admin.user.id,
        action: 'REPORT_EXPORTED',
        entity: 'Report',
        entityId: 'finance-pnl',
      },
    });
    expect(log).not.toBeNull();
    expect(log?.detail).toContain('format=CSV');
    expect(log?.detail).toContain('from=2026-12-01');
    expect(log?.detail).toContain('to=2026-12-15');
  });

  it('returns 401 for unauthenticated requests to POST /api/reports/:slug/export-log', async () => {
    const res = await request(app)
      .post('/api/reports/finance-pnl/export-log')
      .send({ format: 'PDF', from: '2026-12-01', to: '2026-12-15', rowCount: 4 });
    expect(res.status).toBe(401);
  });

  it('enforces RBAC on POST /api/reports/:slug/export-log allowing ADMIN and MANAGER and rejecting other roles with 403', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const manager = await makeAuthedAgent('MANAGER');
    const worker = await makeAuthedAgent('WORKER');
    const dispatcher = await makeAuthedAgent('DISPATCHER');
    const driver = await makeAuthedAgent('DRIVER');
    const customer = await makeAuthedAgent('CUSTOMER');
    const payload = { format: 'PDF', from: '2026-12-01', to: '2026-12-15', rowCount: 5 };

    expect((await admin.post('/api/reports/sales/export-log').send(payload)).status).toBe(204);
    expect((await manager.post('/api/reports/sales/export-log').send(payload)).status).toBe(204);
    for (const denied of [worker, dispatcher, driver, customer]) {
      expect((await denied.post('/api/reports/sales/export-log').send(payload)).status).toBe(403);
    }
  });

  it('returns 400 for invalid slug or invalid date range on POST /api/reports/:slug/export-log', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const badSlug = await admin
      .post('/api/reports/not-a-report/export-log')
      .send({ format: 'PDF', from: '2026-12-01', to: '2026-12-15' });
    expect(badSlug.status).toBe(400);

    const invertedRange = await admin
      .post('/api/reports/sales/export-log')
      .send({ format: 'PDF', from: '2026-12-15', to: '2026-12-01' });
    expect(invertedRange.status).toBe(400);

    const tooLong = await admin
      .post('/api/reports/sales/export-log')
      .send({ format: 'PDF', from: '2025-01-01', to: '2026-12-15' });
    expect(tooLong.status).toBe(400);
  });

  it('writes a REPORT_EXPORTED audit log entry with format=PDF for POST /api/reports/:slug/export-log', async () => {
    const admin = await makeAuthedAgent('ADMIN');
    const res = await admin
      .post('/api/reports/egg-production/export-log')
      .send({ format: 'PDF', from: '2026-11-21', to: '2026-12-20', rowCount: 30 });
    expect(res.status).toBe(204);

    const log = await prisma.auditLog.findFirst({
      where: {
        userId: admin.user.id,
        action: 'REPORT_EXPORTED',
        entity: 'Report',
        entityId: 'egg-production',
      },
    });
    expect(log).not.toBeNull();
    expect(log?.detail).toContain('format=PDF');
    expect(log?.detail).toContain('from=2026-11-21');
    expect(log?.detail).toContain('to=2026-12-20');
    expect(log?.detail).toContain('rows=30');
  });
});
