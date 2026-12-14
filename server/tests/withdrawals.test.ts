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
    delete: (url: string) => request(app).delete(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
  };
}

async function seedWithdrawalFixture(actorId: number) {
  const house = await prisma.house.create({
    data: { code: 'H-WD-1', name: 'Withdrawal House', houseType: 'LAYER', capacity: 1000, status: 'ACTIVE' },
  });
  const flock = await prisma.flock.create({
    data: {
      reference: 'FLK-WD-1',
      name: 'Layer Flock WD',
      poultryType: 'LAYER',
      initialPopulation: 500,
      currentPopulation: 500,
      arrivalDate: new Date('2026-10-01T00:00:00.000Z'),
      houseId: house.id,
      status: 'ACTIVE',
      createdById: actorId,
    },
  });
  const otherFlock = await prisma.flock.create({
    data: {
      reference: 'FLK-WD-2',
      name: 'Other Flock WD',
      poultryType: 'BROILER',
      initialPopulation: 300,
      currentPopulation: 300,
      arrivalDate: new Date('2026-10-01T00:00:00.000Z'),
      houseId: house.id,
      status: 'ACTIVE',
      createdById: actorId,
    },
  });
  const med1 = await prisma.medication.create({
    data: {
      code: 'WD-MED-1',
      name: 'Oxytet 20%',
      activeIngredient: 'Oxytetracycline',
      productType: 'ANTIBIOTIC',
      formulation: 'LIQUID',
      baseUnit: 'ML',
      currentStockUnits: 5000,
      isActive: true,
      createdById: actorId,
    },
  });
  const batch1 = await prisma.medicationBatch.create({
    data: {
      medicationId: med1.id,
      batchNumber: 'WD-B1',
      expiryDate: new Date('2027-12-31T00:00:00.000Z'),
      initialQuantityUnits: 5000,
      currentQuantityUnits: 5000,
      receivedDate: new Date('2026-11-01T00:00:00.000Z'),
      createdById: actorId,
    },
  });
  const med2 = await prisma.medication.create({
    data: {
      code: 'WD-MED-2',
      name: 'Sulfacox',
      activeIngredient: 'Sulfadiazine',
      productType: 'ANTICOCCIDIAL',
      formulation: 'LIQUID',
      baseUnit: 'ML',
      currentStockUnits: 5000,
      isActive: true,
      createdById: actorId,
    },
  });
  const batch2 = await prisma.medicationBatch.create({
    data: {
      medicationId: med2.id,
      batchNumber: 'WD-B2',
      expiryDate: new Date('2027-12-31T00:00:00.000Z'),
      initialQuantityUnits: 5000,
      currentQuantityUnits: 5000,
      receivedDate: new Date('2026-11-01T00:00:00.000Z'),
      createdById: actorId,
    },
  });

  const trt1 = await prisma.treatment.create({
    data: {
      reference: 'TRT-WD-1',
      flockId: flock.id,
      houseId: house.id,
      medicationId: med1.id,
      reason: 'Respiratory infection',
      vetInstructionSource: 'Dr. Kamau Rx #301',
      startDate: new Date('2026-11-25T00:00:00.000Z'),
      dosageInstructions: '1 ml/L',
      administrationMethod: 'Drinking water',
      frequency: 'Daily',
      responsibleUserId: actorId,
      status: 'ACTIVE',
      recordedById: actorId,
    },
  });
  const trt2 = await prisma.treatment.create({
    data: {
      reference: 'TRT-WD-2',
      flockId: flock.id,
      houseId: house.id,
      medicationId: med2.id,
      reason: 'Coccidiosis course',
      vetInstructionSource: 'Dr. Kamau Rx #302',
      startDate: new Date('2026-11-25T00:00:00.000Z'),
      dosageInstructions: '1 ml/L',
      administrationMethod: 'Drinking water',
      frequency: 'Daily',
      responsibleUserId: actorId,
      status: 'ACTIVE',
      recordedById: actorId,
    },
  });

  const adm1 = await prisma.treatmentAdministration.create({
    data: {
      treatmentId: trt1.id,
      eventType: 'ADMINISTERED',
      eventDate: new Date('2026-12-01T00:00:00.000Z'),
      birdsAdministered: 500,
      administrationMethod: 'Drinking water',
      quantityIssuedUnits: 500,
      displayQuantity: '500',
      displayUnit: 'ML',
      batchId: batch1.id,
      idempotencyKey: 'wd-seed-adm-1',
      detail: 'Administered 500 ML',
      administeredById: actorId,
      recordedById: actorId,
    },
  });
  const adm2 = await prisma.treatmentAdministration.create({
    data: {
      treatmentId: trt2.id,
      eventType: 'ADMINISTERED',
      eventDate: new Date('2026-12-03T00:00:00.000Z'),
      birdsAdministered: 500,
      administrationMethod: 'Drinking water',
      quantityIssuedUnits: 500,
      displayQuantity: '500',
      displayUnit: 'ML',
      batchId: batch2.id,
      idempotencyKey: 'wd-seed-adm-2',
      detail: 'Administered 500 ML',
      administeredById: actorId,
      recordedById: actorId,
    },
  });

  return { house, flock, otherFlock, med1, med2, trt1, trt2, adm1, adm2 };
}

