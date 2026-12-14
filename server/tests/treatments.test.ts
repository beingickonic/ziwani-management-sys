import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import * as auditService from '../src/services/audit.service';
import { app, makeUser, resetDb, signIn } from './helpers';

async function signInAgent(email: string) {
  const s = await signIn(email);
  return {
    get: (url: string) => request(app).get(url).set('Cookie', s.cookie),
    post: (url: string) => request(app).post(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    patch: (url: string) => request(app).patch(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
  };
}

async function seedTreatmentPrereqs(actorId: number) {
  const house = await prisma.house.create({
    data: { code: 'H-TRT-1', name: 'Treatment House', houseType: 'LAYER', capacity: 1000, status: 'ACTIVE' },
  });
  const activeFlock = await prisma.flock.create({
    data: {
      reference: 'FLK-TRT-1',
      name: 'Active Layer Flock',
      poultryType: 'LAYER',
      initialPopulation: 500,
      currentPopulation: 500,
      arrivalDate: new Date('2026-10-01T00:00:00.000Z'),
      houseId: house.id,
      status: 'ACTIVE',
      createdById: actorId,
    },
  });
  const closedFlock = await prisma.flock.create({
    data: {
      reference: 'FLK-TRT-CLOSED',
      name: 'Completed Flock',
      poultryType: 'LAYER',
      initialPopulation: 200,
      currentPopulation: 0,
      arrivalDate: new Date('2026-01-01T00:00:00.000Z'),
      houseId: house.id,
      status: 'COMPLETED',
      createdById: actorId,
    },
  });
  const otherFlock = await prisma.flock.create({
    data: {
      reference: 'FLK-TRT-2',
      name: 'Second Active Flock',
      poultryType: 'BROILER',
      initialPopulation: 300,
      currentPopulation: 300,
      arrivalDate: new Date('2026-11-01T00:00:00.000Z'),
      houseId: house.id,
      status: 'ACTIVE',
      createdById: actorId,
    },
  });
  const med = await prisma.medication.create({
    data: {
      code: 'AMX-50',
      name: 'Amoxicillin 50%',
      activeIngredient: 'Amoxicillin',
      productType: 'ANTIBIOTIC',
      formulation: 'POWDER',
      baseUnit: 'G',
      currentStockUnits: 5000,
      isActive: true,
      createdById: actorId,
    },
  });
  const batch = await prisma.medicationBatch.create({
    data: {
      medicationId: med.id,
      batchNumber: 'BATCH-AMX-1',
      expiryDate: new Date('2027-12-31T00:00:00.000Z'),
      initialQuantityUnits: 5000,
      currentQuantityUnits: 5000,
      receivedDate: new Date('2026-12-01T00:00:00.000Z'),
      createdById: actorId,
    },
  });
  const incidentFlock1 = await prisma.healthIncident.create({
    data: {
      reference: 'INC-TRT-1',
      flockId: activeFlock.id,
      houseId: house.id,
      incidentDate: new Date('2026-12-10T00:00:00.000Z'),
      title: 'Mild coughing',
      observedSymptoms: 'Sneezing in 10 birds',
      severity: 'MODERATE',
      recordedById: actorId,
    },
  });
  const incidentFlock2 = await prisma.healthIncident.create({
    data: {
      reference: 'INC-TRT-2',
      flockId: otherFlock.id,
      houseId: house.id,
      incidentDate: new Date('2026-12-10T00:00:00.000Z'),
      title: 'Other flock lethargy',
      observedSymptoms: 'Reduced feed intake',
      severity: 'LOW',
      recordedById: actorId,
    },
  });

  return { house, activeFlock, closedFlock, otherFlock, med, batch, incidentFlock1, incidentFlock2 };
}

describe('treatment management API (Phase 3C.5.2)', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('creates, edits, transitions status, logs audit/history, and leaves stock & flock population untouched', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const { activeFlock, med, batch, incidentFlock1 } = await seedTreatmentPrereqs(admin.user.id);
    const mgrAgent = await signInAgent(manager.email);

    const createRes = await mgrAgent.post('/api/poultry-health/treatments').send({
      flockId: activeFlock.id,
      incidentId: incidentFlock1.id,
      medicationId: med.id,
      reason: 'Bacterial respiratory infection',
      vetInstructionSource: 'Dr. Kamau Rx #108',
      prescribingVet: 'Dr. Kamau',
      startDate: '2026-12-13',
      endDate: '2026-12-18',
      dosageInstructions: '1 g per 2 L drinking water',
      administrationMethod: 'Drinking water',
      frequency: 'Once daily for 5 days',
      status: 'PLANNED',
      notes: 'Monitor water consumption',
    });
    expect(createRes.status).toBe(201);
    expect(createRes.body.status).toBe('PLANNED');
    expect(createRes.body.flockReference).toBe('FLK-TRT-1');
    expect(createRes.body.incidentReference).toBe('INC-TRT-1');
    const trtId = createRes.body.id;

    // Detail + TREATMENT_CREATED AuditLog history event (and ZERO TreatmentAdministration records)
    const detail1 = await mgrAgent.get(`/api/poultry-health/treatments/${trtId}`);
    expect(detail1.status).toBe(200);
    expect(detail1.body.events).toHaveLength(1);
    expect(detail1.body.events[0].action).toBe('TREATMENT_CREATED');
    expect(await prisma.treatmentAdministration.count()).toBe(0);

    // Edit while PLANNED (can update startDate & notes) -> still ZERO TreatmentAdministration records
    const editRes = await mgrAgent.patch(`/api/poultry-health/treatments/${trtId}`).send({
      startDate: '2026-12-14',
      endDate: '2026-12-19',
      notes: 'Updated schedule per vet call',
    });
    expect(editRes.status).toBe(200);
    expect(editRes.body.startDate).toBe('2026-12-14');
    expect(await prisma.treatmentAdministration.count()).toBe(0);

    // Transition PLANNED -> ACTIVE
    const startRes = await mgrAgent.patch(`/api/poultry-health/treatments/${trtId}/status`).send({
      status: 'ACTIVE',
      statusReason: 'Treatment started this morning',
    });
    expect(startRes.status).toBe(200);
    expect(startRes.body.status).toBe('ACTIVE');

    // Cannot change startDate once ACTIVE
    const badStartEdit = await mgrAgent.patch(`/api/poultry-health/treatments/${trtId}`).send({
      startDate: '2026-12-15',
    });
    expect(badStartEdit.status).toBe(400);

    // Transition ACTIVE -> COMPLETED
    const completeRes = await mgrAgent.patch(`/api/poultry-health/treatments/${trtId}/status`).send({
      status: 'COMPLETED',
      statusReason: '5-day plan completed',
      endDate: '2026-12-19',
    });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.status).toBe('COMPLETED');

    // Completed treatment cannot be edited or transitioned
    const editCompleted = await mgrAgent.patch(`/api/poultry-health/treatments/${trtId}`).send({
      notes: 'Should fail',
    });
    expect(editCompleted.status).toBe(400);
    const reopenCompleted = await mgrAgent.patch(`/api/poultry-health/treatments/${trtId}/status`).send({
      status: 'ACTIVE',
    });
    expect(reopenCompleted.status).toBe(400);

    // History comes from AuditLog (newest first); TreatmentAdministration remains 0
    const histRes = await mgrAgent.get(`/api/poultry-health/treatments/${trtId}/history`);
    expect(histRes.status).toBe(200);
    const actions = histRes.body.events.map((e: { action: string }) => e.action);
    expect(actions.slice().sort()).toEqual([
      'TREATMENT_COMPLETED',
      'TREATMENT_CREATED',
      'TREATMENT_STARTED',
      'TREATMENT_UPDATED',
    ]);
    expect(await prisma.treatmentAdministration.count()).toBe(0);

    // Audit logs recorded
    const audits = await prisma.auditLog.findMany({ where: { entity: 'Treatment', entityId: String(trtId) } });
    expect(audits.map((a) => a.action).sort()).toEqual([
      'TREATMENT_COMPLETED',
      'TREATMENT_CREATED',
      'TREATMENT_STARTED',
      'TREATMENT_UPDATED',
    ]);

    // No unintended medication stock or flock population changes
    const medAfter = await prisma.medication.findUniqueOrThrow({ where: { id: med.id } });
    const batchAfter = await prisma.medicationBatch.findUniqueOrThrow({ where: { id: batch.id } });
    const movementCount = await prisma.medicationStockMovement.count();
    const flockAfter = await prisma.flock.findUniqueOrThrow({ where: { id: activeFlock.id } });
    const flockEventCount = await prisma.flockEvent.count();
    expect(medAfter.currentStockUnits).toBe(5000);
    expect(batchAfter.currentQuantityUnits).toBe(5000);
    expect(movementCount).toBe(0);
    expect(flockAfter.currentPopulation).toBe(500);
    expect(flockEventCount).toBe(0);
  });

  it('rejects invalid/inactive flock, mismatched incident, bad dates, and cancellation without reason', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const { activeFlock, closedFlock, med, incidentFlock2 } = await seedTreatmentPrereqs(admin.user.id);
    const agent = await signInAgent(admin.email);

    // Missing flock
    const missingFlock = await agent.post('/api/poultry-health/treatments').send({
      flockId: 99999,
      medicationId: med.id,
      reason: 'Test reason',
      vetInstructionSource: 'Vet Rx',
      startDate: '2026-12-13',
      dosageInstructions: '1 ml/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
    });
    expect(missingFlock.status).toBe(404);

    // Inactive flock
    const inactiveFlock = await agent.post('/api/poultry-health/treatments').send({
      flockId: closedFlock.id,
      medicationId: med.id,
      reason: 'Test reason',
      vetInstructionSource: 'Vet Rx',
      startDate: '2026-12-13',
      dosageInstructions: '1 ml/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
    });
    expect(inactiveFlock.status).toBe(400);

    // Incident belonging to a different flock
    const badIncident = await agent.post('/api/poultry-health/treatments').send({
      flockId: activeFlock.id,
      incidentId: incidentFlock2.id,
      medicationId: med.id,
      reason: 'Test reason',
      vetInstructionSource: 'Vet Rx',
      startDate: '2026-12-13',
      dosageInstructions: '1 ml/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
    });
    expect(badIncident.status).toBe(400);

    // End date before start date
    const badDates = await agent.post('/api/poultry-health/treatments').send({
      flockId: activeFlock.id,
      medicationId: med.id,
      reason: 'Test reason',
      vetInstructionSource: 'Vet Rx',
      startDate: '2026-12-15',
      endDate: '2026-12-10',
      dosageInstructions: '1 ml/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
    });
    expect(badDates.status).toBe(400);

    // Create valid treatment then test cancellation reason requirement
    const created = await agent.post('/api/poultry-health/treatments').send({
      reference: 'TRT-CANCEL-1',
      flockId: activeFlock.id,
      medicationId: med.id,
      reason: 'Coccidiosis prevention',
      vetInstructionSource: 'Product label',
      startDate: '2026-12-13',
      dosageInstructions: '1 g/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
    });
    expect(created.status).toBe(201);

    const cancelNoReason = await agent
      .patch(`/api/poultry-health/treatments/${created.body.id}/status`)
      .send({ status: 'DISCONTINUED' });
    expect(cancelNoReason.status).toBe(400);

    const cancelWithReason = await agent
      .patch(`/api/poultry-health/treatments/${created.body.id}/status`)
      .send({ status: 'DISCONTINUED', statusReason: 'Vet switched prescription' });
    expect(cancelWithReason.status).toBe(200);
    expect(cancelWithReason.body.status).toBe('DISCONTINUED');
    expect(await prisma.treatmentAdministration.count()).toBe(0);

    // Zero-stock active medication can still be planned without requiring stock availability
    const zeroStockMed = await prisma.medication.create({
      data: {
        code: 'ZERO-STK',
        name: 'Zero Stock Med',
        activeIngredient: 'Test',
        productType: 'ANTIBIOTIC',
        formulation: 'LIQUID',
        baseUnit: 'ML',
        currentStockUnits: 0,
        isActive: true,
        createdById: admin.user.id,
      },
    });
    const zeroStockPlan = await agent.post('/api/poultry-health/treatments').send({
      flockId: activeFlock.id,
      medicationId: zeroStockMed.id,
      reason: 'Planned before restock',
      vetInstructionSource: 'Vet Rx #900',
      startDate: '2026-12-13',
      dosageInstructions: '1 ml/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
    });
    expect(zeroStockPlan.status).toBe(201);
    expect(await prisma.treatmentAdministration.count()).toBe(0);
  });

  it('supports search, filtering, pagination, and enforces 6-role RBAC', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const worker = await makeUser({ role: 'WORKER' });
    const dispatcher = await makeUser({ role: 'DISPATCHER' });
    const driver = await makeUser({ role: 'DRIVER' });
    const customer = await makeUser({ role: 'CUSTOMER' });
    const { activeFlock, otherFlock, med } = await seedTreatmentPrereqs(admin.user.id);

    const adminAgent = await signInAgent(admin.email);
    await adminAgent.post('/api/poultry-health/treatments').send({
      reference: 'TRT-SRCH-1',
      flockId: activeFlock.id,
      medicationId: med.id,
      reason: 'Alpha respiratory',
      vetInstructionSource: 'Dr. Wanjiku',
      startDate: '2026-12-10',
      dosageInstructions: '1 g/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
      status: 'PLANNED',
    });
    await adminAgent.post('/api/poultry-health/treatments').send({
      reference: 'TRT-SRCH-2',
      flockId: otherFlock.id,
      medicationId: med.id,
      reason: 'Beta enteric',
      vetInstructionSource: 'Dr. Kamau',
      startDate: '2026-12-12',
      dosageInstructions: '2 g/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
      status: 'ACTIVE',
    });

    // Search + filter + pagination
    const searchRes = await adminAgent.get('/api/poultry-health/treatments?search=Alpha');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.items).toHaveLength(1);
    expect(searchRes.body.items[0].reference).toBe('TRT-SRCH-1');

    const pagedRes = await adminAgent.get('/api/poultry-health/treatments?page=1&pageSize=1&sortBy=startDate&sortDir=asc');
    expect(pagedRes.status).toBe(200);
    expect(pagedRes.body.total).toBe(2);
    expect(pagedRes.body.items).toHaveLength(1);
    expect(pagedRes.body.items[0].reference).toBe('TRT-SRCH-1');

    // WORKER: read-only
    const workerAgent = await signInAgent(worker.email);
    expect((await workerAgent.get('/api/poultry-health/treatments')).status).toBe(200);
    expect(
      (
        await workerAgent.post('/api/poultry-health/treatments').send({
          flockId: activeFlock.id,
          medicationId: med.id,
          reason: 'Worker attempt',
          vetInstructionSource: 'Vet Rx',
          startDate: '2026-12-13',
          dosageInstructions: '1 g/L',
          administrationMethod: 'Water',
          frequency: 'Daily',
        })
      ).status,
    ).toBe(403);

    // MANAGER: allowed
    const mgrAgent = await signInAgent(manager.email);
    expect((await mgrAgent.get('/api/poultry-health/treatments')).status).toBe(200);

    // DISPATCHER, DRIVER, CUSTOMER: denied
    for (const u of [dispatcher, driver, customer]) {
      const a = await signInAgent(u.email);
      expect((await a.get('/api/poultry-health/treatments')).status).toBe(403);
    }
  });
});

