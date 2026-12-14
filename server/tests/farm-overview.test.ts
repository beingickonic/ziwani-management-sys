import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, resetDb, signIn } from './helpers';

beforeEach(resetDb);

describe('GET /api/dashboard/farm-overview', () => {
  it('aggregates live house, flock, population, and alert metrics across the full lifecycle', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);
    const today = new Date().toISOString().slice(0, 10);

    // 1. Create two houses: H1 (1000), H2 (500)
    const h1 = (
      await request(app)
        .post('/api/houses')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'LAY-01', name: 'Layer 1', houseType: 'LAYER', capacity: 1000 })
    ).body.house;
    const h2 = (
      await request(app)
        .post('/api/houses')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'LAY-02', name: 'Layer 2', houseType: 'LAYER', capacity: 500 })
    ).body.house;

    // 2. Place 450 birds in LAY-02 (90% >= 85% -> approaching capacity alert)
    const f1 = (
      await request(app)
        .post('/api/flocks')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({
          reference: 'FLK-OV-1',
          name: 'Overview Batch 1',
          poultryType: 'LAYER',
          initialPopulation: 450,
          arrivalDate: today,
          houseId: h2.id,
        })
    ).body.flock;

    // 3. Mortality (-10 -> 440), Addition (+60 -> 500, 100% full), Adjustment (-20 -> 480)
    await request(app)
      .post(`/api/flocks/${f1.id}/mortality`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ quantity: 10, eventDate: today, reason: 'Daily check' });

    await request(app)
      .post(`/api/flocks/${f1.id}/additions`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ quantity: 60, eventDate: today, reason: 'Added pullets' });

    const fullOv = await request(app).get('/api/dashboard/farm-overview?days=30').set('Cookie', s.cookie);
    expect(fullOv.status).toBe(200);
    expect(fullOv.body.flocks.currentBirdPopulation).toBe(500);
    expect(fullOv.body.alerts.some((a: { id: string }) => a.id === `house-full-${h2.id}`)).toBe(true);

    await request(app)
      .post(`/api/flocks/${f1.id}/adjustments`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ quantityDelta: -20, eventDate: today, reason: 'Headcount check' });

    // 4. Transfer FLK-OV-1 to LAY-01
    await request(app)
      .post(`/api/flocks/${f1.id}/transfer`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ houseId: h1.id, eventDate: today, reason: 'Move to larger house' });

    const midOv = await request(app).get('/api/dashboard/farm-overview?days=30').set('Cookie', s.cookie);
    expect(midOv.status).toBe(200);
    expect(midOv.body.houses).toMatchObject({
      total: 2,
      active: 2,
      occupiedHouses: 1,
      totalCapacity: 1500,
      occupiedCapacity: 480,
      availableCapacity: 1020,
    });
    expect(midOv.body.flocks).toMatchObject({
      active: 1,
      completed: 0,
      closed: 0,
      activeInitialPopulation: 450,
      currentBirdPopulation: 480,
    });
    expect(midOv.body.population).toMatchObject({
      mortality: 10,
      additions: 60,
      adjustmentsNet: -20,
      transfers: 1,
    });
    expect(midOv.body.recentEvents.length).toBeGreaterThanOrEqual(5);

    // 5. Close flock -> active birds & occupancy return to 0, completed = 1
    await request(app)
      .post(`/api/flocks/${f1.id}/close`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'COMPLETED', eventDate: today, reason: 'Cycle complete' });

    const endOv = await request(app).get('/api/dashboard/farm-overview?days=30').set('Cookie', s.cookie);
    expect(endOv.status).toBe(200);
    expect(endOv.body.houses.occupiedCapacity).toBe(0);
    expect(endOv.body.houses.availableCapacity).toBe(1500);
    expect(endOv.body.flocks).toMatchObject({
      active: 0,
      completed: 1,
      closed: 1,
      currentBirdPopulation: 0,
    });
  });

  it('surfaces maintenance, inactive-house-with-flock, and zero-population alerts', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);
    const today = new Date().toISOString().slice(0, 10);

    const hMaint = (
      await request(app)
        .post('/api/houses')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'MNT-01', name: 'Maint House', houseType: 'GENERAL', capacity: 300 })
    ).body.house;
    await request(app)
      .patch(`/api/houses/${hMaint.id}/status`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ status: 'MAINTENANCE' });

    const hInact = (
      await request(app)
        .post('/api/houses')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({ code: 'INA-01', name: 'Inactive House', houseType: 'LAYER', capacity: 300 })
    ).body.house;
    const fZero = (
      await request(app)
        .post('/api/flocks')
        .set('Cookie', s.cookie)
        .set('X-CSRF-Token', s.csrf)
        .send({
          reference: 'FLK-ZERO',
          name: 'Zero Pop Flock',
          poultryType: 'LAYER',
          initialPopulation: 50,
          arrivalDate: today,
          houseId: hInact.id,
        })
    ).body.flock;
    await request(app)
      .post(`/api/flocks/${fZero.id}/mortality`)
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send({ quantity: 50, eventDate: today, reason: 'All lost' });
    await prisma.house.update({ where: { id: hInact.id }, data: { status: 'INACTIVE' } });

    const res = await request(app).get('/api/dashboard/farm-overview').set('Cookie', s.cookie);
    expect(res.status).toBe(200);
    const ids = res.body.alerts.map((a: { id: string }) => a.id);
    expect(ids).toContain(`house-maint-${hMaint.id}`);
    expect(ids).toContain(`house-inactive-flock-${hInact.id}`);
    expect(ids).toContain(`flock-zero-${fZero.id}`);
  });

  it('enforces RBAC and query validation on /api/dashboard/farm-overview', async () => {
    expect((await request(app).get('/api/dashboard/farm-overview')).status).toBe(401);

    for (const role of ['ADMIN', 'MANAGER', 'WORKER'] as const) {
      const u = await makeUser({ role });
      const s = await signIn(u.email);
      expect((await request(app).get('/api/dashboard/farm-overview').set('Cookie', s.cookie)).status).toBe(200);
      expect((await request(app).get('/api/dashboard/farm-overview?days=0').set('Cookie', s.cookie)).status).toBe(400);
    }

    for (const role of ['DISPATCHER', 'DRIVER', 'CUSTOMER'] as const) {
      const u = await makeUser({ role });
      const s = await signIn(u.email);
      expect((await request(app).get('/api/dashboard/farm-overview').set('Cookie', s.cookie)).status).toBe(403);
    }
  });
});
