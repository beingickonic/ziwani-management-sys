import type {
  CloseFlockInput,
  CreateFlockInput,
  FlockEventItem,
  FlockEventType,
  FlockItem,
  FlockListQuery,
  FlockPurpose,
  FlockStatus,
  PaginatedResult,
  PoultryType,
  RecordAdditionInput,
  RecordAdjustmentInput,
  RecordMortalityInput,
  TransferFlockInput,
  UpdateFlockInput,
} from '@ziwani/shared';
import type { Flock, Prisma } from '@prisma/client';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { prisma } from '../lib/prisma';
import { audit } from './audit.service';
import { getHouseOccupancyMap } from './houseService';

function parseUtcDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

function toFlockItem(
  f: Flock & { house: { code: string; name: string } },
): FlockItem {
  return {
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
    houseCode: f.house.code,
    houseName: f.house.name,
    status: f.status as FlockStatus,
    closedAt: f.closedAt ? f.closedAt.toISOString() : null,
    notes: f.notes,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  };
}

export async function createFlock(input: CreateFlockInput, actorId: number, ip?: string): Promise<FlockItem> {
  const created = await prisma.$transaction(async (tx) => {
    const dup = await tx.flock.findUnique({ where: { reference: input.reference }, select: { id: true } });
    if (dup) throw conflict(`A flock with reference ${input.reference} already exists.`);

    const house = await tx.house.findUnique({ where: { id: input.houseId } });
    if (!house) throw notFound('Selected house not found.');
    if (house.status !== 'ACTIVE') {
      throw badRequest(`House ${house.code} is ${house.status} and cannot receive new flock placements.`);
    }

    const occMap = await getHouseOccupancyMap([house.id], tx);
    const occupied = occMap.get(house.id)?.currentOccupancy ?? 0;
    const available = house.capacity - occupied;
    if (input.initialPopulation > available) {
      throw badRequest(
        `House ${house.code} only has capacity for ${Math.max(0, available)} more birds (capacity ${house.capacity}, occupied ${occupied}).`,
      );
    }

    const arrival = parseUtcDate(input.arrivalDate);
    const flock = await tx.flock.create({
      data: {
        reference: input.reference,
        name: input.name,
        poultryType: input.poultryType,
        breed: input.breed ?? null,
        purpose: input.purpose ?? null,
        initialPopulation: input.initialPopulation,
        currentPopulation: input.initialPopulation,
        arrivalDate: arrival,
        sourceName: input.sourceName ?? null,
        houseId: house.id,
        status: 'ACTIVE',
        notes: input.notes ?? null,
        createdById: actorId,
      },
      include: { house: { select: { code: true, name: true } } },
    });

    await tx.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'PLACEMENT',
        quantityDelta: input.initialPopulation,
        populationBefore: 0,
        populationAfter: input.initialPopulation,
        toHouseId: house.id,
        eventDate: arrival,
        notes: input.notes ?? null,
        recordedById: actorId,
      },
    });

    return flock;
  });

  await audit({
    userId: actorId,
    action: 'FLOCK_CREATED',
    entity: 'Flock',
    entityId: created.id,
    detail: `ref=${created.reference}, house=${created.house.code}, birds=${created.initialPopulation}`,
    ipAddress: ip,
  });

  return toFlockItem(created);
}

