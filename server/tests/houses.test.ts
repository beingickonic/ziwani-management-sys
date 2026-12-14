import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, resetDb, signIn } from './helpers';

beforeEach(resetDb);

describe('houses API', () => {
  it('creates a house with normalised code, ACTIVE default status, and audit log', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);

    const res = await request(app)
      .post('/api/houses')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ code: ' lay-01a ', name: 'Layer House 1', section: 'North', houseType: 'LAYER', capacity: 1500 });

    expect(res.status).toBe(201);
    expect(res.body.house).toMatchObject({
      code: 'LAY-01A',
      name: 'Layer House 1',
      section: 'North',
      houseType: 'LAYER',
      capacity: 1500,
      status: 'ACTIVE',
      currentOccupancy: 0,
      availableCapacity: 1500,
      activeFlockCount: 0,
    });
    expect(await prisma.auditLog.count({ where: { action: 'HOUSE_CREATED', entity: 'House' } })).toBe(1);
  });

  it('rejects duplicate house codes and invalid capacity / bodies', async () => {
    const manager = await makeUser({ role: 'MANAGER' });
    const s = await signIn(manager.email);

    await request(app)
      .post('/api/houses')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ code: 'LAY-01A', name: 'Layer 1', houseType: 'LAYER', capacity: 1000 });

    const dup = await request(app)
      .post('/api/houses')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ code: 'lay-01a', name: 'Duplicate', houseType: 'LAYER', capacity: 500 });
    expect(dup.status).toBe(409);

    for (const bad of [
      { code: 'H1', name: 'Zero', houseType: 'LAYER', capacity: 0 },
      { code: 'H1', name: 'Neg', houseType: 'LAYER', capacity: -10 },
      { code: 'H1', name: 'Float', houseType: 'LAYER', capacity: 10.5 },
      { code: 'H1', name: 'BadType', houseType: 'UNKNOWN', capacity: 10 },
    ]) {
      const r = await request(app)
        .post('/api/houses')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send(bad);
      expect(r.status).toBe(400);
    }
  });

  it('lists, searches, filters, sorts and paginates houses with occupancy', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);

    const h1 = (
      await request(app)
        .post('/api/houses')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'LAY-01', name: 'North Layers', section: 'North', houseType: 'LAYER', capacity: 1000 })
    ).body.house;
    const h2 = (
      await request(app)
        .post('/api/houses')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'BRO-01', name: 'South Broilers', section: 'South', houseType: 'BROILER', capacity: 500 })
    ).body.house;
    await request(app)
      .patch(`/api/houses/${h2.id}/status`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'MAINTENANCE' });

    await prisma.flock.create({
      data: {
        reference: 'FLK-1',
        name: 'Batch 1',
        poultryType: 'LAYER',
        initialPopulation: 700,
        currentPopulation: 650,
        arrivalDate: new Date('2026-12-01T00:00:00Z'),
        houseId: h1.id,
      },
    });

    const all = await request(app).get('/api/houses?sortBy=capacity&sortDir=desc').set('Cookie', s.cookie);
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(2);
    expect(all.body.items[0]).toMatchObject({ code: 'LAY-01', currentOccupancy: 650, availableCapacity: 350, activeFlockCount: 1 });

    const filtered = await request(app).get('/api/houses?status=MAINTENANCE&search=South').set('Cookie', s.cookie);
    expect(filtered.status).toBe(200);
    expect(filtered.body.items).toHaveLength(1);
    expect(filtered.body.items[0].code).toBe('BRO-01');
  });

  it('updates house details, blocks duplicate codes, and protects capacity below occupancy', async () => {
    const manager = await makeUser({ role: 'MANAGER' });
    const s = await signIn(manager.email);

    const h1 = (
      await request(app)
        .post('/api/houses')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'H-01', name: 'House 1', houseType: 'LAYER', capacity: 1000 })
    ).body.house;
    await request(app)
      .post('/api/houses')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ code: 'H-02', name: 'House 2', houseType: 'LAYER', capacity: 800 });

    await prisma.flock.create({
      data: {
        reference: 'FLK-OCC',
        name: 'Active',
        poultryType: 'LAYER',
        initialPopulation: 600,
        currentPopulation: 600,
        arrivalDate: new Date('2026-12-01T00:00:00Z'),
        houseId: h1.id,
      },
    });

    const dupCode = await request(app)
      .patch(`/api/houses/${h1.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ code: 'h-02' });
    expect(dupCode.status).toBe(409);

    const tooSmall = await request(app)
      .patch(`/api/houses/${h1.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ capacity: 599 });
    expect(tooSmall.status).toBe(400);

    const ok = await request(app)
      .patch(`/api/houses/${h1.id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ capacity: 600, name: 'House 1 Renamed' });
    expect(ok.status).toBe(200);
    expect(ok.body.house).toMatchObject({ name: 'House 1 Renamed', capacity: 600, availableCapacity: 0 });
    expect(await prisma.auditLog.count({ where: { action: 'HOUSE_CAPACITY_CHANGED', entityId: String(h1.id) } })).toBe(1);
  });

  it('blocks deactivating/maintenance while active flocks exist, allows once closed, and preserves history', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);

    const h1 = (
      await request(app)
        .post('/api/houses')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'H-ACT', name: 'Active House', houseType: 'BROILER', capacity: 500 })
    ).body.house;

    const flock = await prisma.flock.create({
      data: {
        reference: 'FLK-H1',
        name: 'Broilers',
        poultryType: 'BROILER',
        initialPopulation: 300,
        currentPopulation: 300,
        arrivalDate: new Date('2026-12-01T00:00:00Z'),
        houseId: h1.id,
      },
    });
    await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'PLACEMENT',
        quantityDelta: 300,
        populationBefore: 0,
        populationAfter: 300,
        toHouseId: h1.id,
        eventDate: new Date('2026-12-01T00:00:00Z'),
        recordedById: admin.user.id,
      },
    });

    const blocked = await request(app)
      .patch(`/api/houses/${h1.id}/status`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'INACTIVE' });
    expect(blocked.status).toBe(400);

    // Close the flock: occupancy drops to 0 and deactivation is allowed
    await prisma.flock.update({ where: { id: flock.id }, data: { status: 'COMPLETED', closedAt: new Date() } });

    const deactivated = await request(app)
      .patch(`/api/houses/${h1.id}/status`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'INACTIVE' });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.house).toMatchObject({ status: 'INACTIVE', currentOccupancy: 0, activeFlockCount: 0 });

    const flocksRes = await request(app).get(`/api/houses/${h1.id}/flocks`).set('Cookie', s.cookie);
    expect(flocksRes.status).toBe(200);
    expect(flocksRes.body.flocks).toHaveLength(1);

    const histRes = await request(app).get(`/api/houses/${h1.id}/history`).set('Cookie', s.cookie);
    expect(histRes.status).toBe(200);
    expect(histRes.body.history).toHaveLength(1);
    expect(histRes.body.history[0].eventType).toBe('PLACEMENT');
    expect(await prisma.auditLog.count({ where: { action: 'HOUSE_STATUS_CHANGED', entityId: String(h1.id) } })).toBe(1);
  });

  it('returns 404 for missing house IDs and 400 for invalid IDs', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);

    expect((await request(app).get('/api/houses/99999').set('Cookie', s.cookie)).status).toBe(404);
    expect((await request(app).get('/api/houses/99999/flocks').set('Cookie', s.cookie)).status).toBe(404);
    expect((await request(app).get('/api/houses/99999/history').set('Cookie', s.cookie)).status).toBe(404);
    expect(
      (await request(app).patch('/api/houses/99999').set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf).send({ name: 'Valid Name' })).status,
    ).toBe(404);
    expect((await request(app).get('/api/houses/not-a-number').set('Cookie', s.cookie)).status).toBe(400);
  });

  it('enforces RBAC across all 6 roles', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const adminS = await signIn(admin.email);
    const house = (
      await request(app)
        .post('/api/houses')
        .set('Cookie', adminS.cookie)
        .set('X-CSRF-Token', adminS.csrf)
        .send({ code: 'RBAC-1', name: 'RBAC House', houseType: 'LAYER', capacity: 500 })
    ).body.house;

    // WORKER: read allowed, mutations forbidden (403)
    const worker = await makeUser({ role: 'WORKER' });
    const workerS = await signIn(worker.email);
    expect((await request(app).get('/api/houses').set('Cookie', workerS.cookie)).status).toBe(200);
    expect((await request(app).get(`/api/houses/${house.id}`).set('Cookie', workerS.cookie)).status).toBe(200);
    expect((await request(app).get(`/api/houses/${house.id}/flocks`).set('Cookie', workerS.cookie)).status).toBe(200);
    expect((await request(app).get(`/api/houses/${house.id}/history`).set('Cookie', workerS.cookie)).status).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/houses')
          .set('Cookie', workerS.cookie)
          .set('X-CSRF-Token', workerS.csrf)
          .send({ code: 'W-1', name: 'Nope', houseType: 'LAYER', capacity: 100 })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/houses/${house.id}`)
          .set('Cookie', workerS.cookie)
          .set('X-CSRF-Token', workerS.csrf)
          .send({ name: 'Nope' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/houses/${house.id}/status`)
          .set('Cookie', workerS.cookie)
          .set('X-CSRF-Token', workerS.csrf)
          .send({ status: 'INACTIVE' })
      ).status,
    ).toBe(403);

    // DISPATCHER, DRIVER, CUSTOMER: all 403
    for (const role of ['DISPATCHER', 'DRIVER', 'CUSTOMER'] as const) {
      const u = await makeUser({ role });
      const s = await signIn(u.email);
      expect((await request(app).get('/api/houses').set('Cookie', s.cookie)).status).toBe(403);
      expect((await request(app).get(`/api/houses/${house.id}`).set('Cookie', s.cookie)).status).toBe(403);
      expect(
        (
          await request(app)
            .post('/api/houses')
            .set('Cookie', s.cookie)
            .set('X-CSRF-Token', s.csrf)
            .send({ code: 'X-1', name: 'Nope', houseType: 'LAYER', capacity: 100 })
        ).status,
      ).toBe(403);
    }
  });
});
