import { describe, expect, it } from 'vitest';
import {
  adjustProductStockSchema,
  allocateProductStockSchema,
  computeBaseUnitsForSaleUnits,
  computeProductAvailabilityStatus,
  createProductSchema,
  formatKsh,
  reverseProductMovementSchema,
  shillingsToMinor,
} from './index';

describe('Phase 4B.1 Product Catalogue Shared Validation & Helpers', () => {
  it('validates product creation, normalizes SKU, and enforces category/unit compatibility', () => {
    const validEgg = createProductSchema.parse({
      sku: 'egg-tray-30',
      name: 'Farm Fresh Eggs (30 Tray)',
      category: 'EGGS',
      saleUnitLabel: 'Tray (30 eggs)',
      eggPackagingUnitId: 1,
      baseUnitType: 'EGG_PIECES',
      baseUnitsPerSaleUnit: 30,
      unitPriceMinor: shillingsToMinor(450),
      lowStockThresholdUnits: 10,
      imageUrl: 'https://cdn.ziwani.test/images/egg-tray.jpg',
    });
    expect(validEgg.sku).toBe('EGG-TRAY-30');
    expect(validEgg.unitPriceMinor).toBe(45000);
    expect(formatKsh(validEgg.unitPriceMinor)).toBe('KSh 450');

    // Non-egg base unit rejected for EGGS
    expect(() =>
      createProductSchema.parse({
        sku: 'EGG-BAD',
        name: 'Bad Egg Product',
        category: 'EGGS',
        saleUnitLabel: 'Unit',
        baseUnitType: 'UNITS',
        unitPriceMinor: 1000,
      }),
    ).toThrow();

    // EGG_PIECES rejected for POULTRY
    expect(() =>
      createProductSchema.parse({
        sku: 'BIRD-BAD',
        name: 'Broiler Bird',
        category: 'POULTRY',
        saleUnitLabel: 'Bird',
        baseUnitType: 'EGG_PIECES',
        unitPriceMinor: 50000,
      }),
    ).toThrow();

    // eggPackagingUnitId rejected for MANURE
    expect(() =>
      createProductSchema.parse({
        sku: 'MAN-BAD',
        name: 'Poultry Manure',
        category: 'MANURE',
        saleUnitLabel: '50kg Bag',
        eggPackagingUnitId: 1,
        baseUnitType: 'GRAMS',
        unitPriceMinor: 30000,
      }),
    ).toThrow();
  });

  it('rejects zero/negative/float prices and non-HTTPS image URLs', () => {
    for (const badPrice of [0, -100, 12.5]) {
      expect(() =>
        createProductSchema.parse({
          sku: 'PROD-1',
          name: 'Test Product',
          category: 'OTHER',
          saleUnitLabel: 'Unit',
          baseUnitType: 'UNITS',
          unitPriceMinor: badPrice,
        }),
      ).toThrow();
    }

    for (const badUrl of [
      'http://example.com/img.png',
      'file:///C:/images/egg.png',
      '/local/assets/egg.png',
      'javascript:alert(1)',
      'not a url',
    ]) {
      expect(() =>
        createProductSchema.parse({
          sku: 'PROD-2',
          name: 'Test Product',
          category: 'OTHER',
          saleUnitLabel: 'Unit',
          baseUnitType: 'UNITS',
          unitPriceMinor: 1000,
          imageUrl: badUrl,
        }),
      ).toThrow();
    }
  });

  it('validates allocation/adjustment/reversal inputs and availability status helpers', () => {
    expect(computeProductAvailabilityStatus(0, 5)).toBe('OUT_OF_STOCK');
    expect(computeProductAvailabilityStatus(5, 5)).toBe('LOW_STOCK');
    expect(computeProductAvailabilityStatus(6, 5)).toBe('IN_STOCK');
    expect(computeBaseUnitsForSaleUnits(10, 30)).toBe(300);
    expect(() => computeBaseUnitsForSaleUnits(1_000_000, 30)).toThrow();

    expect(() =>
      adjustProductStockSchema.parse({
        quantityDeltaUnits: 0,
        movementDate: '2026-12-14',
        idempotencyKey: 'adj-key-001',
        reason: 'Correction',
      }),
    ).toThrow();

    expect(
      allocateProductStockSchema.parse({
        movementType: 'ALLOCATE_IN',
        quantityUnits: 5,
        movementDate: '2026-12-14',
        eggCollectionAllocations: [{ eggCollectionId: 1, allocatedEggs: 150 }],
        idempotencyKey: 'alloc-key-001',
        reason: 'Daily retail allocation',
      }).quantityUnits,
    ).toBe(5);

    expect(() =>
      reverseProductMovementSchema.parse({
        idempotencyKey: 'bad key with spaces',
        reason: 'Undo',
      }),
    ).toThrow();
  });
});
