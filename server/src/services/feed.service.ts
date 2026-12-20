import {
  formatKg,
  kgToGrams,
  type CreateFeedTypeInput,
  type FeedMovementListQuery,
  type FeedMovementType,
  type FeedStockMovementItem,
  type FeedSummary,
  type FeedSummaryQuery,
  type FeedTypeItem,
  type HouseType,
  type PaginatedResult,
  type RecordFeedAdjustmentInput,
  type RecordFeedIssueInput,
  type RecordFeedReceiptInput,
  type ReverseFeedMovementInput,
  type UpdateFeedTypeInput,
} from '@ziwani/shared';
import { Prisma, type FeedStockMovement, type FeedType } from '@prisma/client';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { lockRowById } from '../lib/pgLocks';
import { prisma } from '../lib/prisma';
import { audit } from './audit.service';

function parseUtcDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

function isLowStock(ft: Pick<FeedType, 'isActive' | 'lowStockThresholdGrams' | 'currentStockGrams'>): boolean {
  return ft.isActive && ft.lowStockThresholdGrams !== null && ft.currentStockGrams <= ft.lowStockThresholdGrams;
}

function toFeedTypeItem(ft: FeedType): FeedTypeItem {
  return {
    id: ft.id,
    code: ft.code,
    name: ft.name,
    description: ft.description,
    poultryCategory: (ft.poultryCategory as HouseType | null) ?? null,
    lowStockThresholdGrams: ft.lowStockThresholdGrams,
    currentStockGrams: ft.currentStockGrams,
    isLowStock: isLowStock(ft),
    isActive: ft.isActive,
    createdAt: ft.createdAt.toISOString(),
    updatedAt: ft.updatedAt.toISOString(),
  };
}

type MovementWithRelations = FeedStockMovement & {
  feedType: { code: string; name: string };
  flock: { reference: string; name: string } | null;
  house: { code: string; name: string } | null;
  recordedBy: { fullName: string };
  reversedBy: { id: number } | null;
};

const MOVEMENT_INCLUDE = {
  feedType: { select: { code: true, name: true } },
  flock: { select: { reference: true, name: true } },
  house: { select: { code: true, name: true } },
  recordedBy: { select: { fullName: true } },
  reversedBy: { select: { id: true } },
} as const;

function toMovementItem(m: MovementWithRelations): FeedStockMovementItem {
  return {
    id: m.id,
    feedTypeId: m.feedTypeId,
    feedTypeCode: m.feedType.code,
    feedTypeName: m.feedType.name,
    movementType: m.movementType as FeedMovementType,
    quantityDeltaGrams: m.quantityDeltaGrams,
    balanceBeforeGrams: m.balanceBeforeGrams,
    balanceAfterGrams: m.balanceAfterGrams,
    movementDate: m.movementDate.toISOString().slice(0, 10),
    flockId: m.flockId,
    flockReference: m.flock?.reference ?? null,
    flockName: m.flock?.name ?? null,
    houseId: m.houseId,
    houseCode: m.house?.code ?? null,
    houseName: m.house?.name ?? null,
    referenceNo: m.referenceNo,
    idempotencyKey: m.idempotencyKey,
    sourceRef: m.sourceRef,
    reason: m.reason,
    notes: m.notes,
    reversedMovementId: m.reversedMovementId,
    isReversed: Boolean(m.reversedBy),
    recordedById: m.recordedById,
    recordedByName: m.recordedBy.fullName,
    createdAt: m.createdAt.toISOString(),
  };
}

export function isRetryableFeedLockError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034') {
    return true;
  }
  if (typeof err === 'object' && err !== null) {
    const e = err as { code?: unknown; meta?: { code?: unknown }; cause?: { code?: unknown } };
    for (const code of [e.code, e.meta?.code, e.cause?.code]) {
      if (code === 'P2034' || code === '40P01' || code === '40001') {
        return true;
      }
    }
  }
  const msg = err instanceof Error ? err.message : '';
  return (
    msg.includes('SQLITE_BUSY') ||
    msg.includes('database is locked') ||
    msg.includes('write conflict') ||
    msg.includes('40P01') ||
    msg.includes('40001') ||
    msg.toLowerCase().includes('deadlock detected') ||
    msg.toLowerCase().includes('could not serialize access')
  );
}