describe('withdrawal restrictions API (Phase 3C.5.4B)', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('creates independent EGG and MEAT restrictions, enforces linkage, handles zero-day & closed/archived flocks', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const { flock, otherFlock, med1, med2, trt1, trt2, adm1, adm2 } = await seedWithdrawalFixture(admin.user.id);
    const mgrAgent = await signInAgent(manager.email);

    // Dual creation creates TWO independent rows atomically; ignores client-supplied responsibleUserId
    const dualRes = await mgrAgent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: trt1.id,
      administrationId: adm1.id,
      medicationId: med1.id,
      eggWithdrawalDays: 7,
      meatWithdrawalDays: 14,
      instructionSource: 'Dr. Kamau Rx #301',
      prescribingVet: 'Dr. Kamau',
      vetInstructions: '7 days egg, 14 days meat withdrawal per label.',
      responsibleUserId: admin.user.id,
    });
    expect(dualRes.status).toBe(201);
    expect(dualRes.body.restrictions).toHaveLength(2);
    const eggR = dualRes.body.restrictions.find((r: { restrictionType: string }) => r.restrictionType === 'EGG');
    const meatR = dualRes.body.restrictions.find((r: { restrictionType: string }) => r.restrictionType === 'MEAT');
    expect(eggR.startDate).toBe('2026-12-01');
    expect(eggR.restrictionEndDate).toBe('2026-12-08');
    expect(meatR.restrictionEndDate).toBe('2026-12-15');
    expect(eggR.recordedById).toBe(manager.user.id);
    expect(eggR.responsibleUserId).toBe(manager.user.id);

    // Duplicate active restriction for same administration + category -> 409
    const dupEgg = await mgrAgent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: trt1.id,
      administrationId: adm1.id,
      medicationId: med1.id,
      restrictionType: 'EGG',
      withdrawalDays: 5,
      instructionSource: 'Duplicate',
      vetInstructions: 'Should fail',
    });
    expect(dupEgg.status).toBe(409);

    // Unlinked restriction (no administrationId) -> 400
    expect(
      (
        await mgrAgent.post('/api/poultry-health/withdrawals').send({
          flockId: flock.id,
          treatmentId: trt2.id,
          medicationId: med2.id,
          restrictionType: 'EGG',
          withdrawalDays: 5,
          instructionSource: 'Vet Rx',
          vetInstructions: 'Hold eggs 5 days',
        })
      ).status,
    ).toBe(400);

    // Missing administration -> 404
    expect(
      (
        await mgrAgent.post('/api/poultry-health/withdrawals').send({
          flockId: flock.id,
          treatmentId: trt2.id,
          administrationId: 99999,
          medicationId: med2.id,
          restrictionType: 'EGG',
          withdrawalDays: 5,
          instructionSource: 'Vet Rx',
          vetInstructions: 'Hold eggs 5 days',
        })
      ).status,
    ).toBe(404);

    // Wrong treatment, flock, or medication linkage -> 400
    expect(
      (
        await mgrAgent.post('/api/poultry-health/withdrawals').send({
          flockId: flock.id,
          treatmentId: trt2.id,
          administrationId: adm1.id,
          medicationId: med1.id,
          restrictionType: 'EGG',
          withdrawalDays: 5,
          instructionSource: 'Vet Rx',
          vetInstructions: 'Wrong treatment',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await mgrAgent.post('/api/poultry-health/withdrawals').send({
          flockId: otherFlock.id,
          treatmentId: trt1.id,
          administrationId: adm1.id,
          medicationId: med1.id,
          restrictionType: 'EGG',
          withdrawalDays: 5,
          instructionSource: 'Vet Rx',
          vetInstructions: 'Wrong flock',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await mgrAgent.post('/api/poultry-health/withdrawals').send({
          flockId: flock.id,
          treatmentId: trt1.id,
          administrationId: adm1.id,
          medicationId: med2.id,
          restrictionType: 'EGG',
          withdrawalDays: 5,
          instructionSource: 'Vet Rx',
          vetInstructions: 'Wrong med',
        })
      ).status,
    ).toBe(400);

    // Negative, fractional, excessive (>365), missing vet evidence -> 400
    for (const bad of [
      { withdrawalDays: -1 },
      { withdrawalDays: 2.5 },
      { withdrawalDays: 366 },
      { vetInstructions: '' },
    ]) {
      const r = await mgrAgent.post('/api/poultry-health/withdrawals').send({
        flockId: flock.id,
        treatmentId: trt2.id,
        administrationId: adm2.id,
        medicationId: med2.id,
        restrictionType: 'EGG',
        withdrawalDays: 5,
        instructionSource: 'Vet Rx',
        vetInstructions: 'Hold eggs',
        ...bad,
      });
      expect(r.status).toBe(400);
    }

    // Zero-day withdrawal creates NO active restriction record
    const zeroRes = await mgrAgent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: trt2.id,
      administrationId: adm2.id,
      medicationId: med2.id,
      restrictionType: 'EGG',
      withdrawalDays: 0,
      instructionSource: 'Product label',
      vetInstructions: 'Zero-day egg withdrawal per approved label',
    });
    expect(zeroRes.status).toBe(200);
    expect(zeroRes.body.zeroDaySkipped).toBe(true);
    expect(zeroRes.body.restrictions).toEqual([]);

    // Closed (COMPLETED) and ARCHIVED flocks permit restriction linked to valid historical administration
    await prisma.flock.update({ where: { id: flock.id }, data: { status: 'COMPLETED' } });
    const closedEgg = await mgrAgent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: trt2.id,
      administrationId: adm2.id,
      medicationId: med2.id,
      restrictionType: 'EGG',
      withdrawalDays: 4,
      instructionSource: 'Vet Rx #302',
      vetInstructions: 'Historical egg hold 4 days',
    });
    expect(closedEgg.status).toBe(201);

    await prisma.flock.update({ where: { id: flock.id }, data: { status: 'ARCHIVED' } });
    const archivedMeat = await mgrAgent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: trt2.id,
      administrationId: adm2.id,
      medicationId: med2.id,
      restrictionType: 'MEAT',
      withdrawalDays: 10,
      instructionSource: 'Vet Rx #302',
      vetInstructions: 'Historical meat hold 10 days',
    });
    expect(archivedMeat.status).toBe(201);
  });

  it('handles UTC leap-year date boundaries, amendment chains, manual clearance, and independent eligibility', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const { flock, med1, trt1, adm1, med2, trt2, adm2 } = await seedWithdrawalFixture(admin.user.id);
    const agent = await signInAgent(admin.email);

    // Leap year administration: 2024-02-28 + 2 days = 2024-03-01 (2024 has Feb 29)
    await prisma.treatmentAdministration.update({
      where: { id: adm1.id },
      data: { eventDate: new Date('2024-02-28T00:00:00.000Z') },
    });
    const leapEgg = await agent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: trt1.id,
      administrationId: adm1.id,
      medicationId: med1.id,
      restrictionType: 'EGG',
      withdrawalDays: 2,
      instructionSource: 'Leap year Rx',
      vetInstructions: '2 days egg hold',
    });
    expect(leapEgg.status).toBe(201);
    const leapId = leapEgg.body.restrictions[0].id;
    expect(leapEgg.body.restrictions[0].restrictionEndDate).toBe('2024-03-01');

    // Inclusive on 2024-03-01, eligible on 2024-03-02; invalid date rejected
    expect((await agent.get(`/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=EGG&checkDate=2024-02-29`)).body.eligible).toBe(false);
    expect((await agent.get(`/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=EGG&checkDate=2024-03-01`)).body.eligible).toBe(false);
    expect((await agent.get(`/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=EGG&checkDate=2024-03-02`)).body.eligible).toBe(true);
    expect((await agent.get(`/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=EGG&checkDate=2026-02-30`)).status).toBe(400);

    // Expired restriction stays ACTIVE in DB (never silently cleared)
    expect((await agent.get(`/api/poultry-health/withdrawals/${leapId}`)).body.status).toBe('ACTIVE');

    // Amendment: missing reason/evidence -> 400; valid amend -> prior SUPERSEDED, replacement ACTIVE
    expect((await agent.patch(`/api/poultry-health/withdrawals/${leapId}/amend`).send({ withdrawalDays: 5 })).status).toBe(400);
    const amendRes = await agent.patch(`/api/poultry-health/withdrawals/${leapId}/amend`).send({
      withdrawalDays: 5,
      instructionSource: 'Dr. Kamau amended Rx',
      vetInstructions: 'Extended to 5 days',
      amendmentReason: 'Dosage doubled by vet',
    });
    expect(amendRes.status).toBe(200);
    expect(amendRes.body.supersedesRestrictionId).toBe(leapId);
    expect(amendRes.body.restrictionEndDate).toBe('2024-03-04');
    expect((await agent.get(`/api/poultry-health/withdrawals/${leapId}`)).body.status).toBe('SUPERSEDED');

    // Cannot amend or clear SUPERSEDED restriction
    expect(
      (
        await agent.patch(`/api/poultry-health/withdrawals/${leapId}/amend`).send({
          withdrawalDays: 6,
          instructionSource: 'Vet',
          vetInstructions: 'Invalid',
          amendmentReason: 'Retry',
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await agent.post(`/api/poultry-health/withdrawals/${leapId}/clear`).send({
          clearanceReason: 'Should fail',
          clearanceEvidenceSource: 'Lab',
        })
      ).status,
    ).toBe(409);

    // Concurrent amendment protection on replacement ACTIVE restriction
    const repId = amendRes.body.id;
    const [ca1, ca2] = await Promise.all([
      agent.patch(`/api/poultry-health/withdrawals/${repId}/amend`).send({
        withdrawalDays: 6,
        instructionSource: 'Vet A',
        vetInstructions: 'Extend 6',
        amendmentReason: 'Concurrent A',
      }),
      agent.patch(`/api/poultry-health/withdrawals/${repId}/amend`).send({
        withdrawalDays: 7,
        instructionSource: 'Vet B',
        vetInstructions: 'Extend 7',
        amendmentReason: 'Concurrent B',
      }),
    ]);
    expect([ca1.status, ca2.status].sort()).toEqual([200, 409]);
    const activeRepId = ca1.status === 200 ? ca1.body.id : ca2.body.id;

    // Create overlapping MEAT restriction on adm2 (2026-12-03 + 10 = 2026-12-13)
    const meatRes = await agent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: trt2.id,
      administrationId: adm2.id,
      medicationId: med2.id,
      restrictionType: 'MEAT',
      withdrawalDays: 10,
      instructionSource: 'Dr. Kamau Rx #302',
      vetInstructions: '10 days meat hold',
    });
    expect(meatRes.status).toBe(201);
    const meatId = meatRes.body.restrictions[0].id;

    // Clearance: missing reason/evidence -> 400; valid clear -> CLEARED; clearing active EGG does NOT clear active MEAT
    expect((await agent.post(`/api/poultry-health/withdrawals/${activeRepId}/clear`).send({ clearanceReason: 'No evidence' })).status).toBe(400);
    const clearEgg = await agent.post(`/api/poultry-health/withdrawals/${activeRepId}/clear`).send({
      clearanceReason: 'Residue test negative',
      clearanceEvidenceSource: 'KePHIS Lab Cert #88',
    });
    expect(clearEgg.status).toBe(200);
    expect(clearEgg.body.status).toBe('CLEARED');
    expect(clearEgg.body.clearanceEvidenceSource).toBe('KePHIS Lab Cert #88');

    // Duplicate clearance rejected (409); cannot amend CLEARED restriction (409)
    expect(
      (
        await agent.post(`/api/poultry-health/withdrawals/${activeRepId}/clear`).send({
          clearanceReason: 'Again',
          clearanceEvidenceSource: 'Lab',
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await agent.patch(`/api/poultry-health/withdrawals/${activeRepId}/amend`).send({
          withdrawalDays: 8,
          instructionSource: 'Vet',
          vetInstructions: 'Should fail',
          amendmentReason: 'Cleared',
        })
      ).status,
    ).toBe(409);

    // MEAT restriction remains ACTIVE and blocking on 2026-12-10 while EGG is eligible
    expect((await agent.get(`/api/poultry-health/withdrawals/${meatId}`)).body.status).toBe('ACTIVE');
    expect((await agent.get(`/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=EGG&checkDate=2026-12-10`)).body.eligible).toBe(true);
    const meatElig = await agent.get(`/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=MEAT&checkDate=2026-12-10`);
    expect(meatElig.body.eligible).toBe(false);
    expect(meatElig.body.blockingRestrictions).toHaveLength(1);
  });

  it('enforces 6-role RBAC, 401/no-DELETE, audit isolation, rollback, concurrency, and does not block egg collections or mutate flock population', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const worker = await makeUser({ role: 'WORKER' });
    const dispatcher = await makeUser({ role: 'DISPATCHER' });
    const driver = await makeUser({ role: 'DRIVER' });
    const customer = await makeUser({ role: 'CUSTOMER' });
    const { flock, med1, trt1, adm1 } = await seedWithdrawalFixture(admin.user.id);

    // Unauthenticated -> 401
    expect((await request(app).get('/api/poultry-health/withdrawals')).status).toBe(401);

    const mgrAgent = await signInAgent(manager.email);

    // Concurrent duplicate creation -> [201, 409]
    const [r1, r2] = await Promise.all([
      mgrAgent.post('/api/poultry-health/withdrawals').send({
        flockId: flock.id,
        treatmentId: trt1.id,
        administrationId: adm1.id,
        medicationId: med1.id,
        restrictionType: 'EGG',
        withdrawalDays: 5,
        instructionSource: 'Dr. Kamau Rx #301',
        vetInstructions: '5 days egg hold',
      }),
      mgrAgent.post('/api/poultry-health/withdrawals').send({
        flockId: flock.id,
        treatmentId: trt1.id,
        administrationId: adm1.id,
        medicationId: med1.id,
        restrictionType: 'EGG',
        withdrawalDays: 5,
        instructionSource: 'Dr. Kamau Rx #301',
        vetInstructions: '5 days egg hold',
      }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const wdId = (r1.status === 201 ? r1 : r2).body.restrictions[0].id;

    // No DELETE endpoint -> 404
    expect((await mgrAgent.delete(`/api/poultry-health/withdrawals/${wdId}`)).status).toBe(404);

    // Egg collection continues unaffected during active EGG withdrawal
    const eggColRes = await mgrAgent.post('/api/eggs/collections').send({
      flockId: flock.id,
      collectionDate: '2026-12-03',
      normalEggs: 400,
      smallEggs: 0,
      crackedEggs: 5,
      damagedEggs: 2,
    });
    expect(eggColRes.status).toBe(201);

    // Flock population and FlockEvent unchanged
    expect((await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } })).currentPopulation).toBe(500);
    expect(await prisma.flockEvent.count()).toBe(0);

    // Rollback on simulated transaction failure (dual creation)
    const origTx = prisma.$transaction.bind(prisma);
    const spy = vi.spyOn(prisma, '$transaction').mockImplementation((async (fn: any, opts?: any) => {
      return origTx(async (tx: any) => {
        let count = 0;
        const wrappedTx = {
          ...tx,
          withdrawalRestriction: {
            ...tx.withdrawalRestriction,
            create: async (args: any) => {
              count += 1;
              if (count === 2) throw new Error('Simulated dual withdrawal failure');
              return tx.withdrawalRestriction.create(args);
            },
          },
        };
        return fn(wrappedTx);
      }, opts);
    }) as any);
    const { med2, trt2, adm2 } = await (async () => {
      const m2 = await prisma.medication.findFirstOrThrow({ where: { code: 'WD-MED-2' } });
      const t2 = await prisma.treatment.findFirstOrThrow({ where: { reference: 'TRT-WD-2' } });
      const a2 = await prisma.treatmentAdministration.findFirstOrThrow({ where: { treatmentId: t2.id } });
      return { med2: m2, trt2: t2, adm2: a2 };
    })();
    const rollbackRes = await mgrAgent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: trt2.id,
      administrationId: adm2.id,
      medicationId: med2.id,
      eggWithdrawalDays: 3,
      meatWithdrawalDays: 7,
      instructionSource: 'Vet',
      vetInstructions: 'Should roll back both',
    });
    spy.mockRestore();
    expect(rollbackRes.status).toBe(500);
    expect(await prisma.withdrawalRestriction.count({ where: { administrationId: adm2.id } })).toBe(0);

    // Post-commit audit failure isolation
    const auditSpy = vi.spyOn(auditService, 'audit').mockRejectedValueOnce(new Error('Simulated audit error'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const auditFailRes = await mgrAgent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: trt2.id,
      administrationId: adm2.id,
      medicationId: med2.id,
      restrictionType: 'MEAT',
      withdrawalDays: 7,
      instructionSource: 'Vet Rx #302',
      vetInstructions: '7 days meat hold',
    });
    auditSpy.mockRestore();
    expect(auditFailRes.status).toBe(201);
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();

    // WORKER: read-only
    const workerAgent = await signInAgent(worker.email);
    expect((await workerAgent.get('/api/poultry-health/withdrawals')).status).toBe(200);
    expect((await workerAgent.get(`/api/poultry-health/withdrawals/${wdId}`)).status).toBe(200);
    expect((await workerAgent.get(`/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=EGG&checkDate=2026-12-03`)).status).toBe(200);
    expect((await workerAgent.post(`/api/poultry-health/withdrawals/${wdId}/clear`).send({ clearanceReason: 'Worker', clearanceEvidenceSource: 'None' })).status).toBe(403);

    // DISPATCHER, DRIVER, CUSTOMER -> 403 on reads and ALL mutations; unauthenticated -> 401 on mutations
    expect((await request(app).post('/api/poultry-health/withdrawals').send({})).status).toBe(401);
    expect((await request(app).patch(`/api/poultry-health/withdrawals/${wdId}/amend`).send({})).status).toBe(401);
    expect((await request(app).post(`/api/poultry-health/withdrawals/${wdId}/clear`).send({})).status).toBe(401);

    expect(
      (
        await workerAgent.post('/api/poultry-health/withdrawals').send({
          flockId: flock.id,
          treatmentId: trt1.id,
          administrationId: adm1.id,
          medicationId: med1.id,
          restrictionType: 'MEAT',
          withdrawalDays: 5,
          instructionSource: 'Worker attempt',
          vetInstructions: 'Should be 403',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await workerAgent.patch(`/api/poultry-health/withdrawals/${wdId}/amend`).send({
          withdrawalDays: 8,
          instructionSource: 'Worker attempt',
          vetInstructions: 'Should be 403',
          amendmentReason: 'Worker attempt',
        })
      ).status,
    ).toBe(403);

    for (const u of [dispatcher, driver, customer]) {
      const a = await signInAgent(u.email);
      expect((await a.get('/api/poultry-health/withdrawals')).status).toBe(403);
      expect((await a.get(`/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=EGG&checkDate=2026-12-03`)).status).toBe(403);
      expect(
        (
          await a.post('/api/poultry-health/withdrawals').send({
            flockId: flock.id,
            treatmentId: trt1.id,
            administrationId: adm1.id,
            medicationId: med1.id,
            restrictionType: 'MEAT',
            withdrawalDays: 5,
            instructionSource: 'Unauthorized',
            vetInstructions: 'Should be 403',
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await a.patch(`/api/poultry-health/withdrawals/${wdId}/amend`).send({
            withdrawalDays: 8,
            instructionSource: 'Unauthorized',
            vetInstructions: 'Should be 403',
            amendmentReason: 'Unauthorized',
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await a.post(`/api/poultry-health/withdrawals/${wdId}/clear`).send({
            clearanceReason: 'Unauthorized',
            clearanceEvidenceSource: 'None',
          })
        ).status,
      ).toBe(403);
    }
  });

  it('closes Gaps A & B and verifies full treatment-to-administration-to-withdrawal subsystem integration', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const { flock, med1, med2, house } = await seedWithdrawalFixture(admin.user.id);
    const mgrAgent = await signInAgent(manager.email);

    // 1. Full subsystem flow via HTTP APIs: create treatments -> record administrations -> create overlapping EGG restrictions
    const t1Res = await mgrAgent.post('/api/poultry-health/treatments').send({
      reference: 'TRT-INT-1',
      flockId: flock.id,
      medicationId: med1.id,
      reason: 'Subsystem integration 1',
      vetInstructionSource: 'Dr. Kamau Rx #801',
      startDate: '2026-12-01',
      dosageInstructions: '1 ml/L',
      administrationMethod: 'Drinking water',
      frequency: 'Daily',
      status: 'ACTIVE',
    });
    expect(t1Res.status).toBe(201);

    const t2Res = await mgrAgent.post('/api/poultry-health/treatments').send({
      reference: 'TRT-INT-2',
      flockId: flock.id,
      medicationId: med2.id,
      reason: 'Subsystem integration 2',
      vetInstructionSource: 'Dr. Kamau Rx #802',
      startDate: '2026-12-02',
      dosageInstructions: '1 ml/L',
      administrationMethod: 'Drinking water',
      frequency: 'Daily',
      status: 'ACTIVE',
    });
    expect(t2Res.status).toBe(201);

    const b1 = await prisma.medicationBatch.findFirstOrThrow({ where: { medicationId: med1.id } });
    const b2 = await prisma.medicationBatch.findFirstOrThrow({ where: { medicationId: med2.id } });

    const a1Res = await mgrAgent.post(`/api/poultry-health/treatments/${t1Res.body.id}/administrations`).send({
      eventDate: '2026-12-01',
      batchId: b1.id,
      quantity: 100,
      unit: 'ML',
      birdsAdministered: 500,
      idempotencyKey: 'int-adm-key-1',
    });
    expect(a1Res.status).toBe(201);

    const a2Res = await mgrAgent.post(`/api/poultry-health/treatments/${t2Res.body.id}/administrations`).send({
      eventDate: '2026-12-03',
      batchId: b2.id,
      quantity: 100,
      unit: 'ML',
      birdsAdministered: 500,
      idempotencyKey: 'int-adm-key-2',
    });
    expect(a2Res.status).toBe(201);

    // Gap A: Overlapping same-category (EGG) restrictions from two different medications
    // w1: 2026-12-01 + 5d = 2026-12-06 (inclusive); w2: 2026-12-03 + 7d = 2026-12-10 (inclusive)
    const w1Res = await mgrAgent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: t1Res.body.id,
      administrationId: a1Res.body.administration.id,
      medicationId: med1.id,
      restrictionType: 'EGG',
      withdrawalDays: 5,
      instructionSource: 'Dr. Kamau Rx #801',
      vetInstructions: '5 days egg hold',
    });
    expect(w1Res.status).toBe(201);
    const w1Id = w1Res.body.restrictions[0].id;

    const w2Res = await mgrAgent.post('/api/poultry-health/withdrawals').send({
      flockId: flock.id,
      treatmentId: t2Res.body.id,
      administrationId: a2Res.body.administration.id,
      medicationId: med2.id,
      restrictionType: 'EGG',
      withdrawalDays: 7,
      instructionSource: 'Dr. Kamau Rx #802',
      vetInstructions: '7 days egg hold',
    });
    expect(w2Res.status).toBe(201);
    const w2Id = w2Res.body.restrictions[0].id;

    // On 2026-12-05: BOTH overlapping EGG restrictions block eligibility, while MEAT is eligible
    const eligBoth = await mgrAgent.get(
      `/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=EGG&checkDate=2026-12-05`,
    );
    expect(eligBoth.status).toBe(200);
    expect(eligBoth.body.eligible).toBe(false);
    expect(eligBoth.body.blockingRestrictions.map((r: { id: number }) => r.id).sort()).toEqual([w1Id, w2Id].sort());

    const meatElig = await mgrAgent.get(
      `/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=MEAT&checkDate=2026-12-05`,
    );
    expect(meatElig.body.eligible).toBe(true);

    // On 2026-12-08: w1 expired, w2 still active -> still restricted by w2 alone
    const eligOne = await mgrAgent.get(
      `/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=EGG&checkDate=2026-12-08`,
    );
    expect(eligOne.body.eligible).toBe(false);
    expect(eligOne.body.blockingRestrictions.map((r: { id: number }) => r.id)).toEqual([w2Id]);

    // On 2026-12-11: both expired -> eligible
    const eligAfter = await mgrAgent.get(
      `/api/poultry-health/withdrawals/eligibility?flockId=${flock.id}&restrictionType=EGG&checkDate=2026-12-11`,
    );
    expect(eligAfter.body.eligible).toBe(true);

    // Gap B: activeOnDate filtering (before start, inclusive end, CLEARED/SUPERSEDED exclusion, invalid date)
    const activeDec02 = await mgrAgent.get('/api/poultry-health/withdrawals?activeOnDate=2026-12-02');
    expect(activeDec02.status).toBe(200);
    expect(activeDec02.body.items.map((r: { id: number }) => r.id)).toEqual([w1Id]); // w2 starts 2026-12-03

    const activeDec06 = await mgrAgent.get('/api/poultry-health/withdrawals?activeOnDate=2026-12-06');
    expect(activeDec06.body.items.map((r: { id: number }) => r.id).sort()).toEqual([w1Id, w2Id].sort()); // w1 inclusive end

    const activeDec07 = await mgrAgent.get('/api/poultry-health/withdrawals?activeOnDate=2026-12-07');
    expect(activeDec07.body.items.map((r: { id: number }) => r.id)).toEqual([w2Id]); // w1 expired

    // Amend w2 -> prior w2 becomes SUPERSEDED, replacement w2Rep becomes ACTIVE; clear w1 -> CLEARED
    const amendW2 = await mgrAgent.patch(`/api/poultry-health/withdrawals/${w2Id}/amend`).send({
      withdrawalDays: 9,
      instructionSource: 'Dr. Kamau amended #802',
      vetInstructions: 'Extended to 9 days',
      amendmentReason: 'Extended follow-up',
    });
    expect(amendW2.status).toBe(200);
    const w2RepId = amendW2.body.id;

    const clearW1 = await mgrAgent.post(`/api/poultry-health/withdrawals/${w1Id}/clear`).send({
      clearanceReason: 'Lab negative',
      clearanceEvidenceSource: 'KePHIS #111',
    });
    expect(clearW1.status).toBe(200);

    const activeDec05After = await mgrAgent.get('/api/poultry-health/withdrawals?activeOnDate=2026-12-05');
    expect(activeDec05After.body.items.map((r: { id: number }) => r.id)).toEqual([w2RepId]); // excludes CLEARED w1 & SUPERSEDED w2

    expect((await mgrAgent.get('/api/poultry-health/withdrawals?activeOnDate=2026-02-30')).status).toBe(400);

    // Verify zero unintended stock or flock population mutations from withdrawal operations
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: b1.id } })).currentQuantityUnits).toBe(4900);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: b2.id } })).currentQuantityUnits).toBe(4900);
    expect((await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } })).currentPopulation).toBe(500);
    expect(house.id).toBeGreaterThan(0);
  });
});