export async function listFlocks(query: FlockListQuery): Promise<PaginatedResult<FlockItem>> {
  const where: Prisma.FlockWhereInput = {};
  if (query.status) where.status = query.status;
  if (query.poultryType) where.poultryType = query.poultryType;
  if (query.purpose) where.purpose = query.purpose;
  if (query.houseId) where.houseId = query.houseId;
  if (query.search) {
    where.OR = [
      { reference: { contains: query.search, mode: 'insensitive' } },
      { name: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const orderBy: Prisma.FlockOrderByWithRelationInput = { [query.sortBy]: query.sortDir };
  const [total, rows] = await Promise.all([
    prisma.flock.count({ where }),
    prisma.flock.findMany({
      where,
      include: { house: { select: { code: true, name: true } } },
      orderBy: [orderBy, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toFlockItem),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getFlockById(id: number): Promise<FlockItem> {
  const flock = await prisma.flock.findUnique({
    where: { id },
    include: { house: { select: { code: true, name: true } } },
  });
  if (!flock) throw notFound('Flock not found.');
  return toFlockItem(flock);
}

export async function updateFlock(
  id: number,
  input: UpdateFlockInput,
  actorId: number,
  ip?: string,
): Promise<FlockItem> {
  const flock = await prisma.flock.findUnique({
    where: { id },
    include: { house: { select: { code: true, name: true } } },
  });
  if (!flock) throw notFound('Flock not found.');
  if (flock.status !== 'ACTIVE') {
    throw badRequest('Closed flocks cannot be edited.');
  }

  const data: Prisma.FlockUpdateInput = {};
  const changes: string[] = [];

  if (input.name !== undefined && input.name !== flock.name) {
    data.name = input.name;
    changes.push(`name:${flock.name}->${input.name}`);
  }
  if (input.breed !== undefined && input.breed !== flock.breed) {
    data.breed = input.breed;
    changes.push('breed');
  }
  if (input.purpose !== undefined && input.purpose !== flock.purpose) {
    data.purpose = input.purpose;
    changes.push('purpose');
  }
  if (input.sourceName !== undefined && input.sourceName !== flock.sourceName) {
    data.sourceName = input.sourceName;
    changes.push('sourceName');
  }
  if (input.notes !== undefined && input.notes !== flock.notes) {
    data.notes = input.notes;
    changes.push('notes');
  }

  const updated =
    changes.length > 0
      ? await prisma.flock.update({
          where: { id },
          data,
          include: { house: { select: { code: true, name: true } } },
        })
      : flock;

  if (changes.length > 0) {
    await audit({
      userId: actorId,
      action: 'FLOCK_UPDATED',
      entity: 'Flock',
      entityId: id,
      detail: changes.join(', '),
      ipAddress: ip,
    });
  }

  return toFlockItem(updated);
}

export async function getFlockEvents(flockId: number): Promise<FlockEventItem[]> {
  const exists = await prisma.flock.findUnique({ where: { id: flockId }, select: { id: true } });
  if (!exists) throw notFound('Flock not found.');

  const rows = await prisma.flockEvent.findMany({
    where: { flockId },
    include: {
      flock: { select: { reference: true } },
      fromHouse: { select: { code: true } },
      toHouse: { select: { code: true } },
      recordedBy: { select: { fullName: true } },
    },
    orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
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

export async function transferFlock(
  id: number,
  input: TransferFlockInput,
  actorId: number,
  ip?: string,
): Promise<FlockItem> {
  const { updated, fromCode, toCode } = await prisma.$transaction(async (tx) => {
    const flock = await tx.flock.findUnique({
      where: { id },
      include: { house: { select: { code: true, name: true } } },
    });
    if (!flock) throw notFound('Flock not found.');
    if (flock.status !== 'ACTIVE') {
      throw badRequest('Only active flocks can be transferred.');
    }
    if (input.houseId === flock.houseId) {
      throw badRequest('Flock is already assigned to this house.');
    }

    const dest = await tx.house.findUnique({ where: { id: input.houseId } });
    if (!dest) throw notFound('Destination house not found.');
    if (dest.status !== 'ACTIVE') {
      throw badRequest(`Destination house ${dest.code} is ${dest.status} and cannot receive flocks.`);
    }

    const occMap = await getHouseOccupancyMap([dest.id], tx);
    const occupied = occMap.get(dest.id)?.currentOccupancy ?? 0;
    const available = dest.capacity - occupied;
    if (flock.currentPopulation > available) {
      throw badRequest(
        `Destination house ${dest.code} only has capacity for ${Math.max(0, available)} more birds (flock has ${flock.currentPopulation}).`,
      );
    }

    const saved = await tx.flock.update({
      where: { id: flock.id },
      data: { houseId: dest.id },
      include: { house: { select: { code: true, name: true } } },
    });

    await tx.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'HOUSE_TRANSFER',
        quantityDelta: 0,
        populationBefore: flock.currentPopulation,
        populationAfter: flock.currentPopulation,
        fromHouseId: flock.houseId,
        toHouseId: dest.id,
        eventDate: parseUtcDate(input.eventDate),
        reason: input.reason ?? null,
        notes: input.notes ?? null,
        recordedById: actorId,
      },
    });

    return { updated: saved, fromCode: flock.house.code, toCode: dest.code };
  });

  await audit({
    userId: actorId,
    action: 'FLOCK_TRANSFERRED',
    entity: 'Flock',
    entityId: id,
    detail: `ref=${updated.reference}, ${fromCode}->${toCode}`,
    ipAddress: ip,
  });

  return toFlockItem(updated);
}

export async function closeFlock(
  id: number,
  input: CloseFlockInput,
  actorId: number,
  ip?: string,
): Promise<FlockItem> {
  const closed = await prisma.$transaction(async (tx) => {
    const flock = await tx.flock.findUnique({
      where: { id },
      include: { house: { select: { code: true, name: true } } },
    });
    if (!flock) throw notFound('Flock not found.');
    if (flock.status !== 'ACTIVE') {
      throw badRequest('Flock is already closed.');
    }

    const closeDate = parseUtcDate(input.eventDate);
    const saved = await tx.flock.update({
      where: { id: flock.id },
      data: { status: input.status, closedAt: closeDate },
      include: { house: { select: { code: true, name: true } } },
    });

    await tx.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'CLOSURE',
        quantityDelta: 0,
        populationBefore: flock.currentPopulation,
        populationAfter: flock.currentPopulation,
        fromHouseId: flock.houseId,
        eventDate: closeDate,
        reason: input.reason,
        notes: input.notes ?? null,
        recordedById: actorId,
      },
    });

    return saved;
  });

  await audit({
    userId: actorId,
    action: 'FLOCK_CLOSED',
    entity: 'Flock',
    entityId: id,
    detail: `ref=${closed.reference}, status=${closed.status}`,
    ipAddress: ip,
  });

  return toFlockItem(closed);
}

export async function applyPopulationChangeTx(
  tx: Prisma.TransactionClient,
  params: {
    id: number;
    eventType: 'MORTALITY' | 'ADDITION' | 'ADJUSTMENT';
    quantityDelta: number;
    eventDate: string;
    reason: string;
    notes?: string;
    actorId: number;
  },
): Promise<{
  saved: Flock & { house: { code: string; name: string } };
  populationBefore: number;
  populationAfter: number;
  flockEventId: number;
}> {
  const { id, eventType, quantityDelta, eventDate, reason, notes, actorId } = params;
  const flock = await tx.flock.findUnique({
    where: { id },
    include: { house: { select: { id: true, code: true, name: true, status: true, capacity: true } } },
  });
  if (!flock) throw notFound('Flock not found.');
  if (flock.status !== 'ACTIVE') {
    throw badRequest('Population changes are only allowed on active flocks.');
  }

  let nextFlock: Flock & { house: { code: string; name: string } };
  let popBefore: number;
  let popAfter: number;

  if (quantityDelta > 0) {
    if (flock.house.status !== 'ACTIVE') {
      throw badRequest(`House ${flock.house.code} is ${flock.house.status} and cannot receive additional birds.`);
    }
    const occBefore = (await getHouseOccupancyMap([flock.houseId], tx)).get(flock.houseId)?.currentOccupancy ?? 0;
    const available = flock.house.capacity - occBefore;
    if (quantityDelta > available) {
      throw badRequest(
        `House ${flock.house.code} only has capacity for ${Math.max(0, available)} more birds (capacity ${flock.house.capacity}, occupied ${occBefore}).`,
      );
    }

    nextFlock = await tx.flock.update({
      where: { id: flock.id },
      data: { currentPopulation: { increment: quantityDelta } },
      include: { house: { select: { code: true, name: true } } },
    });

    const occAfter = (await getHouseOccupancyMap([flock.houseId], tx)).get(flock.houseId)?.currentOccupancy ?? 0;
    if (occAfter > flock.house.capacity) {
      throw badRequest(
        `House ${flock.house.code} capacity (${flock.house.capacity}) exceeded by concurrent addition.`,
      );
    }
    popAfter = nextFlock.currentPopulation;
    popBefore = popAfter - quantityDelta;
  } else {
    const dec = Math.abs(quantityDelta);
    const updated = await tx.flock.updateMany({
      where: { id: flock.id, status: 'ACTIVE', currentPopulation: { gte: dec } },
      data: { currentPopulation: { decrement: dec } },
    });
    if (updated.count === 0) {
      throw badRequest(
        `Cannot reduce population by ${dec} birds; current population is ${flock.currentPopulation}.`,
      );
    }
    nextFlock = await tx.flock.findUniqueOrThrow({
      where: { id: flock.id },
      include: { house: { select: { code: true, name: true } } },
    });
    popAfter = nextFlock.currentPopulation;
    popBefore = popAfter + dec;
  }

  const ev = await tx.flockEvent.create({
    data: {
      flockId: flock.id,
      eventType,
      quantityDelta,
      populationBefore: popBefore,
      populationAfter: popAfter,
      toHouseId: flock.houseId,
      eventDate: parseUtcDate(eventDate),
      reason,
      notes: notes ?? null,
      recordedById: actorId,
    },
  });

  return { saved: nextFlock, populationBefore: popBefore, populationAfter: popAfter, flockEventId: ev.id };
}

async function applyPopulationChange(params: {
  id: number;
  eventType: 'MORTALITY' | 'ADDITION' | 'ADJUSTMENT';
  quantityDelta: number;
  eventDate: string;
  reason: string;
  notes?: string;
  auditAction: string;
  actorId: number;
  ip?: string;
}): Promise<FlockItem> {
  const { id, quantityDelta, auditAction, actorId, ip } = params;

  const { saved, populationBefore, populationAfter } = await prisma.$transaction((tx) =>
    applyPopulationChangeTx(tx, params),
  );

  await audit({
    userId: actorId,
    action: auditAction,
    entity: 'Flock',
    entityId: id,
    detail: `ref=${saved.reference}, delta=${quantityDelta}, ${populationBefore}->${populationAfter}`,
    ipAddress: ip,
  });

  return toFlockItem(saved);
}

export function recordFlockMortality(
  id: number,
  input: RecordMortalityInput,
  actorId: number,
  ip?: string,
): Promise<FlockItem> {
  return applyPopulationChange({
    id,
    eventType: 'MORTALITY',
    quantityDelta: -input.quantity,
    eventDate: input.eventDate,
    reason: input.reason,
    notes: input.notes,
    auditAction: 'FLOCK_MORTALITY_RECORDED',
    actorId,
    ip,
  });
}

export function recordFlockAddition(
  id: number,
  input: RecordAdditionInput,
  actorId: number,
  ip?: string,
): Promise<FlockItem> {
  return applyPopulationChange({
    id,
    eventType: 'ADDITION',
    quantityDelta: input.quantity,
    eventDate: input.eventDate,
    reason: input.reason,
    notes: input.notes,
    auditAction: 'FLOCK_ADDITION_RECORDED',
    actorId,
    ip,
  });
}

export function recordFlockAdjustment(
  id: number,
  input: RecordAdjustmentInput,
  actorId: number,
  ip?: string,
): Promise<FlockItem> {
  return applyPopulationChange({
    id,
    eventType: 'ADJUSTMENT',
    quantityDelta: input.quantityDelta,
    eventDate: input.eventDate,
    reason: input.reason,
    notes: input.notes,
    auditAction: 'FLOCK_POPULATION_ADJUSTED',
    actorId,
    ip,
  });
}