export async function runWithLockRetry<T>(
  fn: () => Promise<T>,
  options: { baseDelayMs?: number } = {},
): Promise<T> {
  const maxAttempts = 4;
  const baseDelayMs = options.baseDelayMs ?? 20;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      if (!isRetryableFeedLockError(err) || attempt === maxAttempts) throw err;
      if (baseDelayMs > 0) {
        await new Promise((r) => setTimeout(r, baseDelayMs * attempt));
      }
    }
  }
  throw new Error('Transaction retry exhausted');
}

export async function listFeedTypes(): Promise<FeedTypeItem[]> {
  const rows = await prisma.feedType.findMany({ orderBy: [{ isActive: 'desc' }, { name: 'asc' }] });
  return rows.map(toFeedTypeItem);
}

export async function getFeedTypeById(id: number): Promise<FeedTypeItem> {
  const row = await prisma.feedType.findUnique({ where: { id } });
  if (!row) throw notFound('Feed type not found.');
  return toFeedTypeItem(row);
}

export async function createFeedType(
  input: CreateFeedTypeInput,
  actorId: number,
  ip?: string,
): Promise<FeedTypeItem> {
  const dup = await prisma.feedType.findUnique({ where: { code: input.code }, select: { id: true } });
  if (dup) throw conflict(`Feed type ${input.code} already exists.`);

  const thresholdGrams =
    input.lowStockThresholdKg !== undefined ? kgToGrams(input.lowStockThresholdKg) : null;

  const created = await prisma.feedType.create({
    data: {
      code: input.code,
      name: input.name,
      description: input.description ?? null,
      poultryCategory: input.poultryCategory ?? null,
      lowStockThresholdGrams: thresholdGrams,
      currentStockGrams: 0,
      isActive: true,
      createdById: actorId,
    },
  });

  await audit({
    userId: actorId,
    action: 'FEED_TYPE_CREATED',
    entity: 'FeedType',
    entityId: created.id,
    detail: `code=${created.code}, name=${created.name}`,
    ipAddress: ip,
  });

  return toFeedTypeItem(created);
}

export async function updateFeedType(
  id: number,
  input: UpdateFeedTypeInput,
  actorId: number,
  ip?: string,
): Promise<FeedTypeItem> {
  const existing = await prisma.feedType.findUnique({ where: { id } });
  if (!existing) throw notFound('Feed type not found.');

  const thresholdUpdate =
    input.lowStockThresholdKg === undefined
      ? {}
      : {
          lowStockThresholdGrams:
            input.lowStockThresholdKg === null ? null : kgToGrams(input.lowStockThresholdKg),
        };

  const updated = await prisma.feedType.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.poultryCategory !== undefined ? { poultryCategory: input.poultryCategory } : {}),
      ...thresholdUpdate,
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });

  await audit({
    userId: actorId,
    action: 'FEED_TYPE_UPDATED',
    entity: 'FeedType',
    entityId: updated.id,
    detail: `code=${updated.code}, active=${updated.isActive}`,
    ipAddress: ip,
  });

  return toFeedTypeItem(updated);
}

