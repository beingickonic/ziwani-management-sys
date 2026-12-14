import { describe, expect, it } from 'vitest';
import {
  assignFlockHouseSchema,
  closeFlockSchema,
  createFlockSchema,
  createHouseSchema,
  flockPopulationEventSchema,
  houseStatusSchema,
  isoDateStringSchema,
  updateHouseSchema,
} from './validators';

describe('Phase 2A shared validation', () => {
  it('validates and normalises house creation', () => {
    const parsed = createHouseSchema.parse({
      code: ' lay-01a ',
      name: 'Layer House 1',
      houseType: 'LAYER',
      capacity: 1500,
    });
    expect(parsed.code).toBe('LAY-01A');
    expect(parsed.capacity).toBe(1500);
  });

  it('rejects zero, negative, or fractional house capacity and bad codes', () => {
    expect(createHouseSchema.safeParse({ code: 'H1', name: 'A', houseType: 'LAYER', capacity: 0 }).success).toBe(false);
    expect(createHouseSchema.safeParse({ code: 'H1', name: 'A', houseType: 'LAYER', capacity: -5 }).success).toBe(false);
    expect(createHouseSchema.safeParse({ code: 'H1', name: 'A', houseType: 'LAYER', capacity: 12.5 }).success).toBe(false);
    expect(createHouseSchema.safeParse({ code: 'BAD CODE!', name: 'A', houseType: 'LAYER', capacity: 10 }).success).toBe(false);
    expect(createHouseSchema.safeParse({ code: 'H1', name: 'A', houseType: 'UNKNOWN', capacity: 10 }).success).toBe(false);
  });

  it('requires at least one field on house update and validates house status', () => {
    expect(updateHouseSchema.safeParse({}).success).toBe(false);
    expect(updateHouseSchema.safeParse({ capacity: 2000 }).success).toBe(true);
    expect(houseStatusSchema.safeParse({ status: 'MAINTENANCE' }).success).toBe(true);
    expect(houseStatusSchema.safeParse({ status: 'DELETED' }).success).toBe(false);
  });

  it('validates calendar dates strictly', () => {
    expect(isoDateStringSchema.safeParse('2026-12-12').success).toBe(true);
    expect(isoDateStringSchema.safeParse('2026-02-30').success).toBe(false);
    expect(isoDateStringSchema.safeParse('12/12/2026').success).toBe(false);
  });

  it('validates flock creation and population boundaries', () => {
    const parsed = createFlockSchema.parse({
      reference: ' flk-2026-01 ',
      name: 'Batch 1 Layers',
      poultryType: 'LAYER',
      initialPopulation: 1000,
      arrivalDate: '2026-12-12',
      houseId: 1,
    });
    expect(parsed.reference).toBe('FLK-2026-01');

    expect(
      createFlockSchema.safeParse({
        reference: 'FLK-1',
        name: 'Bad',
        poultryType: 'LAYER',
        initialPopulation: 0,
        arrivalDate: '2026-12-12',
        houseId: 1,
      }).success,
    ).toBe(false);
  });

  it('validates flock lifecycle schemas', () => {
    expect(assignFlockHouseSchema.safeParse({ houseId: 2, eventDate: '2026-12-12' }).success).toBe(true);
    expect(flockPopulationEventSchema.safeParse({ eventType: 'MORTALITY', quantity: 3, eventDate: '2026-12-12' }).success).toBe(true);
    expect(flockPopulationEventSchema.safeParse({ eventType: 'MORTALITY', quantity: 0, eventDate: '2026-12-12' }).success).toBe(false);
    expect(flockPopulationEventSchema.safeParse({ eventType: 'PLACEMENT', quantity: 5, eventDate: '2026-12-12' }).success).toBe(false);
    expect(closeFlockSchema.safeParse({ status: 'COMPLETED', eventDate: '2026-12-12', reason: 'End of laying cycle' }).success).toBe(true);
    expect(closeFlockSchema.safeParse({ status: 'COMPLETED', eventDate: '2026-12-12' }).success).toBe(false);
    expect(closeFlockSchema.safeParse({ status: 'ACTIVE', eventDate: '2026-12-12', reason: 'Invalid' }).success).toBe(false);
  });
});
