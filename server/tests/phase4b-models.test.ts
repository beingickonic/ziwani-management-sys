import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { makeUser, resetDb } from './helpers';

beforeEach(resetDb);

describe('Phase 4B.1 Product Catalogue Prisma Models & Integrity', () => {
  it('enforces unique SKU, idempotencyKey, reversal reference, and EggCollectionAllocation uniqueness', async () => {
    const admin = await makeUser({ role: 'ADMIN' });

    const house = await prisma.house.create({
      data: { code: 'H-4B1', name: 'Layer 4B1', houseType: 'LAYER', capacity: 1000, status: 'ACTIVE' },
    });
    const flock = await prisma.flock.create({
      data: {
        reference: 'FLK-4B1',
        name: 'Layer Flock 4B1',
        poultryType: 'LAYER',
        initialPopulation: 500,
        currentPopulation: 500,
        arrivalDate: new Date('2026-10-01T00:00:00.000Z'),
        houseId: house.id,
        status: 'ACTIVE',
        createdById: admin.user.id,
      },
    });
    const pkg = await prisma.eggPackagingUnit.create({
      data: { code: 'TRAY30-4B1', name: 'Tray (30)', eggsPerUnit: 30, isDefault: true, isActive: true, createdById: admin.user.id },
    });
    const collection = await prisma.eggCollection.create({
      data: {
        collectionDate: new Date('2026-12-14T00:00:00.000Z'),
        flockId: flock.id,
        houseId: house.id,
        normalEggs: 300,
        smallEggs: 0,
        crackedEggs: 0,
        damagedEggs: 0,
        totalEggs: 300,
        liveBirdsAtCollection: 500,
        recordedById: admin.user.id,
      },
    });

    const product = await prisma.product.create({
      data: {
        sku: 'EGG-TRAY-4B1',
        name: 'Fresh Eggs Tray',
        category: 'EGGS',
        saleUnitLabel: 'Tray (30 eggs)',
        eggPackagingUnitId: pkg.id,
        baseUnitType: 'EGG_PIECES',
        baseUnitsPerSaleUnit: 30,
        unitPriceMinor: 45000,
        availableUnits: 5,
        isActive: true,
        isCustomerVisible: true,
        createdById: admin.user.id,
      },
    });

    await expect(
      prisma.product.create({
        data: {
          sku: 'EGG-TRAY-4B1',
          name: 'Duplicate SKU',
          category: 'EGGS',
          saleUnitLabel: 'Tray',
          baseUnitType: 'EGG_PIECES',
          baseUnitsPerSaleUnit: 30,
          unitPriceMinor: 45000,
        },
      }),
    ).rejects.toThrow();

    const m1 = await prisma.productAllocationMovement.create({
      data: {
        productId: product.id,
        movementType: 'ALLOCATE_IN',
        quantityDeltaUnits: 5,
        balanceBeforeUnits: 0,
        balanceAfterUnits: 5,
        movementDate: new Date('2026-12-14T00:00:00.000Z'),
        sourceFlockId: flock.id,
        idempotencyKey: 'idem-4b1-001',
        reason: 'Morning allocation',
        recordedById: admin.user.id,
      },
    });

    // Duplicate idempotencyKey rejected
    await expect(
      prisma.productAllocationMovement.create({
        data: {
          productId: product.id,
          movementType: 'ALLOCATE_IN',
          quantityDeltaUnits: 5,
          balanceBeforeUnits: 0,
          balanceAfterUnits: 5,
          movementDate: new Date('2026-12-14T00:00:00.000Z'),
          idempotencyKey: 'idem-4b1-001',
          recordedById: admin.user.id,
        },
      }),
    ).rejects.toThrow();

    // EggCollectionAllocation traceability & composite uniqueness
    await prisma.eggCollectionAllocation.create({
      data: {
        movementId: m1.id,
        productId: product.id,
        eggCollectionId: collection.id,
        allocatedEggs: 150,
      },
    });
    await expect(
      prisma.eggCollectionAllocation.create({
        data: {
          movementId: m1.id,
          productId: product.id,
          eggCollectionId: collection.id,
          allocatedEggs: 30,
        },
      }),
    ).rejects.toThrow();

    // Unique reversedMovementId constraint
    await prisma.productAllocationMovement.create({
      data: {
        productId: product.id,
        movementType: 'REVERSAL',
        quantityDeltaUnits: -5,
        balanceBeforeUnits: 5,
        balanceAfterUnits: 0,
        movementDate: new Date('2026-12-14T00:00:00.000Z'),
        reversedMovementId: m1.id,
        idempotencyKey: 'idem-4b1-rev-1',
        reason: 'Reversal',
        recordedById: admin.user.id,
      },
    });
    await expect(
      prisma.productAllocationMovement.create({
        data: {
          productId: product.id,
          movementType: 'REVERSAL',
          quantityDeltaUnits: -5,
          balanceBeforeUnits: 5,
          balanceAfterUnits: 0,
          movementDate: new Date('2026-12-14T00:00:00.000Z'),
          reversedMovementId: m1.id,
          idempotencyKey: 'idem-4b1-rev-2',
          reason: 'Duplicate reversal',
          recordedById: admin.user.id,
        },
      }),
    ).rejects.toThrow();

    // Foreign-key Restrict protections
    await expect(prisma.eggCollection.delete({ where: { id: collection.id } })).rejects.toThrow();
    await expect(prisma.product.delete({ where: { id: product.id } })).rejects.toThrow();
    await expect(prisma.eggPackagingUnit.delete({ where: { id: pkg.id } })).rejects.toThrow();
    await expect(prisma.user.delete({ where: { id: admin.user.id } })).rejects.toThrow();
  });
});