async function applyStockMovement(params: {
  feedTypeId: number;
  movementType: FeedMovementType;
  quantityDeltaGrams: number;
  movementDate: string;
  flockId?: number;
  houseId?: number;
  referenceNo?: string;
  idempotencyKey: string;
  sourceRef?: string;
  reason?: string;
  notes?: string;
  reversedMovementId?: number;
  allowInactiveFeedType?: boolean;
  auditAction: string;
  actorId: number;
  ip?: string;
}): Promise<{ movement: FeedStockMovementItem; deduplicated: boolean }> {
  const {
    feedTypeId,
    movementType,
    quantityDeltaGrams,
    movementDate,
    flockId,
    houseId,
    referenceNo,
    idempotencyKey,
    sourceRef,
    reason,
    notes,
    reversedMovementId,
    allowInactiveFeedType = false,
    auditAction,
    actorId,
    ip,
  } = params;

  try {
    const result = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        const existingByKey = await tx.feedStockMovement.findUnique({
          where: { idempotencyKey },
          include: MOVEMENT_INCLUDE,
        });
        if (existingByKey) {
          return { movement: existingByKey, deduplicated: true };
        }

        await lockRowById(tx, 'FeedType', feedTypeId);
        const ft = await tx.feedType.findUnique({ where: { id: feedTypeId } });
        if (!ft) throw notFound('Feed type not found.');
        if (!allowInactiveFeedType && !ft.isActive) {
          throw badRequest(`Feed type ${ft.code} is inactive and cannot record new stock movements.`);
        }

        let resolvedHouseId = houseId ?? null;
        if (movementType === 'FEED_ISSUED') {
          if (!flockId) throw badRequest('Active flock is required when issuing feed.');
          const flock = await tx.flock.findUnique({
            where: { id: flockId },
            include: { house: { select: { id: true, code: true, status: true } } },
          });
          if (!flock) throw notFound('Selected flock not found.');
          if (flock.status !== 'ACTIVE') {
            throw badRequest(`Flock ${flock.reference} is ${flock.status} and cannot receive feed.`);
          }
          if (flock.house.status !== 'ACTIVE') {
            throw badRequest(`Assigned house ${flock.house.code} is ${flock.house.status} and cannot receive feed.`);
          }
          resolvedHouseId = flock.houseId;
        }

        let balanceBeforeGrams: number;
        let balanceAfterGrams: number;

        if (quantityDeltaGrams > 0) {
          const updatedFt = await tx.feedType.update({
            where: { id: feedTypeId },
            data: { currentStockGrams: { increment: quantityDeltaGrams } },
          });
          balanceAfterGrams = updatedFt.currentStockGrams;
          balanceBeforeGrams = balanceAfterGrams - quantityDeltaGrams;
        } else {
          const dec = Math.abs(quantityDeltaGrams);
          const updatedCount = await tx.feedType.updateMany({
            where: {
              id: feedTypeId,
              ...(allowInactiveFeedType ? {} : { isActive: true }),
              currentStockGrams: { gte: dec },
            },
            data: { currentStockGrams: { decrement: dec } },
          });
          if (updatedCount.count === 0) {
            const latest = await tx.feedType.findUnique({ where: { id: feedTypeId } });
            if (!latest) throw notFound('Feed type not found.');
            if (!allowInactiveFeedType && !latest.isActive) {
              throw badRequest(`Feed type ${latest.code} is inactive.`);
            }
            throw badRequest(
              `Insufficient stock for ${latest.code}: available ${formatKg(latest.currentStockGrams)}, requested ${formatKg(dec)}.`,
            );
          }
          const updatedFt = await tx.feedType.findUniqueOrThrow({ where: { id: feedTypeId } });
          balanceAfterGrams = updatedFt.currentStockGrams;
          balanceBeforeGrams = balanceAfterGrams + dec;
        }

        const created = await tx.feedStockMovement.create({
          data: {
            feedTypeId,
            movementType,
            quantityDeltaGrams,
            balanceBeforeGrams,
            balanceAfterGrams,
            movementDate: parseUtcDate(movementDate),
            flockId: flockId ?? null,
            houseId: resolvedHouseId,
            referenceNo: referenceNo ?? null,
            idempotencyKey,
            sourceRef: sourceRef ?? null,
            reason: reason ?? null,
            notes: notes ?? null,
            reversedMovementId: reversedMovementId ?? null,
            recordedById: actorId,
          },
          include: MOVEMENT_INCLUDE,
        });

        return { movement: created, deduplicated: false };
      }),
    );

    if (!result.deduplicated) {
      await audit({
        userId: actorId,
        action: auditAction,
        entity: 'FeedStockMovement',
        entityId: result.movement.id,
        detail: `feed=${result.movement.feedType.code}, type=${movementType}, deltaGrams=${quantityDeltaGrams}, afterGrams=${result.movement.balanceAfterGrams}`,
        ipAddress: ip,
      });
    }

    return { movement: toMovementItem(result.movement), deduplicated: result.deduplicated };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const existingByKey = await prisma.feedStockMovement.findUnique({
        where: { idempotencyKey },
        include: MOVEMENT_INCLUDE,
      });
      if (existingByKey) {
        return { movement: toMovementItem(existingByKey), deduplicated: true };
      }
      throw conflict('This movement has already been reversed.');
    }
    throw err;
  }
}

