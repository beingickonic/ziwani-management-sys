import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, resetDb, signIn } from './helpers';

beforeEach(resetDb);

async function signInAgent(email: string) {
  const s = await signIn(email);
  return {
    get: (url: string) => request(app).get(url).set('Cookie', s.cookie),
    post: (url: string) => request(app).post(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    patch: (url: string) => request(app).patch(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
  };
}

describe('Phase 4B.2 Product Catalogue & Transactional Stock Ledger', () => {
  it('manages product CRUD, SKU uniqueness, pricing/image validation, and prevents direct stock edits', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const a = await signInAgent(admin.email);

    const badPrice = await a.post('/api/products').send({
      sku: 'MAN-BAG',
      name: 'Organic Manure',
      category: 'MANURE',
      saleUnitLabel: '50 kg bag',
      baseUnitType: 'GRAMS',
      baseUnitsPerSaleUnit: 50000,
      unitPriceMinor: 0,
    });
    expect(badPrice.status).toBe(400);

    const badImg = await a.post('/api/products').send({
      sku: 'MAN-BAG',
      name: 'Organic Manure',
      category: 'MANURE',
      saleUnitLabel: '50 kg bag',
      baseUnitType: 'GRAMS',
      baseUnitsPerSaleUnit: 50000,
      unitPriceMinor: 35000,
      imageUrl: 'http://insecure.example.com/bag.jpg',
    });
    expect(badImg.status).toBe(400);

    const created = await a.post('/api/products').send({
      sku: 'man-bag-50',
      name: 'Organic Manure 50kg',
      category: 'MANURE',
      saleUnitLabel: '50 kg bag',
      baseUnitType: 'GRAMS',
      baseUnitsPerSaleUnit: 50000,
      unitPriceMinor: 35000,
      lowStockThresholdUnits: 10,
      isActive: true,
      isCustomerVisible: false,
    });
    expect(created.status).toBe(201);
    expect(created.body.product).toMatchObject({
      sku: 'MAN-BAG-50',
      unitPriceMinor: 35000,
      availableUnits: 0,
      availabilityStatus: 'OUT_OF_STOCK',
      isActive: true,
      isCustomerVisible: false,
    });

    // Duplicate SKU rejected
    const dup = await a.post('/api/products').send({
      sku: 'MAN-BAG-50',
      name: 'Duplicate',
      category: 'MANURE',
      saleUnitLabel: 'Bag',
      baseUnitType: 'GRAMS',
      unitPriceMinor: 30000,
    });
    expect(dup.status).toBe(409);

    // PATCH cannot mutate availableUnits directly
    const patched = await a.patch(`/api/products/${created.body.product.id}`).send({
      unitPriceMinor: 40000,
      isCustomerVisible: true,
      availableUnits: 999,
    });
    expect(patched.status).toBe(200);
    expect(patched.body.product.unitPriceMinor).toBe(40000);
    expect(patched.body.product.isCustomerVisible).toBe(true);
    expect(patched.body.product.availableUnits).toBe(0);
  });

  it('enforces atomic concurrent deallocations, idempotency (200/409), reversals, rollback, and reconciliation mismatch detection', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const a = await signInAgent(admin.email);

    const p = (
      await a.post('/api/products').send({
        sku: 'MAN-CONC',
        name: 'Manure Bag',
        category: 'MANURE',
        saleUnitLabel: 'Bag',
        baseUnitType: 'UNITS',
        baseUnitsPerSaleUnit: 1,
        unitPriceMinor: 25000,
        lowStockThresholdUnits: 20,
      })
    ).body.product;

    // Allocate 100 units
    const alloc = await a.post(`/api/products/${p.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 100,
      movementDate: '2026-12-14',
      idempotencyKey: 'conc-alloc-100',
      reason: 'Initial bagging',
    });
    expect(alloc.status).toBe(201);
    expect(alloc.body.movement.balanceAfterUnits).toBe(100);

    // Idempotent replay returns 200 deduplicated
    const replay = await a.post(`/api/products/${p.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 100,
      movementDate: '2026-12-14',
      idempotencyKey: 'conc-alloc-100',
      reason: 'Initial bagging',
    });
    expect(replay.status).toBe(200);
    expect(replay.body.deduplicated).toBe(true);

    // Same key with different payload returns 409
    const conflictKey = await a.post(`/api/products/${p.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 50,
      movementDate: '2026-12-14',
      idempotencyKey: 'conc-alloc-100',
      reason: 'Different qty',
    });
    expect(conflictKey.status).toBe(409);

    // Concurrent deallocations of 70 units each against 100 available -> 1 succeeds, 1 fails (409), balance = 30
    const [d1, d2] = await Promise.all([
      a.post(`/api/products/${p.id}/allocations`).send({
        movementType: 'DEALLOCATE_OUT',
        quantityUnits: 70,
        movementDate: '2026-12-14',
        idempotencyKey: 'conc-dealloc-1',
        reason: 'Transfer 1',
      }),
      a.post(`/api/products/${p.id}/allocations`).send({
        movementType: 'DEALLOCATE_OUT',
        quantityUnits: 70,
        movementDate: '2026-12-14',
        idempotencyKey: 'conc-dealloc-2',
        reason: 'Transfer 2',
      }),
    ]);
    const statuses = [d1.status, d2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const afterConc = await a.get(`/api/products/${p.id}`);
    expect(afterConc.body.product.availableUnits).toBe(30);

    // Adjustment +10 -> 40, then Reversal -> 30, then Double Reversal -> 409
    const adj = await a.post(`/api/products/${p.id}/adjustments`).send({
      quantityDeltaUnits: 10,
      movementDate: '2026-12-14',
      idempotencyKey: 'adj-plus-10',
      reason: 'Recount',
    });
    expect(adj.status).toBe(201);

    const rev = await a.post(`/api/products/movements/${adj.body.movement.id}/reverse`).send({
      idempotencyKey: 'rev-adj-10',
      reason: 'Undo recount',
    });
    expect(rev.status).toBe(201);
    expect((await a.get(`/api/products/${p.id}`)).body.product.availableUnits).toBe(30);

    const revAgain = await a.post(`/api/products/movements/${adj.body.movement.id}/reverse`).send({
      idempotencyKey: 'rev-adj-10-again',
      reason: 'Double undo',
    });
    expect(revAgain.status).toBe(409);

    // Rollback on failure leaves balance untouched
    const origTx = prisma.$transaction.bind(prisma);
    const spy = vi.spyOn(prisma, '$transaction').mockImplementationOnce(((fn: (tx: unknown) => Promise<unknown>) =>
      origTx((tx) => {
        vi.spyOn(tx.productAllocationMovement, 'create').mockRejectedValueOnce(new Error('Simulated ledger failure'));
        return fn(tx);
      })) as typeof prisma.$transaction);
    try {
      const failAdj = await a.post(`/api/products/${p.id}/adjustments`).send({
        quantityDeltaUnits: 5,
        movementDate: '2026-12-14',
        idempotencyKey: 'adj-fail-5',
        reason: 'Should roll back',
      });
      expect(failAdj.status).toBe(500);
      expect((await a.get(`/api/products/${p.id}`)).body.product.availableUnits).toBe(30);
    } finally {
      spy.mockRestore();
    }

    // Reconciliation passes cleanly, then detects deliberate mismatch without repairing
    const recOk = await a.post('/api/products/reconcile').send({});
    expect(recOk.status).toBe(200);
    expect(recOk.body.isReconciled).toBe(true);

    await prisma.product.update({ where: { id: p.id }, data: { availableUnits: 999 } });
    const recBad = await a.post('/api/products/reconcile').send({});
    expect(recBad.status).toBe(200);
    expect(recBad.body.isReconciled).toBe(false);
    expect(recBad.body.mismatches[0]).toMatchObject({
      productId: p.id,
      cachedAvailableUnits: 999,
      ledgerDerivedUnits: 30,
    });
    expect((await a.get(`/api/products/${p.id}`)).body.product.availableUnits).toBe(999);
  });

  it('enforces egg collection traceability, packaging conversion, concurrent multi-product egg allocation, and withdrawal blocks', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const a = await signInAgent(admin.email);

    const house = await prisma.house.create({
      data: { code: 'H-4B2', name: 'Layer 4B2', houseType: 'LAYER', capacity: 1000, status: 'ACTIVE' },
    });
    const flock = await prisma.flock.create({
      data: {
        reference: 'FLK-4B2',
        name: 'Layer Flock 4B2',
        poultryType: 'LAYER',
        initialPopulation: 500,
        currentPopulation: 500,
        arrivalDate: new Date('2026-10-01T00:00:00.000Z'),
        houseId: house.id,
        status: 'ACTIVE',
        createdById: admin.user.id,
      },
    });
    const pkg6 = await prisma.eggPackagingUnit.create({
      data: { code: 'PACK6', name: '6-Egg Pack', eggsPerUnit: 6, isActive: true, createdById: admin.user.id },
    });
    const pkg30 = await prisma.eggPackagingUnit.create({
      data: { code: 'TRAY30', name: '30-Egg Tray', eggsPerUnit: 30, isDefault: true, isActive: true, createdById: admin.user.id },
    });

    // 100 normal + 20 small = 120 eligible eggs (15 cracked excluded!)
    const col = await prisma.eggCollection.create({
      data: {
        collectionDate: new Date('2026-12-14T00:00:00.000Z'),
        flockId: flock.id,
        houseId: house.id,
        normalEggs: 100,
        smallEggs: 20,
        crackedEggs: 15,
        damagedEggs: 5,
        totalEggs: 140,
        liveBirdsAtCollection: 500,
        recordedById: admin.user.id,
      },
    });

    const pTray = (
      await a.post('/api/products').send({
        sku: 'EGG-30',
        name: '30-Egg Tray',
        category: 'EGGS',
        saleUnitLabel: 'Tray (30 eggs)',
        eggPackagingUnitId: pkg30.id,
        baseUnitType: 'EGG_PIECES',
        baseUnitsPerSaleUnit: 30,
        unitPriceMinor: 45000,
        isCustomerVisible: true,
      })
    ).body.product;

    const pPack = (
      await a.post('/api/products').send({
        sku: 'EGG-6',
        name: '6-Egg Pack',
        category: 'EGGS',
        saleUnitLabel: 'Pack (6 eggs)',
        eggPackagingUnitId: pkg6.id,
        baseUnitType: 'EGG_PIECES',
        baseUnitsPerSaleUnit: 6,
        unitPriceMinor: 10000,
        isCustomerVisible: true,
      })
    ).body.product;

    // Arbitrary adjustment on EGGS product is rejected
    const adjEgg = await a.post(`/api/products/${pTray.id}/adjustments`).send({
      quantityDeltaUnits: 2,
      movementDate: '2026-12-14',
      idempotencyKey: 'egg-adj-blocked',
      reason: 'Arbitrary',
    });
    expect(adjEgg.status).toBe(400);

    // Concurrent multi-product allocation: 3 trays (90 eggs) + 10 packs (60 eggs) = 150 > 120 eligible -> only 1 succeeds!
    const [rTray, rPack] = await Promise.all([
      a.post(`/api/products/${pTray.id}/allocations`).send({
        movementType: 'ALLOCATE_IN',
        quantityUnits: 3,
        movementDate: '2026-12-14',
        eggCollectionAllocations: [{ eggCollectionId: col.id, allocatedEggs: 90 }],
        idempotencyKey: 'egg-conc-tray',
        reason: 'Tray allocation',
      }),
      a.post(`/api/products/${pPack.id}/allocations`).send({
        movementType: 'ALLOCATE_IN',
        quantityUnits: 10,
        movementDate: '2026-12-14',
        eggCollectionAllocations: [{ eggCollectionId: col.id, allocatedEggs: 60 }],
        idempotencyKey: 'egg-conc-pack',
        reason: 'Pack allocation',
      }),
    ]);
    expect([rTray.status, rPack.status].sort()).toEqual([201, 409]);

    const aggAfter = await prisma.eggCollectionAllocation.aggregate({
      where: { eggCollectionId: col.id },
      _sum: { allocatedEggs: true },
    });
    expect(aggAfter._sum.allocatedEggs).toBeLessThanOrEqual(120);

    // Deallocate or reverse restores collection eggs; reconciliation passes
    const winnerId = rTray.status === 201 ? rTray.body.movement.id : rPack.body.movement.id;
    const rev = await a.post(`/api/products/movements/${winnerId}/reverse`).send({
      idempotencyKey: 'rev-egg-conc',
      reason: 'Return to unallocated',
    });
    expect(rev.status).toBe(201);

    const aggAfterRev = await prisma.eggCollectionAllocation.aggregate({
      where: { eggCollectionId: col.id },
      _sum: { allocatedEggs: true },
    });
    expect(aggAfterRev._sum.allocatedEggs).toBe(0);

    // Active EGG withdrawal blocks egg allocation
    const med = await prisma.medication.create({
      data: {
        code: 'MED-4B2',
        name: 'Antibiotic',
        activeIngredient: 'Oxy',
        productType: 'ANTIBIOTIC',
        formulation: 'LIQUID',
        baseUnit: 'ML',
        createdById: admin.user.id,
      },
    });
    await prisma.withdrawalRestriction.create({
      data: {
        flockId: flock.id,
        medicationId: med.id,
        restrictionType: 'EGG',
        instructionSource: 'Vet',
        startDate: new Date('2026-12-10T00:00:00.000Z'),
        lastAdministrationDate: new Date('2026-12-10T00:00:00.000Z'),
        eggWithdrawalDays: 7,
        eggRestrictionEndDate: new Date('2026-12-17T00:00:00.000Z'),
        responsibleUserId: admin.user.id,
        status: 'ACTIVE',
        recordedById: admin.user.id,
      },
    });
    const blockedEgg = await a.post(`/api/products/${pPack.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 5,
      movementDate: '2026-12-14',
      eggCollectionAllocations: [{ eggCollectionId: col.id, allocatedEggs: 30 }],
      idempotencyKey: 'egg-wd-blocked',
      reason: 'Should fail withdrawal',
    });
    expect(blockedEgg.status).toBe(409);

    const rec = await a.post('/api/products/reconcile').send({});
    expect(rec.body.isReconciled).toBe(true);
  });

  it('enforces 6-role RBAC and strips internal stock/source data from CUSTOMER catalogue', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const manager = await makeUser({ role: 'MANAGER' });
    const worker = await makeUser({ role: 'WORKER' });
    const customer = await makeUser({ role: 'CUSTOMER' });
    const dispatcher = await makeUser({ role: 'DISPATCHER' });
    const driver = await makeUser({ role: 'DRIVER' });

    const a = await signInAgent(admin.email);
    const m = await signInAgent(manager.email);
    const w = await signInAgent(worker.email);
    const c = await signInAgent(customer.email);
    const disp = await signInAgent(dispatcher.email);
    const drv = await signInAgent(driver.email);

    const vis = (
      await a.post('/api/products').send({
        sku: 'PUB-BIRD',
        name: 'Dressed Broiler',
        category: 'POULTRY',
        saleUnitLabel: 'Bird',
        baseUnitType: 'BIRDS',
        unitPriceMinor: 65000,
        lowStockThresholdUnits: 5,
        isActive: true,
        isCustomerVisible: true,
      })
    ).body.product;

    const hidden = (
      await a.post('/api/products').send({
        sku: 'HID-BIRD',
        name: 'Hidden Bird',
        category: 'POULTRY',
        saleUnitLabel: 'Bird',
        baseUnitType: 'BIRDS',
        unitPriceMinor: 65000,
        isActive: true,
        isCustomerVisible: false,
      })
    ).body.product;

    await m.post(`/api/products/${vis.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 12,
      movementDate: '2026-12-14',
      idempotencyKey: 'rbac-alloc-1',
      reason: 'Ready for sale',
    });

    // CUSTOMER catalogue sees only visible+active, with availability badge only (no availableUnits)
    const cat = await c.get('/api/catalogue');
    expect(cat.status).toBe(200);
    expect(cat.body.items).toHaveLength(1);
    expect(cat.body.items[0]).toMatchObject({
      sku: 'PUB-BIRD',
      unitPriceMinor: 65000,
      availabilityStatus: 'IN_STOCK',
    });
    expect(cat.body.items[0].availableUnits).toBeUndefined();
    expect((await c.get(`/api/catalogue/${hidden.id}`)).status).toBe(404);
    expect((await c.get('/api/products')).status).toBe(403);

    // WORKER read-only on /api/products, 403 on mutations and /api/catalogue
    expect((await w.get('/api/products')).status).toBe(200);
    expect((await w.get('/api/products/summary')).status).toBe(200);
    expect((await w.post('/api/products').send({})).status).toBe(403);
    expect((await w.get('/api/catalogue')).status).toBe(403);

    // MANAGER cannot run administrative reconcile (ADMIN-only)
    expect((await m.post('/api/products/reconcile').send({})).status).toBe(403);
    expect((await a.post('/api/products/reconcile').send({})).status).toBe(200);

    // DISPATCHER and DRIVER denied on both
    for (const agent of [disp, drv]) {
      expect((await agent.get('/api/products')).status).toBe(403);
      expect((await agent.get('/api/catalogue')).status).toBe(403);
    }

    // Unauthenticated denied (401)
    expect((await request(app).get('/api/products')).status).toBe(401);
    expect((await request(app).get('/api/catalogue')).status).toBe(401);
  });

  it('enforces canonical eggAllocation idempotency comparison across empty, reordered, changed, and concurrent payloads', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const a = await signInAgent(admin.email);

    const house = await prisma.house.create({
      data: { code: 'H-IDEM', name: 'Layer Idem', houseType: 'LAYER', capacity: 1000, status: 'ACTIVE' },
    });
    const flock = await prisma.flock.create({
      data: {
        reference: 'FLK-IDEM',
        name: 'Layer Flock Idem',
        poultryType: 'LAYER',
        initialPopulation: 500,
        currentPopulation: 500,
        arrivalDate: new Date('2026-10-01T00:00:00.000Z'),
        houseId: house.id,
        status: 'ACTIVE',
        createdById: admin.user.id,
      },
    });
    const pkg30 = await prisma.eggPackagingUnit.create({
      data: { code: 'TRAY30-IDEM', name: '30-Egg Tray', eggsPerUnit: 30, isDefault: true, isActive: true, createdById: admin.user.id },
    });

    const col1 = await prisma.eggCollection.create({
      data: {
        collectionDate: new Date('2026-12-13T00:00:00.000Z'),
        flockId: flock.id,
        houseId: house.id,
        normalEggs: 120,
        smallEggs: 0,
        crackedEggs: 0,
        damagedEggs: 0,
        totalEggs: 120,
        liveBirdsAtCollection: 500,
        recordedById: admin.user.id,
      },
    });
    const col2 = await prisma.eggCollection.create({
      data: {
        collectionDate: new Date('2026-12-14T00:00:00.000Z'),
        flockId: flock.id,
        houseId: house.id,
        normalEggs: 120,
        smallEggs: 0,
        crackedEggs: 0,
        damagedEggs: 0,
        totalEggs: 120,
        liveBirdsAtCollection: 500,
        recordedById: admin.user.id,
      },
    });

    const pEgg = (
      await a.post('/api/products').send({
        sku: 'EGG-IDEM-30',
        name: 'Idem 30-Egg Tray',
        category: 'EGGS',
        saleUnitLabel: 'Tray',
        eggPackagingUnitId: pkg30.id,
        baseUnitType: 'EGG_PIECES',
        baseUnitsPerSaleUnit: 30,
        unitPriceMinor: 45000,
      })
    ).body.product;

    const pManure = (
      await a.post('/api/products').send({
        sku: 'MAN-IDEM-1',
        name: 'Idem Manure Bag',
        category: 'MANURE',
        saleUnitLabel: 'Bag',
        baseUnitType: 'UNITS',
        baseUnitsPerSaleUnit: 1,
        unitPriceMinor: 25000,
      })
    ).body.product;

    // 1. Existing movement with egg allocations: identical replay -> 200, reordered -> 200, empty allocations -> 409, changed qty -> 409
    const origEgg = await a.post(`/api/products/${pEgg.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 2,
      movementDate: '2026-12-14',
      eggCollectionAllocations: [
        { eggCollectionId: col1.id, allocatedEggs: 30 },
        { eggCollectionId: col2.id, allocatedEggs: 30 },
      ],
      idempotencyKey: 'idem-egg-canonical-1',
      reason: 'Two collections',
    });
    expect(origEgg.status).toBe(201);

    const identicalReplay = await a.post(`/api/products/${pEgg.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 2,
      movementDate: '2026-12-14',
      eggCollectionAllocations: [
        { eggCollectionId: col1.id, allocatedEggs: 30 },
        { eggCollectionId: col2.id, allocatedEggs: 30 },
      ],
      idempotencyKey: 'idem-egg-canonical-1',
      reason: 'Two collections',
    });
    expect(identicalReplay.status).toBe(200);
    expect(identicalReplay.body.deduplicated).toBe(true);
    expect(identicalReplay.body.movement.id).toBe(origEgg.body.movement.id);

    const reorderedReplay = await a.post(`/api/products/${pEgg.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 2,
      movementDate: '2026-12-14',
      eggCollectionAllocations: [
        { eggCollectionId: col2.id, allocatedEggs: 30 },
        { eggCollectionId: col1.id, allocatedEggs: 30 },
      ],
      idempotencyKey: 'idem-egg-canonical-1',
      reason: 'Reordered collections',
    });
    expect(reorderedReplay.status).toBe(200);
    expect(reorderedReplay.body.deduplicated).toBe(true);
    expect(reorderedReplay.body.movement.id).toBe(origEgg.body.movement.id);

    const emptyAllocReplay = await a.post(`/api/products/${pEgg.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 2,
      movementDate: '2026-12-14',
      eggCollectionAllocations: [],
      idempotencyKey: 'idem-egg-canonical-1',
      reason: 'Omitted allocations',
    });
    expect(emptyAllocReplay.status).toBe(409);
    expect(emptyAllocReplay.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const changedQtyReplay = await a.post(`/api/products/${pEgg.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 2,
      movementDate: '2026-12-14',
      eggCollectionAllocations: [
        { eggCollectionId: col1.id, allocatedEggs: 40 },
        { eggCollectionId: col2.id, allocatedEggs: 20 },
      ],
      idempotencyKey: 'idem-egg-canonical-1',
      reason: 'Changed collection split',
    });
    expect(changedQtyReplay.status).toBe(409);
    expect(changedQtyReplay.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // 2. Existing movement without egg allocations, replay with non-empty allocations -> 409
    const origManure = await a.post(`/api/products/${pManure.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 5,
      movementDate: '2026-12-14',
      idempotencyKey: 'idem-manure-no-eggs',
      reason: 'Manure without egg allocations',
    });
    expect(origManure.status).toBe(201);

    const nonEmptyReplay = await a.post(`/api/products/${pManure.id}/allocations`).send({
      movementType: 'ALLOCATE_IN',
      quantityUnits: 5,
      movementDate: '2026-12-14',
      eggCollectionAllocations: [{ eggCollectionId: col1.id, allocatedEggs: 30 }],
      idempotencyKey: 'idem-manure-no-eggs',
      reason: 'Unexpected egg allocations',
    });
    expect(nonEmptyReplay.status).toBe(409);
    expect(nonEmptyReplay.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // 3. Concurrent same-key identical requests -> 1x 201, 2x 200, 1 movement
    const concSame = await Promise.all(
      [1, 2, 3].map(() =>
        a.post(`/api/products/${pEgg.id}/allocations`).send({
          movementType: 'ALLOCATE_IN',
          quantityUnits: 1,
          movementDate: '2026-12-14',
          eggCollectionAllocations: [{ eggCollectionId: col1.id, allocatedEggs: 30 }],
          idempotencyKey: 'idem-egg-conc-same',
          reason: 'Concurrent identical',
        }),
      ),
    );
    expect(concSame.filter((r) => r.status === 201)).toHaveLength(1);
    expect(concSame.filter((r) => r.status === 200 && r.body.deduplicated === true)).toHaveLength(2);

    // 4. Concurrent same-key with different allocation payloads -> 1x 201, 1x 409, 1 movement
    const [concDiffA, concDiffB] = await Promise.all([
      a.post(`/api/products/${pEgg.id}/allocations`).send({
        movementType: 'ALLOCATE_IN',
        quantityUnits: 1,
        movementDate: '2026-12-14',
        eggCollectionAllocations: [{ eggCollectionId: col1.id, allocatedEggs: 30 }],
        idempotencyKey: 'idem-egg-conc-diff',
        reason: 'Split A',
      }),
      a.post(`/api/products/${pEgg.id}/allocations`).send({
        movementType: 'ALLOCATE_IN',
        quantityUnits: 1,
        movementDate: '2026-12-14',
        eggCollectionAllocations: [{ eggCollectionId: col2.id, allocatedEggs: 30 }],
        idempotencyKey: 'idem-egg-conc-diff',
        reason: 'Split B',
      }),
    ]);
    expect([concDiffA.status, concDiffB.status].sort()).toEqual([201, 409]);

    const eggMovements = await prisma.productAllocationMovement.count({ where: { productId: pEgg.id } });
    expect(eggMovements).toBe(3); // origEgg (2 trays) + concSame (1 tray) + concDiff winner (1 tray) = 4 trays
    const finalEggProduct = await a.get(`/api/products/${pEgg.id}`);
    expect(finalEggProduct.body.product.availableUnits).toBe(4);
    const totalAllocatedEggs = await prisma.eggCollectionAllocation.aggregate({
      where: { productId: pEgg.id },
      _sum: { allocatedEggs: true },
    });
    expect(totalAllocatedEggs._sum.allocatedEggs).toBe(120);
  });

  it('allows ADMIN/MANAGER to change egg packaging unit only with zero stock/history, audits it, and blocks WORKER and non-empty products', async () => {
    const { user: adminUser } = await makeUser({ role: 'ADMIN' });
    const { user: managerUser } = await makeUser({ role: 'MANAGER' });
    const { user: workerUser } = await makeUser({ role: 'WORKER' });
    const a = await signInAgent(adminUser.email);
    const m = await signInAgent(managerUser.email);
    const w = await signInAgent(workerUser.email);

    const wrongUnit = await prisma.eggPackagingUnit.create({
      data: { code: 'BULK-450', name: 'Bulk 450', eggsPerUnit: 450, isActive: true },
    });
    const trayUnit = await prisma.eggPackagingUnit.create({
      data: { code: 'TRAY-30', name: 'Tray 30', eggsPerUnit: 30, isActive: true },
    });
    const inactiveUnit = await prisma.eggPackagingUnit.create({
      data: { code: 'OLD-12', name: 'Old 12', eggsPerUnit: 12, isActive: false },
    });

    const createdEgg = await a.post('/api/products').send({
      sku: 'EGG-QL-450',
      name: 'Quality Layers eggs',
      category: 'EGGS',
      saleUnitLabel: 'tray',
      eggPackagingUnitId: wrongUnit.id,
      baseUnitType: 'EGG_PIECES',
      baseUnitsPerSaleUnit: 450,
      unitPriceMinor: 45000,
    });
    expect(createdEgg.status).toBe(201);
    const eggId = createdEgg.body.product.id as number;
    expect(createdEgg.body.product.baseUnitsPerSaleUnit).toBe(450);

    // WORKER blocked with 403
    const workerAttempt = await w.patch(`/api/products/${eggId}`).send({ eggPackagingUnitId: trayUnit.id });
    expect(workerAttempt.status).toBe(403);

    // Inactive unit blocked with 400
    const inactiveAttempt = await a.patch(`/api/products/${eggId}`).send({ eggPackagingUnitId: inactiveUnit.id });
    expect(inactiveAttempt.status).toBe(400);

    // Non-EGGS product blocked with 400
    const manureProd = await a.post('/api/products').send({
      sku: 'MAN-PKG-1',
      name: 'Manure Bag',
      category: 'MANURE',
      saleUnitLabel: 'bag',
      baseUnitType: 'UNITS',
      baseUnitsPerSaleUnit: 1,
      unitPriceMinor: 30000,
    });
    expect(manureProd.status).toBe(201);
    const nonEggAttempt = await a
      .patch(`/api/products/${manureProd.body.product.id}`)
      .send({ eggPackagingUnitId: trayUnit.id });
    expect(nonEggAttempt.status).toBe(400);

    // MANAGER changes 450 -> 30 while clean -> 200 and audited
    const okPatch = await m.patch(`/api/products/${eggId}`).send({ eggPackagingUnitId: trayUnit.id });
    expect(okPatch.status).toBe(200);
    expect(okPatch.body.product.eggPackagingUnitId).toBe(trayUnit.id);
    expect(okPatch.body.product.baseUnitsPerSaleUnit).toBe(30);

    const auditRow = await prisma.auditLog.findFirst({
      where: { entity: 'Product', entityId: String(eggId), action: 'PRODUCT_PACKAGING_CHANGED' },
    });
    expect(auditRow).not.toBeNull();
    expect(auditRow?.detail).toContain('fromEggsPerUnit=450');
    expect(auditRow?.detail).toContain('toEggsPerUnit=30');

    // Now simulate a stock balance > 0 -> 409 conflict
    await prisma.product.update({ where: { id: eggId }, data: { availableUnits: 2 } });
    const withStock = await a.patch(`/api/products/${eggId}`).send({ eggPackagingUnitId: wrongUnit.id });
    expect(withStock.status).toBe(409);
    expect(withStock.body.error).toMatch(/available or reserved stock/i);
  });
});
