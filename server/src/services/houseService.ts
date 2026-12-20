import type {
  CreateHouseInput,
  FlockEventItem,
  FlockEventType,
  FlockItem,
  FlockPurpose,
  FlockStatus,
  HouseItem,
  HouseListQuery,
  HouseStatus,
  HouseType,
  PaginatedResult,
  PoultryType,
  UpdateHouseInput,
} from '@ziwani/shared';
import type { House, Prisma } from '@prisma/client';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { prisma } from '../lib/prisma';
import { audit } from './audit.service';

type DbClient = Prisma.TransactionClient | typeof prisma;

export interface OccupancyStats {
  currentOccupancy: number;
  activeFlockCount: number;
}

/**
 * Canonical house occupancy calculation: sum of `currentPopulation` and count of `ACTIVE` flocks.
 * Reused across all house operations so capacity checks never drift.
 */
export async function getHouseOccupancyMap(
  houseIds: number[],
  db: DbClient = prisma,
): Promise<Map<number, OccupancyStats>> {
  const map = new Map<number, OccupancyStats>();
  if (houseIds.length === 0) return map;

  const grouped = await db.flock.groupBy({
    by: ['houseId'],
    where: { houseId: { in: houseIds }, status: 'ACTIVE' },
    _sum: { currentPopulation: true },
    _count: { _all: true },
  });

  for (const g of grouped) {
    map.set(g.houseId, {
      currentOccupancy: g._sum.currentPopulation ?? 0,
      activeFlockCount: g._count._all,
    });
  }
  return map;
}

function toHouseItem(house: House, stats?: OccupancyStats): HouseItem {
  const currentOccupancy = stats?.currentOccupancy ?? 0;
  const activeFlockCount = stats?.activeFlockCount ?? 0;
  return {
    id: house.id,
    code: house.code,
    name: house.name,
    description: house.description,
    section: house.section,
    houseType: house.houseType as HouseType,
    capacity: house.capacity,
    status: house.status as HouseStatus,
    currentOccupancy,
    availableCapacity: Math.max(0, house.capacity - currentOccupancy),
    activeFlockCount,
    createdAt: house.createdAt.toISOString(),
    updatedAt: house.updatedAt.toISOString(),
  };
}

export async function createHouse(input: CreateHouseInput, actorId: number, ip?: string): Promise<HouseItem> {
  const existing = await prisma.house.findUnique({ where: { code: input.code }, select: { id: true } });
  if (existing) throw conflict(`A house with code ${input.code} already exists.`);

  const created = await prisma.house.create({
    data: {
      code: input.code,
      name: input.name,
      description: input.description ?? null,
      section: input.section ?? null,
      houseType: input.houseType,
      capacity: input.capacity,
      status: 'ACTIVE',
      createdById: actorId,
    },
  });

  await audit({
    userId: actorId,
    action: 'HOUSE_CREATED',
    entity: 'House',
    entityId: created.id,
    detail: `code=${created.code}, capacity=${created.capacity}, type=${created.houseType}`,
    ipAddress: ip,
  });

  return toHouseItem(created);
}

