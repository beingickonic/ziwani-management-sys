import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, resetDb, signIn } from './helpers';

async function signInAgent(email: string) {
  const s = await signIn(email);
  return {
    get: (url: string) => request(app).get(url).set('Cookie', s.cookie),
    post: (url: string) => request(app).post(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    patch: (url: string) => request(app).patch(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
  };
}

async function seedFlock(adminId: number, population = 300) {
  const house = await prisma.house.create({
    data: {
      code: 'H-VAC1',
      name: 'Vac House 1',
      houseType: 'LAYER',
      capacity: 500,
      status: 'ACTIVE',
      createdById: adminId,
    },
  });
  const flock = await prisma.flock.create({
    data: {
      reference: 'FLK-VAC1',
      name: 'Layer Vac Flock',
      poultryType: 'LAYER',
      initialPopulation: population,
      currentPopulation: population,
      arrivalDate: new Date('2026-11-01T00:00:00.000Z'),
      houseId: house.id,
      status: 'ACTIVE',
      createdById: adminId,
    },
  });
  return { house, flock };
}

describe('vaccination management API', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('manages vaccine catalogue, schedules, status transitions, and blocks status-only completion', async () => {
    const { user: admin, email } = await makeUser({ role: 'ADMIN' });
    const { flock } = await seedFlock(admin.id, 300);
    const agent = await signInAgent(email);

    const vRes = await agent.post('/api/poultry-health/vaccines').send({
      code: 'ND-LASOTA',
      name: 'Newcastle LaSota',
      targetPoultryType: 'ALL',
      diseasePrevented: 'Newcastle Disease',
      administrationMethod: 'DRINKING_WATER',
      manufacturer: 'Kevevapi',
      formulation: 'Live freeze-dried',
      storageInstructions: '2-8 C',
    });
    expect(vRes.status).toBe(201);
    const vaccineId = vRes.body.vaccine.id;

    // Duplicate code rejected
    expect(
      (
        await agent.post('/api/poultry-health/vaccines').send({
          code: 'ND-LASOTA',
          name: 'Dup',
          targetPoultryType: 'ALL',
          diseasePrevented: 'ND',
          administrationMethod: 'DRINKING_WATER',
        })
      ).status,
    ).toBe(409);

    // Edit vaccine
    const editRes = await agent.patch(`/api/poultry-health/vaccines/${vaccineId}`).send({
      manufacturer: 'Kevevapi Kenya',
    });
    expect(editRes.status).toBe(200);
    expect(editRes.body.vaccine.manufacturer).toBe('Kevevapi Kenya');

    // Create schedule
    const schedRes = await agent.post('/api/poultry-health/vaccination-schedules').send({
      scheduleName: 'Week 3 Booster',
      flockId: flock.id,
      vaccineId,
      scheduledDate: '2026-12-01',
      veterinaryGuidanceSource: 'Dr. Mwangi Protocol #5',
      vetInstructions: 'Mix in chlorine-free water',
    });
    expect(schedRes.status).toBe(201);
    const schedId = schedRes.body.schedule.id;

    // Cannot mark COMPLETED via status endpoint without actual administration record
    const fakeComplete = await agent.patch(`/api/poultry-health/vaccination-schedules/${schedId}/status`).send({
      status: 'COMPLETED',
    });
    expect(fakeComplete.status).toBe(400);

    // Postpone schedule
    const postpone = await agent.patch(`/api/poultry-health/vaccination-schedules/${schedId}/status`).send({
      status: 'POSTPONED',
      postponedToDate: '2026-12-20',
      statusReason: 'Awaiting cold-chain delivery',
    });
    expect(postpone.status).toBe(200);
    expect(postpone.body.schedule.status).toBe('POSTPONED');
    expect(postpone.body.schedule.effectiveDate).toBe('2026-12-20');

    // Create another schedule and mark missed
    const sched2 = await agent.post('/api/poultry-health/vaccination-schedules').send({
      flockId: flock.id,
      vaccineId,
      scheduledDate: '2026-12-05',
      veterinaryGuidanceSource: 'Dr. Mwangi Protocol #5',
    });
    const missed = await agent
      .patch(`/api/poultry-health/vaccination-schedules/${sched2.body.schedule.id}/status`)
      .send({
        status: 'MISSED',
        statusReason: 'Staff shortage on scheduled day',
      });
    expect(missed.status).toBe(200);
    expect(missed.body.schedule.status).toBe('MISSED');

    const summary = await agent.get('/api/poultry-health/vaccinations/summary');
    expect(summary.status).toBe(200);
    expect(summary.body.postponedCount).toBe(1);
  });

  it('validates administration, rejects expired batches & over-population, enforces idempotency, and syncs reminders idempotently', async () => {
    const { user: manager, email } = await makeUser({ role: 'MANAGER' });
    const { flock } = await seedFlock(manager.id, 250);
    const agent = await signInAgent(email);

    const vRes = await agent.post('/api/poultry-health/vaccines').send({
      code: 'IBD-1',
      name: 'Gumboro Intermediate',
      targetPoultryType: 'LAYER',
      diseasePrevented: 'Infectious Bursal Disease',
      administrationMethod: 'DRINKING_WATER',
    });
    const vaccineId = vRes.body.vaccine.id;

    // Schedule due tomorrow -> triggers upcoming reminder
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const schedRes = await agent.post('/api/poultry-health/vaccination-schedules').send({
      flockId: flock.id,
      vaccineId,
      scheduledDate: tomorrow,
      veterinaryGuidanceSource: 'Dr. Kamau Protocol',
    });
    const schedId = schedRes.body.schedule.id;

    // Reminder sync is idempotent
    const sync1 = await agent.post('/api/poultry-health/vaccinations/reminders/sync').send({});
    expect(sync1.status).toBe(200);
    expect(sync1.body.createdCount).toBe(1);

    const sync2 = await agent.post('/api/poultry-health/vaccinations/reminders/sync').send({});
    expect(sync2.status).toBe(200);
    expect(sync2.body.createdCount).toBe(0);

    // Expired batch rejected
    const expired = await agent.post('/api/poultry-health/vaccinations').send({
      scheduleId: schedId,
      flockId: flock.id,
      vaccineId,
      administeredDate: '2026-12-13',
      birdsCovered: 240,
      birdsMissed: 10,
      administrationMethod: 'DRINKING_WATER',
      batchNumber: 'LOT-EXP',
      expiryDate: '2026-12-12',
    });
    expect(expired.status).toBe(400);

    // Exceeding flock population rejected
    const overPop = await agent.post('/api/poultry-health/vaccinations').send({
      scheduleId: schedId,
      flockId: flock.id,
      vaccineId,
      administeredDate: '2026-12-13',
      birdsCovered: 245,
      birdsMissed: 10,
      administrationMethod: 'DRINKING_WATER',
      batchNumber: 'LOT-OK',
      expiryDate: '2027-06-01',
    });
    expect(overPop.status).toBe(400);

    // Valid administration with idempotency key completes schedule and leaves flock population unchanged
    const payload = {
      scheduleId: schedId,
      flockId: flock.id,
      vaccineId,
      administeredDate: '2026-12-13',
      birdsCovered: 245,
      birdsMissed: 5,
      administrationMethod: 'DRINKING_WATER',
      batchNumber: 'LOT-OK-1',
      expiryDate: '2027-06-01',
      dosageInstructions: '1000 doses in 20L water',
      idempotencyKey: 'vac-idem-key-0001',
    };
    const rec1 = await agent.post('/api/poultry-health/vaccinations').send(payload);
    expect(rec1.status).toBe(201);
    expect(rec1.body.deduplicated).toBe(false);

    const rec2 = await agent.post('/api/poultry-health/vaccinations').send(payload);
    expect(rec2.status).toBe(200);
    expect(rec2.body.deduplicated).toBe(true);
    expect(rec2.body.record.id).toBe(rec1.body.record.id);

    const schedAfter = await prisma.vaccinationSchedule.findUniqueOrThrow({ where: { id: schedId } });
    expect(schedAfter.status).toBe('COMPLETED');

    const flockAfter = await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } });
    expect(flockAfter.currentPopulation).toBe(250);

    // Deactivating vaccine preserves historical record
    await agent.patch(`/api/poultry-health/vaccines/${vaccineId}`).send({ isActive: false });
    const history = await agent.get('/api/poultry-health/vaccinations');
    expect(history.status).toBe(200);
    expect(history.body.items).toHaveLength(1);
  });

  it('enforces 6-role RBAC on vaccination endpoints', async () => {
    const { email: workerEmail } = await makeUser({ role: 'WORKER' });
    const { email: dispEmail } = await makeUser({ role: 'DISPATCHER' });
    const { email: driverEmail } = await makeUser({ role: 'DRIVER' });
    const { email: custEmail } = await makeUser({ role: 'CUSTOMER' });

    const workerAgent = await signInAgent(workerEmail);
    expect((await workerAgent.get('/api/poultry-health/vaccines')).status).toBe(200);
    expect((await workerAgent.get('/api/poultry-health/vaccination-schedules')).status).toBe(200);
    expect((await workerAgent.get('/api/poultry-health/vaccinations')).status).toBe(200);
    expect((await workerAgent.post('/api/poultry-health/vaccines').send({})).status).toBe(403);
    expect((await workerAgent.post('/api/poultry-health/vaccinations/reminders/sync').send({})).status).toBe(403);

    for (const em of [dispEmail, driverEmail, custEmail]) {
      const ag = await signInAgent(em);
      expect((await ag.get('/api/poultry-health/vaccines')).status).toBe(403);
      expect((await ag.get('/api/poultry-health/vaccinations/summary')).status).toBe(403);
    }
  });
});
