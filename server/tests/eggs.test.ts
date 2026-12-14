import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, resetDb, signIn } from './helpers';

beforeEach(resetDb);

async function seedHouseAndFlock(
  cookie: string,
  csrf: string,
  opts: {
    houseCode?: string;
    flockRef?: string;
    poultryType?: 'LAYER' | 'BROILER' | 'KIENYEJI' | 'OTHER';
    purpose?: 'EGG_PRODUCTION' | 'MEAT' | 'DUAL_PURPOSE';
    population?: number;
  } = {},
) {
  const hRes = await request(app)
    .post('/api/houses')
    .set('Cookie', cookie)
    .set('X-CSRF-Token', csrf)
    .send({
      code: opts.houseCode ?? 'LAY-01',
      name: 'House 1',
      houseType: opts.poultryType === 'BROILER' ? 'BROILER' : 'LAYER',
      capacity: 1000,
    });
  expect(hRes.status).toBe(201);
  const house = hRes.body.house as { id: number; code: string };

  const fRes = await request(app)
    .post('/api/flocks')
    .set('Cookie', cookie)
    .set('X-CSRF-Token', csrf)
    .send({
      reference: opts.flockRef ?? 'FLK-EGG-1',
      name: 'Egg Flock 1',
      poultryType: opts.poultryType ?? 'LAYER',
      purpose: opts.purpose ?? 'EGG_PRODUCTION',
      initialPopulation: opts.population ?? 500,
      arrivalDate: '2026-12-01',
      houseId: house.id,
    });
  expect(fRes.status).toBe(201);
  return { house, flock: fRes.body.flock as { id: number; reference: string } };
}