export async function listHouses(query: HouseListQuery): Promise<PaginatedResult<HouseItem>> {
  const where: Prisma.HouseWhereInput = {};
  if (query.status) where.status = query.status;
  if (query.houseType) where.houseType = query.houseType;
  if (query.search) {
    where.OR = [
      { code: { contains: query.search, mode: 'insensitive' } },
      { name: { contains: query.search, mode: 'insensitive' } },
      { section: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const orderBy: Prisma.HouseOrderByWithRelationInput = { [query.sortBy]: query.sortDir };
  const [total, rows] = await Promise.all([
    prisma.house.count({ where }),
    prisma.house.findMany({
      where,
      orderBy: [orderBy, { id: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  const occupancy = await getHouseOccupancyMap(rows.map((r) => r.id));
  return {
    items: rows.map((r) => toHouseItem(r, occupancy.get(r.id))),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getHouseById(id: number): Promise<HouseItem> {
  const house = await prisma.house.findUnique({ where: { id } });
  if (!house) throw notFound('House not found.');
  const occupancy = await getHouseOccupancyMap([house.id]);
  return toHouseItem(house, occupancy.get(house.id));
}

export async function updateHouse(
  id: number,
  input: UpdateHouseInput,
  actorId: number,
  ip?: string,
): Promise<HouseItem> {
  const { updated, occupancy, changes, capacityChanged } = await prisma.$transaction(async (tx) => {
    const house = await tx.house.findUnique({ where: { id } });
    if (!house) throw notFound('House not found.');

    if (input.code && input.code !== house.code) {
      const dup = await tx.house.findUnique({ where: { code: input.code }, select: { id: true } });
      if (dup) throw conflict(`A house with code ${input.code} already exists.`);
    }

    const occMap = await getHouseOccupancyMap([id], tx);
    const stats = occMap.get(id) ?? { currentOccupancy: 0, activeFlockCount: 0 };

    if (input.capacity !== undefined && input.capacity < stats.currentOccupancy) {
      throw badRequest(
        `Capacity cannot be less than current active bird population (${stats.currentOccupancy}).`,
      );
    }

    const data: Prisma.HouseUpdateInput = {};
    const diffs: string[] = [];

    if (input.code !== undefined && input.code !== house.code) {
      data.code = input.code;
      diffs.push(`code:${house.code}->${input.code}`);
    }
    if (input.name !== undefined && input.name !== house.name) {
      data.name = input.name;
      diffs.push(`name:${house.name}->${input.name}`);
    }
    if (input.description !== undefined && input.description !== house.description) {
      data.description = input.description;
      diffs.push('description');
    }
    if (input.section !== undefined && input.section !== house.section) {
      data.section = input.section;
      diffs.push('section');
    }
    if (input.houseType !== undefined && input.houseType !== house.houseType) {
      data.houseType = input.houseType;
      diffs.push(`houseType:${house.houseType}->${input.houseType}`);
    }
    let capChanged = false;
    if (input.capacity !== undefined && input.capacity !== house.capacity) {
      data.capacity = input.capacity;
      diffs.push(`capacity:${house.capacity}->${input.capacity}`);
      capChanged = true;
    }

    const saved = diffs.length > 0 ? await tx.house.update({ where: { id }, data }) : house;
    return { updated: saved, occupancy: stats, changes: diffs, capacityChanged: capChanged };
  });

  if (changes.length > 0) {
    await audit({
      userId: actorId,
      action: capacityChanged ? 'HOUSE_CAPACITY_CHANGED' : 'HOUSE_UPDATED',
      entity: 'House',
      entityId: id,
      detail: changes.join(', '),
      ipAddress: ip,
    });
  }

  return toHouseItem(updated, occupancy);
}

export async function changeHouseStatus(
  id: number,
  status: HouseStatus,
  actorId: number,
  ip?: string,
): Promise<HouseItem> {
  const { updated, occupancy, previousStatus } = await prisma.$transaction(async (tx) => {
    const house = await tx.house.findUnique({ where: { id } });
    if (!house) throw notFound('House not found.');

    const occMap = await getHouseOccupancyMap([id], tx);
    const stats = occMap.get(id) ?? { currentOccupancy: 0, activeFlockCount: 0 };

    if (status !== 'ACTIVE' && stats.activeFlockCount > 0) {
      throw badRequest(
        'Cannot deactivate or place a house under maintenance while active flocks are assigned. Transfer or close active flocks first.',
      );
    }

    if (house.status === status) {
      return { updated: house, occupancy: stats, previousStatus: house.status };
    }

    const saved = await tx.house.update({ where: { id }, data: { status } });
    return { updated: saved, occupancy: stats, previousStatus: house.status };
  });

  if (previousStatus !== status) {
    await audit({
      userId: actorId,
      action: 'HOUSE_STATUS_CHANGED',
      entity: 'House',
      entityId: id,
      detail: `status:${previousStatus}->${status}`,
      ipAddress: ip,
    });
  }

  return toHouseItem(updated, occupancy);
}

export async function getHouseFlocks(houseId: number): Promise<FlockItem[]> {
  const house = await prisma.house.findUnique({ where: { id: houseId } });
  if (!house) throw notFound('House not found.');

  const rows = await prisma.flock.findMany({
    where: { houseId },
    orderBy: [{ status: 'asc' }, { arrivalDate: 'desc' }, { id: 'desc' }],
  });

  return rows.map((f) => ({
    id: f.id,
    reference: f.reference,
    name: f.name,
    poultryType: f.poultryType as PoultryType,
    breed: f.breed,
    purpose: (f.purpose as FlockPurpose | null) ?? null,
    initialPopulation: f.initialPopulation,
    currentPopulation: f.currentPopulation,
    arrivalDate: f.arrivalDate.toISOString().slice(0, 10),
    sourceName: f.sourceName,
    houseId: f.houseId,
    houseCode: house.code,
    houseName: house.name,
    status: f.status as FlockStatus,
    closedAt: f.closedAt ? f.closedAt.toISOString() : null,
    notes: f.notes,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  }));
}

export async function getHouseHistory(houseId: number): Promise<FlockEventItem[]> {
  const house = await prisma.house.findUnique({ where: { id: houseId }, select: { id: true } });
  if (!house) throw notFound('House not found.');

  const rows = await prisma.flockEvent.findMany({
    where: { OR: [{ fromHouseId: houseId }, { toHouseId: houseId }] },
    include: {
      flock: { select: { reference: true } },
      fromHouse: { select: { code: true } },
      toHouse: { select: { code: true } },
      recordedBy: { select: { fullName: true } },
    },
    orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
    take: 100,
  });

  return rows.map((e) => ({
    id: e.id,
    flockId: e.flockId,
    flockReference: e.flock.reference,
    eventType: e.eventType as FlockEventType,
    quantityDelta: e.quantityDelta,
    populationBefore: e.populationBefore,
    populationAfter: e.populationAfter,
    fromHouseId: e.fromHouseId,
    fromHouseCode: e.fromHouse?.code ?? null,
    toHouseId: e.toHouseId,
    toHouseCode: e.toHouse?.code ?? null,
    eventDate: e.eventDate.toISOString().slice(0, 10),
    reason: e.reason,
    notes: e.notes,
    recordedById: e.recordedById,
    recordedByName: e.recordedBy.fullName,
    createdAt: e.createdAt.toISOString(),
  }));
}
