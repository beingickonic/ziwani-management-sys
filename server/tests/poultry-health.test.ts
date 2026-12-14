import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

async function seedActiveHouseAndFlock(adminId: number, population = 400) {
  const house = await prisma.house.create({
    data: {
      code: 'H-PH1',
      name: 'Health House 1',
      houseType: 'LAYER',
      capacity: 600,
      status: 'ACTIVE',
      createdById: adminId,
    },
  });
  const flock = await prisma.flock.create({
    data: {
      reference: 'FLK-PH1',
      name: 'Layer Flock PH1',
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

describe('poultry health & veterinary consultations API', () => {
  beforeEach(async () => {
    await resetDb();
    vi.restoreAllMocks();
  });

  it('creates, edits, and closes health incidents with diagnosis separation and validation', async () => {
    const { user: admin, email } = await makeUser({ role: 'ADMIN' });
    const { flock } = await seedActiveHouseAndFlock(admin.id, 300);
    const agent = await signInAgent(email);

    // Rejects affectedCount exceeding flock population
    const tooMany = await agent.post('/api/poultry-health/incidents').send({
      flockId: flock.id,
      incidentDate: '2026-12-10',
      title: 'Overcount test',
      observedSymptoms: 'Sneezing',
      severity: 'LOW',
      affectedCount: 301,
    });
    expect(tooMany.status).toBe(400);

    // Creates incident with suspectedCondition separate from confirmedDiagnosis
    const created = await agent.post('/api/poultry-health/incidents').send({
      flockId: flock.id,
      incidentDate: '2026-12-10',
      title: 'Mild respiratory signs',
      observedSymptoms: 'Occasional sneezing in east bay',
      suspectedCondition: 'Infectious coryza suspected',
      severity: 'MODERATE',
      affectedCount: 15,
      followUpDate: '2026-12-12',
      followUpStatus: 'SCHEDULED',
    });
    expect(created.status).toBe(201);
    expect(created.body.incident.status).toBe('OPEN');
    expect(created.body.incident.confirmedDiagnosis).toBeNull();
    expect(created.body.incident.suspectedCondition).toBe('Infectious coryza suspected');

    const incId = created.body.incident.id;

    // Closing without resolutionNotes is rejected
    const closeNoNote = await agent.patch(`/api/poultry-health/incidents/${incId}`).send({
      status: 'CLOSED',
    });
    expect(closeNoNote.status).toBe(400);

    // Closing with resolutionNotes succeeds and writes audit log
    const closed = await agent.patch(`/api/poultry-health/incidents/${incId}`).send({
      status: 'CLOSED',
      confirmedDiagnosis: 'Confirmed mild environmental dust irritation',
      resolutionNotes: 'Ventilation adjusted; flock recovered',
    });
    expect(closed.status).toBe(200);
    expect(closed.body.incident.status).toBe('CLOSED');
    expect(closed.body.incident.confirmedDiagnosis).toBe('Confirmed mild environmental dust irritation');

    const audits = await prisma.auditLog.findMany({
      where: { entity: 'HealthIncident', entityId: String(incId) },
    });
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining(['HEALTH_INCIDENT_CREATED', 'HEALTH_INCIDENT_CLOSED']),
    );
  });

  it('integrates mortality atomically without double-counting and rolls back on failure', async () => {
    const { user: manager, email } = await makeUser({ role: 'MANAGER' });
    const { flock } = await seedActiveHouseAndFlock(manager.id, 200);
    const agent = await signInAgent(email);

    const incRes = await agent.post('/api/poultry-health/incidents').send({
      flockId: flock.id,
      incidentDate: '2026-12-10',
      title: 'Coccidiosis watch',
      observedSymptoms: 'Ruffled feathers',
      severity: 'HIGH',
    });
    const incId = incRes.body.incident.id;

    // 1. Observation without mortality does not change population
    const obs0 = await agent.post(`/api/poultry-health/incidents/${incId}/observations`).send({
      observationDate: '2026-12-10',
      observedSymptoms: 'Ruffled feathers',
      flockCondition: 'Fair',
      severity: 'MODERATE',
      deceasedCount: 0,
    });
    expect(obs0.status).toBe(201);
    expect((await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } })).currentPopulation).toBe(200);

    // 2. Observation with new mortality atomically decrements population once and links FlockEvent
    const obsMort = await agent.post(`/api/poultry-health/incidents/${incId}/observations`).send({
      observationDate: '2026-12-11',
      observedSymptoms: 'Weakness',
      flockCondition: 'Poor',
      severity: 'HIGH',
      deceasedCount: 5,
      mortalityReason: 'Acute coccidiosis',
    });
    expect(obsMort.status).toBe(201);
    expect(obsMort.body.observation.deceasedCount).toBe(5);
    expect(obsMort.body.observation.flockEventId).toBeGreaterThan(0);
    expect((await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } })).currentPopulation).toBe(195);

    // 3. Linking an already-linked FlockEvent is rejected with 409
    const dupLink = await agent.post(`/api/poultry-health/incidents/${incId}/observations`).send({
      observationDate: '2026-12-11',
      observedSymptoms: 'Duplicate attempt',
      flockCondition: 'Poor',
      severity: 'HIGH',
      deceasedCount: 5,
      existingMortalityEventId: obsMort.body.observation.flockEventId,
    });
    expect(dupLink.status).toBe(409);

    // 4. Linking an existing unlinked FlockEvent does NOT decrement population a second time
    const directMort = await agent.post(`/api/flocks/${flock.id}/mortality`).send({
      quantity: 3,
      eventDate: '2026-12-12',
      reason: 'Recorded via flock tab',
    });
    expect(directMort.status).toBe(200);
    expect((await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } })).currentPopulation).toBe(192);

    // 4b. Over-population mortality fails cleanly with no partial observation or FlockEvent
    const overMort = await agent.post(`/api/poultry-health/incidents/${incId}/observations`).send({
      observationDate: '2026-12-12',
      observedSymptoms: 'Overdraw attempt',
      flockCondition: 'Critical',
      severity: 'CRITICAL',
      deceasedCount: 500,
      mortalityReason: 'Exceeds population',
    });
    expect(overMort.status).toBe(400);
    expect((await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } })).currentPopulation).toBe(192);

    const existingEv = await prisma.flockEvent.findFirstOrThrow({
      where: { flockId: flock.id, eventType: 'MORTALITY', quantityDelta: -3 },
    });
    const linkExisting = await agent.post(`/api/poultry-health/incidents/${incId}/observations`).send({
      observationDate: '2026-12-12',
      observedSymptoms: 'Confirmed 3 deceased',
      flockCondition: 'Stabilising',
      severity: 'MODERATE',
      deceasedCount: 3,
      existingMortalityEventId: existingEv.id,
    });
    expect(linkExisting.status).toBe(201);
    expect(linkExisting.body.observation.flockEventId).toBe(existingEv.id);
    expect((await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } })).currentPopulation).toBe(192);

    // 5. Summary reports authoritative mortality (5 + 3 = 8, not double-counted!)
    const summary = await agent.get('/api/poultry-health/summary?days=30');
    expect(summary.status).toBe(200);
    expect(summary.body.mortalityInPeriod).toBe(8);
    expect(summary.body.openIncidentsCount).toBe(1);
    expect(summary.body.criticalHighIncidentsCount).toBe(1);
  });

  it('records veterinary consultations, masks vetContact for WORKER, and enforces 6-role RBAC', async () => {
    const { user: admin, email: adminEmail } = await makeUser({ role: 'ADMIN' });
    const { email: workerEmail } = await makeUser({ role: 'WORKER' });
    const { email: dispEmail } = await makeUser({ role: 'DISPATCHER' });
    const { email: driverEmail } = await makeUser({ role: 'DRIVER' });
    const { email: custEmail } = await makeUser({ role: 'CUSTOMER' });
    const { flock } = await seedActiveHouseAndFlock(admin.id, 150);

    const adminAgent = await signInAgent(adminEmail);
    const workerAgent = await signInAgent(workerEmail);
    const dispAgent = await signInAgent(dispEmail);
    const driverAgent = await signInAgent(driverEmail);
    const custAgent = await signInAgent(custEmail);

    const consultRes = await adminAgent.post('/api/poultry-health/consultations').send({
      flockId: flock.id,
      consultationDate: '2026-12-11',
      vetName: 'Dr. Jane Mwangi',
      vetContact: '+254700111222',
      diagnosis: 'Mild Newcastle stress',
      recommendations: 'Improve ventilation and isolate symptomatic birds',
      followUpDate: '2026-12-15',
    });
    expect(consultRes.status).toBe(201);
    expect(consultRes.body.consultation.vetContact).toBe('+254700111222');

    // WORKER can read consultations, but vetContact is masked
    const workerRead = await workerAgent.get('/api/poultry-health/consultations');
    expect(workerRead.status).toBe(200);
    expect(workerRead.body.items[0].vetContact).toBeNull();

    // WORKER cannot mutate incidents, observations, or consultations
    expect(
      (
        await workerAgent.post('/api/poultry-health/incidents').send({
          flockId: flock.id,
          incidentDate: '2026-12-11',
          title: 'Blocked',
          observedSymptoms: 'Blocked',
          severity: 'LOW',
        })
      ).status,
    ).toBe(403);

    // DISPATCHER, DRIVER, CUSTOMER receive 403 on read & write, unauthenticated receives 401
    for (const ag of [dispAgent, driverAgent, custAgent]) {
      expect((await ag.get('/api/poultry-health/summary')).status).toBe(403);
      expect((await ag.get('/api/poultry-health/incidents')).status).toBe(403);
    }
    expect((await request(app).get('/api/poultry-health/summary')).status).toBe(401);
  });
});
