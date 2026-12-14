import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { makeUser, resetDb } from './helpers';

describe('Phase 3C.1 poultry health database foundation', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('preserves flock population on health observations and enforces unique mortality-event linkage', async () => {
    const { user: admin } = await makeUser({ email: 'health-db-admin@ziwani.test', role: 'ADMIN' });
    const house = await prisma.house.create({
      data: {
        code: 'H-3C1',
        name: 'Layer House 3C1',
        houseType: 'LAYER',
        capacity: 500,
        status: 'ACTIVE',
        createdById: admin.id,
      },
    });
    const flock = await prisma.flock.create({
      data: {
        reference: 'FLK-3C1',
        name: 'Isa Brown 3C1',
        poultryType: 'LAYER',
        initialPopulation: 300,
        currentPopulation: 300,
        arrivalDate: new Date('2026-11-01T00:00:00.000Z'),
        houseId: house.id,
        status: 'ACTIVE',
        createdById: admin.id,
      },
    });

    const incident = await prisma.healthIncident.create({
      data: {
        reference: 'INC-3C1-001',
        flockId: flock.id,
        houseId: house.id,
        incidentDate: new Date('2026-12-10T00:00:00.000Z'),
        title: 'Respiratory signs',
        observedSymptoms: 'Mild sneezing',
        suspectedCondition: 'Coryza suspected',
        severity: 'MODERATE',
        status: 'OPEN',
        recordedById: admin.id,
      },
    });

    // Recording a health observation does not mutate Flock.currentPopulation
    const obs1 = await prisma.healthObservation.create({
      data: {
        incidentId: incident.id,
        observationDate: new Date('2026-12-10T00:00:00.000Z'),
        observedSymptoms: 'Mild sneezing',
        flockCondition: 'Alert',
        severity: 'MODERATE',
        affectedCount: 12,
        deceasedCount: 0,
        recordedById: admin.id,
      },
    });
    expect(obs1.id).toBeGreaterThan(0);

    const flockAfterObs = await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } });
    expect(flockAfterObs.currentPopulation).toBe(300);

    // Unique mortality-event linkage prevents double-counting one FlockEvent across two observations
    const mortalityEvent = await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'MORTALITY',
        quantityDelta: -2,
        populationBefore: 300,
        populationAfter: 298,
        toHouseId: house.id,
        eventDate: new Date('2026-12-11T00:00:00.000Z'),
        reason: 'Acute respiratory distress',
        recordedById: admin.id,
      },
    });

    await prisma.healthObservation.create({
      data: {
        incidentId: incident.id,
        observationDate: new Date('2026-12-11T00:00:00.000Z'),
        observedSymptoms: 'Laboured breathing',
        flockCondition: 'Depressed',
        severity: 'HIGH',
        deceasedCount: 2,
        flockEventId: mortalityEvent.id,
        recordedById: admin.id,
      },
    });

    await expect(
      prisma.healthObservation.create({
        data: {
          incidentId: incident.id,
          observationDate: new Date('2026-12-11T00:00:00.000Z'),
          observedSymptoms: 'Duplicate link attempt',
          flockCondition: 'Depressed',
          severity: 'HIGH',
          deceasedCount: 2,
          flockEventId: mortalityEvent.id,
          recordedById: admin.id,
        },
      }),
    ).rejects.toThrow();
  });

  it('enforces unique constraints on vaccine, medication batch, and movement idempotency keys', async () => {
    const { user: admin } = await makeUser({ email: 'health-db-admin2@ziwani.test', role: 'ADMIN' });

    const vaccine = await prisma.vaccine.create({
      data: {
        code: 'ND-LASOTA',
        name: 'Newcastle LaSota',
        targetPoultryType: 'ALL',
        diseasePrevented: 'Newcastle Disease',
        administrationMethod: 'DRINKING_WATER',
        createdById: admin.id,
      },
    });
    expect(vaccine.code).toBe('ND-LASOTA');

    await expect(
      prisma.vaccine.create({
        data: {
          code: 'ND-LASOTA',
          name: 'Duplicate',
          targetPoultryType: 'ALL',
          diseasePrevented: 'Newcastle Disease',
          administrationMethod: 'DRINKING_WATER',
          createdById: admin.id,
        },
      }),
    ).rejects.toThrow();

    const med = await prisma.medication.create({
      data: {
        code: 'AMP-20',
        name: 'Amprolium 20%',
        activeIngredient: 'Amprolium',
        productType: 'ANTICOCCIDIAL',
        formulation: 'POWDER',
        baseUnit: 'G',
        currentStockUnits: 1000,
        createdById: admin.id,
      },
    });

    const batch = await prisma.medicationBatch.create({
      data: {
        medicationId: med.id,
        batchNumber: 'BATCH-01',
        expiryDate: new Date('2027-06-01T00:00:00.000Z'),
        initialQuantityUnits: 1000,
        currentQuantityUnits: 1000,
        receivedDate: new Date('2026-12-10T00:00:00.000Z'),
        createdById: admin.id,
      },
    });

    await expect(
      prisma.medicationBatch.create({
        data: {
          medicationId: med.id,
          batchNumber: 'BATCH-01',
          expiryDate: new Date('2027-06-01T00:00:00.000Z'),
          initialQuantityUnits: 500,
          currentQuantityUnits: 500,
          receivedDate: new Date('2026-12-10T00:00:00.000Z'),
          createdById: admin.id,
        },
      }),
    ).rejects.toThrow();

    await prisma.medicationStockMovement.create({
      data: {
        medicationId: med.id,
        batchId: batch.id,
        movementType: 'STOCK_RECEIVED',
        quantityDeltaUnits: 1000,
        balanceBeforeUnits: 0,
        balanceAfterUnits: 1000,
        movementDate: new Date('2026-12-10T00:00:00.000Z'),
        idempotencyKey: 'med-idem-unique-1',
        recordedById: admin.id,
      },
    });

    await expect(
      prisma.medicationStockMovement.create({
        data: {
          medicationId: med.id,
          batchId: batch.id,
          movementType: 'STOCK_RECEIVED',
          quantityDeltaUnits: 1000,
          balanceBeforeUnits: 1000,
          balanceAfterUnits: 2000,
          movementDate: new Date('2026-12-10T00:00:00.000Z'),
          idempotencyKey: 'med-idem-unique-1',
          recordedById: admin.id,
        },
      }),
    ).rejects.toThrow();
  });
});