export function recordFeedReceipt(input: RecordFeedReceiptInput, actorId: number, ip?: string) {
  return applyStockMovement({
    feedTypeId: input.feedTypeId,
    movementType: 'STOCK_RECEIVED',
    quantityDeltaGrams: kgToGrams(input.quantityKg),
    movementDate: input.movementDate,
    referenceNo: input.referenceNo,
    idempotencyKey: input.idempotencyKey,
    sourceRef: input.sourceRef,
    notes: input.notes,
    auditAction: 'FEED_STOCK_RECEIVED',
    actorId,
    ip,
  });
}

export function recordFeedIssue(input: RecordFeedIssueInput, actorId: number, ip?: string) {
  return applyStockMovement({
    feedTypeId: input.feedTypeId,
    movementType: 'FEED_ISSUED',
    quantityDeltaGrams: -kgToGrams(input.quantityKg),
    movementDate: input.movementDate,
    flockId: input.flockId,
    referenceNo: input.referenceNo,
    idempotencyKey: input.idempotencyKey,
    notes: input.notes,
    auditAction: 'FEED_ISSUED',
    actorId,
    ip,
  });
}

export function recordFeedAdjustment(input: RecordFeedAdjustmentInput, actorId: number, ip?: string) {
  return applyStockMovement({
    feedTypeId: input.feedTypeId,
    movementType: 'STOCK_ADJUSTMENT',
    quantityDeltaGrams: kgToGrams(input.quantityDeltaKg),
    movementDate: input.movementDate,
    idempotencyKey: input.idempotencyKey,
    reason: input.reason,
    notes: input.notes,
    auditAction: 'FEED_STOCK_ADJUSTED',
    actorId,
    ip,
  });
}

export async function reverseFeedMovement(
  movementId: number,
  input: ReverseFeedMovementInput,
  actorId: number,
  ip?: string,
) {
  // Check idempotency key first before validation errors on already-processed reversal
  const existingByKey = await prisma.feedStockMovement.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: MOVEMENT_INCLUDE,
  });
  if (existingByKey) {
    return { movement: toMovementItem(existingByKey), deduplicated: true };
  }

  const orig = await prisma.feedStockMovement.findUnique({
    where: { id: movementId },
    include: { reversedBy: { select: { id: true } } },
  });
  if (!orig) throw notFound('Stock movement not found.');
  if (orig.movementType === 'STOCK_REVERSAL') {
    throw badRequest('A stock reversal movement cannot be reversed.');
  }
  if (orig.reversedBy) {
    throw conflict('This stock movement has already been reversed.');
  }

  return applyStockMovement({
    feedTypeId: orig.feedTypeId,
    movementType: 'STOCK_REVERSAL',
    quantityDeltaGrams: -orig.quantityDeltaGrams,
    movementDate: orig.movementDate.toISOString().slice(0, 10),
    flockId: orig.flockId ?? undefined,
    houseId: orig.houseId ?? undefined,
    referenceNo: orig.referenceNo ?? undefined,
    idempotencyKey: input.idempotencyKey,
    reason: input.reason,
    notes: input.notes,
    reversedMovementId: orig.id,
    // Legitimate reversals of historical movements are allowed even if the feed type was later deactivated.
    allowInactiveFeedType: true,
    auditAction: 'FEED_MOVEMENT_REVERSED',
    actorId,
    ip,
  });
}