describe('eggs API', () => {
  it('manages configurable packaging units with validation and default switching', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);

    // Reject zero/negative eggsPerUnit
    for (const bad of [0, -5, 1.5]) {
      const r = await request(app)
        .post('/api/eggs/packaging')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'BAD', name: 'Bad Unit', eggsPerUnit: bad });
      expect(r.status).toBe(400);
    }

    const u1 = await request(app)
      .post('/api/eggs/packaging')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ code: 'tray_30', name: 'Full tray (30)', eggsPerUnit: 30, isDefault: true });
    expect(u1.status).toBe(201);
    expect(u1.body.unit).toMatchObject({ code: 'TRAY_30', eggsPerUnit: 30, isDefault: true, isActive: true });

    // Duplicate code rejected
    const dup = await request(app)
      .post('/api/eggs/packaging')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ code: 'TRAY_30', name: 'Dup', eggsPerUnit: 30 });
    expect(dup.status).toBe(409);

    const u2 = await request(app)
      .post('/api/eggs/packaging')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ code: 'CRATE_24', name: 'Small crate (24)', eggsPerUnit: 24, isDefault: true });
    expect(u2.status).toBe(201);

    const list = await request(app).get('/api/eggs/packaging').set('Cookie', s.cookie);
    expect(list.status).toBe(200);
    const units = list.body.units as Array<{ id: number; code: string; isDefault: boolean }>;
    expect(units.find((u) => u.code === 'TRAY_30')?.isDefault).toBe(false);
    expect(units.find((u) => u.code === 'CRATE_24')?.isDefault).toBe(true);

    const patched = await request(app)
      .patch(`/api/eggs/packaging/${u1.body.unit.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ isActive: false });
    expect(patched.status).toBe(200);
    expect(patched.body.unit.isActive).toBe(false);

    expect(await prisma.auditLog.count({ where: { entity: 'EggPackagingUnit' } })).toBe(3);
  });

  it('records daily egg collections, reconciles grades, calculates laying rate, and guards against duplicates & invalid inputs', async () => {
    const manager = await makeUser({ role: 'MANAGER' });
    const s = await signIn(manager.email);
    const today = new Date().toISOString().slice(0, 10);

    const { house, flock } = await seedHouseAndFlock(s.cookie, s.csrf, {
      houseCode: 'LAY-01',
      flockRef: 'FLK-LAY-1',
      poultryType: 'LAYER',
      purpose: 'EGG_PRODUCTION',
      population: 500,
    });
    const { flock: broilerFlock } = await seedHouseAndFlock(s.cookie, s.csrf, {
      houseCode: 'BRO-01',
      flockRef: 'FLK-BRO-1',
      poultryType: 'BROILER',
      purpose: 'MEAT',
      population: 300,
    });

    // Invalid inputs: negative, zero total, bad date, mismatched house
    for (const bad of [
      { collectionDate: today, flockId: flock.id, normalEggs: -1, smallEggs: 5, crackedEggs: 0, damagedEggs: 0 },
      { collectionDate: today, flockId: flock.id, normalEggs: 0, smallEggs: 0, crackedEggs: 0, damagedEggs: 0 },
      { collectionDate: '12/12/2026', flockId: flock.id, normalEggs: 10, smallEggs: 0, crackedEggs: 0, damagedEggs: 0 },
      { collectionDate: today, flockId: flock.id, houseId: 99999, normalEggs: 10, smallEggs: 0, crackedEggs: 0, damagedEggs: 0 },
    ]) {
      const r = await request(app)
        .post('/api/eggs/collections')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send(bad);
      expect(r.status).toBe(400);
    }

    // Valid layer collection: 400 + 30 + 15 + 5 = 450 eggs / 500 birds = 90%
    const c1 = await request(app)
      .post('/api/eggs/collections')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        collectionDate: today,
        flockId: flock.id,
        houseId: house.id,
        normalEggs: 400,
        smallEggs: 30,
        crackedEggs: 15,
        damagedEggs: 5,
        notes: 'Morning + afternoon totals',
      });
    expect(c1.status).toBe(201);
    expect(c1.body.collection).toMatchObject({
      totalEggs: 450,
      liveBirdsAtCollection: 500,
      layingRatePct: 90,
      houseCode: 'LAY-01',
      flockReference: 'FLK-LAY-1',
    });

    // Broiler flock layingRatePct must be null (not calculated for meat poultry)
    const cBro = await request(app)
      .post('/api/eggs/collections')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        collectionDate: today,
        flockId: broilerFlock.id,
        normalEggs: 3,
        smallEggs: 0,
        crackedEggs: 0,
        damagedEggs: 0,
      });
    expect(cBro.status).toBe(201);
    expect(cBro.body.collection.layingRatePct).toBeNull();

    // Concurrent duplicate submissions for same flock/date -> at most one succeeds, other 409
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const [d1, d2] = await Promise.all([
      request(app)
        .post('/api/eggs/collections')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ collectionDate: yesterday, flockId: flock.id, normalEggs: 410, smallEggs: 10, crackedEggs: 5, damagedEggs: 2 }),
      request(app)
        .post('/api/eggs/collections')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ collectionDate: yesterday, flockId: flock.id, normalEggs: 410, smallEggs: 10, crackedEggs: 5, damagedEggs: 2 }),
    ]);
    expect([d1.status, d2.status].sort()).toEqual([201, 409]);

    // Update permitted fields & reject immutable fields
    const badPatch = await request(app)
      .patch(`/api/eggs/collections/${c1.body.collection.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ flockId: broilerFlock.id });
    expect(badPatch.status).toBe(400);

    const okPatch = await request(app)
      .patch(`/api/eggs/collections/${c1.body.collection.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ normalEggs: 405, notes: 'Recounted' });
    expect(okPatch.status).toBe(200);
    expect(okPatch.body.collection.totalEggs).toBe(455);

    // No generic delete endpoint
    const del = await request(app)
      .delete(`/api/eggs/collections/${c1.body.collection.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf);
    expect(del.status).toBe(404);

    // Summary reconciliation
    const sumRes = await request(app).get('/api/eggs/summary?days=14').set('Cookie', s.cookie);
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.today.totalEggs).toBe(458);
    expect(sumRes.body.weekly.totalEggs).toBe(458 + 427);
    expect(sumRes.body.period.totalEggs).toBe(458 + 427);

    // Closed flock rejected
    await request(app)
      .post(`/api/flocks/${flock.id}/close`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'COMPLETED', eventDate: today, reason: 'Done' });
    const closedRes = await request(app)
      .post('/api/eggs/collections')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ collectionDate: '2026-12-05', flockId: flock.id, normalEggs: 10, smallEggs: 0, crackedEggs: 0, damagedEggs: 0 });
    expect(closedRes.status).toBe(400);
  });

  it('enforces RBAC across all six roles for egg collections and packaging', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const as = await signIn(admin.email);
    const { flock } = await seedHouseAndFlock(as.cookie, as.csrf);
    const today = new Date().toISOString().slice(0, 10);

    expect((await request(app).get('/api/eggs/collections')).status).toBe(401);

    // MANAGER cannot manage packaging
    const manager = await makeUser({ role: 'MANAGER' });
    const ms = await signIn(manager.email);
    expect(
      (
        await request(app)
          .post('/api/eggs/packaging')
          .set('Cookie', ms.cookie)
          .set('X-CSRF-Token', ms.csrf)
          .send({ code: 'TRAY', name: 'Tray', eggsPerUnit: 30 })
      ).status,
    ).toBe(403);

    // WORKER is read-only
    const worker = await makeUser({ role: 'WORKER' });
    const ws = await signIn(worker.email);
    expect((await request(app).get('/api/eggs/collections').set('Cookie', ws.cookie)).status).toBe(200);
    expect((await request(app).get('/api/eggs/summary').set('Cookie', ws.cookie)).status).toBe(200);
    expect((await request(app).get('/api/eggs/packaging').set('Cookie', ws.cookie)).status).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/eggs/collections')
          .set('Cookie', ws.cookie)
          .set('X-CSRF-Token', ws.csrf)
          .send({ collectionDate: today, flockId: flock.id, normalEggs: 10, smallEggs: 0, crackedEggs: 0, damagedEggs: 0 })
      ).status,
    ).toBe(403);

    // DISPATCHER, DRIVER, CUSTOMER denied everywhere
    for (const role of ['DISPATCHER', 'DRIVER', 'CUSTOMER'] as const) {
      const u = await makeUser({ role });
      const s = await signIn(u.email);
      expect((await request(app).get('/api/eggs/collections').set('Cookie', s.cookie)).status).toBe(403);
      expect((await request(app).get('/api/eggs/summary').set('Cookie', s.cookie)).status).toBe(403);
      expect((await request(app).get('/api/eggs/packaging').set('Cookie', s.cookie)).status).toBe(403);
    }
  });
});
