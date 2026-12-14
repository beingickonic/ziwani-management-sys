import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, resetDb, signIn } from './helpers';

beforeEach(resetDb);

function utcOffsetIso(offsetDays: number): string {
  const now = new Date();
  const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
  return dt.toISOString().slice(0, 10);
}

describe('Health Operations Dashboard Backend (Phase 3C.5.5B)', () => {
  it('enforces 401 unauthenticated, 200 for ADMIN/MANAGER/WORKER, and 403 for DISPATCHER/DRIVER/CUSTOMER', async () => {
    const unauth = await request(app).get('/api/dashboard/health-operations');
    expect(unauth.status).toBe(401);

    const unauthTreat = await request(app).get('/api/poultry-health/treatments/summary');
    expect(unauthTreat.status).toBe(401);

    const unauthWd = await request(app).get('/api/poultry-health/withdrawals/summary');
    expect(unauthWd.status).toBe(401);

    for (const role of ['ADMIN', 'MANAGER', 'WORKER'] as const) {
      const user = await makeUser({ role });
      const s = await signIn(user.email);

      const res = await request(app).get('/api/dashboard/health-operations').set('Cookie', s.cookie);
      expect(res.status).toBe(200);

      const tRes = await request(app).get('/api/poultry-health/treatments/summary').set('Cookie', s.cookie);
      expect(tRes.status).toBe(200);

      const wRes = await request(app).get('/api/poultry-health/withdrawals/summary').set('Cookie', s.cookie);
      expect(wRes.status).toBe(200);
    }

    for (const role of ['DISPATCHER', 'DRIVER', 'CUSTOMER'] as const) {
      const user = await makeUser({ role });
      const s = await signIn(user.email);

      const res = await request(app).get('/api/dashboard/health-operations').set('Cookie', s.cookie);
      expect(res.status).toBe(403);

      const tRes = await request(app).get('/api/poultry-health/treatments/summary').set('Cookie', s.cookie);
      expect(tRes.status).toBe(403);

      const wRes = await request(app).get('/api/poultry-health/withdrawals/summary').set('Cookie', s.cookie);
      expect(wRes.status).toBe(403);
    }
  });

  it('returns valid empty summaries when the database has no health, treatment, medication, or withdrawal records', async () => {
    const manager = await makeUser({ role: 'MANAGER' });
    const s = await signIn(manager.email);

    const res = await request(app).get('/api/dashboard/health-operations').set('Cookie', s.cookie);
    expect(res.status).toBe(200);
    expect(res.body.periodDays).toBe(30);
    expect(res.body.nearExpiryDays).toBe(30);
    expect(res.body.expiringSoonDays).toBe(3);

    expect(res.body.health).toMatchObject({
      openIncidentsCount: 0,
      monitoringIncidentsCount: 0,
      resolvedIncidentsCount: 0,
      mortalityInPeriod: 0,
      recentIncidents: [],
      recentObservations: [],
      upcomingFollowUps: [],
    });
    expect(res.body.vaccinations).toMatchObject({
      upcomingCount: 0,
      overdueCount: 0,
      postponedCount: 0,
      completedRecentCount: 0,
    });
    expect(res.body.medications).toMatchObject({
      activeMedicationsCount: 0,
      lowStockMedicationsCount: 0,
      expiredBatchesCount: 0,
      nearExpiryBatchesCount: 0,
      lowStockAlerts: [],
      expiryAlerts: [],
    });
    expect(res.body.treatments).toMatchObject({
      plannedCount: 0,
      activeCount: 0,
      completedCount: 0,
      discontinuedCount: 0,
      overdueCount: 0,
      administrationsInPeriodCount: 0,
      upcomingTreatments: [],
      overdueTreatments: [],
      recentAdministrations: [],
    });
    expect(res.body.withdrawals).toMatchObject({
      activeEggCount: 0,
      activeMeatCount: 0,
      expiringSoonCount: 0,
      expiredStillActiveCount: 0,
      clearedRecentCount: 0,
      supersededRecentCount: 0,
      activeEggRestrictions: [],
      activeMeatRestrictions: [],
      expiringSoonRestrictions: [],
      expiredStillActiveRestrictions: [],
    });
  });

  it('aggregates treatment plans separately from actual administrations, evaluates EGG/MEAT withdrawals at UTC boundaries, masks WORKER sensitivity, and performs zero mutations', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const worker = await makeUser({ role: 'WORKER' });
    const adminSession = await signIn(admin.email);
    const workerSession = await signIn(worker.email);

    const today = utcOffsetIso(0);
    const yesterday = utcOffsetIso(-1);
    const twoDaysAgo = utcOffsetIso(-2);
    const fiveDaysAgo = utcOffsetIso(-5);
    const inOneDay = utcOffsetIso(1);
    const inTwoDays = utcOffsetIso(2);
    const inTenDays = utcOffsetIso(10);

    const house = await prisma.house.create({
      data: { code: 'H-DASH-1', name: 'Health Ops House', houseType: 'LAYER', capacity: 1000, status: 'ACTIVE' },
    });
    const flock = await prisma.flock.create({
      data: {
        reference: 'FLK-DASH-1',
        name: 'Layer Flock Dash',
        poultryType: 'LAYER',
        initialPopulation: 400,
        currentPopulation: 400,
        arrivalDate: new Date(`${fiveDaysAgo}T00:00:00.000Z`),
        houseId: house.id,
        status: 'ACTIVE',
        createdById: admin.user.id,
      },
    });

    const med = await prisma.medication.create({
      data: {
        code: 'MED-DASH-1',
        name: 'Tylosin Soluble',
        activeIngredient: 'Tylosin',
        productType: 'ANTIBIOTIC',
        formulation: 'SOLUBLE_POWDER',
        baseUnit: 'G',
        currentStockUnits: 1000,
        lowStockThresholdUnits: 2000,
        isActive: true,
        createdById: admin.user.id,
      },
    });
    const batch = await prisma.medicationBatch.create({
      data: {
        medicationId: med.id,
        batchNumber: 'B-DASH-01',
        expiryDate: new Date(`${inTenDays}T00:00:00.000Z`),
        initialQuantityUnits: 1000,
        currentQuantityUnits: 1000,
        receivedDate: new Date(`${fiveDaysAgo}T00:00:00.000Z`),
        createdById: admin.user.id,
      },
    });

    // Vet consultation with sensitive vetContact
    await prisma.veterinaryConsultation.create({
      data: {
        flockId: flock.id,
        houseId: house.id,
        consultationDate: new Date(`${today}T00:00:00.000Z`),
        vetName: 'Dr. Wanjiku',
        vetContact: '+254700999888',
        diagnosis: 'Mild respiratory signs',
        recommendations: 'Monitor and treat per label',
        followUpDate: new Date(`${inTwoDays}T00:00:00.000Z`),
        recordedById: admin.user.id,
      },
    });

    // Treatments: 1 PLANNED (upcoming), 1 ACTIVE overdue (endDate = yesterday), 1 COMPLETED, 1 DISCONTINUED
    const activeOverdueTreatment = await prisma.treatment.create({
      data: {
        reference: 'TRT-DASH-ACT',
        flockId: flock.id,
        houseId: house.id,
        medicationId: med.id,
        reason: 'Respiratory support',
        vetInstructionSource: 'VET_PRESCRIPTION',
        prescribingVet: 'Dr. Wanjiku',
        startDate: new Date(`${fiveDaysAgo}T00:00:00.000Z`),
        endDate: new Date(`${yesterday}T00:00:00.000Z`),
        dosageInstructions: '100g/day',
        administrationMethod: 'Drinking water',
        frequency: 'Daily',
        responsibleUserId: admin.user.id,
        status: 'ACTIVE',
        recordedById: admin.user.id,
      },
    });
    await prisma.treatment.create({
      data: {
        reference: 'TRT-DASH-PLN',
        flockId: flock.id,
        houseId: house.id,
        medicationId: med.id,
        reason: 'Follow-up course',
        vetInstructionSource: 'VET_PRESCRIPTION',
        startDate: new Date(`${inOneDay}T00:00:00.000Z`),
        endDate: new Date(`${inTenDays}T00:00:00.000Z`),
        dosageInstructions: '50g/day',
        administrationMethod: 'Drinking water',
        frequency: 'Daily',
        responsibleUserId: admin.user.id,
        status: 'PLANNED',
        recordedById: admin.user.id,
      },
    });
    await prisma.treatment.create({
      data: {
        reference: 'TRT-DASH-CMP',
        flockId: flock.id,
        houseId: house.id,
        medicationId: med.id,
        reason: 'Initial course',
        vetInstructionSource: 'MANUFACTURER_LABEL',
        startDate: new Date(`${fiveDaysAgo}T00:00:00.000Z`),
        endDate: new Date(`${twoDaysAgo}T00:00:00.000Z`),
        dosageInstructions: '50g/day',
        administrationMethod: 'Drinking water',
        frequency: 'Daily',
        responsibleUserId: admin.user.id,
        status: 'COMPLETED',
        recordedById: admin.user.id,
      },
    });
    await prisma.treatment.create({
      data: {
        reference: 'TRT-DASH-DIS',
        flockId: flock.id,
        houseId: house.id,
        medicationId: med.id,
        reason: 'Cancelled course',
        vetInstructionSource: 'VET_PRESCRIPTION',
        startDate: new Date(`${twoDaysAgo}T00:00:00.000Z`),
        dosageInstructions: '50g/day',
        administrationMethod: 'Oral',
        frequency: 'Once',
        responsibleUserId: admin.user.id,
        status: 'DISCONTINUED',
        statusReason: 'Switched protocol',
        recordedById: admin.user.id,
      },
    });

    // Before recording any administration, treatment plans must NOT appear as administrations
    const preAdminRes = await request(app).get('/api/poultry-health/treatments/summary').set('Cookie', adminSession.cookie);
    expect(preAdminRes.status).toBe(200);
    expect(preAdminRes.body).toMatchObject({
      plannedCount: 1,
      activeCount: 1,
      completedCount: 1,
      discontinuedCount: 1,
      overdueCount: 1,
      administrationsInPeriodCount: 0,
      recentAdministrations: [],
    });

    // Record 1 actual administration via API
    const adminRec = await request(app)
      .post(`/api/poultry-health/treatments/${activeOverdueTreatment.id}/administrations`)
      .set('Cookie', adminSession.cookie)
      .set('X-CSRF-Token', adminSession.csrf)
      .send({
        batchId: batch.id,
        eventDate: today,
        birdsAdministered: 400,
        quantity: 100,
        unit: 'G',
        administrationMethod: 'Drinking water',
        idempotencyKey: 'dash-admin-1',
      });
    expect(adminRec.status).toBe(201);
    const administrationId = adminRec.body.administration.id as number;

    // Withdrawal restrictions:
    // 1) Active EGG ending today (UTC boundary: still blocking today, expiringSoon, nextEligible = tomorrow)
    // 2) Active MEAT ending in 10 days (blocking today, NOT expiringSoon)
    // 3) Expired EGG still marked ACTIVE (endDate = yesterday -> expiredStillActive, NOT activeEgg)
    // 4) CLEARED EGG (excluded from active & expiredStillActive)
    // 5) SUPERSEDED MEAT (excluded from active & expiredStillActive)
    await prisma.withdrawalRestriction.create({
      data: {
        flockId: flock.id,
        treatmentId: activeOverdueTreatment.id,
        administrationId,
        medicationId: med.id,
        restrictionType: 'EGG',
        instructionSource: 'VET_PRESCRIPTION',
        startDate: new Date(`${today}T00:00:00.000Z`),
        lastAdministrationDate: new Date(`${today}T00:00:00.000Z`),
        eggWithdrawalDays: 0,
        meatWithdrawalDays: 0,
        eggRestrictionEndDate: new Date(`${today}T00:00:00.000Z`),
        responsibleUserId: admin.user.id,
        status: 'ACTIVE',
        recordedById: admin.user.id,
      },
    });
    await prisma.withdrawalRestriction.create({
      data: {
        flockId: flock.id,
        treatmentId: activeOverdueTreatment.id,
        administrationId,
        medicationId: med.id,
        restrictionType: 'MEAT',
        instructionSource: 'VET_PRESCRIPTION',
        startDate: new Date(`${today}T00:00:00.000Z`),
        lastAdministrationDate: new Date(`${today}T00:00:00.000Z`),
        eggWithdrawalDays: 0,
        meatWithdrawalDays: 10,
        meatRestrictionEndDate: new Date(`${inTenDays}T00:00:00.000Z`),
        responsibleUserId: admin.user.id,
        status: 'ACTIVE',
        recordedById: admin.user.id,
      },
    });
    await prisma.withdrawalRestriction.create({
      data: {
        flockId: flock.id,
        treatmentId: activeOverdueTreatment.id,
        administrationId: null,
        medicationId: med.id,
        restrictionType: 'EGG',
        instructionSource: 'VET_PRESCRIPTION',
        startDate: new Date(`${fiveDaysAgo}T00:00:00.000Z`),
        lastAdministrationDate: new Date(`${fiveDaysAgo}T00:00:00.000Z`),
        eggWithdrawalDays: 4,
        meatWithdrawalDays: 0,
        eggRestrictionEndDate: new Date(`${yesterday}T00:00:00.000Z`),
        responsibleUserId: admin.user.id,
        status: 'ACTIVE',
        recordedById: admin.user.id,
      },
    });
    await prisma.withdrawalRestriction.create({
      data: {
        flockId: flock.id,
        treatmentId: activeOverdueTreatment.id,
        administrationId: null,
        medicationId: med.id,
        restrictionType: 'EGG',
        instructionSource: 'VET_PRESCRIPTION',
        startDate: new Date(`${fiveDaysAgo}T00:00:00.000Z`),
        lastAdministrationDate: new Date(`${fiveDaysAgo}T00:00:00.000Z`),
        eggWithdrawalDays: 7,
        meatWithdrawalDays: 0,
        eggRestrictionEndDate: new Date(`${inTwoDays}T00:00:00.000Z`),
        responsibleUserId: admin.user.id,
        status: 'CLEARED',
        clearedAt: new Date(),
        clearedById: admin.user.id,
        clearanceReason: 'Vet cleared',
        clearanceEvidenceSource: 'Vet note',
        recordedById: admin.user.id,
      },
    });
    await prisma.withdrawalRestriction.create({
      data: {
        flockId: flock.id,
        treatmentId: activeOverdueTreatment.id,
        administrationId: null,
        medicationId: med.id,
        restrictionType: 'MEAT',
        instructionSource: 'VET_PRESCRIPTION',
        startDate: new Date(`${fiveDaysAgo}T00:00:00.000Z`),
        lastAdministrationDate: new Date(`${fiveDaysAgo}T00:00:00.000Z`),
        eggWithdrawalDays: 0,
        meatWithdrawalDays: 7,
        meatRestrictionEndDate: new Date(`${inTwoDays}T00:00:00.000Z`),
        responsibleUserId: admin.user.id,
        status: 'SUPERSEDED',
        recordedById: admin.user.id,
      },
    });

    const beforeCounts = {
      treatments: await prisma.treatment.count(),
      administrations: await prisma.treatmentAdministration.count(),
      withdrawals: await prisma.withdrawalRestriction.count(),
      notifications: await prisma.notification.count(),
      auditLogs: await prisma.auditLog.count(),
    };

    const dashRes = await request(app)
      .get('/api/dashboard/health-operations?days=30&nearExpiryDays=30&expiringSoonDays=3')
      .set('Cookie', workerSession.cookie);

    expect(dashRes.status).toBe(200);
    expect(dashRes.body.treatments).toMatchObject({
      plannedCount: 1,
      activeCount: 1,
      completedCount: 1,
      discontinuedCount: 1,
      overdueCount: 1,
      administrationsInPeriodCount: 1,
    });
    expect(dashRes.body.treatments.overdueTreatments[0].reference).toBe('TRT-DASH-ACT');
    expect(dashRes.body.treatments.upcomingTreatments[0].reference).toBe('TRT-DASH-PLN');
    expect(dashRes.body.treatments.recentAdministrations).toHaveLength(1);
    expect(dashRes.body.treatments.recentAdministrations[0]).toMatchObject({
      treatmentReference: 'TRT-DASH-ACT',
      flockReference: 'FLK-DASH-1',
      medicationCode: 'MED-DASH-1',
      birdsAdministered: 400,
    });

    expect(dashRes.body.withdrawals).toMatchObject({
      referenceDate: today,
      activeEggCount: 1,
      activeMeatCount: 1,
      expiringSoonCount: 1,
      expiredStillActiveCount: 1,
      clearedRecentCount: 1,
      supersededRecentCount: 1,
    });
    expect(dashRes.body.withdrawals.activeEggRestrictions[0].nextEligibleDate).toBe(inOneDay);
    expect(dashRes.body.withdrawals.expiredStillActiveRestrictions[0].restrictionEndDate).toBe(yesterday);

    expect(dashRes.body.medications.lowStockMedicationsCount).toBe(1);
    expect(dashRes.body.medications.nearExpiryBatchesCount).toBe(1);
    expect(dashRes.body.medications.lowStockAlerts[0].code).toBe('MED-DASH-1');
    expect(dashRes.body.medications.expiryAlerts[0].batchNumber).toBe('B-DASH-01');

    // WORKER privacy: no vetContact, user emails, or audit logs leaked in health-operations payload
    const serialized = JSON.stringify(dashRes.body);
    expect(serialized).not.toContain('+254700999888');
    expect(serialized).not.toContain(admin.email);

    // Zero mutations during dashboard read (expired ACTIVE restriction was NOT silently cleared)
    const afterCounts = {
      treatments: await prisma.treatment.count(),
      administrations: await prisma.treatmentAdministration.count(),
      withdrawals: await prisma.withdrawalRestriction.count(),
      notifications: await prisma.notification.count(),
      auditLogs: await prisma.auditLog.count(),
    };
    expect(afterCounts).toEqual(beforeCounts);
  });

  it('propagates subquery failures instead of silently returning misleading zero counts', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const s = await signIn(admin.email);

    const spy = vi
      .spyOn(prisma.withdrawalRestriction, 'findMany')
      .mockRejectedValueOnce(new Error('Simulated DB read failure'));

    try {
      const res = await request(app).get('/api/dashboard/health-operations').set('Cookie', s.cookie);
      expect(res.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
  });
});