export async function listFeedMovements(
  query: FeedMovementListQuery,
): Promise<PaginatedResult<FeedStockMovementItem>> {
  const where: Prisma.FeedStockMovementWhereInput = {};
  if (query.feedTypeId) where.feedTypeId = query.feedTypeId;
  if (query.movementType) where.movementType = query.movementType;
  if (query.flockId) where.flockId = query.flockId;
  if (query.houseId) where.houseId = query.houseId;
  if (query.from || query.to) {
    where.movementDate = {};
    if (query.from) where.movementDate.gte = parseUtcDate(query.from);
    if (query.to) where.movementDate.lte = parseUtcDate(query.to);
  }
  if (query.search) {
    where.OR = [
      { feedType: { code: { contains: query.search, mode: 'insensitive' } } },
      { feedType: { name: { contains: query.search, mode: 'insensitive' } } },
      { flock: { reference: { contains: query.search, mode: 'insensitive' } } },
      { house: { code: { contains: query.search, mode: 'insensitive' } } },
      { referenceNo: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.feedStockMovement.count({ where }),
    prisma.feedStockMovement.findMany({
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

export async function getFeedSummary(query: FeedSummaryQuery): Promise<FeedSummary> {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const todayStart = parseUtcDate(todayIso);
  const weekStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6));
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29));
  const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (query.days - 1)));
  const earliest = periodStart < monthStart ? periodStart : monthStart;

  const [feedTypes, periodMovements, recentMovements] = await Promise.all([
    prisma.feedType.findMany({ orderBy: { name: 'asc' } }),
    prisma.feedStockMovement.findMany({
      where: { movementDate: { gte: earliest } },
      include: {
        flock: { select: { reference: true, name: true } },
        house: { select: { code: true, name: true } },
      },
      orderBy: [{ movementDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.feedStockMovement.findMany({
      take: 10,
      orderBy: [{ movementDate: 'desc' }, { id: 'desc' }],
      include: MOVEMENT_INCLUDE,
    }),
  ]);

  let totalStockGrams = 0;
  let activeFeedTypes = 0;
  const lowStockAlerts: FeedSummary['lowStockAlerts'] = [];
  const byTypeMap = new Map<number, { consumedGrams: number; receivedGrams: number }>();

  for (const ft of feedTypes) {
    if (ft.isActive) {
      activeFeedTypes += 1;
      totalStockGrams += ft.currentStockGrams;
    }
    if (isLowStock(ft) && ft.lowStockThresholdGrams !== null) {
      lowStockAlerts.push({
        feedTypeId: ft.id,
        code: ft.code,
        name: ft.name,
        currentStockGrams: ft.currentStockGrams,
        lowStockThresholdGrams: ft.lowStockThresholdGrams,
      });
    }
    byTypeMap.set(ft.id, { consumedGrams: 0, receivedGrams: 0 });
  }

  let todayConsumedGrams = 0;
  let weeklyConsumedGrams = 0;
  let monthlyConsumedGrams = 0;
  let periodConsumedGrams = 0;

  const byFlockMap = new Map<
    number,
    { flockId: number; flockReference: string; flockName: string; consumedGrams: number; issuesCount: number }
  >();
  const byHouseMap = new Map<
    number,
    { houseId: number; houseCode: string; houseName: string; consumedGrams: number; issuesCount: number }
  >();
  const trendMap = new Map<string, { consumedGrams: number; receivedGrams: number }>();

  for (const m of periodMovements) {
    const issuedGrams = m.movementType === 'FEED_ISSUED' ? Math.abs(m.quantityDeltaGrams) : 0;
    const receivedGrams = m.movementType === 'STOCK_RECEIVED' ? m.quantityDeltaGrams : 0;

    if (m.movementDate.getTime() === todayStart.getTime()) todayConsumedGrams += issuedGrams;
    if (m.movementDate >= weekStart) weeklyConsumedGrams += issuedGrams;
    if (m.movementDate >= monthStart) monthlyConsumedGrams += issuedGrams;

    if (m.movementDate >= periodStart) {
      periodConsumedGrams += issuedGrams;
      const ftAgg = byTypeMap.get(m.feedTypeId);
      if (ftAgg) {
        ftAgg.consumedGrams += issuedGrams;
        ftAgg.receivedGrams += receivedGrams;
      }

      if (issuedGrams > 0 && m.flockId && m.flock) {
        const fAgg = byFlockMap.get(m.flockId) ?? {
          flockId: m.flockId,
          flockReference: m.flock.reference,
          flockName: m.flock.name,
          consumedGrams: 0,
          issuesCount: 0,
        };
        fAgg.consumedGrams += issuedGrams;
        fAgg.issuesCount += 1;
        byFlockMap.set(m.flockId, fAgg);
      }

      if (issuedGrams > 0 && m.houseId && m.house) {
        const hAgg = byHouseMap.get(m.houseId) ?? {
          houseId: m.houseId,
          houseCode: m.house.code,
          houseName: m.house.name,
          consumedGrams: 0,
          issuesCount: 0,
        };
        hAgg.consumedGrams += issuedGrams;
        hAgg.issuesCount += 1;
        byHouseMap.set(m.houseId, hAgg);
      }

      const dayKey = m.movementDate.toISOString().slice(0, 10);
      const bucket = trendMap.get(dayKey) ?? { consumedGrams: 0, receivedGrams: 0 };
      bucket.consumedGrams += issuedGrams;
      bucket.receivedGrams += receivedGrams;
      trendMap.set(dayKey, bucket);
    }
  }

  return {
    generatedAt: now.toISOString(),
    periodDays: query.days,
    totalStockGrams,
    activeFeedTypes,
    lowStockAlerts,
    todayConsumedGrams,
    weeklyConsumedGrams,
    monthlyConsumedGrams,
    periodConsumedGrams,
    byFeedType: feedTypes.map((ft) => ({
      feedTypeId: ft.id,
      code: ft.code,
      name: ft.name,
      currentStockGrams: ft.currentStockGrams,
      consumedGrams: byTypeMap.get(ft.id)?.consumedGrams ?? 0,
      receivedGrams: byTypeMap.get(ft.id)?.receivedGrams ?? 0,
      isLowStock: isLowStock(ft),
      isActive: ft.isActive,
    })),
    byFlock: Array.from(byFlockMap.values()).sort((a, b) => b.consumedGrams - a.consumedGrams),
    byHouse: Array.from(byHouseMap.values()).sort((a, b) => b.consumedGrams - a.consumedGrams),
    trend: Array.from(trendMap.entries()).map(([date, v]) => ({ date, ...v })),
    recentMovements: recentMovements.map(toMovementItem),
  };
}

export async function reconcileFeedBalances(): Promise<{
  ok: boolean;
  mismatches: Array<{ feedTypeId: number; code: string; cachedGrams: number; ledgerGrams: number }>;
}> {
  const [feedTypes, grouped] = await Promise.all([
    prisma.feedType.findMany({ select: { id: true, code: true, currentStockGrams: true } }),
    prisma.feedStockMovement.groupBy({
      by: ['feedTypeId'],
      _sum: { quantityDeltaGrams: true },
    }),
  ]);
  const sumMap = new Map(grouped.map((g) => [g.feedTypeId, g._sum.quantityDeltaGrams ?? 0]));
  const mismatches: Array<{ feedTypeId: number; code: string; cachedGrams: number; ledgerGrams: number }> = [];
  for (const ft of feedTypes) {
    const ledgerGrams = sumMap.get(ft.id) ?? 0;
    if (ft.currentStockGrams !== ledgerGrams) {
      mismatches.push({
        feedTypeId: ft.id,
        code: ft.code,
        cachedGrams: ft.currentStockGrams,
        ledgerGrams,
      });
    }
  }
  return { ok: mismatches.length === 0, mismatches };
}
