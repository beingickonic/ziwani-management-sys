import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, resetDb, signIn } from './helpers';

beforeEach(resetDb);

async function createHouseViaApi(
  cookie: string,
  csrf: string,
  overrides: Partial<{ code: string; name: string; houseType: string; capacity: number }> = {},
) {
  const res = await request(app)
    .post('/api/houses')
    .set('Cookie', cookie)
    .set('X-CSRF-Token', csrf)
    .send({
      code: overrides.code ?? 'LAY-01',
      name: overrides.name ?? 'Layer House 1',
      houseType: overrides.houseType ?? 'LAYER',
      capacity: overrides.capacity ?? 1000,
    });
  expect(res.status).toBe(201);
  return res.body.house as { id: number; code: string; name: string; capacity: number; status: string };
}

describe('flocks API', () => {
  it('creates a flock in an ACTIVE house with PLACEMENT event, occupancy update, and audit log', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);
    const house = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-01', capacity: 1000 });

    const res = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: ' flk-2026-01 ',
        name: 'Isa Brown Batch A',
        poultryType: 'LAYER',
        breed: 'Isa Brown',
        purpose: 'EGG_PRODUCTION',
        initialPopulation: 600,
        arrivalDate: '2026-12-01',
        sourceName: 'Kenchic Hatchery',
        houseId: house.id,
        notes: 'Point of lay pullets',
      });

    expect(res.status).toBe(201);
    expect(res.body.flock).toMatchObject({
      reference: 'FLK-2026-01',
      name: 'Isa Brown Batch A',
      poultryType: 'LAYER',
      breed: 'Isa Brown',
      purpose: 'EGG_PRODUCTION',
      initialPopulation: 600,
      currentPopulation: 600,
      arrivalDate: '2026-12-01',
      sourceName: 'Kenchic Hatchery',
      houseId: house.id,
      houseCode: 'LAY-01',
      status: 'ACTIVE',
      closedAt: null,
    });

    const eventsRes = await request(app)
      .get(`/api/flocks/${res.body.flock.id}/events`)
      .set('Cookie', s.cookie);
    expect(eventsRes.status).toBe(200);
    expect(eventsRes.body.events).toHaveLength(1);
    expect(eventsRes.body.events[0]).toMatchObject({
      flockId: res.body.flock.id,
      eventType: 'PLACEMENT',
      quantityDelta: 600,
      populationBefore: 0,
      populationAfter: 600,
      fromHouseId: null,
      toHouseId: house.id,
      toHouseCode: 'LAY-01',
      eventDate: '2026-12-01',
    });

    const houseRes = await request(app).get(`/api/houses/${house.id}`).set('Cookie', s.cookie);
    expect(houseRes.status).toBe(200);
    expect(houseRes.body.house).toMatchObject({
      currentOccupancy: 600,
      availableCapacity: 400,
      activeFlockCount: 1,
    });

    expect(
      await prisma.auditLog.count({
        where: { action: 'FLOCK_CREATED', entity: 'Flock', entityId: String(res.body.flock.id) },
      }),
    ).toBe(1);
  });

  it('rejects duplicate reference, invalid population, missing house, non-ACTIVE house, and over-capacity placement', async () => {
    const manager = await makeUser({ role: 'MANAGER' });
    const s = await signIn(manager.email);

    const activeHouse = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-01', capacity: 500 });
    const maintHouse = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-02', capacity: 500 });
    const inactiveHouse = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-03', capacity: 500 });

    await request(app)
      .patch(`/api/houses/${maintHouse.id}/status`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'MAINTENANCE' });

    await request(app)
      .patch(`/api/houses/${inactiveHouse.id}/status`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'INACTIVE' });

    // Place 300 birds first
    const first = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-001',
        name: 'Batch 1',
        poultryType: 'LAYER',
        initialPopulation: 300,
        arrivalDate: '2026-12-01',
        houseId: activeHouse.id,
      });
    expect(first.status).toBe(201);

    // Duplicate reference (case-insensitive normalization)
    const dup = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'flk-001',
        name: 'Batch 1 Dup',
        poultryType: 'LAYER',
        initialPopulation: 100,
        arrivalDate: '2026-12-01',
        houseId: activeHouse.id,
      });
    expect(dup.status).toBe(409);

    // Invalid populations
    for (const pop of [0, -5, 10.5]) {
      const r = await request(app)
        .post('/api/flocks')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({
          reference: 'FLK-BAD',
          name: 'Bad Pop',
          poultryType: 'LAYER',
          initialPopulation: pop,
          arrivalDate: '2026-12-01',
          houseId: activeHouse.id,
        });
      expect(r.status).toBe(400);
    }

    // Missing house
    const missing = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-NO-HOUSE',
        name: 'No House',
        poultryType: 'LAYER',
        initialPopulation: 100,
        arrivalDate: '2026-12-01',
        houseId: 999999,
      });
    expect(missing.status).toBe(404);

    // Maintenance and inactive houses
    for (const badHouse of [maintHouse, inactiveHouse]) {
      const r = await request(app)
        .post('/api/flocks')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({
          reference: `FLK-BAD-${badHouse.id}`,
          name: 'Inactive Placement',
          poultryType: 'LAYER',
          initialPopulation: 100,
          arrivalDate: '2026-12-01',
          houseId: badHouse.id,
        });
      expect(r.status).toBe(400);
    }

    // Over remaining capacity (500 - 300 = 200 remaining; 201 must fail)
    const over = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-OVER',
        name: 'Over Capacity',
        poultryType: 'LAYER',
        initialPopulation: 201,
        arrivalDate: '2026-12-01',
        houseId: activeHouse.id,
      });
    expect(over.status).toBe(400);
  });

  it('lists, searches, filters, sorts, paginates, and retrieves flock details', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);
    const h1 = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-01', capacity: 1000 });
    const h2 = await createHouseViaApi(s.cookie, s.csrf, { code: 'BRO-01', houseType: 'BROILER', capacity: 1000 });

    await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-L1',
        name: 'Alpha Layers',
        poultryType: 'LAYER',
        purpose: 'EGG_PRODUCTION',
        initialPopulation: 400,
        arrivalDate: '2026-11-01',
        houseId: h1.id,
      });

    await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-B1',
        name: 'Beta Broilers',
        poultryType: 'BROILER',
        purpose: 'MEAT',
        initialPopulation: 250,
        arrivalDate: '2026-12-01',
        houseId: h2.id,
      });

    const filtered = await request(app)
      .get('/api/flocks?poultryType=BROILER&purpose=MEAT&search=Beta')
      .set('Cookie', s.cookie);
    expect(filtered.status).toBe(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0].reference).toBe('FLK-B1');

    const sorted = await request(app)
      .get('/api/flocks?sortBy=currentPopulation&sortDir=asc&page=1&pageSize=1')
      .set('Cookie', s.cookie);
    expect(sorted.status).toBe(200);
    expect(sorted.body.total).toBe(2);
    expect(sorted.body.items).toHaveLength(1);
    expect(sorted.body.items[0].reference).toBe('FLK-B1');

    const detail = await request(app).get(`/api/flocks/${sorted.body.items[0].id}`).set('Cookie', s.cookie);
    expect(detail.status).toBe(200);
    expect(detail.body.flock.houseCode).toBe('BRO-01');

    const notFoundRes = await request(app).get('/api/flocks/999999').set('Cookie', s.cookie);
    expect(notFoundRes.status).toBe(404);
  });

  it('updates allowed metadata and rejects direct edits to population or lifecycle fields', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);
    const house = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-01', capacity: 1000 });

    const created = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-UPD',
        name: 'Original Name',
        poultryType: 'LAYER',
        initialPopulation: 200,
        arrivalDate: '2026-12-01',
        houseId: house.id,
      });
    const flockId = created.body.flock.id;

    const updated = await request(app)
      .patch(`/api/flocks/${flockId}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        name: 'Updated Name',
        breed: 'Hy-Line Brown',
        purpose: 'EGG_PRODUCTION',
        sourceName: 'Meru Hatcheries',
        notes: 'Updated metadata',
      });
    expect(updated.status).toBe(200);
    expect(updated.body.flock).toMatchObject({
      name: 'Updated Name',
      breed: 'Hy-Line Brown',
      purpose: 'EGG_PRODUCTION',
      sourceName: 'Meru Hatcheries',
      notes: 'Updated metadata',
      currentPopulation: 200,
      initialPopulation: 200,
    });
    expect(
      await prisma.auditLog.count({
        where: { action: 'FLOCK_UPDATED', entity: 'Flock', entityId: String(flockId) },
      }),
    ).toBe(1);

    for (const forbiddenPayload of [
      { currentPopulation: 150 },
      { initialPopulation: 150 },
      { houseId: house.id },
      { status: 'SOLD' },
      { closedAt: '2026-12-10T00:00:00.000Z' },
    ]) {
      const bad = await request(app)
        .patch(`/api/flocks/${flockId}`)
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send(forbiddenPayload);
      expect(bad.status).toBe(400);
    }
  });

  it('transfers a whole flock between active houses, enforces constraints, and rolls back atomically on failure', async () => {
    const manager = await makeUser({ role: 'MANAGER' });
    const s = await signIn(manager.email);

    const h1 = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-01', capacity: 500 });
    const h2 = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-02', capacity: 500 });
    const hSmall = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-03', capacity: 200 });
    const hMaint = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-04', capacity: 500 });

    await request(app)
      .patch(`/api/houses/${hMaint.id}/status`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'MAINTENANCE' });

    const created = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-TRN',
        name: 'Transfer Flock',
        poultryType: 'LAYER',
        initialPopulation: 350,
        arrivalDate: '2026-12-01',
        houseId: h1.id,
      });
    const flockId = created.body.flock.id;

    // Same house rejected
    const same = await request(app)
      .post(`/api/flocks/${flockId}/transfer`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ houseId: h1.id, eventDate: '2026-12-05' });
    expect(same.status).toBe(400);

    // Maintenance house rejected
    const maint = await request(app)
      .post(`/api/flocks/${flockId}/transfer`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ houseId: hMaint.id, eventDate: '2026-12-05' });
    expect(maint.status).toBe(400);

    // Over capacity destination rejected
    const tooSmall = await request(app)
      .post(`/api/flocks/${flockId}/transfer`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ houseId: hSmall.id, eventDate: '2026-12-05' });
    expect(tooSmall.status).toBe(400);

    // Missing destination rejected
    const missing = await request(app)
      .post(`/api/flocks/${flockId}/transfer`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ houseId: 999999, eventDate: '2026-12-05' });
    expect(missing.status).toBe(404);

    // Simulate failure during event creation -> flock.houseId must roll back to h1
    const origTx = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(((fn: (tx: unknown) => Promise<unknown>) =>
      origTx((tx) => {
        vi.spyOn(tx.flockEvent, 'create').mockRejectedValueOnce(new Error('Simulated ledger failure'));
        return fn(tx);
      })) as typeof prisma.$transaction);

    const failedTx = await request(app)
      .post(`/api/flocks/${flockId}/transfer`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ houseId: h2.id, eventDate: '2026-12-05', notes: 'Should roll back' });
    expect(failedTx.status).toBe(500);

    const afterRollback = await request(app).get(`/api/flocks/${flockId}`).set('Cookie', s.cookie);
    expect(afterRollback.body.flock.houseId).toBe(h1.id);

    // Valid transfer succeeds
    const ok = await request(app)
      .post(`/api/flocks/${flockId}/transfer`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ houseId: h2.id, eventDate: '2026-12-05', notes: 'Deep cleaning of LAY-01' });
    expect(ok.status).toBe(200);
    expect(ok.body.flock.houseId).toBe(h2.id);
    expect(ok.body.flock.houseCode).toBe('LAY-02');

    const eventsRes = await request(app).get(`/api/flocks/${flockId}/events`).set('Cookie', s.cookie);
    expect(eventsRes.body.events).toHaveLength(2);
    expect(eventsRes.body.events[0]).toMatchObject({
      eventType: 'HOUSE_TRANSFER',
      quantityDelta: 0,
      populationBefore: 350,
      populationAfter: 350,
      fromHouseId: h1.id,
      fromHouseCode: 'LAY-01',
      toHouseId: h2.id,
      toHouseCode: 'LAY-02',
    });

    const h1After = await request(app).get(`/api/houses/${h1.id}`).set('Cookie', s.cookie);
    const h2After = await request(app).get(`/api/houses/${h2.id}`).set('Cookie', s.cookie);
    expect(h1After.body.house.currentOccupancy).toBe(0);
    expect(h2After.body.house.currentOccupancy).toBe(350);

    expect(
      await prisma.auditLog.count({
        where: { action: 'FLOCK_TRANSFERRED', entity: 'Flock', entityId: String(flockId) },
      }),
    ).toBe(1);
  });

  it('closes a flock with explicit reason, creates CLOSURE event, frees house capacity, and blocks further mutations', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);
    const h1 = await createHouseViaApi(s.cookie, s.csrf, { code: 'BRO-01', houseType: 'BROILER', capacity: 500 });
    const h2 = await createHouseViaApi(s.cookie, s.csrf, { code: 'BRO-02', houseType: 'BROILER', capacity: 500 });

    const created = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-CLS',
        name: 'Broiler Cycle 1',
        poultryType: 'BROILER',
        initialPopulation: 400,
        arrivalDate: '2026-11-01',
        houseId: h1.id,
      });
    const flockId = created.body.flock.id;

    // Missing reason rejected
    const noReason = await request(app)
      .post(`/api/flocks/${flockId}/close`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'COMPLETED', eventDate: '2026-12-10' });
    expect(noReason.status).toBe(400);

    // Invalid terminal status rejected
    const badStatus = await request(app)
      .post(`/api/flocks/${flockId}/close`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'ACTIVE', eventDate: '2026-12-10', reason: 'Invalid status test' });
    expect(badStatus.status).toBe(400);

    // Valid closure
    const closed = await request(app)
      .post(`/api/flocks/${flockId}/close`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'COMPLETED', eventDate: '2026-12-10', reason: 'Batch sold to processor at 6 weeks' });
    expect(closed.status).toBe(200);
    expect(closed.body.flock.status).toBe('COMPLETED');
    expect(closed.body.flock.closedAt).toBeTruthy();

    // House occupancy is now 0
    const houseRes = await request(app).get(`/api/houses/${h1.id}`).set('Cookie', s.cookie);
    expect(houseRes.body.house.currentOccupancy).toBe(0);

    // Further update, transfer, and close are rejected
    const patchClosed = await request(app)
      .patch(`/api/flocks/${flockId}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ name: 'Should Fail' });
    expect(patchClosed.status).toBe(400);

    const transferClosed = await request(app)
      .post(`/api/flocks/${flockId}/transfer`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ houseId: h2.id, eventDate: '2026-12-11' });
    expect(transferClosed.status).toBe(400);

    const closeAgain = await request(app)
      .post(`/api/flocks/${flockId}/close`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'COMPLETED', eventDate: '2026-12-11', reason: 'Double close' });
    expect(closeAgain.status).toBe(400);

    // Event history preserved & no general-purpose event edit/delete endpoints exist
    const eventsRes = await request(app).get(`/api/flocks/${flockId}/events`).set('Cookie', s.cookie);
    expect(eventsRes.body.events).toHaveLength(2);
    expect(eventsRes.body.events[0]).toMatchObject({
      eventType: 'CLOSURE',
      quantityDelta: 0,
      populationBefore: 400,
      populationAfter: 400,
      reason: 'Batch sold to processor at 6 weeks',
    });

    const createEventAttempt = await request(app)
      .post(`/api/flocks/${flockId}/events`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ eventType: 'MORTALITY', quantityDelta: -10 });
    expect(createEventAttempt.status).toBe(404);

    const deleteEventAttempt = await request(app)
      .delete(`/api/flocks/${flockId}/events/${eventsRes.body.events[0].id}`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf);
    expect(deleteEventAttempt.status).toBe(404);

    expect(
      await prisma.auditLog.count({
        where: { action: 'FLOCK_CLOSED', entity: 'Flock', entityId: String(flockId) },
      }),
    ).toBe(1);
  });

  it('enforces RBAC across all six roles and rejects unauthenticated requests', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const adminSession = await signIn(admin.email);
    const h1 = await createHouseViaApi(adminSession.cookie, adminSession.csrf, { code: 'LAY-01', capacity: 1000 });
    const h2 = await createHouseViaApi(adminSession.cookie, adminSession.csrf, { code: 'LAY-02', capacity: 1000 });

    const created = await request(app)
      .post('/api/flocks')
      .set('Cookie', adminSession.cookie)
      .set('X-CSRF-Token', adminSession.csrf)
      .send({
        reference: 'FLK-RBAC',
        name: 'RBAC Flock',
        poultryType: 'LAYER',
        initialPopulation: 100,
        arrivalDate: '2026-12-01',
        houseId: h1.id,
      });
    const flockId = created.body.flock.id;

    expect((await request(app).get('/api/flocks')).status).toBe(401);

    // WORKER: read-only
    const worker = await makeUser({ role: 'WORKER' });
    const ws = await signIn(worker.email);
    expect((await request(app).get('/api/flocks').set('Cookie', ws.cookie)).status).toBe(200);
    expect((await request(app).get(`/api/flocks/${flockId}`).set('Cookie', ws.cookie)).status).toBe(200);
    expect((await request(app).get(`/api/flocks/${flockId}/events`).set('Cookie', ws.cookie)).status).toBe(200);

    expect(
      (
        await request(app)
          .post('/api/flocks')
          .set('Cookie', ws.cookie)
          .set('X-CSRF-Token', ws.csrf)
          .send({
            reference: 'FLK-W',
            name: 'Worker Flock',
            poultryType: 'LAYER',
            initialPopulation: 50,
            arrivalDate: '2026-12-01',
            houseId: h1.id,
          })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/flocks/${flockId}`)
          .set('Cookie', ws.cookie)
          .set('X-CSRF-Token', ws.csrf)
          .send({ name: 'Worker Edit' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/flocks/${flockId}/transfer`)
          .set('Cookie', ws.cookie)
          .set('X-CSRF-Token', ws.csrf)
          .send({ houseId: h2.id, eventDate: '2026-12-05' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/flocks/${flockId}/close`)
          .set('Cookie', ws.cookie)
          .set('X-CSRF-Token', ws.csrf)
          .send({ status: 'COMPLETED', eventDate: '2026-12-10', reason: 'Worker close' })
      ).status,
    ).toBe(403);

    // DISPATCHER, DRIVER, CUSTOMER: 403 on all flock endpoints
    for (const role of ['DISPATCHER', 'DRIVER', 'CUSTOMER'] as const) {
      const u = await makeUser({ role });
      const s = await signIn(u.email);
      expect((await request(app).get('/api/flocks').set('Cookie', s.cookie)).status).toBe(403);
      expect((await request(app).get(`/api/flocks/${flockId}`).set('Cookie', s.cookie)).status).toBe(403);
      expect((await request(app).get(`/api/flocks/${flockId}/events`).set('Cookie', s.cookie)).status).toBe(403);
      expect(
        (
          await request(app)
            .post('/api/flocks')
            .set('Cookie', s.cookie)
            .set('X-CSRF-Token', s.csrf)
            .send({
              reference: `FLK-${role}`,
              name: 'Denied',
              poultryType: 'LAYER',
              initialPopulation: 10,
              arrivalDate: '2026-12-01',
              houseId: h1.id,
            })
        ).status,
      ).toBe(403);
    }
  });

  it('records mortality, validates boundaries, updates house occupancy, and logs audit', async () => {
    const manager = await makeUser({ role: 'MANAGER' });
    const s = await signIn(manager.email);
    const house = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-M1', capacity: 500 });

    const created = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-MORT-1',
        name: 'Mortality Test Flock',
        poultryType: 'LAYER',
        initialPopulation: 100,
        arrivalDate: '2026-12-01',
        houseId: house.id,
      });
    const flockId = created.body.flock.id;

    // Invalid inputs: zero, negative, exceeding population, bad date, missing reason
    for (const bad of [
      { quantity: 0, eventDate: '2026-12-02', reason: 'Zero test' },
      { quantity: -5, eventDate: '2026-12-02', reason: 'Negative test' },
      { quantity: 101, eventDate: '2026-12-02', reason: 'Exceeds population' },
      { quantity: 5, eventDate: '12/02/2026', reason: 'Bad date format' },
      { quantity: 5, eventDate: '2026-12-02' },
    ]) {
      const r = await request(app)
        .post(`/api/flocks/${flockId}/mortality`)
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send(bad);
      expect(r.status).toBe(400);
    }

    const ok = await request(app)
      .post(`/api/flocks/${flockId}/mortality`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ quantity: 8, eventDate: '2026-12-03', reason: 'Heat stress', notes: 'Afternoon check' });
    expect(ok.status).toBe(200);
    expect(ok.body.flock.currentPopulation).toBe(92);
    expect(ok.body.flock.initialPopulation).toBe(100);

    const hRes = await request(app).get(`/api/houses/${house.id}`).set('Cookie', s.cookie);
    expect(hRes.body.house.currentOccupancy).toBe(92);

    const evRes = await request(app).get(`/api/flocks/${flockId}/events`).set('Cookie', s.cookie);
    expect(evRes.body.events[0]).toMatchObject({
      eventType: 'MORTALITY',
      quantityDelta: -8,
      populationBefore: 100,
      populationAfter: 92,
      reason: 'Heat stress',
      notes: 'Afternoon check',
    });

    expect(
      await prisma.auditLog.count({
        where: { action: 'FLOCK_MORTALITY_RECORDED', entity: 'Flock', entityId: String(flockId) },
      }),
    ).toBe(1);
  });

  it('records additions and controlled adjustments with capacity, house-status, and closed-flock guards', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);
    const house = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-A1', capacity: 200 });

    const created = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-ADD-1',
        name: 'Addition & Adjustment Flock',
        poultryType: 'LAYER',
        initialPopulation: 150,
        arrivalDate: '2026-12-01',
        houseId: house.id,
      });
    const flockId = created.body.flock.id;

    // Addition exceeding capacity (50 remaining) rejected
    const overAdd = await request(app)
      .post(`/api/flocks/${flockId}/additions`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ quantity: 51, eventDate: '2026-12-02', reason: 'Over capacity batch' });
    expect(overAdd.status).toBe(400);

    // Valid addition
    const okAdd = await request(app)
      .post(`/api/flocks/${flockId}/additions`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ quantity: 30, eventDate: '2026-12-02', reason: 'Replacement pullets' });
    expect(okAdd.status).toBe(200);
    expect(okAdd.body.flock.currentPopulation).toBe(180);

    // Controlled adjustment: zero and negative overshoot rejected
    expect(
      (
        await request(app)
          .post(`/api/flocks/${flockId}/adjustments`)
          .set('Cookie', s.cookie)
          .set('X-CSRF-Token', s.csrf)
          .send({ quantityDelta: 0, eventDate: '2026-12-03', reason: 'Zero invalid' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/flocks/${flockId}/adjustments`)
          .set('Cookie', s.cookie)
          .set('X-CSRF-Token', s.csrf)
          .send({ quantityDelta: -181, eventDate: '2026-12-03', reason: 'Would go negative' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/flocks/${flockId}/adjustments`)
          .set('Cookie', s.cookie)
          .set('X-CSRF-Token', s.csrf)
          .send({ quantityDelta: 21, eventDate: '2026-12-03', reason: 'Would exceed capacity' })
      ).status,
    ).toBe(400);

    // Valid negative adjustment
    const okAdj = await request(app)
      .post(`/api/flocks/${flockId}/adjustments`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ quantityDelta: -10, eventDate: '2026-12-03', reason: 'Physical headcount reconciliation' });
    expect(okAdj.status).toBe(200);
    expect(okAdj.body.flock.currentPopulation).toBe(170);

    // House in MAINTENANCE -> positive addition rejected
    await prisma.house.update({ where: { id: house.id }, data: { status: 'MAINTENANCE' } });

    const maintAdd = await request(app)
      .post(`/api/flocks/${flockId}/additions`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ quantity: 5, eventDate: '2026-12-04', reason: 'Maintenance check' });
    expect(maintAdd.status).toBe(400);

    // Close flock -> mortality, addition, and adjustment all rejected
    await request(app)
      .post(`/api/flocks/${flockId}/close`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'COMPLETED', eventDate: '2026-12-05', reason: 'Cycle complete' });

    for (const [ep, body] of [
      ['mortality', { quantity: 1, eventDate: '2026-12-06', reason: 'Closed check' }],
      ['additions', { quantity: 1, eventDate: '2026-12-06', reason: 'Closed check' }],
      ['adjustments', { quantityDelta: 1, eventDate: '2026-12-06', reason: 'Closed check' }],
    ] as const) {
      const r = await request(app)
        .post(`/api/flocks/${flockId}/${ep}`)
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send(body);
      expect(r.status).toBe(400);
    }

    expect(
      await prisma.auditLog.count({
        where: { action: 'FLOCK_ADDITION_RECORDED', entity: 'Flock', entityId: String(flockId) },
      }),
    ).toBe(1);
    expect(
      await prisma.auditLog.count({
        where: { action: 'FLOCK_POPULATION_ADJUSTED', entity: 'Flock', entityId: String(flockId) },
      }),
    ).toBe(1);
  });

  it('rolls back population changes on ledger failure, prevents concurrent overdraw/overshoot, and enforces RBAC', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);
    const house = await createHouseViaApi(s.cookie, s.csrf, { code: 'LAY-C1', capacity: 120 });

    const created = await request(app)
      .post('/api/flocks')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({
        reference: 'FLK-CONC-1',
        name: 'Concurrency Flock',
        poultryType: 'LAYER',
        initialPopulation: 100,
        arrivalDate: '2026-12-01',
        houseId: house.id,
      });
    const flockId = created.body.flock.id;

    // Atomic rollback on simulated ledger failure
    const origTx = prisma.$transaction.bind(prisma);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(((fn: (tx: unknown) => Promise<unknown>) =>
      origTx((tx) => {
        vi.spyOn(tx.flockEvent, 'create').mockRejectedValueOnce(new Error('Simulated population ledger failure'));
        return fn(tx);
      })) as typeof prisma.$transaction);

    const rolledBack = await request(app)
      .post(`/api/flocks/${flockId}/mortality`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ quantity: 20, eventDate: '2026-12-02', reason: 'Rollback test' });
    expect(rolledBack.status).toBe(500);

    const afterRollback = await request(app).get(`/api/flocks/${flockId}`).set('Cookie', s.cookie);
    expect(afterRollback.body.flock.currentPopulation).toBe(100);

    // Concurrent mortality requests (two 60-bird deductions on 100 birds -> at most one succeeds, never negative)
    const [m1, m2] = await Promise.all([
      request(app)
        .post(`/api/flocks/${flockId}/mortality`)
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ quantity: 60, eventDate: '2026-12-02', reason: 'Concurrent mort 1' }),
      request(app)
        .post(`/api/flocks/${flockId}/mortality`)
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ quantity: 60, eventDate: '2026-12-02', reason: 'Concurrent mort 2' }),
    ]);
    expect([m1.status, m2.status].filter((st) => st === 200).length).toBe(1);
    const afterConcMort = await request(app).get(`/api/flocks/${flockId}`).set('Cookie', s.cookie);
    expect(afterConcMort.body.flock.currentPopulation).toBe(40);

    // Concurrent addition requests (capacity 120, occupied 40 -> available 80; two 50-bird additions -> at most one succeeds)
    const [a1, a2] = await Promise.all([
      request(app)
        .post(`/api/flocks/${flockId}/additions`)
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ quantity: 50, eventDate: '2026-12-03', reason: 'Concurrent add 1' }),
      request(app)
        .post(`/api/flocks/${flockId}/additions`)
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ quantity: 50, eventDate: '2026-12-03', reason: 'Concurrent add 2' }),
    ]);
    expect([a1.status, a2.status].filter((st) => st === 200).length).toBeLessThanOrEqual(1);
    const afterConcAdd = await request(app).get(`/api/flocks/${flockId}`).set('Cookie', s.cookie);
    expect(afterConcAdd.body.flock.currentPopulation).toBeLessThanOrEqual(120);

    // RBAC: WORKER, DISPATCHER, DRIVER, CUSTOMER all get 403
    for (const role of ['WORKER', 'DISPATCHER', 'DRIVER', 'CUSTOMER'] as const) {
      const u = await makeUser({ role });
      const us = await signIn(u.email);
      for (const [ep, body] of [
        ['mortality', { quantity: 1, eventDate: '2026-12-04', reason: 'RBAC check' }],
        ['additions', { quantity: 1, eventDate: '2026-12-04', reason: 'RBAC check' }],
        ['adjustments', { quantityDelta: 1, eventDate: '2026-12-04', reason: 'RBAC check' }],
      ] as const) {
        const r = await request(app)
          .post(`/api/flocks/${flockId}/${ep}`)
          .set('Cookie', us.cookie)
          .set('X-CSRF-Token', us.csrf)
          .send(body);
        expect(r.status).toBe(403);
      }
    }
  });
});
