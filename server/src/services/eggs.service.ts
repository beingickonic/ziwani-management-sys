import {
  computeLayingRatePct,
  isLayingEligible,
  type CreateEggCollectionInput,
  type CreateEggPackagingInput,
  type EggCollectionItem,
  type EggCollectionListQuery,
  type EggGradeTotals,
  type EggPackagingUnitItem,
  type EggSummary,
  type EggSummaryQuery,
  type FlockPurpose,
  type PaginatedResult,
  type PoultryType,
  type UpdateEggCollectionInput,
  type UpdateEggPackagingInput,
} from '@ziwani/shared';
import { Prisma, type EggCollection, type EggPackagingUnit } from '@prisma/client';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { prisma } from '../lib/prisma';
import { audit } from './audit.service';

function parseUtcDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

function toPackagingItem(u: EggPackagingUnit): EggPackagingUnitItem {
  return {
    id: u.id,
    code: u.code,
    name: u.name,
    eggsPerUnit: u.eggsPerUnit,
    isDefault: u.isDefault,
    isActive: u.isActive,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
  };
}

type CollectionWithRelations = EggCollection & {
  flock: { reference: string; name: string; poultryType: string; purpose: string | null };
  house: { code: string; name: string };
  recordedBy: { fullName: string };
};

function toCollectionItem(c: CollectionWithRelations): EggCollectionItem {
  const poultryType = c.flock.poultryType as PoultryType;
  const purpose = (c.flock.purpose as FlockPurpose | null) ?? null;
  return {
    id: c.id,
    collectionDate: c.collectionDate.toISOString().slice(0, 10),
    flockId: c.flockId,
    flockReference: c.flock.reference,
    flockName: c.flock.name,
    poultryType,
    purpose,
    houseId: c.houseId,
    houseCode: c.house.code,
    houseName: c.house.name,
    normalEggs: c.normalEggs,
    smallEggs: c.smallEggs,
    crackedEggs: c.crackedEggs,
    damagedEggs: c.damagedEggs,
    totalEggs: c.totalEggs,
    liveBirdsAtCollection: c.liveBirdsAtCollection,
    layingRatePct: computeLayingRatePct(c.totalEggs, c.liveBirdsAtCollection, poultryType, purpose),
    notes: c.notes,
    recordedById: c.recordedById,
    recordedByName: c.recordedBy.fullName,
    updatedById: c.updatedById,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

const COLLECTION_INCLUDE = {
  flock: { select: { reference: true, name: true, poultryType: true, purpose: true } },
  house: { select: { code: true, name: true } },
  recordedBy: { select: { fullName: true } },
} as const;

export async function listPackagingUnits(): Promise<EggPackagingUnitItem[]> {
  const rows = await prisma.eggPackagingUnit.findMany({
    orderBy: [{ eggsPerUnit: 'asc' }, { id: 'asc' }],
  });
  return rows.map(toPackagingItem);
}

export async function createPackagingUnit(
  input: CreateEggPackagingInput,
  actorId: number,
  ip?: string,
): Promise<EggPackagingUnitItem> {
  const created = await prisma.$transaction(async (tx) => {
    const dup = await tx.eggPackagingUnit.findUnique({ where: { code: input.code }, select: { id: true } });
    if (dup) throw conflict(`Packaging unit ${input.code} already exists.`);

    if (input.isDefault) {
      await tx.eggPackagingUnit.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    }

    return tx.eggPackagingUnit.create({
      data: {
        code: input.code,
        name: input.name,
        eggsPerUnit: input.eggsPerUnit,
        isDefault: Boolean(input.isDefault),
        isActive: true,
        createdById: actorId,
      },
    });
  });

  await audit({
    userId: actorId,
    action: 'EGG_PACKAGING_CREATED',
    entity: 'EggPackagingUnit',
    entityId: created.id,
    detail: `code=${created.code}, eggsPerUnit=${created.eggsPerUnit}`,
    ipAddress: ip,
  });

  return toPackagingItem(created);
}

export async function updatePackagingUnit(
  id: number,
  input: UpdateEggPackagingInput,
  actorId: number,
  ip?: string,
): Promise<EggPackagingUnitItem> {
  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.eggPackagingUnit.findUnique({ where: { id } });
    if (!existing) throw notFound('Packaging unit not found.');

    if (input.isDefault) {
      await tx.eggPackagingUnit.updateMany({
        where: { isDefault: true, id: { not: id } },
        data: { isDefault: false },
      });
    }

    return tx.eggPackagingUnit.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.eggsPerUnit !== undefined ? { eggsPerUnit: input.eggsPerUnit } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
  });

  await audit({
    userId: actorId,
    action: 'EGG_PACKAGING_UPDATED',
    entity: 'EggPackagingUnit',
    entityId: updated.id,
    detail: `code=${updated.code}, eggsPerUnit=${updated.eggsPerUnit}, active=${updated.isActive}`,
    ipAddress: ip,
  });

  return toPackagingItem(updated);
}

