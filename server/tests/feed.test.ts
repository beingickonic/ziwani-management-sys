import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { reconcileFeedBalances } from '../src/services/feed.service';
import { app, makeUser, resetDb, signIn } from './helpers';

beforeEach(resetDb);

async function seedHouseAndFlock(cookie: string, csrf: string, opts: { code?: string; ref?: string } = {}) {
  const h = (
    await request(app)
      .post('/api/houses')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({ code: opts.code ?? 'LAY-01', name: 'Layer 1', houseType: 'LAYER', capacity: 1000 })
  ).body.house as { id: number; code: string };

  const f = (
    await request(app)
      .post('/api/flocks')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({
        reference: opts.ref ?? 'FLK-FD-1',
        name: 'Feed Flock 1',
        poultryType: 'LAYER',
        initialPopulation: 500,
        arrivalDate: '2026-12-01',
        houseId: h.id,
      })
  ).body.flock as { id: number; reference: string };

  return { house: h, flock: f };
}

describe('feed management API', () => {
  it('manages feed types with duplicate code rejection, activation/deactivation, and validation', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);

    for (const bad of [
      { code: 'A', name: 'Too short' },
      { code: 'LAY', name: 'Neg threshold', lowStockThresholdKg: -1 },
      { code: 'LAY', name: 'Too many decimals', lowStockThresholdKg: 1.2345 },
    ]) {
      const r = await request(app).post('/api/feed/types').set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf).send(bad);
      expect(r.status).toBe(400);
    }

    const created = await request(app)
      .post('/api/feed/types')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ code: 'lay_mash', name: 'Layers Mash', poultryCategory: 'LAYER', lowStockThresholdKg: 100 });
    expect(created.status).toBe(201);
    expect(created.body.feedType).toMatchObject({
      code: 'LAY_MASH',
      name: 'Layers Mash',
      lowStockThresholdGrams: 100000,
      currentStockGrams: 0,
      isLowStock: true,
      isActive: true,
    });

    const dup = await request(app)
      .post('/api/feed/types')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ code: 'LAY_MASH', name: 'Dup' });
    expect(dup.status).toBe(409);

    const updated = await request(app)
      .patch(`/api/feed/types/${created.body.feedType.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ name: 'Layers Mash Premium', isActive: false });
    expect(updated.status).toBe(200);
    expect(updated.body.feedType).toMatchObject({ name: 'Layers Mash Premium', isActive: false });
  });

  it('records receipts, issues, and adjustments with exact gram balances, flock/house checks, and reconciliation', async () => {
    const manager = await makeUser({ role: 'MANAGER' });
    const s = await signIn(manager.email);
    const today = new Date().toISOString().slice(0, 10);
    const { house, flock } = await seedHouseAndFlock(s.cookie, s.csrf);

    const ft = (
      await request(app)
        .post('/api/feed/types')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'LAY-1', name: 'Layers Mash', lowStockThresholdKg: 25 })
    ).body.feedType as { id: number };

    // Receipt: +100.5 kg = +100500g
    const rec = await request(app)
      .post('/api/feed/receipts')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, quantityKg: 100.5, movementDate: today, referenceNo: 'GRN-01', idempotencyKey: 'key-rec-001' });
    expect(rec.status).toBe(201);
    expect(rec.body.movement).toMatchObject({
      movementType: 'STOCK_RECEIVED',
      quantityDeltaGrams: 100500,
      balanceBeforeGrams: 0,
      balanceAfterGrams: 100500,
    });

    // Issue: -60.25 kg = -60250g -> 40250g remaining
    const iss = await request(app)
      .post('/api/feed/issues')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, flockId: flock.id, quantityKg: 60.25, movementDate: today, idempotencyKey: 'key-iss-001' });
    expect(iss.status).toBe(201);
    expect(iss.body.movement).toMatchObject({
      movementType: 'FEED_ISSUED',
      quantityDeltaGrams: -60250,
      balanceBeforeGrams: 100500,
      balanceAfterGrams: 40250,
      flockId: flock.id,
      houseId: house.id,
      houseCode: 'LAY-01',
    });

    // Insufficient stock issue rejected (40.25 kg available, 50 kg requested)
    const overIss = await request(app)
      .post('/api/feed/issues')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, flockId: flock.id, quantityKg: 50, movementDate: today, idempotencyKey: 'key-iss-over' });
    expect(overIss.status).toBe(400);

    // Negative adjustment (-20 kg -> 20.25 kg, triggers lowStockThreshold 25 kg)
    const adjNeg = await request(app)
      .post('/api/feed/adjustments')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, quantityDeltaKg: -20, movementDate: today, reason: 'Spillage loss', idempotencyKey: 'key-adj-neg1' });
    expect(adjNeg.status).toBe(201);
    expect(adjNeg.body.movement.balanceAfterGrams).toBe(20250);

    // Negative adjustment exceeding balance rejected
    const adjOver = await request(app)
      .post('/api/feed/adjustments')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, quantityDeltaKg: -25, movementDate: today, reason: 'Overdraw', idempotencyKey: 'key-adj-over' });
    expect(adjOver.status).toBe(400);

    // Summary & low stock alert check
    const sum = await request(app).get('/api/feed/summary?days=14').set('Cookie', s.cookie);
    expect(sum.status).toBe(200);
    expect(sum.body.totalStockGrams).toBe(20250);
    expect(sum.body.todayConsumedGrams).toBe(60250);
    expect(sum.body.lowStockAlerts).toHaveLength(1);
    expect(sum.body.lowStockAlerts[0].code).toBe('LAY-1');

    // Closed flock & inactive house rejected
    await prisma.house.update({ where: { id: house.id }, data: { status: 'MAINTENANCE' } });
    const maintIss = await request(app)
      .post('/api/feed/issues')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, flockId: flock.id, quantityKg: 5, movementDate: today, idempotencyKey: 'key-iss-maint' });
    expect(maintIss.status).toBe(400);
    await prisma.house.update({ where: { id: house.id }, data: { status: 'ACTIVE' } });

    await request(app)
      .post(`/api/flocks/${flock.id}/close`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'COMPLETED', eventDate: today, reason: 'Cycle done' });
    const closedIss = await request(app)
      .post('/api/feed/issues')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, flockId: flock.id, quantityKg: 5, movementDate: today, idempotencyKey: 'key-iss-closed' });
    expect(closedIss.status).toBe(400);

    expect((await reconcileFeedBalances()).ok).toBe(true);
  });

  it('enforces movement immutability, reversal rules, rollback, idempotency, and concurrent issue safety', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);
    const today = new Date().toISOString().slice(0, 10);
    const { flock } = await seedHouseAndFlock(s.cookie, s.csrf);

    const ft = (
      await request(app)
        .post('/api/feed/types')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'CONC-1', name: 'Grower Mash' })
    ).body.feedType as { id: number };

    // Duplicate idempotent receipt (sequential + concurrent)
    const r1 = await request(app)
      .post('/api/feed/receipts')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, quantityKg: 100, movementDate: today, idempotencyKey: 'dup-rec-key-1' });
    expect(r1.status).toBe(201);

    const r1Dup = await request(app)
      .post('/api/feed/receipts')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, quantityKg: 100, movementDate: today, idempotencyKey: 'dup-rec-key-1' });
    expect(r1Dup.status).toBe(200);
    expect(r1Dup.body.deduplicated).toBe(true);
    expect(r1Dup.body.movement.id).toBe(r1.body.movement.id);

    // Concurrent duplicate issues with same idempotencyKey
    const [ci1, ci2] = await Promise.all([
      request(app)
        .post('/api/feed/issues')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ feedTypeId: ft.id, flockId: flock.id, quantityKg: 30, movementDate: today, idempotencyKey: 'dup-iss-key-1' }),
      request(app)
        .post('/api/feed/issues')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ feedTypeId: ft.id, flockId: flock.id, quantityKg: 30, movementDate: today, idempotencyKey: 'dup-iss-key-1' }),
    ]);
    expect([ci1.status, ci2.status].sort()).toEqual([200, 201]);

    // Now 70 kg left; two concurrent 50 kg issues with different keys -> only ONE succeeds, stock = 20 kg
    const [c1, c2] = await Promise.all([
      request(app)
        .post('/api/feed/issues')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ feedTypeId: ft.id, flockId: flock.id, quantityKg: 50, movementDate: today, idempotencyKey: 'race-iss-1' }),
      request(app)
        .post('/api/feed/issues')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ feedTypeId: ft.id, flockId: flock.id, quantityKg: 50, movementDate: today, idempotencyKey: 'race-iss-2' }),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([201, 400]);

    const ftCheck = await request(app).get(`/api/feed/types/${ft.id}`).set('Cookie', s.cookie);
    expect(ftCheck.body.feedType.currentStockGrams).toBe(20000);

    // Reversing the original 100 kg receipt fails because only 20 kg remains
    const badRev = await request(app)
      .post(`/api/feed/movements/${r1.body.movement.id}/reverse`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ reason: 'Wrong receipt', idempotencyKey: 'rev-bad-receipt' });
    expect(badRev.status).toBe(400);

    // Deactivate feed type -> ordinary issue rejected, but legitimate reversal of the 30 kg issue succeeds
    await request(app)
      .patch(`/api/feed/types/${ft.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ isActive: false });

    const inactiveIss = await request(app)
      .post('/api/feed/issues')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, flockId: flock.id, quantityKg: 5, movementDate: today, idempotencyKey: 'iss-inactive' });
    expect(inactiveIss.status).toBe(400);

    const revOk = await request(app)
      .post(`/api/feed/movements/${ci1.body.movement.id}/reverse`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ reason: 'Duplicate entry', idempotencyKey: 'rev-iss-ok' });
    expect(revOk.status).toBe(201);
    expect(revOk.body.movement.quantityDeltaGrams).toBe(30000);

    // Duplicate reversal with new key -> 409; reversal of reversal -> 400
    const revAgain = await request(app)
      .post(`/api/feed/movements/${ci1.body.movement.id}/reverse`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ reason: 'Double reverse', idempotencyKey: 'rev-iss-again' });
    expect(revAgain.status).toBe(409);

    const revOfRev = await request(app)
      .post(`/api/feed/movements/${revOk.body.movement.id}/reverse`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ reason: 'Reverse reversal', idempotencyKey: 'rev-of-rev' });
    expect(revOfRev.status).toBe(400);

    // No generic PATCH/DELETE on movements
    expect(
      (await request(app).delete(`/api/feed/movements/${r1.body.movement.id}`).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf)).status,
    ).toBe(404);
    expect(
      (await request(app).patch(`/api/feed/movements/${r1.body.movement.id}`).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf).send({}))
        .status,
    ).toBe(404);

    // Reactivate feed type for rollback test
    await request(app)
      .patch(`/api/feed/types/${ft.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ isActive: true });

    // Simulated ledger rollback leaves stock unchanged
    const origTx = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(((fn: (tx: unknown) => Promise<unknown>) =>
      origTx((tx) => {
        vi.spyOn(tx.feedStockMovement, 'create').mockRejectedValueOnce(new Error('Simulated feed ledger failure'));
        return fn(tx);
      })) as typeof prisma.$transaction);

    const rolledBack = await request(app)
      .post('/api/feed/adjustments')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ft.id, quantityDeltaKg: 10, movementDate: today, reason: 'Rollback', idempotencyKey: 'adj-rollback' });
    expect(rolledBack.status).toBe(500);

    expect((await reconcileFeedBalances()).ok).toBe(true);
  });

  it('enforces RBAC across all six roles', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const as = await signIn(admin.email);
    const ft = (
      await request(app)
        .post('/api/feed/types')
        .set('Cookie', as.cookie)
        .set('X-CSRF-Token', as.csrf)
        .send({ code: 'RBAC-F', name: 'RBAC Feed' })
    ).body.feedType as { id: number };

    expect((await request(app).get('/api/feed/types')).status).toBe(401);

    const worker = await makeUser({ role: 'WORKER' });
    const ws = await signIn(worker.email);
    expect((await request(app).get('/api/feed/types').set('Cookie', ws.cookie)).status).toBe(200);
    expect((await request(app).get('/api/feed/movements').set('Cookie', ws.cookie)).status).toBe(200);
    expect((await request(app).get('/api/feed/summary').set('Cookie', ws.cookie)).status).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/feed/receipts')
          .set('Cookie', ws.cookie)
          .set('X-CSRF-Token', ws.csrf)
          .send({ feedTypeId: ft.id, quantityKg: 10, movementDate: '2026-12-12', idempotencyKey: 'wrk-deny-1' })
      ).status,
    ).toBe(403);

    for (const role of ['DISPATCHER', 'DRIVER', 'CUSTOMER'] as const) {
      const u = await makeUser({ role });
      const s = await signIn(u.email);
      expect((await request(app).get('/api/feed/types').set('Cookie', s.cookie)).status).toBe(403);
      expect((await request(app).get('/api/feed/movements').set('Cookie', s.cookie)).status).toBe(403);
      expect((await request(app).get('/api/feed/summary').set('Cookie', s.cookie)).status).toBe(403);
    }
  });

  it('passes Phase 3B stock integrity acceptance: idempotency, concurrency, and ledger reconciliation', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);
    const today = new Date().toISOString().slice(0, 10);
    const { flock } = await seedHouseAndFlock(s.cookie, s.csrf, { code: 'ACC-H1', ref: 'FLK-ACC-1' });

    // A. Idempotency across all 5 mutation types (receipt, issue, +adj, -adj, reversal)
    const ftIdem = (
      await request(app)
        .post('/api/feed/types')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'IDEM-1', name: 'Idempotency Mash' })
    ).body.feedType as { id: number };

    const rec1 = await request(app)
      .post('/api/feed/receipts')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftIdem.id, quantityKg: 100, movementDate: today, idempotencyKey: 'acc-idem-rec' });
    const rec2 = await request(app)
      .post('/api/feed/receipts')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftIdem.id, quantityKg: 100, movementDate: today, idempotencyKey: 'acc-idem-rec' });
    expect(rec1.status).toBe(201);
    expect(rec2.status).toBe(200);
    expect(rec2.body.deduplicated).toBe(true);
    expect(rec2.body.movement.id).toBe(rec1.body.movement.id);

    const iss1 = await request(app)
      .post('/api/feed/issues')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftIdem.id, flockId: flock.id, quantityKg: 20, movementDate: today, idempotencyKey: 'acc-idem-iss' });
    const iss2 = await request(app)
      .post('/api/feed/issues')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftIdem.id, flockId: flock.id, quantityKg: 20, movementDate: today, idempotencyKey: 'acc-idem-iss' });
    expect(iss1.status).toBe(201);
    expect(iss2.status).toBe(200);
    expect(iss2.body.deduplicated).toBe(true);

    const posAdj1 = await request(app)
      .post('/api/feed/adjustments')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftIdem.id, quantityDeltaKg: 10, movementDate: today, reason: 'Pos adj', idempotencyKey: 'acc-idem-padj' });
    const posAdj2 = await request(app)
      .post('/api/feed/adjustments')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftIdem.id, quantityDeltaKg: 10, movementDate: today, reason: 'Pos adj', idempotencyKey: 'acc-idem-padj' });
    expect(posAdj1.status).toBe(201);
    expect(posAdj2.status).toBe(200);
    expect(posAdj2.body.deduplicated).toBe(true);

    const negAdj1 = await request(app)
      .post('/api/feed/adjustments')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftIdem.id, quantityDeltaKg: -5, movementDate: today, reason: 'Neg adj', idempotencyKey: 'acc-idem-nadj' });
    const negAdj2 = await request(app)
      .post('/api/feed/adjustments')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftIdem.id, quantityDeltaKg: -5, movementDate: today, reason: 'Neg adj', idempotencyKey: 'acc-idem-nadj' });
    expect(negAdj1.status).toBe(201);
    expect(negAdj2.status).toBe(200);
    expect(negAdj2.body.deduplicated).toBe(true);

    const rev1 = await request(app)
      .post(`/api/feed/movements/${negAdj1.body.movement.id}/reverse`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ reason: 'Rev neg adj', idempotencyKey: 'acc-idem-rev' });
    const rev2 = await request(app)
      .post(`/api/feed/movements/${negAdj1.body.movement.id}/reverse`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ reason: 'Rev neg adj', idempotencyKey: 'acc-idem-rev' });
    expect(rev1.status).toBe(201);
    expect(rev2.status).toBe(200);
    expect(rev2.body.deduplicated).toBe(true);

    // Final balance: 100 - 20 + 10 - 5 + 5 = 90 kg (90000g), exactly 5 movements
    expect(await prisma.feedStockMovement.count({ where: { feedTypeId: ftIdem.id } })).toBe(5);
    expect((await prisma.feedType.findUniqueOrThrow({ where: { id: ftIdem.id } })).currentStockGrams).toBe(90000);

    // B. Concurrency: 100 kg feed -> two simultaneous 70 kg issues -> only 1 succeeds, balance = 30 kg
    // Then four simultaneous 15 kg issues -> only 2 succeed, balance = 0 kg
    const ftConc = (
      await request(app)
        .post('/api/feed/types')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'CONC-ACC', name: 'Concurrency Mash' })
    ).body.feedType as { id: number };

    await request(app)
      .post('/api/feed/receipts')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftConc.id, quantityKg: 100, movementDate: today, idempotencyKey: 'acc-conc-rec' });

    const [p70a, p70b] = await Promise.all([
      request(app)
        .post('/api/feed/issues')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ feedTypeId: ftConc.id, flockId: flock.id, quantityKg: 70, movementDate: today, idempotencyKey: 'acc-70-a' }),
      request(app)
        .post('/api/feed/issues')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ feedTypeId: ftConc.id, flockId: flock.id, quantityKg: 70, movementDate: today, idempotencyKey: 'acc-70-b' }),
    ]);
    expect([p70a.status, p70b.status].sort()).toEqual([201, 400]);
    expect((await prisma.feedType.findUniqueOrThrow({ where: { id: ftConc.id } })).currentStockGrams).toBe(30000);

    const p15s = await Promise.all([1, 2, 3, 4].map((n) =>
      request(app)
        .post('/api/feed/issues')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ feedTypeId: ftConc.id, flockId: flock.id, quantityKg: 15, movementDate: today, idempotencyKey: `acc-15-${n}` }),
    ));
    expect(p15s.map((r) => r.status).sort()).toEqual([201, 201, 400, 400]);
    expect((await prisma.feedType.findUniqueOrThrow({ where: { id: ftConc.id } })).currentStockGrams).toBe(0);

    // C. Ledger reconciliation sequence: +100 -> -30 -> +10 adj -> reverse +10 adj => 70 kg (70000g)
    const ftRec = (
      await request(app)
        .post('/api/feed/types')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'RECON-1', name: 'Reconciliation Mash' })
    ).body.feedType as { id: number };

    await request(app)
      .post('/api/feed/receipts')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftRec.id, quantityKg: 100, movementDate: today, idempotencyKey: 'acc-rec-100' });
    await request(app)
      .post('/api/feed/issues')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftRec.id, flockId: flock.id, quantityKg: 30, movementDate: today, idempotencyKey: 'acc-iss-30' });
    const adj10 = await request(app)
      .post('/api/feed/adjustments')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ feedTypeId: ftRec.id, quantityDeltaKg: 10, movementDate: today, reason: 'Adj +10', idempotencyKey: 'acc-adj-10' });
    await request(app)
      .post(`/api/feed/movements/${adj10.body.movement.id}/reverse`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ reason: 'Reverse +10 adj', idempotencyKey: 'acc-rev-10' });

    const recMovements = await prisma.feedStockMovement.findMany({ where: { feedTypeId: ftRec.id } });
    const independentSum = recMovements.reduce((sum, m) => sum + m.quantityDeltaGrams, 0);
    expect(independentSum).toBe(70000);
    expect((await prisma.feedType.findUniqueOrThrow({ where: { id: ftRec.id } })).currentStockGrams).toBe(70000);
    expect((await reconcileFeedBalances()).ok).toBe(true);

    // Deliberately corrupt cached balance -> reconcileFeedBalances detects mismatch without silently repairing
    await prisma.feedType.update({ where: { id: ftRec.id }, data: { currentStockGrams: 99999 } });
    const mismatchRes = await reconcileFeedBalances();
    expect(mismatchRes.ok).toBe(false);
    expect(mismatchRes.mismatches).toContainEqual({
      feedTypeId: ftRec.id,
      code: 'RECON-1',
      cachedGrams: 99999,
      ledgerGrams: 70000,
    });
    expect((await prisma.feedType.findUniqueOrThrow({ where: { id: ftRec.id } })).currentStockGrams).toBe(99999);
  });
});