describe('medication administration & atomic stock deduction (Phase 3C.5.3)', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('records administration atomically with unit conversion, ledger movement, idempotency, and zero flock mutation', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const { activeFlock } = await seedTreatmentPrereqs(admin.user.id);

    const liquidMed = await prisma.medication.create({
      data: {
        code: 'LIQ-100',
        name: 'Liquid Antibiotic',
        activeIngredient: 'Enrofloxacin',
        productType: 'ANTIBIOTIC',
        formulation: 'LIQUID',
        baseUnit: 'ML',
        currentStockUnits: 5000,
        isActive: true,
        createdById: admin.user.id,
      },
    });
    const liquidBatch = await prisma.medicationBatch.create({
      data: {
        medicationId: liquidMed.id,
        batchNumber: 'LIQ-B1',
        expiryDate: new Date('2027-12-31T00:00:00.000Z'),
        initialQuantityUnits: 5000,
        currentQuantityUnits: 5000,
        receivedDate: new Date('2026-12-01T00:00:00.000Z'),
        createdById: admin.user.id,
      },
    });

    const mgrAgent = await signInAgent(manager.email);
    const trtRes = await mgrAgent.post('/api/poultry-health/treatments').send({
      reference: 'TRT-ADM-1',
      flockId: activeFlock.id,
      medicationId: liquidMed.id,
      reason: 'Respiratory treatment',
      vetInstructionSource: 'Dr. Kamau Rx #201',
      startDate: '2026-12-10',
      dosageInstructions: '10 ml per 100 birds',
      administrationMethod: 'Drinking water',
      frequency: 'Daily',
      status: 'ACTIVE',
    });
    expect(trtRes.status).toBe(201);
    const trtId = trtRes.body.id;

    // Administer 2 L (= 2000 ML) to 250 birds
    const admRes = await mgrAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
      eventDate: '2026-12-13',
      batchId: liquidBatch.id,
      quantity: 2,
      unit: 'L',
      birdsAdministered: 250,
      notes: 'Morning dose',
      idempotencyKey: 'adm-key-1',
    });
    expect(admRes.status).toBe(201);
    expect(admRes.body.deduplicated).toBe(false);
    expect(admRes.body.administration.quantityIssuedUnits).toBe(2000);
    expect(admRes.body.administration.displayQuantity).toBe('2');
    expect(admRes.body.administration.displayUnit).toBe('L');
    expect(admRes.body.administration.birdsAdministered).toBe(250);
    expect(admRes.body.administration.administeredById).toBe(manager.user.id);
    expect(admRes.body.administration.stockMovementId).toBeTruthy();

    // Verify batch, medication, movement, flock population, and mortality unchanged
    const medAfter1 = await prisma.medication.findUniqueOrThrow({ where: { id: liquidMed.id } });
    const batchAfter1 = await prisma.medicationBatch.findUniqueOrThrow({ where: { id: liquidBatch.id } });
    const mv1 = await prisma.medicationStockMovement.findUniqueOrThrow({
      where: { id: admRes.body.administration.stockMovementId },
    });
    const flockAfter = await prisma.flock.findUniqueOrThrow({ where: { id: activeFlock.id } });
    expect(medAfter1.currentStockUnits).toBe(3000);
    expect(batchAfter1.currentQuantityUnits).toBe(3000);
    expect(mv1.movementType).toBe('TREATMENT_ISSUED');
    expect(mv1.quantityDeltaUnits).toBe(-2000);
    expect(mv1.treatmentId).toBe(trtId);
    expect(flockAfter.currentPopulation).toBe(500);
    expect(await prisma.flockEvent.count()).toBe(0);

    // Duplicate idempotency key -> 200 deduplicated, stock NOT deducted again
    const dupRes = await mgrAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
      eventDate: '2026-12-13',
      batchId: liquidBatch.id,
      quantity: 2,
      unit: 'L',
      birdsAdministered: 250,
      idempotencyKey: 'adm-key-1',
    });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.deduplicated).toBe(true);
    expect((await prisma.medication.findUniqueOrThrow({ where: { id: liquidMed.id } })).currentStockUnits).toBe(3000);
    expect(await prisma.treatmentAdministration.count({ where: { treatmentId: trtId } })).toBe(1);

    // Different idempotency key -> deducts again (500 ML)
    const secondRes = await mgrAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
      eventDate: '2026-12-13',
      batchId: liquidBatch.id,
      quantity: 500,
      unit: 'ML',
      birdsAdministered: 100,
      idempotencyKey: 'adm-key-2',
    });
    expect(secondRes.status).toBe(201);
    expect((await prisma.medication.findUniqueOrThrow({ where: { id: liquidMed.id } })).currentStockUnits).toBe(2500);

    // List administrations
    const listRes = await mgrAgent.get(`/api/poultry-health/treatments/${trtId}/administrations`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.administrations).toHaveLength(2);
  });

  it('rejects insufficient/expired/wrong batches, inactive med/flock, non-ACTIVE treatments, bad units, overflow, and over-population', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const { activeFlock, otherFlock, med, batch } = await seedTreatmentPrereqs(admin.user.id);
    const agent = await signInAgent(admin.email);

    const expiredBatch = await prisma.medicationBatch.create({
      data: {
        medicationId: med.id,
        batchNumber: 'BATCH-EXP',
        expiryDate: new Date('2026-12-01T00:00:00.000Z'),
        initialQuantityUnits: 1000,
        currentQuantityUnits: 1000,
        receivedDate: new Date('2026-11-01T00:00:00.000Z'),
        createdById: admin.user.id,
      },
    });
    const otherMed = await prisma.medication.create({
      data: {
        code: 'OTHER-MED',
        name: 'Other Med',
        activeIngredient: 'Other',
        productType: 'DEWORMER',
        formulation: 'LIQUID',
        baseUnit: 'ML',
        currentStockUnits: 1000,
        isActive: true,
        createdById: admin.user.id,
      },
    });
    const otherMedBatch = await prisma.medicationBatch.create({
      data: {
        medicationId: otherMed.id,
        batchNumber: 'OTHER-B1',
        expiryDate: new Date('2027-12-31T00:00:00.000Z'),
        initialQuantityUnits: 1000,
        currentQuantityUnits: 1000,
        receivedDate: new Date('2026-12-01T00:00:00.000Z'),
        createdById: admin.user.id,
      },
    });

    const plannedTrt = await agent.post('/api/poultry-health/treatments').send({
      reference: 'TRT-GUARD-P',
      flockId: activeFlock.id,
      medicationId: med.id,
      reason: 'Planned guard',
      vetInstructionSource: 'Vet Rx',
      startDate: '2026-12-10',
      dosageInstructions: '1 g/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
      status: 'PLANNED',
    });
    expect(plannedTrt.status).toBe(201);

    // PLANNED treatment rejected
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${plannedTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: batch.id,
          quantity: 10,
          unit: 'G',
          birdsAdministered: 50,
          idempotencyKey: 'g-planned',
        })
      ).status,
    ).toBe(400);

    // Start treatment -> ACTIVE
    await agent
      .patch(`/api/poultry-health/treatments/${plannedTrt.body.id}/status`)
      .send({ status: 'ACTIVE', statusReason: 'Start' });

    // Insufficient batch stock
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${plannedTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: batch.id,
          quantity: 6000,
          unit: 'G',
          birdsAdministered: 50,
          idempotencyKey: 'g-insuff',
        })
      ).status,
    ).toBe(400);

    // Expired batch
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${plannedTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: expiredBatch.id,
          quantity: 10,
          unit: 'G',
          birdsAdministered: 50,
          idempotencyKey: 'g-exp',
        })
      ).status,
    ).toBe(400);

    // Wrong medication/batch association
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${plannedTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: otherMedBatch.id,
          quantity: 10,
          unit: 'G',
          birdsAdministered: 50,
          idempotencyKey: 'g-wrong-batch',
        })
      ).status,
    ).toBe(400);

    // Incompatible unit (ML for G medication)
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${plannedTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: batch.id,
          quantity: 10,
          unit: 'ML',
          birdsAdministered: 50,
          idempotencyKey: 'g-bad-unit',
        })
      ).status,
    ).toBe(400);

    // Excessive quantity / post-conversion overflow (20_000 KG = 20_000_000 G > MAX_MEDICATION_BASE_UNITS)
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${plannedTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: batch.id,
          quantity: 20000,
          unit: 'KG',
          birdsAdministered: 50,
          idempotencyKey: 'g-overflow',
        })
      ).status,
    ).toBe(400);

    // Bird count exceeding flock population (501 > 500)
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${plannedTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: batch.id,
          quantity: 10,
          unit: 'G',
          birdsAdministered: 501,
          idempotencyKey: 'g-over-birds',
        })
      ).status,
    ).toBe(400);

    // Inactive medication
    await prisma.medication.update({ where: { id: med.id }, data: { isActive: false } });
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${plannedTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: batch.id,
          quantity: 10,
          unit: 'G',
          birdsAdministered: 50,
          idempotencyKey: 'g-inact-med',
        })
      ).status,
    ).toBe(400);
    await prisma.medication.update({ where: { id: med.id }, data: { isActive: true } });

    // Inactive flock
    await prisma.flock.update({ where: { id: activeFlock.id }, data: { status: 'COMPLETED' } });
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${plannedTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: batch.id,
          quantity: 10,
          unit: 'G',
          birdsAdministered: 50,
          idempotencyKey: 'g-inact-flock',
        })
      ).status,
    ).toBe(400);
    await prisma.flock.update({ where: { id: activeFlock.id }, data: { status: 'ACTIVE' } });

    // Completed & Discontinued treatments rejected
    await agent
      .patch(`/api/poultry-health/treatments/${plannedTrt.body.id}/status`)
      .send({ status: 'COMPLETED', statusReason: 'Done' });
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${plannedTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: batch.id,
          quantity: 10,
          unit: 'G',
          birdsAdministered: 50,
          idempotencyKey: 'g-completed',
        })
      ).status,
    ).toBe(400);

    const discTrt = await agent.post('/api/poultry-health/treatments').send({
      reference: 'TRT-GUARD-D',
      flockId: otherFlock.id,
      medicationId: med.id,
      reason: 'Discontinued guard',
      vetInstructionSource: 'Vet Rx',
      startDate: '2026-12-10',
      dosageInstructions: '1 g/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
      status: 'ACTIVE',
    });
    await agent
      .patch(`/api/poultry-health/treatments/${discTrt.body.id}/status`)
      .send({ status: 'DISCONTINUED', statusReason: 'Stopped' });
    expect(
      (
        await agent.post(`/api/poultry-health/treatments/${discTrt.body.id}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: batch.id,
          quantity: 10,
          unit: 'G',
          birdsAdministered: 50,
          idempotencyKey: 'g-disc',
        })
      ).status,
    ).toBe(400);

    // Zero stock was deducted across all failed attempts
    expect((await prisma.medication.findUniqueOrThrow({ where: { id: med.id } })).currentStockUnits).toBe(5000);
    expect(await prisma.treatmentAdministration.count()).toBe(0);
  });

  it('rolls back stock deduction on failure, prevents concurrent overdraw, and enforces 6-role RBAC', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const worker = await makeUser({ role: 'WORKER' });
    const dispatcher = await makeUser({ role: 'DISPATCHER' });
    const driver = await makeUser({ role: 'DRIVER' });
    const customer = await makeUser({ role: 'CUSTOMER' });
    const { activeFlock, med, batch } = await seedTreatmentPrereqs(admin.user.id);

    // Reduce batch & medication stock to 600 G for concurrency test
    await prisma.medicationBatch.update({ where: { id: batch.id }, data: { currentQuantityUnits: 600 } });
    await prisma.medication.update({ where: { id: med.id }, data: { currentStockUnits: 600 } });

    const adminAgent = await signInAgent(admin.email);
    const trt = await adminAgent.post('/api/poultry-health/treatments').send({
      reference: 'TRT-CONC-1',
      flockId: activeFlock.id,
      medicationId: med.id,
      reason: 'Concurrency & rollback',
      vetInstructionSource: 'Vet Rx',
      startDate: '2026-12-10',
      dosageInstructions: '1 g/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
      status: 'ACTIVE',
    });
    expect(trt.status).toBe(201);
    const trtId = trt.body.id;

    // 1) Rollback test: inject failure on TreatmentAdministration creation after stock deduction
    const origTx = prisma.$transaction.bind(prisma);
    const spy = vi.spyOn(prisma, '$transaction').mockImplementation((async (fn: any, opts?: any) => {
      return origTx(async (tx: any) => {
        const wrappedTx = {
          ...tx,
          treatmentAdministration: {
            ...tx.treatmentAdministration,
            create: async () => {
              throw new Error('Simulated administration write failure');
            },
          },
        };
        return fn(wrappedTx);
      }, opts);
    }) as any);

    const failRes = await adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
      eventDate: '2026-12-13',
      batchId: batch.id,
      quantity: 100,
      unit: 'G',
      birdsAdministered: 50,
      idempotencyKey: 'rollback-1',
    });
    spy.mockRestore();
    expect(failRes.status).toBe(500);
    expect((await prisma.medication.findUniqueOrThrow({ where: { id: med.id } })).currentStockUnits).toBe(600);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: batch.id } })).currentQuantityUnits).toBe(600);
    expect(await prisma.medicationStockMovement.count()).toBe(0);
    expect(await prisma.treatmentAdministration.count()).toBe(0);

    // 2) Concurrent administration attempts (2 x 400 G against 600 G stock)
    const [r1, r2] = await Promise.all([
      adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
        eventDate: '2026-12-13',
        batchId: batch.id,
        quantity: 400,
        unit: 'G',
        birdsAdministered: 200,
        idempotencyKey: 'conc-key-alpha-1',
      }),
      adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
        eventDate: '2026-12-13',
        batchId: batch.id,
        quantity: 400,
        unit: 'G',
        birdsAdministered: 200,
        idempotencyKey: 'conc-key-beta-2',
      }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 400]);
    expect((await prisma.medication.findUniqueOrThrow({ where: { id: med.id } })).currentStockUnits).toBe(200);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: batch.id } })).currentQuantityUnits).toBe(200);
    expect(await prisma.treatmentAdministration.count({ where: { treatmentId: trtId } })).toBe(1);

    // 3) 6-role RBAC on administration endpoints
    const workerAgent = await signInAgent(worker.email);
    expect((await workerAgent.get(`/api/poultry-health/treatments/${trtId}/administrations`)).status).toBe(200);
    expect(
      (
        await workerAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
          eventDate: '2026-12-13',
          batchId: batch.id,
          quantity: 10,
          unit: 'G',
          birdsAdministered: 10,
          idempotencyKey: 'wrk-deny-key-1',
        })
      ).status,
    ).toBe(403);

    for (const u of [dispatcher, driver, customer]) {
      const a = await signInAgent(u.email);
      expect((await a.get(`/api/poultry-health/treatments/${trtId}/administrations`)).status).toBe(403);
      expect(
        (
          await a.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
            eventDate: '2026-12-13',
            batchId: batch.id,
            quantity: 10,
            unit: 'G',
            birdsAdministered: 10,
            idempotencyKey: `deny-key-${u.user.role}`,
          })
        ).status,
      ).toBe(403);
    }
  });

  it('remediates idempotency mismatch (409), concurrent same-key across batches, audit failure isolation, audit adminId, and reconciliation', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const { activeFlock, med, batch } = await seedTreatmentPrereqs(admin.user.id);
    const adminAgent = await signInAgent(admin.email);

    // Seed initial receipt so ledger reconciles cleanly from 0
    await prisma.medicationBatch.update({ where: { id: batch.id }, data: { currentQuantityUnits: 0, initialQuantityUnits: 0 } });
    await prisma.medication.update({ where: { id: med.id }, data: { currentStockUnits: 0 } });

    const rec1 = await adminAgent.post('/api/poultry-health/medications/receipts').send({
      medicationId: med.id,
      batchNumber: 'BATCH-REC-1',
      expiryDate: '2027-12-31',
      quantity: 1000,
      unit: 'G',
      movementDate: '2026-12-01',
      idempotencyKey: 'rec-key-3c53-1',
    });
    expect(rec1.status).toBe(201);
    const batch1Id = rec1.body.movement.batchId;

    const rec2 = await adminAgent.post('/api/poultry-health/medications/receipts').send({
      medicationId: med.id,
      batchNumber: 'BATCH-REC-2',
      expiryDate: '2027-12-31',
      quantity: 1000,
      unit: 'G',
      movementDate: '2026-12-01',
      idempotencyKey: 'rec-key-3c53-2',
    });
    expect(rec2.status).toBe(201);
    const batch2Id = rec2.body.movement.batchId;

    const trt = await adminAgent.post('/api/poultry-health/treatments').send({
      reference: 'TRT-REM-1',
      flockId: activeFlock.id,
      medicationId: med.id,
      reason: 'Remediation verification',
      vetInstructionSource: 'Vet Rx #999',
      startDate: '2026-12-10',
      dosageInstructions: '1 g/L',
      administrationMethod: 'Water',
      frequency: 'Daily',
      status: 'ACTIVE',
    });
    expect(trt.status).toBe(201);
    const trtId = trt.body.id;

    // A & F: Same key, same payload -> 201 then 200 deduplicated; audit detail includes adminId & movementId
    const firstAdm = await adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
      eventDate: '2026-12-13',
      batchId: batch1Id,
      quantity: 100,
      unit: 'G',
      birdsAdministered: 100,
      idempotencyKey: 'rem-idem-key-1',
    });
    expect(firstAdm.status).toBe(201);
    const admId = firstAdm.body.administration.id;
    const mvId = firstAdm.body.administration.stockMovementId;

    const auditEntry = await prisma.auditLog.findFirst({
      where: { entity: 'Treatment', entityId: String(trtId), action: 'TREATMENT_ADMINISTERED' },
      orderBy: { id: 'desc' },
    });
    expect(auditEntry?.detail).toContain(`adminId=${admId}`);
    expect(auditEntry?.detail).toContain(`movementId=${mvId}`);

    const sameRetry = await adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
      eventDate: '2026-12-13',
      batchId: batch1Id,
      quantity: 100,
      unit: 'G',
      birdsAdministered: 100,
      idempotencyKey: 'rem-idem-key-1',
    });
    expect(sameRetry.status).toBe(200);
    expect(sameRetry.body.deduplicated).toBe(true);
    expect(sameRetry.body.administration.id).toBe(admId);

    // B: Same key, different payload (quantity, birds, batch) -> 409 IDEMPOTENCY_KEY_REUSED
    const diffQty = await adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
      eventDate: '2026-12-13',
      batchId: batch1Id,
      quantity: 200,
      unit: 'G',
      birdsAdministered: 100,
      idempotencyKey: 'rem-idem-key-1',
    });
    expect(diffQty.status).toBe(409);
    expect(diffQty.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const diffBirds = await adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
      eventDate: '2026-12-13',
      batchId: batch1Id,
      quantity: 100,
      unit: 'G',
      birdsAdministered: 150,
      idempotencyKey: 'rem-idem-key-1',
    });
    expect(diffBirds.status).toBe(409);
    expect(diffBirds.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const diffBatch = await adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
      eventDate: '2026-12-13',
      batchId: batch2Id,
      quantity: 100,
      unit: 'G',
      birdsAdministered: 100,
      idempotencyKey: 'rem-idem-key-1',
    });
    expect(diffBatch.status).toBe(409);
    expect(diffBatch.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: batch1Id } })).currentQuantityUnits).toBe(900);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: batch2Id } })).currentQuantityUnits).toBe(1000);

    // C: Concurrent duplicate-key requests targeting different batches
    const [c1, c2] = await Promise.all([
      adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
        eventDate: '2026-12-13',
        batchId: batch1Id,
        quantity: 250,
        unit: 'G',
        birdsAdministered: 120,
        idempotencyKey: 'rem-conc-same-key',
      }),
      adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
        eventDate: '2026-12-13',
        batchId: batch2Id,
        quantity: 250,
        unit: 'G',
        birdsAdministered: 120,
        idempotencyKey: 'rem-conc-same-key',
      }),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([201, 409]);
    const winner = c1.status === 201 ? c1 : c2;
    const winningBatchId = winner.body.administration.batchId;
    const losingBatchId = winningBatchId === batch1Id ? batch2Id : batch1Id;
    expect(await prisma.treatmentAdministration.count({ where: { idempotencyKey: 'rem-conc-same-key' } })).toBe(1);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: winningBatchId } })).currentQuantityUnits).toBe(
      winningBatchId === batch1Id ? 650 : 750,
    );
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: losingBatchId } })).currentQuantityUnits).toBe(
      losingBatchId === batch1Id ? 900 : 1000,
    );

    // E: Post-commit audit failure does not misrepresent committed administration as failed
    const auditSpy = vi.spyOn(auditService, 'audit').mockRejectedValueOnce(new Error('Simulated audit failure'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const auditFailRes = await adminAgent.post(`/api/poultry-health/treatments/${trtId}/administrations`).send({
      eventDate: '2026-12-13',
      batchId: batch2Id,
      quantity: 50,
      unit: 'G',
      birdsAdministered: 40,
      idempotencyKey: 'rem-audit-fail-key',
    });
    auditSpy.mockRestore();
    expect(auditFailRes.status).toBe(201);
    expect(auditFailRes.body.administration.quantityIssuedUnits).toBe(50);
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();

    // G: Medication reconciliation passes across both aggregate medication and batches
    const reconcileRes = await adminAgent.post('/api/poultry-health/medications/reconcile').send({});
    expect(reconcileRes.status).toBe(200);
    expect(reconcileRes.body.ok).toBe(true);
    expect(reconcileRes.body.mismatches).toEqual([]);
  });
});