export async function createEggCollection(
  input: CreateEggCollectionInput,
  actorId: number,
  ip?: string,
): Promise<EggCollectionItem> {
  const dateObj = parseUtcDate(input.collectionDate);
  const totalEggs = input.normalEggs + input.smallEggs + input.crackedEggs + input.damagedEggs;

  let created: CollectionWithRelations;
  try {
    created = await prisma.$transaction(async (tx) => {
      const flock = await tx.flock.findUnique({
        where: { id: input.flockId },
        include: { house: { select: { id: true, code: true, status: true } } },
      });
      if (!flock) throw notFound('Selected flock not found.');
      if (flock.status !== 'ACTIVE') {
        throw badRequest(`Flock ${flock.reference} is ${flock.status} and cannot receive new egg collections.`);
      }
      if (flock.house.status !== 'ACTIVE') {
        throw badRequest(`Assigned house ${flock.house.code} is ${flock.house.status} and cannot receive collections.`);
      }
      if (input.houseId !== undefined && input.houseId !== flock.houseId) {
        throw badRequest(`Selected house does not match flock ${flock.reference}'s assigned house (${flock.house.code}).`);
      }

      const dup = await tx.eggCollection.findUnique({
        where: { flockId_collectionDate: { flockId: flock.id, collectionDate: dateObj } },
        select: { id: true },
      });
      if (dup) {
        throw conflict(`An egg collection for flock ${flock.reference} on ${input.collectionDate} already exists.`);
      }

      return tx.eggCollection.create({
        data: {
          collectionDate: dateObj,
          flockId: flock.id,
          houseId: flock.houseId,
          normalEggs: input.normalEggs,
          smallEggs: input.smallEggs,
          crackedEggs: input.crackedEggs,
          damagedEggs: input.damagedEggs,
          totalEggs,
          liveBirdsAtCollection: flock.currentPopulation,
          notes: input.notes ?? null,
          recordedById: actorId,
        },
        include: COLLECTION_INCLUDE,
      });
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw conflict(`An egg collection for this flock on ${input.collectionDate} already exists.`);
    }
    throw err;
  }

  await audit({
    userId: actorId,
    action: 'EGG_COLLECTION_RECORDED',
    entity: 'EggCollection',
    entityId: created.id,
    detail: `flock=${created.flock.reference}, date=${input.collectionDate}, total=${totalEggs}`,
    ipAddress: ip,
  });

  return toCollectionItem(created);
}

export async function listEggCollections(
  query: EggCollectionListQuery,
): Promise<PaginatedResult<EggCollectionItem>> {
  const where: Prisma.EggCollectionWhereInput = {};
  if (query.flockId) where.flockId = query.flockId;
  if (query.houseId) where.houseId = query.houseId;
  if (query.from || query.to) {
    where.collectionDate = {};
    if (query.from) where.collectionDate.gte = parseUtcDate(query.from);
    if (query.to) where.collectionDate.lte = parseUtcDate(query.to);
  }
  if (query.search) {
    where.OR = [
      { flock: { reference: { contains: query.search, mode: 'insensitive' } } },
      { flock: { name: { contains: query.search, mode: 'insensitive' } } },
      { house: { code: { contains: query.search, mode: 'insensitive' } } },
      { house: { name: { contains: query.search, mode: 'insensitive' } } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.eggCollection.count({ where }),
    prisma.eggCollection.findMany({
      where,
      include: COLLECTION_INCLUDE,
      orderBy: [{ collectionDate: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toCollectionItem),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getEggCollectionById(id: number): Promise<EggCollectionItem> {
  const row = await prisma.eggCollection.findUnique({ where: { id }, include: COLLECTION_INCLUDE });
  if (!row) throw notFound('Egg collection record not found.');
  return toCollectionItem(row);
}

export async function updateEggCollection(
  id: number,
  input: UpdateEggCollectionInput,
  actorId: number,
  ip?: string,
): Promise<EggCollectionItem> {
  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.eggCollection.findUnique({ where: { id } });
    if (!existing) throw notFound('Egg collection record not found.');

    const normalEggs = input.normalEggs ?? existing.normalEggs;
    const smallEggs = input.smallEggs ?? existing.smallEggs;
    const crackedEggs = input.crackedEggs ?? existing.crackedEggs;
    const damagedEggs = input.damagedEggs ?? existing.damagedEggs;
    const totalEggs = normalEggs + smallEggs + crackedEggs + damagedEggs;
    if (totalEggs < 1) {
      throw badRequest('Total collected eggs must be at least 1.');
    }

    return tx.eggCollection.update({
      where: { id },
      data: {
        normalEggs,
        smallEggs,
        crackedEggs,
        damagedEggs,
        totalEggs,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        updatedById: actorId,
      },
      include: COLLECTION_INCLUDE,
    });
  });

  await audit({
    userId: actorId,
    action: 'EGG_COLLECTION_UPDATED',
    entity: 'EggCollection',
    entityId: updated.id,
    detail: `flock=${updated.flock.reference}, date=${updated.collectionDate.toISOString().slice(0, 10)}, total=${updated.totalEggs}`,
    ipAddress: ip,
  });

  return toCollectionItem(updated);
}

function emptyGrades(): EggGradeTotals {
  return { totalEggs: 0, normalEggs: 0, smallEggs: 0, crackedEggs: 0, damagedEggs: 0 };
}

function addGrades(acc: EggGradeTotals, row: EggGradeTotals): void {
  acc.totalEggs += row.totalEggs;
  acc.normalEggs += row.normalEggs;
  acc.smallEggs += row.smallEggs;
  acc.crackedEggs += row.crackedEggs;
  acc.damagedEggs += row.damagedEggs;
}

export async function getEggSummary(query: EggSummaryQuery): Promise<EggSummary> {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const todayStart = parseUtcDate(todayIso);
  const weekStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6));
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29));
  const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (query.days - 1)));
  const earliest = periodStart < monthStart ? periodStart : monthStart;

  const baseWhere: Prisma.EggCollectionWhereInput = {
    collectionDate: { gte: earliest },
    ...(query.flockId ? { flockId: query.flockId } : {}),
    ...(query.houseId ? { houseId: query.houseId } : {}),
  };

  const [rows, recentRows] = await Promise.all([
    prisma.eggCollection.findMany({
      where: baseWhere,
      include: COLLECTION_INCLUDE,
      orderBy: [{ collectionDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.eggCollection.findMany({
      where: {
        ...(query.flockId ? { flockId: query.flockId } : {}),
        ...(query.houseId ? { houseId: query.houseId } : {}),
      },
      include: COLLECTION_INCLUDE,
      orderBy: [{ collectionDate: 'desc' }, { id: 'desc' }],
      take: 10,
    }),
  ]);

  const todayTotals = { ...emptyGrades(), date: todayIso, collectionsCount: 0 };
  const weekly = emptyGrades();
  const monthly = emptyGrades();
  const periodTotals = emptyGrades();
  let periodCollectionsCount = 0;
  let eligibleEggs = 0;
  let eligibleBirdDays = 0;

  const byHouseMap = new Map<
    number,
    { houseId: number; houseCode: string; houseName: string; totalEggs: number; collectionsCount: number }
  >();
  const byFlockMap = new Map<
    number,
    {
      flockId: number;
      flockReference: string;
      flockName: string;
      poultryType: PoultryType;
      purpose: FlockPurpose | null;
      totalEggs: number;
      birdDays: number;
      latestLiveBirds: number;
      collectionsCount: number;
    }
  >();
  const trendMap = new Map<string, EggGradeTotals>();

  for (const r of rows) {
    if (r.collectionDate.getTime() === todayStart.getTime()) {
      addGrades(todayTotals, r);
      todayTotals.collectionsCount += 1;
    }
    if (r.collectionDate >= weekStart) {
      addGrades(weekly, r);
    }
    if (r.collectionDate >= monthStart) {
      addGrades(monthly, r);
    }
    if (r.collectionDate >= periodStart) {
      addGrades(periodTotals, r);
      periodCollectionsCount += 1;

      const poultryType = r.flock.poultryType as PoultryType;
      const purpose = (r.flock.purpose as FlockPurpose | null) ?? null;
      if (isLayingEligible(poultryType, purpose) && r.liveBirdsAtCollection > 0) {
        eligibleEggs += r.totalEggs;
        eligibleBirdDays += r.liveBirdsAtCollection;
      }

      const hAgg = byHouseMap.get(r.houseId) ?? {
        houseId: r.houseId,
        houseCode: r.house.code,
        houseName: r.house.name,
        totalEggs: 0,
        collectionsCount: 0,
      };
      hAgg.totalEggs += r.totalEggs;
      hAgg.collectionsCount += 1;
      byHouseMap.set(r.houseId, hAgg);

      const fAgg = byFlockMap.get(r.flockId) ?? {
        flockId: r.flockId,
        flockReference: r.flock.reference,
        flockName: r.flock.name,
        poultryType,
        purpose,
        totalEggs: 0,
        birdDays: 0,
        latestLiveBirds: r.liveBirdsAtCollection,
        collectionsCount: 0,
      };
      fAgg.totalEggs += r.totalEggs;
      fAgg.birdDays += r.liveBirdsAtCollection;
      fAgg.latestLiveBirds = r.liveBirdsAtCollection;
      fAgg.collectionsCount += 1;
      byFlockMap.set(r.flockId, fAgg);

      const dayKey = r.collectionDate.toISOString().slice(0, 10);
      const dayBucket = trendMap.get(dayKey) ?? emptyGrades();
      addGrades(dayBucket, r);
      trendMap.set(dayKey, dayBucket);
    }
  }

  return {
    generatedAt: now.toISOString(),
    periodDays: query.days,
    today: todayTotals,
    weekly,
    monthly,
    period: {
      ...periodTotals,
      collectionsCount: periodCollectionsCount,
      averageDailyEggs: Math.round(periodTotals.totalEggs / query.days),
      layingRatePct: eligibleBirdDays > 0 ? Math.round((eligibleEggs / eligibleBirdDays) * 1000) / 10 : null,
    },
    byHouse: Array.from(byHouseMap.values()).sort((a, b) => b.totalEggs - a.totalEggs),
    byFlock: Array.from(byFlockMap.values())
      .map((f) => ({
        flockId: f.flockId,
        flockReference: f.flockReference,
        flockName: f.flockName,
        poultryType: f.poultryType,
        totalEggs: f.totalEggs,
        liveBirds: f.latestLiveBirds,
        layingRatePct: computeLayingRatePct(f.totalEggs, f.birdDays, f.poultryType, f.purpose),
        collectionsCount: f.collectionsCount,
      }))
      .sort((a, b) => b.totalEggs - a.totalEggs),
    trend: Array.from(trendMap.entries()).map(([date, g]) => ({ date, ...g })),
    recentCollections: recentRows.map(toCollectionItem),
  };
}
