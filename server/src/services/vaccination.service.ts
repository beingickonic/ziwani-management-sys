import {
  type CreateVaccinationScheduleInput,
  type CreateVaccineInput,
  type PaginatedResult,
  type RecordVaccinationInput,
  type UpdateVaccinationScheduleInput,
  type UpdateVaccinationScheduleStatusInput,
  type UpdateVaccineInput,
  type VaccinationRecordItem,
  type VaccinationRecordListQuery,
  type VaccinationScheduleItem,
  type VaccinationScheduleListQuery,
  type VaccinationScheduleStatus,
  type VaccinationSummary,
  type VaccineAdminMethod,
  type VaccineItem,
  type VaccineListQuery,
  type VaccineTargetType,
} from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { prisma } from '../lib/prisma';
import { audit } from './audit.service';

function parseUtcDate(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T00:00:00.000Z`);
}

function formatIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function todayUtcIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function isP2002(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === 'P2002';
}

function toVaccineItem(v: {
  id: number;
  code: string;
  name: string;
  description: string | null;
  targetPoultryType: string;
  diseasePrevented: string;
  administrationMethod: string;
  manufacturer: string | null;
  formulation: string | null;
  storageInstructions: string | null;
  referenceDoc: string | null;
  isActive: boolean;
  createdAt: Date;
}): VaccineItem {
  return {
    id: v.id,
    code: v.code,
    name: v.name,
    description: v.description,
    targetPoultryType: v.targetPoultryType as VaccineTargetType,
    diseasePrevented: v.diseasePrevented,
    administrationMethod: v.administrationMethod as VaccineAdminMethod,
    manufacturer: v.manufacturer,
    formulation: v.formulation,
    storageInstructions: v.storageInstructions,
    referenceDoc: v.referenceDoc,
    isActive: v.isActive,
    createdAt: v.createdAt.toISOString(),
  };
}

type ScheduleRow = Prisma.VaccinationScheduleGetPayload<{
  include: {
    flock: { select: { reference: true; name: true } };
    vaccine: { select: { code: true; name: true } };
    assignedTo: { select: { fullName: true } };
  };
}>;

function toScheduleItem(s: ScheduleRow, todayIso: string): VaccinationScheduleItem {
  const scheduledDate = formatIsoDate(s.scheduledDate);
  const postponedToDate = s.postponedToDate ? formatIsoDate(s.postponedToDate) : null;
  const effectiveDate = s.status === 'POSTPONED' && postponedToDate ? postponedToDate : scheduledDate;
  const isOverdue = (s.status === 'SCHEDULED' || s.status === 'POSTPONED') && effectiveDate < todayIso;

  return {
    id: s.id,
    scheduleName: s.scheduleName,
    flockId: s.flockId,
    flockReference: s.flock.reference,
    flockName: s.flock.name,
    vaccineId: s.vaccineId,
    vaccineCode: s.vaccine.code,
    vaccineName: s.vaccine.name,
    scheduledDate,
    effectiveDate,
    isOverdue,
    recommendedAgeDays: s.recommendedAgeDays,
    recommendedStage: s.recommendedStage,
    veterinaryGuidanceSource: s.veterinaryGuidanceSource,
    vetInstructions: s.vetInstructions,
    assignedToId: s.assignedToId,
    assignedToName: s.assignedTo?.fullName ?? null,
    status: s.status as VaccinationScheduleStatus,
    postponedToDate,
    statusReason: s.statusReason,
    notes: s.notes,
    createdAt: s.createdAt.toISOString(),
  };
}

type RecordRow = Prisma.VaccinationRecordGetPayload<{
  include: {
    flock: { select: { reference: true; name: true } };
    house: { select: { code: true } };
    vaccine: { select: { code: true; name: true } };
    administeredBy: { select: { fullName: true } };
  };
}>;

function toRecordItem(r: RecordRow): VaccinationRecordItem {
  return {
    id: r.id,
    scheduleId: r.scheduleId,
    flockId: r.flockId,
    flockReference: r.flock.reference,
    flockName: r.flock.name,
    houseId: r.houseId,
    houseCode: r.house.code,
    vaccineId: r.vaccineId,
    vaccineCode: r.vaccine.code,
    vaccineName: r.vaccine.name,
    administeredDate: formatIsoDate(r.administeredDate),
    birdsCovered: r.birdsCovered,
    birdsMissed: r.birdsMissed,
    administrationMethod: r.administrationMethod as VaccineAdminMethod,
    batchNumber: r.batchNumber,
    expiryDate: formatIsoDate(r.expiryDate),
    administeredById: r.administeredById,
    administeredByName: r.administeredBy.fullName,
    veterinaryProfessional: r.veterinaryProfessional,
    dosageInstructions: r.dosageInstructions,
    idempotencyKey: r.idempotencyKey,
    notes: r.notes,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function listVaccines(query: VaccineListQuery): Promise<VaccineItem[]> {
  const where: Prisma.VaccineWhereInput = {};
  if (query.targetPoultryType) where.targetPoultryType = query.targetPoultryType;
  if (query.isActive !== undefined) where.isActive = query.isActive;
  if (query.search) {
    where.OR = [
      { code: { contains: query.search, mode: 'insensitive' } },
      { name: { contains: query.search, mode: 'insensitive' } },
      { diseasePrevented: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const rows = await prisma.vaccine.findMany({
    where,
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
  });
  return rows.map(toVaccineItem);
}

export async function createVaccine(
  input: CreateVaccineInput,
  actorId: number,
  ip?: string,
): Promise<VaccineItem> {
  const existing = await prisma.vaccine.findUnique({ where: { code: input.code } });
  if (existing) throw conflict(`Vaccine code ${input.code} already exists.`);

  const created = await prisma.vaccine.create({
    data: {
      code: input.code,
      name: input.name,
      description: input.description ?? null,
      targetPoultryType: input.targetPoultryType,
      diseasePrevented: input.diseasePrevented,
      administrationMethod: input.administrationMethod,
      manufacturer: input.manufacturer ?? null,
      formulation: input.formulation ?? null,
      storageInstructions: input.storageInstructions ?? null,
      referenceDoc: input.referenceDoc ?? null,
      createdById: actorId,
    },
  });

  await audit({
    userId: actorId,
    action: 'VACCINE_CREATED',
    entity: 'Vaccine',
    entityId: created.id,
    detail: `code=${created.code}, name=${created.name}`,
    ipAddress: ip,
  });

  return toVaccineItem(created);
}

export async function updateVaccine(
  id: number,
  input: UpdateVaccineInput,
  actorId: number,
  ip?: string,
): Promise<VaccineItem> {
  const existing = await prisma.vaccine.findUnique({ where: { id } });
  if (!existing) throw notFound('Vaccine not found.');

  const updated = await prisma.vaccine.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.targetPoultryType !== undefined ? { targetPoultryType: input.targetPoultryType } : {}),
      ...(input.diseasePrevented !== undefined ? { diseasePrevented: input.diseasePrevented } : {}),
      ...(input.administrationMethod !== undefined ? { administrationMethod: input.administrationMethod } : {}),
      ...(input.manufacturer !== undefined ? { manufacturer: input.manufacturer } : {}),
      ...(input.formulation !== undefined ? { formulation: input.formulation } : {}),
      ...(input.storageInstructions !== undefined ? { storageInstructions: input.storageInstructions } : {}),
      ...(input.referenceDoc !== undefined ? { referenceDoc: input.referenceDoc } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });

  await audit({
    userId: actorId,
    action: 'VACCINE_UPDATED',
    entity: 'Vaccine',
    entityId: updated.id,
    detail: `code=${updated.code}, isActive=${updated.isActive}`,
    ipAddress: ip,
  });

  return toVaccineItem(updated);
}

export async function listVaccinationSchedules(
  query: VaccinationScheduleListQuery,
): Promise<PaginatedResult<VaccinationScheduleItem>> {
  const where: Prisma.VaccinationScheduleWhereInput = {};
  if (query.flockId) where.flockId = query.flockId;
  if (query.vaccineId) where.vaccineId = query.vaccineId;
  if (query.status) where.status = query.status;

  const todayIso = todayUtcIso();
  const rows = await prisma.vaccinationSchedule.findMany({
    where,
    include: {
      flock: { select: { reference: true, name: true } },
      vaccine: { select: { code: true, name: true } },
      assignedTo: { select: { fullName: true } },
    },
    orderBy: [{ scheduledDate: 'asc' }, { id: 'desc' }],
  });

  let mapped = rows.map((r) => toScheduleItem(r, todayIso));
  if (query.overdueOnly) {
    mapped = mapped.filter((m) => m.isOverdue);
  }

  const total = mapped.length;
  const start = (query.page - 1) * query.pageSize;
  return {
    items: mapped.slice(start, start + query.pageSize),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function createVaccinationSchedule(
  input: CreateVaccinationScheduleInput,
  actorId: number,
  ip?: string,
): Promise<VaccinationScheduleItem> {
  const [flock, vaccine] = await Promise.all([
    prisma.flock.findUnique({ where: { id: input.flockId }, select: { id: true, status: true, reference: true } }),
    prisma.vaccine.findUnique({ where: { id: input.vaccineId }, select: { id: true, isActive: true, code: true } }),
  ]);
  if (!flock) throw notFound('Flock not found.');
  if (flock.status !== 'ACTIVE') throw badRequest('Vaccination schedules can only be created for active flocks.');
  if (!vaccine) throw notFound('Vaccine not found.');
  if (!vaccine.isActive) throw badRequest(`Vaccine ${vaccine.code} is inactive.`);

  if (input.assignedToId !== undefined) {
    const assignee = await prisma.user.findUnique({
      where: { id: input.assignedToId },
      select: { id: true, status: true },
    });
    if (!assignee || assignee.status !== 'ACTIVE') throw badRequest('Assigned user is not active.');
  }

  const created = await prisma.vaccinationSchedule.create({
    data: {
      scheduleName: input.scheduleName ?? null,
      flockId: flock.id,
      vaccineId: vaccine.id,
      scheduledDate: parseUtcDate(input.scheduledDate),
      recommendedAgeDays: input.recommendedAgeDays ?? null,
      recommendedStage: input.recommendedStage ?? null,
      veterinaryGuidanceSource: input.veterinaryGuidanceSource,
      vetInstructions: input.vetInstructions ?? null,
      assignedToId: input.assignedToId ?? null,
      status: 'SCHEDULED',
      notes: input.notes ?? null,
      createdById: actorId,
    },
    include: {
      flock: { select: { reference: true, name: true } },
      vaccine: { select: { code: true, name: true } },
      assignedTo: { select: { fullName: true } },
    },
  });

  await audit({
    userId: actorId,
    action: 'VACCINATION_SCHEDULE_CREATED',
    entity: 'VaccinationSchedule',
    entityId: created.id,
    detail: `flock=${flock.reference}, vaccine=${vaccine.code}, date=${input.scheduledDate}`,
    ipAddress: ip,
  });

  return toScheduleItem(created, todayUtcIso());
}

export async function updateVaccinationSchedule(
  id: number,
  input: UpdateVaccinationScheduleInput,
  actorId: number,
  ip?: string,
): Promise<VaccinationScheduleItem> {
  const existing = await prisma.vaccinationSchedule.findUnique({ where: { id } });
  if (!existing) throw notFound('Vaccination schedule not found.');
  if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
    throw badRequest(`Cannot edit a ${existing.status.toLowerCase()} vaccination schedule.`);
  }

  const updated = await prisma.vaccinationSchedule.update({
    where: { id },
    data: {
      ...(input.scheduleName !== undefined ? { scheduleName: input.scheduleName } : {}),
      ...(input.scheduledDate !== undefined ? { scheduledDate: parseUtcDate(input.scheduledDate) } : {}),
      ...(input.recommendedAgeDays !== undefined ? { recommendedAgeDays: input.recommendedAgeDays } : {}),
      ...(input.recommendedStage !== undefined ? { recommendedStage: input.recommendedStage } : {}),
      ...(input.veterinaryGuidanceSource !== undefined
        ? { veterinaryGuidanceSource: input.veterinaryGuidanceSource }
        : {}),
      ...(input.vetInstructions !== undefined ? { vetInstructions: input.vetInstructions } : {}),
      ...(input.assignedToId !== undefined ? { assignedToId: input.assignedToId } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      updatedById: actorId,
    },
    include: {
      flock: { select: { reference: true, name: true } },
      vaccine: { select: { code: true, name: true } },
      assignedTo: { select: { fullName: true } },
    },
  });

  await audit({
    userId: actorId,
    action: 'VACCINATION_SCHEDULE_UPDATED',
    entity: 'VaccinationSchedule',
    entityId: updated.id,
    detail: `scheduleId=${updated.id}, date=${formatIsoDate(updated.scheduledDate)}`,
    ipAddress: ip,
  });

  return toScheduleItem(updated, todayUtcIso());
}

export async function updateVaccinationScheduleStatus(
  id: number,
  input: UpdateVaccinationScheduleStatusInput,
  actorId: number,
  ip?: string,
): Promise<VaccinationScheduleItem> {
  const existing = await prisma.vaccinationSchedule.findUnique({ where: { id } });
  if (!existing) throw notFound('Vaccination schedule not found.');
  if (existing.status === 'COMPLETED') {
    throw badRequest('Completed vaccination schedules cannot be altered.');
  }
  if (existing.status === 'CANCELLED') {
    throw badRequest('Cancelled vaccination schedules cannot be altered.');
  }

  const updated = await prisma.vaccinationSchedule.update({
    where: { id },
    data: {
      status: input.status,
      postponedToDate:
        input.status === 'POSTPONED' && input.postponedToDate ? parseUtcDate(input.postponedToDate) : null,
      statusReason: input.statusReason ?? null,
      updatedById: actorId,
    },
    include: {
      flock: { select: { reference: true, name: true } },
      vaccine: { select: { code: true, name: true } },
      assignedTo: { select: { fullName: true } },
    },
  });

  const auditAction =
    input.status === 'POSTPONED'
      ? 'VACCINATION_POSTPONED'
      : input.status === 'MISSED'
        ? 'VACCINATION_MISSED'
        : input.status === 'CANCELLED'
          ? 'VACCINATION_CANCELLED'
          : 'VACCINATION_SCHEDULE_UPDATED';

  await audit({
    userId: actorId,
    action: auditAction,
    entity: 'VaccinationSchedule',
    entityId: updated.id,
    detail: `status=${updated.status}, reason=${input.statusReason ?? '-'}`,
    ipAddress: ip,
  });

  return toScheduleItem(updated, todayUtcIso());
}

export async function listVaccinationRecords(
  query: VaccinationRecordListQuery,
): Promise<PaginatedResult<VaccinationRecordItem>> {
  const where: Prisma.VaccinationRecordWhereInput = {};
  if (query.flockId) where.flockId = query.flockId;
  if (query.vaccineId) where.vaccineId = query.vaccineId;
  if (query.from || query.to) {
    where.administeredDate = {};
    if (query.from) where.administeredDate.gte = parseUtcDate(query.from);
    if (query.to) where.administeredDate.lte = parseUtcDate(query.to);
  }

  const [total, rows] = await Promise.all([
    prisma.vaccinationRecord.count({ where }),
    prisma.vaccinationRecord.findMany({
      where,
      include: {
        flock: { select: { reference: true, name: true } },
        house: { select: { code: true } },
        vaccine: { select: { code: true, name: true } },
        administeredBy: { select: { fullName: true } },
      },
      orderBy: [{ administeredDate: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toRecordItem),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function recordVaccination(
  input: RecordVaccinationInput,
  actorId: number,
  ip?: string,
): Promise<{ record: VaccinationRecordItem; deduplicated: boolean }> {
  if (input.expiryDate < input.administeredDate) {
    throw badRequest('Cannot administer an expired vaccine batch.');
  }

  const include = {
    flock: { select: { reference: true, name: true } },
    house: { select: { code: true } },
    vaccine: { select: { code: true, name: true } },
    administeredBy: { select: { fullName: true } },
  } as const;

  let result: { record: RecordRow; deduplicated: boolean };

  try {
    result = await prisma.$transaction(async (tx) => {
      if (input.idempotencyKey) {
        const dup = await tx.vaccinationRecord.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include,
        });
        if (dup) return { record: dup, deduplicated: true };
      }

      const [flock, vaccine] = await Promise.all([
        tx.flock.findUnique({
          where: { id: input.flockId },
          select: { id: true, status: true, houseId: true, currentPopulation: true, reference: true },
        }),
        tx.vaccine.findUnique({
          where: { id: input.vaccineId },
          select: { id: true, isActive: true, code: true },
        }),
      ]);

      if (!flock) throw notFound('Flock not found.');
      if (flock.status !== 'ACTIVE') throw badRequest('Vaccinations can only be recorded for active flocks.');
      if (!vaccine) throw notFound('Vaccine not found.');
      if (!vaccine.isActive && !input.scheduleId) {
        throw badRequest(`Vaccine ${vaccine.code} is inactive.`);
      }

      if (input.birdsCovered + input.birdsMissed > flock.currentPopulation) {
        throw badRequest(
          `Vaccinated + missed birds (${input.birdsCovered + input.birdsMissed}) cannot exceed flock population (${flock.currentPopulation}).`,
        );
      }

      if (input.scheduleId !== undefined) {
        const schedule = await tx.vaccinationSchedule.findUnique({
          where: { id: input.scheduleId },
          include: { record: { select: { id: true } } },
        });
        if (!schedule) throw notFound('Linked vaccination schedule not found.');
        if (schedule.flockId !== flock.id || schedule.vaccineId !== vaccine.id) {
          throw badRequest('Linked schedule does not match the selected flock and vaccine.');
        }
        if (schedule.status === 'COMPLETED' || schedule.record) {
          throw conflict('This vaccination schedule has already been completed.');
        }
        if (schedule.status === 'CANCELLED') {
          throw badRequest('Cannot record administration against a cancelled schedule.');
        }

        await tx.vaccinationSchedule.update({
          where: { id: schedule.id },
          data: { status: 'COMPLETED', updatedById: actorId },
        });
      }

      const created = await tx.vaccinationRecord.create({
        data: {
          scheduleId: input.scheduleId ?? null,
          flockId: flock.id,
          houseId: flock.houseId,
          vaccineId: vaccine.id,
          administeredDate: parseUtcDate(input.administeredDate),
          birdsCovered: input.birdsCovered,
          birdsMissed: input.birdsMissed,
          administrationMethod: input.administrationMethod,
          batchNumber: input.batchNumber,
          expiryDate: parseUtcDate(input.expiryDate),
          administeredById: actorId,
          veterinaryProfessional: input.veterinaryProfessional ?? null,
          dosageInstructions: input.dosageInstructions ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          notes: input.notes ?? null,
        },
        include,
      });

      return { record: created, deduplicated: false };
    });
  } catch (err) {
    if (isP2002(err) && input.idempotencyKey) {
      const dup = await prisma.vaccinationRecord.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include,
      });
      if (dup) return { record: toRecordItem(dup), deduplicated: true };
    }
    if (isP2002(err) && input.scheduleId) {
      throw conflict('This vaccination schedule already has an administration record.');
    }
    throw err;
  }

  if (!result.deduplicated) {
    await audit({
      userId: actorId,
      action: 'VACCINATION_RECORDED',
      entity: 'VaccinationRecord',
      entityId: result.record.id,
      detail: `flock=${result.record.flock.reference}, vaccine=${result.record.vaccine.code}, covered=${result.record.birdsCovered}, batch=${result.record.batchNumber}`,
      ipAddress: ip,
    });
  }

  return { record: toRecordItem(result.record), deduplicated: result.deduplicated };
}

export async function syncVaccinationReminders(actorId: number, ip?: string): Promise<{ createdCount: number }> {
  const now = new Date();
  const todayIso = formatIsoDate(now);
  const horizon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7));
  const horizonIso = formatIsoDate(horizon);

  const [schedules, recipients] = await Promise.all([
    prisma.vaccinationSchedule.findMany({
      where: {
        status: { in: ['SCHEDULED', 'POSTPONED'] },
        flock: { status: 'ACTIVE' },
      },
      include: {
        flock: { select: { reference: true } },
        vaccine: { select: { name: true } },
      },
    }),
    prisma.user.findMany({
      where: { status: 'ACTIVE', role: { in: ['ADMIN', 'MANAGER'] } },
      select: { id: true },
    }),
  ]);

  let createdCount = 0;

  for (const s of schedules) {
    const item = toScheduleItem(
      { ...s, flock: { reference: s.flock.reference, name: '' }, vaccine: { code: '', name: s.vaccine.name }, assignedTo: null },
      todayIso,
    );
    if (item.effectiveDate > horizonIso) continue;

    const isOverdue = item.effectiveDate < todayIso;
    const dedupeKey = `${isOverdue ? 'VAC_OVERDUE' : 'VAC_UPCOMING'}:${s.id}:${item.effectiveDate}`;
    const title = isOverdue
      ? `Overdue vaccination: ${s.flock.reference}`
      : `Upcoming vaccination: ${s.flock.reference}`;
    const body = `${s.vaccine.name} scheduled for ${item.effectiveDate}`;

    for (const u of recipients) {
      try {
        await prisma.notification.create({
          data: {
            userId: u.id,
            type: isOverdue ? 'VACCINATION_OVERDUE' : 'VACCINATION_UPCOMING',
            title,
            body,
            dedupeKey,
          },
        });
        createdCount += 1;
      } catch (err) {
        if (!isP2002(err)) throw err;
      }
    }
  }

  await audit({
    userId: actorId,
    action: 'VACCINATION_REMINDERS_SYNCED',
    entity: 'VaccinationSchedule',
    detail: `createdNotifications=${createdCount}`,
    ipAddress: ip,
  });

  return { createdCount };
}

export async function getVaccinationSummary(): Promise<VaccinationSummary> {
  const now = new Date();
  const todayIso = formatIsoDate(now);
  const recentCutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 14));

  const [schedulesRaw, recentRecordsRaw] = await Promise.all([
    prisma.vaccinationSchedule.findMany({
      where: { status: { in: ['SCHEDULED', 'POSTPONED'] } },
      include: {
        flock: { select: { reference: true, name: true } },
        vaccine: { select: { code: true, name: true } },
        assignedTo: { select: { fullName: true } },
      },
      orderBy: [{ scheduledDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.vaccinationRecord.findMany({
      where: { administeredDate: { gte: recentCutoff } },
      include: {
        flock: { select: { reference: true, name: true } },
        house: { select: { code: true } },
        vaccine: { select: { code: true, name: true } },
        administeredBy: { select: { fullName: true } },
      },
      orderBy: [{ administeredDate: 'desc' }, { id: 'desc' }],
      take: 10,
    }),
  ]);

  const schedules = schedulesRaw.map((s) => toScheduleItem(s, todayIso));
  const overdueSchedules = schedules.filter((s) => s.isOverdue);
  const postponedSchedules = schedules.filter((s) => s.status === 'POSTPONED');
  const upcomingSchedules = schedules.filter((s) => !s.isOverdue && s.status === 'SCHEDULED');

  return {
    generatedAt: now.toISOString(),
    upcomingCount: upcomingSchedules.length,
    overdueCount: overdueSchedules.length,
    postponedCount: postponedSchedules.length,
    completedRecentCount: recentRecordsRaw.length,
    upcomingSchedules: upcomingSchedules.slice(0, 8),
    overdueSchedules: overdueSchedules.slice(0, 8),
    postponedSchedules: postponedSchedules.slice(0, 8),
    recentRecords: recentRecordsRaw.map(toRecordItem),
  };
}
