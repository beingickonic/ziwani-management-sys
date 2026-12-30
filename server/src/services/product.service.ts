import {
  computeBaseUnitsForSaleUnits,
  computeProductAvailabilityStatus,
  isDateWithdrawalRestricted,
  type AdjustProductStockInput,
  type AllocateProductStockInput,
  type CatalogueQuery,
  type CreateProductInput,
  type CustomerCatalogueItem,
  type EggCollectionAllocationItem,
  type PaginatedResult,
  type ProductAllocationMovementItem,
  type ProductBaseUnitType,
  type ProductCategory,
  type ProductItem,
  type ProductListQuery,
  type ProductMovementListQuery,
  type ProductMovementType,
  type ProductReconciliationMismatch,
  type ProductReconciliationReport,
  type ProductStockSummary,
  type ReverseProductMovementInput,
  type UpdateProductInput,
} from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import { HttpError, badRequest, conflict, notFound } from '../lib/httpError';
import { lockRowById, lockRowsById } from '../lib/pgLocks';
import { prisma } from '../lib/prisma';
import { summarizeError } from '../lib/redact';
import { audit } from './audit.service';
import { isP2002, runWithLockRetry } from './medication.service';

const MAX_SAFE_PRODUCT_UNITS = 10_000_000;

function parseUtcDate(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T00:00:00.000Z`);
}

function formatIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

async function safeAudit(entry: Parameters<typeof audit>[0]): Promise<void> {
  try {
    await audit(entry);
  } catch (err) {
    console.error('[product.service] Post-commit audit log failed:', summarizeError(err));
  }
}

const PRODUCT_INCLUDE = {
  eggPackagingUnit: { select: { code: true, eggsPerUnit: true } },
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof PRODUCT_INCLUDE }>;

function toProductItem(p: ProductRow): ProductItem {
  return {
    id: p.id,
    sku: p.sku,
    name: p.name,
    category: p.category as ProductCategory,
    description: p.description,
    imageUrl: p.imageUrl,
    saleUnitLabel: p.saleUnitLabel,
    eggPackagingUnitId: p.eggPackagingUnitId,
    eggPackagingCode: p.eggPackagingUnit?.code ?? null,
    baseUnitType: p.baseUnitType as ProductBaseUnitType,
    baseUnitsPerSaleUnit: p.baseUnitsPerSaleUnit,
    unitPriceMinor: p.unitPriceMinor,
    availableUnits: p.availableUnits,
    lowStockThresholdUnits: p.lowStockThresholdUnits,
    availabilityStatus: computeProductAvailabilityStatus(p.availableUnits, p.lowStockThresholdUnits),
    isActive: p.isActive,
    isCustomerVisible: p.isCustomerVisible,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function toCatalogueItem(p: ProductRow): CustomerCatalogueItem {
  const unreserved = Math.max(0, p.availableUnits - p.reservedUnits);
  return {
    id: p.id,
    sku: p.sku,
    name: p.name,
    category: p.category as ProductCategory,
    description: p.description,
    imageUrl: p.imageUrl,
    saleUnitLabel: p.saleUnitLabel,
    unitPriceMinor: p.unitPriceMinor,
    availabilityStatus: computeProductAvailabilityStatus(unreserved, p.lowStockThresholdUnits),
  };
}

const MOVEMENT_INCLUDE = {
  product: { select: { sku: true, name: true } },
  sourceFlock: { select: { reference: true } },
  recordedBy: { select: { fullName: true } },
  reversedBy: { select: { id: true } },
  eggAllocations: {
    include: {
      eggCollection: {
        select: {
          collectionDate: true,
          flock: { select: { reference: true } },
        },
      },
    },
    orderBy: [{ id: 'asc' }],
  },
} satisfies Prisma.ProductAllocationMovementInclude;

type MovementRow = Prisma.ProductAllocationMovementGetPayload<{ include: typeof MOVEMENT_INCLUDE }>;

function toEggAllocationItem(a: MovementRow['eggAllocations'][number]): EggCollectionAllocationItem {
  return {
    id: a.id,
    movementId: a.movementId,
    productId: a.productId,
    eggCollectionId: a.eggCollectionId,
    collectionDate: formatIsoDate(a.eggCollection.collectionDate),
    flockReference: a.eggCollection.flock.reference,
    allocatedEggs: a.allocatedEggs,
    createdAt: a.createdAt.toISOString(),
  };
}

function toMovementItem(m: MovementRow): ProductAllocationMovementItem {
  return {
    id: m.id,
    productId: m.productId,
    productSku: m.product.sku,
    productName: m.product.name,
    movementType: m.movementType as ProductMovementType,
    quantityDeltaUnits: m.quantityDeltaUnits,
    balanceBeforeUnits: m.balanceBeforeUnits,
    balanceAfterUnits: m.balanceAfterUnits,
    movementDate: formatIsoDate(m.movementDate),
    sourceFlockId: m.sourceFlockId,
    sourceFlockReference: m.sourceFlock?.reference ?? null,
    idempotencyKey: m.idempotencyKey,
    reversedMovementId: m.reversedMovementId,
    isReversed: Boolean(m.reversedBy),
    reason: m.reason,
    notes: m.notes,
    recordedById: m.recordedById,
    recordedByName: m.recordedBy.fullName,
    eggAllocations: m.eggAllocations.map(toEggAllocationItem),
    createdAt: m.createdAt.toISOString(),
  };
}

async function assertFlockNotRestrictedInTx(
  tx: Prisma.TransactionClient,
  flockId: number,
  restrictionType: 'EGG' | 'MEAT',
  checkDateIso: string,
): Promise<void> {
  const activeRows = await tx.withdrawalRestriction.findMany({
    where: { flockId, restrictionType, status: 'ACTIVE' },
    select: {
      id: true,
      startDate: true,
      eggRestrictionEndDate: true,
      meatRestrictionEndDate: true,
    },
  });

  const blocking = activeRows.filter((row) => {
    const startIso = formatIsoDate(row.startDate);
    if (checkDateIso < startIso) return false;
    const endObj = restrictionType === 'EGG' ? row.eggRestrictionEndDate : row.meatRestrictionEndDate;
    const endIso = endObj ? formatIsoDate(endObj) : null;
    return isDateWithdrawalRestricted(checkDateIso, endIso);
  });

  if (blocking.length > 0) {
    throw conflict(
      `Source flock is under an active ${restrictionType} withdrawal restriction on ${checkDateIso} and cannot be allocated for sale.`,
    );
  }
}

export async function createProduct(
  input: CreateProductInput,
  actorId: number,
  ip?: string,
): Promise<ProductItem> {
  let baseUnitsPerSaleUnit = input.baseUnitsPerSaleUnit;

  if (input.eggPackagingUnitId) {
    const pkg = await prisma.eggPackagingUnit.findUnique({ where: { id: input.eggPackagingUnitId } });
    if (!pkg) throw notFound('Egg packaging unit not found.');
    if (!pkg.isActive) throw badRequest('Selected egg packaging unit is inactive.');
    baseUnitsPerSaleUnit = pkg.eggsPerUnit;
  }

  try {
    const created = await prisma.product.create({
      data: {
        sku: input.sku,
        name: input.name,
        category: input.category,
        description: input.description ?? null,
        imageUrl: input.imageUrl ?? null,
        saleUnitLabel: input.saleUnitLabel,
        eggPackagingUnitId: input.eggPackagingUnitId ?? null,
        baseUnitType: input.baseUnitType,
        baseUnitsPerSaleUnit,
        unitPriceMinor: input.unitPriceMinor,
        availableUnits: 0,
        lowStockThresholdUnits: input.lowStockThresholdUnits ?? null,
        isActive: input.isActive,
        isCustomerVisible: input.isCustomerVisible,
        createdById: actorId,
        updatedById: actorId,
      },
      include: PRODUCT_INCLUDE,
    });

    await safeAudit({
      userId: actorId,
      action: 'PRODUCT_CREATED',
      entity: 'Product',
      entityId: created.id,
      detail: `sku=${created.sku}, priceMinor=${created.unitPriceMinor}, visible=${created.isCustomerVisible}`,
      ipAddress: ip,
    });

    return toProductItem(created);
  } catch (err) {
    if (isP2002(err)) throw conflict(`A product with SKU ${input.sku} already exists.`);
    throw err;
  }
}

export async function listProducts(query: ProductListQuery): Promise<ProductItem[]> {
  const where: Prisma.ProductWhereInput = {
    ...(query.category ? { category: query.category } : {}),
    ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    ...(query.isCustomerVisible !== undefined ? { isCustomerVisible: query.isCustomerVisible } : {}),
    ...(query.search
      ? {
          OR: [
            { sku: { contains: query.search, mode: 'insensitive' } },
            { name: { contains: query.search, mode: 'insensitive' } },
            { description: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const rows = await prisma.product.findMany({
    where,
    include: PRODUCT_INCLUDE,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  return rows.map(toProductItem);
}

export async function getProductById(id: number): Promise<ProductItem> {
  const row = await prisma.product.findUnique({ where: { id }, include: PRODUCT_INCLUDE });
  if (!row) throw notFound('Product not found.');
  return toProductItem(row);
}

export async function updateProduct(
  id: number,
  input: UpdateProductInput,
  actorId: number,
  ip?: string,
): Promise<ProductItem> {
  const result = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      if (input.eggPackagingUnitId !== undefined) {
        await lockRowById(tx, 'Product', id);
      }

      const existing = await tx.product.findUnique({ where: { id } });
      if (!existing) throw notFound('Product not found.');

      let nextPackagingUnitId: number | undefined;
      let nextBaseUnitsPerSaleUnit: number | undefined;
      let packagingChanged = false;

      if (
        input.eggPackagingUnitId !== undefined &&
        input.eggPackagingUnitId !== existing.eggPackagingUnitId
      ) {
        if (existing.category !== 'EGGS') {
          throw badRequest('Egg packaging unit can only be set for EGGS products.');
        }

        const pkg = await tx.eggPackagingUnit.findUnique({
          where: { id: input.eggPackagingUnitId },
        });
        if (!pkg) throw notFound('Egg packaging unit not found.');
        if (!pkg.isActive) throw badRequest('Selected egg packaging unit is inactive.');

        if (existing.availableUnits !== 0 || existing.reservedUnits !== 0) {
          throw conflict(
            'Cannot change egg packaging unit while this product has available or reserved stock.',
          );
        }

        const [movementCount, reservationCount, orderItemCount] = await Promise.all([
          tx.productAllocationMovement.count({ where: { productId: id } }),
          tx.stockReservation.count({ where: { productId: id } }),
          tx.orderItem.count({ where: { productId: id } }),
        ]);

        if (movementCount > 0) {
          throw conflict(
            'Cannot change egg packaging unit because this product already has stock movements.',
          );
        }
        if (reservationCount > 0) {
          throw conflict(
            'Cannot change egg packaging unit because this product already has stock reservations.',
          );
        }
        if (orderItemCount > 0) {
          throw conflict(
            'Cannot change egg packaging unit because this product has existing order items.',
          );
        }

        nextPackagingUnitId = pkg.id;
        nextBaseUnitsPerSaleUnit = pkg.eggsPerUnit;
        packagingChanged = true;
      }

      const updated = await tx.product.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
          ...(input.saleUnitLabel !== undefined ? { saleUnitLabel: input.saleUnitLabel } : {}),
          ...(nextPackagingUnitId !== undefined ? { eggPackagingUnitId: nextPackagingUnitId } : {}),
          ...(nextBaseUnitsPerSaleUnit !== undefined
            ? { baseUnitsPerSaleUnit: nextBaseUnitsPerSaleUnit }
            : {}),
          ...(input.unitPriceMinor !== undefined ? { unitPriceMinor: input.unitPriceMinor } : {}),
          ...(input.lowStockThresholdUnits !== undefined
            ? { lowStockThresholdUnits: input.lowStockThresholdUnits }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(input.isCustomerVisible !== undefined ? { isCustomerVisible: input.isCustomerVisible } : {}),
          updatedById: actorId,
        },
        include: PRODUCT_INCLUDE,
      });

      return { existing, updated, packagingChanged };
    }),
  );

  const { existing, updated, packagingChanged } = result;
  const action = packagingChanged
    ? 'PRODUCT_PACKAGING_CHANGED'
    : input.unitPriceMinor !== undefined && input.unitPriceMinor !== existing.unitPriceMinor
      ? 'PRODUCT_PRICE_CHANGED'
      : input.isActive !== undefined && input.isActive !== existing.isActive
        ? 'PRODUCT_STATUS_CHANGED'
        : input.isCustomerVisible !== undefined && input.isCustomerVisible !== existing.isCustomerVisible
          ? 'PRODUCT_VISIBILITY_CHANGED'
          : 'PRODUCT_UPDATED';

  const detail = packagingChanged
    ? `sku=${updated.sku}, fromUnitId=${existing.eggPackagingUnitId ?? 'none'}, fromEggsPerUnit=${existing.baseUnitsPerSaleUnit}, toUnitId=${updated.eggPackagingUnitId ?? 'none'}, toEggsPerUnit=${updated.baseUnitsPerSaleUnit}`
    : `sku=${updated.sku}, priceMinor=${updated.unitPriceMinor}, active=${updated.isActive}, visible=${updated.isCustomerVisible}`;

  await safeAudit({
    userId: actorId,
    action,
    entity: 'Product',
    entityId: updated.id,
    detail,
    ipAddress: ip,
  });

  return toProductItem(updated);
}

export async function listCatalogue(query: CatalogueQuery): Promise<CustomerCatalogueItem[]> {
  const where: Prisma.ProductWhereInput = {
    isActive: true,
    isCustomerVisible: true,
    ...(query.category ? { category: query.category } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { description: { contains: query.search, mode: 'insensitive' } },
            { sku: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const rows = await prisma.product.findMany({
    where,
    include: PRODUCT_INCLUDE,
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  });
  return rows.map(toCatalogueItem);
}

export async function getCatalogueItemById(id: number): Promise<CustomerCatalogueItem> {
  const row = await prisma.product.findFirst({
    where: { id, isActive: true, isCustomerVisible: true },
    include: PRODUCT_INCLUDE,
  });
  if (!row) throw notFound('Product not found in customer catalogue.');
  return toCatalogueItem(row);
}

export async function listProductMovements(
  productId: number,
  query: ProductMovementListQuery,
): Promise<PaginatedResult<ProductAllocationMovementItem>> {
  const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
  if (!product) throw notFound('Product not found.');

  const where: Prisma.ProductAllocationMovementWhereInput = { productId };
  const [total, rows] = await Promise.all([
    prisma.productAllocationMovement.count({ where }),
    prisma.productAllocationMovement.findMany({
      where,
      include: MOVEMENT_INCLUDE,
      orderBy: [{ movementDate: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toMovementItem),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getProductStockSummary(): Promise<ProductStockSummary> {
  const [productsRaw, recentMovementsRaw] = await Promise.all([
    prisma.product.findMany({ include: PRODUCT_INCLUDE, orderBy: { id: 'asc' } }),
    prisma.productAllocationMovement.findMany({
      take: 10,
      orderBy: [{ movementDate: 'desc' }, { id: 'desc' }],
      include: MOVEMENT_INCLUDE,
    }),
  ]);

  let activeProducts = 0;
  let customerVisibleProducts = 0;
  let inStockCount = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let totalAvailableUnits = 0;

  for (const p of productsRaw) {
    if (p.isActive) activeProducts += 1;
    if (p.isActive && p.isCustomerVisible) customerVisibleProducts += 1;
    totalAvailableUnits += p.availableUnits;
    const status = computeProductAvailabilityStatus(p.availableUnits, p.lowStockThresholdUnits);
    if (status === 'IN_STOCK') inStockCount += 1;
    else if (status === 'LOW_STOCK') lowStockCount += 1;
    else outOfStockCount += 1;
  }

  return {
    generatedAt: new Date().toISOString(),
    totalProducts: productsRaw.length,
    activeProducts,
    customerVisibleProducts,
    inStockCount,
    lowStockCount,
    outOfStockCount,
    totalAvailableUnits,
    recentMovements: recentMovementsRaw.map(toMovementItem),
  };
}

interface NormalizedEggAllocation {
  eggCollectionId: number;
  allocatedEggs: number;
}

function normalizeEggAllocations(
  list: Array<{ eggCollectionId: number; allocatedEggs: number }> | undefined,
): NormalizedEggAllocation[] {
  if (!list || list.length === 0) return [];
  const map = new Map<number, number>();
  for (const item of list) {
    map.set(item.eggCollectionId, (map.get(item.eggCollectionId) ?? 0) + item.allocatedEggs);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([eggCollectionId, allocatedEggs]) => ({ eggCollectionId, allocatedEggs }));
}

function assertMovementIdempotencyMatches(
  existing: MovementRow,
  expected: {
    productId: number;
    movementType: ProductMovementType;
    quantityDeltaUnits: number;
    movementDate: string;
    sourceFlockId?: number | null;
    reversedMovementId?: number | null;
    eggAllocations?: NormalizedEggAllocation[];
  },
): void {
  const sameCore =
    existing.productId === expected.productId &&
    existing.movementType === expected.movementType &&
    existing.quantityDeltaUnits === expected.quantityDeltaUnits &&
    formatIsoDate(existing.movementDate) === expected.movementDate &&
    (existing.sourceFlockId ?? null) === (expected.sourceFlockId ?? null) &&
    (existing.reversedMovementId ?? null) === (expected.reversedMovementId ?? null);

  if (!sameCore) {
    throw new HttpError(409, 'Idempotency key already used for a different stock movement payload.', {
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  }

  const existingNorm = normalizeEggAllocations(
    existing.eggAllocations.map((a) => ({
      eggCollectionId: a.eggCollectionId,
      allocatedEggs: Math.abs(a.allocatedEggs),
    })),
  );
  const expectedNorm = normalizeEggAllocations(
    (expected.eggAllocations ?? []).map((a) => ({
      eggCollectionId: a.eggCollectionId,
      allocatedEggs: Math.abs(a.allocatedEggs),
    })),
  );

  if (
    existingNorm.length !== expectedNorm.length ||
    existingNorm.some((e, idx) => {
      const exp = expectedNorm[idx];
      return !exp || e.eggCollectionId !== exp.eggCollectionId || e.allocatedEggs !== exp.allocatedEggs;
    })
  ) {
    throw new HttpError(409, 'Idempotency key already used with different egg collection allocations.', {
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  }
}

async function applyProductMovement(params: {
  productId: number;
  movementType: ProductMovementType;
  quantityDeltaUnits: number;
  movementDate: string;
  sourceFlockId?: number | null;
  eggCollectionAllocations?: NormalizedEggAllocation[];
  idempotencyKey: string;
  reason: string;
  notes?: string | null;
  reversedMovementId?: number | null;
  allowInactiveProduct?: boolean;
  auditAction: string;
  actorId: number;
  ip?: string;
}): Promise<{ movement: ProductAllocationMovementItem; deduplicated: boolean }> {
  let outcome: { movement: MovementRow; productSku: string; deduplicated: boolean };

  const idempotencyCheckPayload = {
    productId: params.productId,
    movementType: params.movementType,
    quantityDeltaUnits: params.quantityDeltaUnits,
    movementDate: params.movementDate,
    sourceFlockId: params.sourceFlockId ?? null,
    reversedMovementId: params.reversedMovementId ?? null,
    eggAllocations: params.eggCollectionAllocations,
  };

  try {
    outcome = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        const dup = await tx.productAllocationMovement.findUnique({
          where: { idempotencyKey: params.idempotencyKey },
          include: MOVEMENT_INCLUDE,
        });
        if (dup) {
          assertMovementIdempotencyMatches(dup, idempotencyCheckPayload);
          return { movement: dup, productSku: dup.product.sku, deduplicated: true };
        }

        await lockRowById(tx, 'Product', params.productId);
        const product = await tx.product.findUnique({ where: { id: params.productId } });
        if (!product) throw notFound('Product not found.');
        if (!params.allowInactiveProduct && !product.isActive) {
          throw badRequest('Inactive products cannot accept new stock movements.');
        }

        if (params.sourceFlockId) {
          const flock = await tx.flock.findUnique({ where: { id: params.sourceFlockId } });
          if (!flock) throw notFound('Source flock not found.');
          if (!params.allowInactiveProduct && flock.status !== 'ACTIVE') {
            throw badRequest('Source flock must be ACTIVE.');
          }
          if (product.category === 'POULTRY' && params.quantityDeltaUnits > 0) {
            await assertFlockNotRestrictedInTx(tx, flock.id, 'MEAT', params.movementDate);
          }
        }

        // Egg source traceability & capacity enforcement inside transaction
        let eggAllocationRowsToWrite: NormalizedEggAllocation[] = [];
        if (product.category === 'EGGS') {
          const absUnits = Math.abs(params.quantityDeltaUnits);
          const expectedEggs = computeBaseUnitsForSaleUnits(absUnits, product.baseUnitsPerSaleUnit);

          if (params.movementType === 'ADJUSTMENT') {
            throw badRequest(
              'Direct stock adjustments are not permitted for EGGS products. Use ALLOCATE_IN, DEALLOCATE_OUT, or REVERSAL with source EggCollection traceability.',
            );
          }

          if (params.quantityDeltaUnits > 0) {
            const requested = params.eggCollectionAllocations ?? [];
            if (requested.length === 0) {
              throw badRequest('Egg product allocations must specify source eggCollectionAllocations.');
            }
            const sumRequested = requested.reduce((s, r) => s + r.allocatedEggs, 0);
            if (sumRequested !== expectedEggs) {
              throw badRequest(
                `Egg allocation total (${sumRequested} eggs) must equal ${absUnits} sale unit(s) × ${product.baseUnitsPerSaleUnit} eggs/unit (${expectedEggs} eggs).`,
              );
            }

            await lockRowsById(
              tx,
              'EggCollection',
              requested.map((r) => r.eggCollectionId),
            );

            for (const reqItem of requested) {
              const col = await tx.eggCollection.findUnique({
                where: { id: reqItem.eggCollectionId },
                select: {
                  id: true,
                  flockId: true,
                  normalEggs: true,
                  smallEggs: true,
                  collectionDate: true,
                },
              });
              if (!col) throw notFound(`Egg collection ${reqItem.eggCollectionId} not found.`);

              await assertFlockNotRestrictedInTx(tx, col.flockId, 'EGG', params.movementDate);

              const eligibleEggs = col.normalEggs + col.smallEggs;
              const agg = await tx.eggCollectionAllocation.aggregate({
                where: { eggCollectionId: col.id },
                _sum: { allocatedEggs: true },
              });
              const netAllocated = agg._sum.allocatedEggs ?? 0;
              const remaining = eligibleEggs - netAllocated;

              if (reqItem.allocatedEggs > remaining) {
                throw conflict(
                  `Egg collection ${col.id} has only ${Math.max(0, remaining)} unallocated eligible eggs remaining (requested ${reqItem.allocatedEggs}).`,
                );
              }
            }
            eggAllocationRowsToWrite = requested;
          } else {
            // Negative movement (DEALLOCATE_OUT or REVERSAL of ALLOCATE_IN)
            const requested = params.eggCollectionAllocations ?? [];
            if (requested.length > 0) {
              // On REVERSAL, requested items may already carry negative allocatedEggs or positive; normalize sign
              const positiveReq = requested.map((r) => ({
                eggCollectionId: r.eggCollectionId,
                allocatedEggs: Math.abs(r.allocatedEggs),
              }));
              const sumReq = positiveReq.reduce((s, r) => s + r.allocatedEggs, 0);
              if (sumReq !== expectedEggs) {
                throw badRequest(
                  `Egg deallocation total (${sumReq} eggs) must equal ${expectedEggs} eggs.`,
                );
              }

              await lockRowsById(
                tx,
                'EggCollection',
                positiveReq.map((r) => r.eggCollectionId),
              );

              for (const reqItem of positiveReq) {
                const agg = await tx.eggCollectionAllocation.aggregate({
                  where: { productId: product.id, eggCollectionId: reqItem.eggCollectionId },
                  _sum: { allocatedEggs: true },
                });
                const currentForProduct = agg._sum.allocatedEggs ?? 0;
                if (reqItem.allocatedEggs > currentForProduct) {
                  throw conflict(
                    `Egg collection ${reqItem.eggCollectionId} only has ${currentForProduct} allocated eggs on this product.`,
                  );
                }
              }
              eggAllocationRowsToWrite = positiveReq.map((r) => ({
                eggCollectionId: r.eggCollectionId,
                allocatedEggs: -r.allocatedEggs,
              }));
            } else {
              // Auto-select from net-positive collections allocated to this product
              const grouped = await tx.eggCollectionAllocation.groupBy({
                by: ['eggCollectionId'],
                where: { productId: product.id },
                _sum: { allocatedEggs: true },
                orderBy: { eggCollectionId: 'asc' },
              });
              let remainingToRestore = expectedEggs;
              for (const g of grouped) {
                const avail = g._sum.allocatedEggs ?? 0;
                if (avail <= 0 || remainingToRestore <= 0) continue;
                const take = Math.min(avail, remainingToRestore);
                eggAllocationRowsToWrite.push({ eggCollectionId: g.eggCollectionId, allocatedEggs: -take });
                remainingToRestore -= take;
              }
              if (remainingToRestore > 0) {
                throw conflict('Insufficient traceable egg collection allocations to deallocate.');
              }
            }
          }
        }

        const balanceBefore = product.availableUnits;
        const delta = params.quantityDeltaUnits;
        const balanceAfter = balanceBefore + delta;

        if (delta < 0) {
          const dec = Math.abs(delta);
          const unreserved = balanceBefore - product.reservedUnits;
          if (dec > unreserved) {
            throw conflict(
              `Insufficient unreserved stock for ${product.sku} (on hand ${balanceBefore}, reserved ${product.reservedUnits}, requested ${dec}).`,
            );
          }
          const upd = await tx.product.updateMany({
            where: {
              id: product.id,
              availableUnits: { gte: dec + product.reservedUnits },
              reservedUnits: product.reservedUnits,
            },
            data: { availableUnits: { decrement: dec }, updatedById: params.actorId },
          });
          if (upd.count !== 1) {
            throw conflict(`Insufficient unreserved stock for ${product.sku} (available ${balanceBefore}, reserved ${product.reservedUnits}, requested ${dec}).`);
          }
        } else {
          const upd = await tx.product.updateMany({
            where: { id: product.id, availableUnits: { lte: MAX_SAFE_PRODUCT_UNITS - delta } },
            data: { availableUnits: { increment: delta }, updatedById: params.actorId },
          });
          if (upd.count !== 1) {
            throw badRequest(`Stock balance would exceed maximum safe integer limit (${MAX_SAFE_PRODUCT_UNITS}).`);
          }
        }

        const created = await tx.productAllocationMovement.create({
          data: {
            productId: product.id,
            movementType: params.movementType,
            quantityDeltaUnits: delta,
            balanceBeforeUnits: balanceBefore,
            balanceAfterUnits: balanceAfter,
            movementDate: parseUtcDate(params.movementDate),
            sourceFlockId: params.sourceFlockId ?? null,
            idempotencyKey: params.idempotencyKey,
            reversedMovementId: params.reversedMovementId ?? null,
            reason: params.reason,
            notes: params.notes ?? null,
            recordedById: params.actorId,
          },
        });

        if (eggAllocationRowsToWrite.length > 0) {
          await tx.eggCollectionAllocation.createMany({
            data: eggAllocationRowsToWrite.map((r) => ({
              movementId: created.id,
              productId: product.id,
              eggCollectionId: r.eggCollectionId,
              allocatedEggs: r.allocatedEggs,
            })),
          });
        }

        const full = await tx.productAllocationMovement.findUniqueOrThrow({
          where: { id: created.id },
          include: MOVEMENT_INCLUDE,
        });

        return { movement: full, productSku: product.sku, deduplicated: false };
      }),
    );
  } catch (err) {
    if (isP2002(err)) {
      const existingByKey = await prisma.productAllocationMovement.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
        include: MOVEMENT_INCLUDE,
      });
      if (existingByKey) {
        assertMovementIdempotencyMatches(existingByKey, idempotencyCheckPayload);
        return { movement: toMovementItem(existingByKey), deduplicated: true };
      }
      if (params.reversedMovementId) {
        throw conflict('This product movement has already been reversed.');
      }
    }
    throw err;
  }

  if (!outcome.deduplicated) {
    await safeAudit({
      userId: params.actorId,
      action: params.auditAction,
      entity: 'ProductAllocationMovement',
      entityId: outcome.movement.id,
      detail: `sku=${outcome.productSku}, type=${params.movementType}, delta=${params.quantityDeltaUnits}`,
      ipAddress: params.ip,
    });
  }

  return { movement: toMovementItem(outcome.movement), deduplicated: outcome.deduplicated };
}

export async function allocateProductStock(
  productId: number,
  input: AllocateProductStockInput,
  actorId: number,
  ip?: string,
): Promise<{ movement: ProductAllocationMovementItem; deduplicated: boolean }> {
  const delta = input.movementType === 'ALLOCATE_IN' ? input.quantityUnits : -input.quantityUnits;
  const eggAllocations = normalizeEggAllocations(input.eggCollectionAllocations);

  return applyProductMovement({
    productId,
    movementType: input.movementType,
    quantityDeltaUnits: delta,
    movementDate: input.movementDate,
    sourceFlockId: input.sourceFlockId ?? null,
    eggCollectionAllocations: eggAllocations,
    idempotencyKey: input.idempotencyKey,
    reason: input.reason,
    notes: input.notes ?? null,
    auditAction: input.movementType === 'ALLOCATE_IN' ? 'PRODUCT_STOCK_ALLOCATED' : 'PRODUCT_STOCK_DEALLOCATED',
    actorId,
    ip,
  });
}

export async function adjustProductStock(
  productId: number,
  input: AdjustProductStockInput,
  actorId: number,
  ip?: string,
): Promise<{ movement: ProductAllocationMovementItem; deduplicated: boolean }> {
  return applyProductMovement({
    productId,
    movementType: 'ADJUSTMENT',
    quantityDeltaUnits: input.quantityDeltaUnits,
    movementDate: input.movementDate,
    idempotencyKey: input.idempotencyKey,
    reason: input.reason,
    notes: input.notes ?? null,
    auditAction: 'PRODUCT_STOCK_ADJUSTED',
    actorId,
    ip,
  });
}

export async function reverseProductMovement(
  movementId: number,
  input: ReverseProductMovementInput,
  actorId: number,
  ip?: string,
): Promise<{ movement: ProductAllocationMovementItem; deduplicated: boolean }> {
  const existingByKey = await prisma.productAllocationMovement.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: MOVEMENT_INCLUDE,
  });
  if (existingByKey) {
    if (existingByKey.reversedMovementId !== movementId) {
      throw new HttpError(409, 'Idempotency key already used for a different reversal.', {
        code: 'IDEMPOTENCY_KEY_REUSED',
      });
    }
    return { movement: toMovementItem(existingByKey), deduplicated: true };
  }

  const orig = await prisma.productAllocationMovement.findUnique({
    where: { id: movementId },
    include: {
      reversedBy: { select: { id: true } },
      eggAllocations: true,
    },
  });
  if (!orig) throw notFound('Product allocation movement not found.');
  if (orig.movementType === 'REVERSAL') {
    throw badRequest('A reversal movement cannot be reversed.');
  }
  if (orig.reversedBy) {
    throw conflict('This product allocation movement has already been reversed.');
  }

  // Negate egg allocations for the reversal
  const negatedEggAllocations = orig.eggAllocations.map((a) => ({
    eggCollectionId: a.eggCollectionId,
    allocatedEggs: -a.allocatedEggs,
  }));

  return applyProductMovement({
    productId: orig.productId,
    movementType: 'REVERSAL',
    quantityDeltaUnits: -orig.quantityDeltaUnits,
    movementDate: formatIsoDate(orig.movementDate),
    sourceFlockId: orig.sourceFlockId,
    eggCollectionAllocations: negatedEggAllocations,
    idempotencyKey: input.idempotencyKey,
    reason: input.reason,
    notes: input.notes ?? null,
    reversedMovementId: orig.id,
    allowInactiveProduct: true,
    auditAction: 'PRODUCT_MOVEMENT_REVERSED',
    actorId,
    ip,
  });
}

export async function reconcileProductBalances(): Promise<ProductReconciliationReport> {
  const [products, movementSums, activeReservationSums, eggAllocByProduct, collections, eggAllocByCollection] = await Promise.all([
    prisma.product.findMany({ orderBy: { id: 'asc' } }),
    prisma.productAllocationMovement.groupBy({
      by: ['productId'],
      _sum: { quantityDeltaUnits: true },
    }),
    prisma.stockReservation.groupBy({
      by: ['productId'],
      where: { status: 'ACTIVE' },
      _sum: { quantityUnits: true },
    }),
    prisma.eggCollectionAllocation.groupBy({
      by: ['productId'],
      _sum: { allocatedEggs: true },
    }),
    prisma.eggCollection.findMany({
      include: { flock: { select: { reference: true } } },
      orderBy: { id: 'asc' },
    }),
    prisma.eggCollectionAllocation.groupBy({
      by: ['eggCollectionId'],
      _sum: { allocatedEggs: true },
    }),
  ]);

  const ledgerMap = new Map<number, number>();
  for (const row of movementSums) {
    ledgerMap.set(row.productId, row._sum.quantityDeltaUnits ?? 0);
  }

  const activeResMap = new Map<number, number>();
  for (const row of activeReservationSums) {
    activeResMap.set(row.productId, row._sum.quantityUnits ?? 0);
  }

  const eggProductMap = new Map<number, number>();
  for (const row of eggAllocByProduct) {
    eggProductMap.set(row.productId, row._sum.allocatedEggs ?? 0);
  }

  const mismatches: ProductReconciliationMismatch[] = [];
  for (const p of products) {
    const ledgerUnits = ledgerMap.get(p.id) ?? 0;
    const activeReservedUnits = activeResMap.get(p.id) ?? 0;
    const expectedEggs = p.category === 'EGGS' ? p.availableUnits * p.baseUnitsPerSaleUnit : 0;
    const allocatedEggs = eggProductMap.get(p.id) ?? 0;
    const eggAllocationsMatch = p.category !== 'EGGS' || expectedEggs === allocatedEggs;
    const reservationMatches = p.reservedUnits === activeReservedUnits && p.reservedUnits >= 0 && p.reservedUnits <= p.availableUnits;

    if (p.availableUnits !== ledgerUnits || !eggAllocationsMatch || !reservationMatches) {
      const reasons: string[] = [];
      if (p.availableUnits !== ledgerUnits) {
        reasons.push(`cached availableUnits (${p.availableUnits}) != ledger sum (${ledgerUnits})`);
      }
      if (!reservationMatches) {
        reasons.push(`cached reservedUnits (${p.reservedUnits}) != active reservations (${activeReservedUnits}) or exceeds availableUnits (${p.availableUnits})`);
      }
      if (!eggAllocationsMatch) {
        reasons.push(`egg source allocations (${allocatedEggs} eggs) != product balance (${expectedEggs} eggs)`);
      }
      mismatches.push({
        productId: p.id,
        sku: p.sku,
        name: p.name,
        cachedAvailableUnits: p.availableUnits,
        ledgerDerivedUnits: ledgerUnits,
        eggAllocationsMatch,
        details: reasons.join('; '),
      });
    }
  }

  const colAllocMap = new Map<number, number>();
  for (const row of eggAllocByCollection) {
    colAllocMap.set(row.eggCollectionId, row._sum.allocatedEggs ?? 0);
  }

  const eggCollectionDiscrepancies: ProductReconciliationReport['eggCollectionDiscrepancies'] = [];
  for (const c of collections) {
    const eligibleEggs = c.normalEggs + c.smallEggs;
    const netAllocatedEggs = colAllocMap.get(c.id) ?? 0;
    if (netAllocatedEggs < 0 || netAllocatedEggs > eligibleEggs) {
      eggCollectionDiscrepancies.push({
        eggCollectionId: c.id,
        flockReference: c.flock.reference,
        collectionDate: formatIsoDate(c.collectionDate),
        eligibleEggs,
        netAllocatedEggs,
        issue:
          netAllocatedEggs < 0
            ? 'Negative net egg allocation balance.'
            : `Net allocated eggs (${netAllocatedEggs}) exceeds eligible collected eggs (${eligibleEggs}).`,
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    totalProductsChecked: products.length,
    totalEggCollectionsChecked: collections.length,
    discrepanciesCount: mismatches.length + eggCollectionDiscrepancies.length,
    isReconciled: mismatches.length === 0 && eggCollectionDiscrepancies.length === 0,
    mismatches,
    eggCollectionDiscrepancies,
  };
}
