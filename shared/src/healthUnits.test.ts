import { describe, expect, it } from 'vitest';
import {
  adjustMedicationStockSchema,
  calculateWithdrawalEndDate,
  createHealthIncidentSchema,
  createHealthObservationSchema,
  createMedicationSchema,
  createTreatmentSchema,
  createVaccinationScheduleSchema,
  createWithdrawalRestrictionSchema,
  isDateWithdrawalRestricted,
  receiveMedicationStockSchema,
  recordVaccinationSchema,
  toMedicationBaseUnits,
} from './index';

describe('Phase 3C.1 health units & withdrawal calculations', () => {
  it('converts medication display units to exact integer base units and rejects invalid or overflowing units', () => {
    expect(toMedicationBaseUnits(1.25, 'L', 'ML')).toBe(1250);
    expect(toMedicationBaseUnits(10_000, 'L', 'ML')).toBe(10_000_000);
    expect(toMedicationBaseUnits(0.5, 'KG', 'G')).toBe(500);
    expect(toMedicationBaseUnits(2.5, 'G', 'MG')).toBe(2500);
    expect(toMedicationBaseUnits(20, 'TABLET', 'TABLET')).toBe(20);
    expect(() => toMedicationBaseUnits(10_000.001, 'L', 'ML')).toThrow();
    expect(() => toMedicationBaseUnits(100_000, 'L', 'ML')).toThrow();
    expect(() => toMedicationBaseUnits(1, 'MG', 'ML')).toThrow();
    expect(() => toMedicationBaseUnits(1, 'L', 'G')).toThrow();
    expect(() => toMedicationBaseUnits(0, 'ML', 'ML')).toThrow();
    expect(() => toMedicationBaseUnits(-5, 'ML', 'ML')).toThrow();
    expect(() => toMedicationBaseUnits(1.5, 'ML', 'ML')).toThrow();
    expect(() => toMedicationBaseUnits(1.1234, 'L', 'ML')).toThrow();
  });

  it('computes inclusive withdrawal end dates and boundary eligibility', () => {
    expect(calculateWithdrawalEndDate('2026-12-01', 0)).toBeNull();
    const endDate = calculateWithdrawalEndDate('2026-12-01', 7);
    expect(endDate).toBe('2026-12-08');
    // Inclusive on 2026-12-08, eligible starting 2026-12-09
    expect(isDateWithdrawalRestricted('2026-12-01', endDate)).toBe(true);
    expect(isDateWithdrawalRestricted('2026-12-08', endDate)).toBe(true);
    expect(isDateWithdrawalRestricted('2026-12-09', endDate)).toBe(false);
    expect(() => calculateWithdrawalEndDate('2026-12-01', -1)).toThrow();
    expect(() => calculateWithdrawalEndDate('2026-02-30', 5)).toThrow();
  });

  it('validates Phase 3C Zod schemas for quantities, units, dates, and veterinary sources', () => {
    // Rejects invalid severity and negative affectedCount
    expect(
      createHealthIncidentSchema.safeParse({
        flockId: 1,
        incidentDate: '2026-12-10',
        title: 'Mild sneezing',
        observedSymptoms: 'Occasional sneezing in east corner',
        severity: 'EXTREME',
      }).success,
    ).toBe(false);

    expect(
      createHealthObservationSchema.safeParse({
        observationDate: '2026-12-10',
        observedSymptoms: 'Lethargy',
        flockCondition: 'Fair',
        severity: 'MODERATE',
        deceasedCount: 2,
      }).success,
    ).toBe(false); // missing mortalityReason or existingMortalityEventId

    // Requires veterinary guidance source on schedule
    expect(
      createVaccinationScheduleSchema.safeParse({
        flockId: 1,
        vaccineId: 1,
        scheduledDate: '2026-12-15',
      }).success,
    ).toBe(false);

    // Rejects expired vaccine administration
    expect(
      recordVaccinationSchema.safeParse({
        flockId: 1,
        vaccineId: 1,
        administeredDate: '2026-12-15',
        birdsCovered: 100,
        birdsMissed: 0,
        administrationMethod: 'DRINKING_WATER',
        batchNumber: 'VAC-01',
        expiryDate: '2026-12-14',
      }).success,
    ).toBe(false);

    // Rejects invalid medication unit and negative/zero stock receipts
    expect(
      createMedicationSchema.safeParse({
        code: 'MED-1',
        name: 'Amprolium',
        activeIngredient: 'Amprolium HCl',
        productType: 'ANTICOCCIDIAL',
        formulation: 'POWDER',
        baseUnit: 'LITRE',
      }).success,
    ).toBe(false);

    expect(
      receiveMedicationStockSchema.safeParse({
        medicationId: 1,
        batchNumber: 'B1',
        expiryDate: '2026-12-01',
        quantity: 0,
        movementDate: '2026-12-10',
        idempotencyKey: 'idem-12345678',
      }).success,
    ).toBe(false);

    expect(
      adjustMedicationStockSchema.safeParse({
        medicationId: 1,
        batchId: 1,
        direction: 'POSITIVE',
        quantity: 0,
        movementDate: '2026-12-10',
        reason: 'Count',
        idempotencyKey: 'idem-12345678',
      }).success,
    ).toBe(false);

    // Treatment requires vetInstructionSource and endDate >= startDate
    expect(
      createTreatmentSchema.safeParse({
        reference: 'TRT-1',
        flockId: 1,
        medicationId: 1,
        reason: 'Coccidiosis control',
        vetInstructionSource: 'Dr. Kamau Rx #44',
        startDate: '2026-12-10',
        endDate: '2026-12-09',
        dosageInstructions: '1 g per L',
        administrationMethod: 'Drinking water',
        frequency: 'Daily',
        responsibleUserId: 1,
      }).success,
    ).toBe(false);

    // Withdrawal requires vetInstructions when days > 0 and lastAdministrationDate >= startDate
    expect(
      createWithdrawalRestrictionSchema.safeParse({
        flockId: 1,
        medicationId: 1,
        instructionSource: 'Vet Rx #44',
        startDate: '2026-12-10',
        lastAdministrationDate: '2026-12-12',
        eggWithdrawalDays: 7,
        meatWithdrawalDays: 0,
        responsibleUserId: 1,
      }).success,
    ).toBe(false);
  });
});
