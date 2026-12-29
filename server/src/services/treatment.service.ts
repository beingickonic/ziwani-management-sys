import {
  toMedicationBaseUnits,
  type CreateTreatmentInput,
  type MedicationBaseUnit,
  type PaginatedResult,
  type RecordTreatmentAdministrationInput,
  type TreatmentAdministrationItem,
  type TreatmentAdministrationSummaryItem,
  type TreatmentDetail,
  type TreatmentEventType,
  type TreatmentItem,
  type TreatmentLifecycleEventItem,
  type TreatmentListQuery,
  type TreatmentStatus,
  type TreatmentSummary,
  type UpdateTreatmentInput,
  type UpdateTreatmentStatusInput,
} from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import crypto from 'node:crypto';
import { HttpError, badRequest, conflict, notFound } from '../lib/httpError';
import { prisma } from '../lib/prisma';
import { redactSensitive } from '../lib/redact';
import { audit } from './audit.service';
import {
  deductMedicationForTreatmentInTx,
  isP2002,
  runWithLockRetry,
} from './medication.service';

function parseUtcDate(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T00:00:00.000Z`);
}

function formatIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function generateTreatmentReference(startDate: string): string {
  const compact = startDate.replace(/-/g, '');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `TRT-${compact}-${suffix}`;
}

const TREATMENT_INCLUDE = {
  flock: { select: { reference: true, name: true } },
  house: { select: { code: true, name: true } },
  incident: { select: { reference: true, title: true } },
  consultation: { select: { vetName: true } },
  medication: { select: { code: true, name: true, baseUnit: true } },
  responsibleUser: { select: { fullName: true } },
  recordedBy: { select: { fullName: true } },
} satisfies Prisma.TreatmentInclude;

type TreatmentRow = Prisma.TreatmentGetPayload<{ include: typeof TREATMENT_INCLUDE }>;

function toTreatmentItem(r: TreatmentRow): TreatmentItem {
  return {
    id: r.id,
    reference: r.reference,
    flockId: r.flockId,
    flockReference: r.flock.reference,
    flockName: r.flock.name,
    houseId: r.houseId,
    houseCode: r.house.code,
    houseName: r.house.name,
    incidentId: r.incidentId,
    incidentReference: r.incident?.reference ?? null,
    incidentTitle: r.incident?.title ?? null,
    consultationId: r.consultationId,
    consultationVetName: r.consultation?.vetName ?? null,
    medicationId: r.medicationId,
    medicationCode: r.medication.code,
    medicationName: r.medication.name,
    medicationBaseUnit: r.medication.baseUnit as MedicationBaseUnit,
    reason: r.reason,
    vetInstructionSource: r.vetInstructionSource,
    prescribingVet: r.prescribingVet,
    startDate: formatIsoDate(r.startDate),
    endDate: r.endDate ? formatIsoDate(r.endDate) : null,
    dosageInstructions: r.dosageInstructions,
    administrationMethod: r.administrationMethod,
    frequency: r.frequency,
    responsibleUserId: r.responsibleUserId,
    responsibleUserName: r.responsibleUser.fullName,
    status: r.status as TreatmentStatus,
    statusReason: r.statusReason,
    notes: r.notes,
    recordedById: r.recordedById,
    recordedByName: r.recordedBy.fullName,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

type AuditRow = Prisma.AuditLogGetPayload<{
  include: { user: { select: { fullName: true } } };
}>;

function toLifecycleEventItem(r: AuditRow): TreatmentLifecycleEventItem {
  return {
    id: r.id,
    action: r.action,
    detail: r.detail,
    actorName: r.user?.fullName ?? 'System',
    createdAt: r.createdAt.toISOString(),
  };
}

const ALLOWED_TRANSITIONS: Record<TreatmentStatus, TreatmentStatus[]> = {
  PLANNED: ['ACTIVE', 'DISCONTINUED'],
  ACTIVE: ['COMPLETED', 'DISCONTINUED'],
  COMPLETED: [],
  DISCONTINUED: [],
};

export async function listTreatments(query: TreatmentListQuery): Promise<PaginatedResult<TreatmentItem>> {
  const where: Prisma.TreatmentWhereInput = {
    ...(query.flockId ? { flockId: query.flockId } : {}),
    ...(query.medicationId ? { medicationId: query.medicationId } : {}),
    ...(query.incidentId ? { incidentId: query.incidentId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.from || query.to
      ? {
          startDate: {
            ...(query.from ? { gte: parseUtcDate(query.from) } : {}),
            ...(query.to ? { lte: parseUtcDate(query.to) } : {}),
          },
        }
      : {}),
    ...(query.search
      ? {
          OR: [
            { reference: { contains: query.search, mode: 'insensitive' } },
            { reason: { contains: query.search, mode: 'insensitive' } },
            { vetInstructionSource: { contains: query.search, mode: 'insensitive' } },
            { prescribingVet: { contains: query.search, mode: 'insensitive' } },
            { flock: { reference: { contains: query.search, mode: 'insensitive' } } },
            { medication: { name: { contains: query.search, mode: 'insensitive' } } },
            { medication: { code: { contains: query.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const orderBy: Prisma.TreatmentOrderByWithRelationInput[] =
    query.sortBy === 'reference'
      ? [{ reference: query.sortDir }, { id: 'desc' }]
      : query.sortBy === 'status'
        ? [{ status: query.sortDir }, { startDate: 'desc' }, { id: 'desc' }]
        : query.sortBy === 'createdAt'
          ? [{ createdAt: query.sortDir }, { id: 'desc' }]
          : [{ startDate: query.sortDir }, { id: 'desc' }];

  const [total, rows] = await Promise.all([
    prisma.treatment.count({ where }),
    prisma.treatment.findMany({
      where,
      include: TREATMENT_INCLUDE,
      orderBy,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toTreatmentItem),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

const ADMIN_INCLUDE = {
  treatment: {
    select: {
      medication: { select: { code: true, name: true, baseUnit: true } },
    },
  },
  batch: { select: { batchNumber: true, expiryDate: true } },
  administeredBy: { select: { fullName: true } },
  recordedBy: { select: { fullName: true } },
} satisfies Prisma.TreatmentAdministrationInclude;

type AdminRow = Prisma.TreatmentAdministrationGetPayload<{ include: typeof ADMIN_INCLUDE }>;

function toAdministrationItem(r: AdminRow): TreatmentAdministrationItem {
  return {
    id: r.id,
    treatmentId: r.treatmentId,
    eventType: r.eventType as TreatmentEventType,
    eventDate: formatIsoDate(r.eventDate),
    birdsAdministered: r.birdsAdministered,
    administrationMethod: r.administrationMethod,
    quantityIssuedUnits: r.quantityIssuedUnits,
    displayQuantity: r.displayQuantity,
    displayUnit: r.displayUnit,
    batchId: r.batchId,
    batchNumber: r.batch?.batchNumber ?? null,
    batchExpiryDate: r.batch ? formatIsoDate(r.batch.expiryDate) : null,
    medicationCode: r.treatment.medication.code,
    medicationName: r.treatment.medication.name,
    medicationBaseUnit: r.treatment.medication.baseUnit as MedicationBaseUnit,
    stockMovementId: r.stockMovementId,
    idempotencyKey: r.idempotencyKey,
    detail: r.detail,
    notes: r.notes,
    administeredById: r.administeredById,
    administeredByName: r.administeredBy?.fullName ?? null,
    recordedById: r.recordedById,
    recordedByName: r.recordedBy.fullName,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function getTreatmentById(id: number): Promise<TreatmentDetail> {
  const [treatment, auditRows, adminRows] = await Promise.all([
    prisma.treatment.findUnique({ where: { id }, include: TREATMENT_INCLUDE }),
    prisma.auditLog.findMany({
      where: { entity: 'Treatment', entityId: String(id) },
      include: { user: { select: { fullName: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    }),
    prisma.treatmentAdministration.findMany({
      where: { treatmentId: id },
      include: ADMIN_INCLUDE,
      orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
    }),
  ]);

  if (!treatment) throw notFound('Treatment record not found.');

  return {
    treatment: toTreatmentItem(treatment),
    events: auditRows.map(toLifecycleEventItem),
    administrations: adminRows.map(toAdministrationItem),
  };
}

export async function listTreatmentAdministrations(treatmentId: number): Promise<TreatmentAdministrationItem[]> {
  const exists = await prisma.treatment.findUnique({ where: { id: treatmentId }, select: { id: true } });
  if (!exists) throw notFound('Treatment record not found.');

  const rows = await prisma.treatmentAdministration.findMany({
    where: { treatmentId },
    include: ADMIN_INCLUDE,
    orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
  });

  return rows.map(toAdministrationItem);
}

function assertIdempotencyPayloadMatches(
  existing: AdminRow,
  treatmentId: number,
  input: RecordTreatmentAdministrationInput,
): void {
  if (existing.treatmentId !== treatmentId) {
    throw new HttpError(409, 'Idempotency key already used for a different treatment.', {
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  }

  let expectedBaseUnits: number;
  try {
    expectedBaseUnits = toMedicationBaseUnits(
      input.quantity,
      input.unit,
      existing.treatment.medication.baseUnit as MedicationBaseUnit,
    );
  } catch {
    throw new HttpError(409, 'Idempotency key already used with incompatible medication unit or quantity.', {
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  }

  const sameBatch = existing.batchId === input.batchId;
  const sameQty = existing.quantityIssuedUnits === expectedBaseUnits;
  const sameBirds = existing.birdsAdministered === input.birdsAdministered;
  const sameDate = formatIsoDate(existing.eventDate) === input.eventDate;
  const sameMethod =
    input.administrationMethod === undefined || existing.administrationMethod === input.administrationMethod;

  if (!sameBatch || !sameQty || !sameBirds || !sameDate || !sameMethod) {
    throw new HttpError(409, 'Idempotency key already used for a different medication administration payload.', {
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  }
}

export async function recordTreatmentAdministration(
  treatmentId: number,
  input: RecordTreatmentAdministrationInput,
  actorId: number,
  ip?: string,
): Promise<{ administration: TreatmentAdministrationItem; deduplicated: boolean }> {
  let outcome: { administration: AdminRow; treatmentRef: string; flockRef: string; deduplicated: boolean };

  try {
    outcome = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        const dup = await tx.treatmentAdministration.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: ADMIN_INCLUDE,
        });
        if (dup) {
          assertIdempotencyPayloadMatches(dup, treatmentId, input);
          return {
            administration: dup,
            treatmentRef: '',
            flockRef: '',
            deduplicated: true,
          };
        }

        const treatment = await tx.treatment.findUnique({
          where: { id: treatmentId },
          include: {
            flock: true,
            medication: true,
          },
        });
        if (!treatment) throw notFound('Treatment record not found.');
        if (treatment.status !== 'ACTIVE') {
          throw badRequest(`Cannot administer medication for a treatment in ${treatment.status} status.`);
        }
        if (treatment.flock.status !== 'ACTIVE') {
          throw badRequest(`Flock ${treatment.flock.reference} is ${treatment.flock.status} and cannot receive administrations.`);
        }
        if (input.birdsAdministered > treatment.flock.currentPopulation) {
          throw badRequest(
            `Birds administered (${input.birdsAdministered}) cannot exceed active flock population (${treatment.flock.currentPopulation}).`,
          );
        }

        const startIso = formatIsoDate(treatment.startDate);
        if (input.eventDate < startIso) {
          throw badRequest(`Administration date (${input.eventDate}) cannot precede treatment start date (${startIso}).`);
        }

        const administeredById = input.administeredById ?? actorId;
        if (administeredById !== actorId) {
          const staff = await tx.user.findUnique({ where: { id: administeredById } });
          if (!staff || staff.status !== 'ACTIVE') {
            throw badRequest('Administering staff member must be an active user.');
          }
        }

        const deduction = await deductMedicationForTreatmentInTx(tx, {
          medicationId: treatment.medicationId,
          batchId: input.batchId,
          quantity: input.quantity,
          unit: input.unit,
          movementDate: input.eventDate,
          treatmentId: treatment.id,
          referenceNo: treatment.reference,
          idempotencyKey: `trt-admin:${input.idempotencyKey}`,
          reason: `Treatment ${treatment.reference} administration (${input.birdsAdministered} birds)`,
          notes: input.notes ?? null,
          actorId,
        });

        const method = input.administrationMethod ?? treatment.administrationMethod;
        const detail =
          input.detail ??
          `Administered ${deduction.displayQuantity} ${deduction.displayUnit} (${deduction.medicationCode}, batch ${deduction.batchNumber}) to ${input.birdsAdministered} birds via ${method}.`;

        const created = await tx.treatmentAdministration.create({
          data: {
            treatmentId: treatment.id,
            eventType: 'ADMINISTERED',
            eventDate: parseUtcDate(input.eventDate),
            birdsAdministered: input.birdsAdministered,
            administrationMethod: method,
            quantityIssuedUnits: deduction.baseUnits,
            displayQuantity: deduction.displayQuantity,
            displayUnit: deduction.displayUnit,
            batchId: deduction.batchId,
            stockMovementId: deduction.movementId,
            idempotencyKey: input.idempotencyKey,
            detail,
            notes: input.notes ?? null,
            administeredById,
            recordedById: actorId,
          },
          include: ADMIN_INCLUDE,
        });

        return {
          administration: created,
          treatmentRef: treatment.reference,
          flockRef: treatment.flock.reference,
          deduplicated: false,
        };
      }),
    );
  } catch (err) {
    if (isP2002(err)) {
      const dup = await prisma.treatmentAdministration.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: ADMIN_INCLUDE,
      });
      if (dup) {
        assertIdempotencyPayloadMatches(dup, treatmentId, input);
        return { administration: toAdministrationItem(dup), deduplicated: true };
      }
    }
    throw err;
  }

  if (!outcome.deduplicated) {
    try {
      await audit({
        userId: actorId,
        action: 'TREATMENT_ADMINISTERED',
        entity: 'Treatment',
        entityId: treatmentId,
        detail: `adminId=${outcome.administration.id}, ref=${outcome.treatmentRef}, flock=${outcome.flockRef}, birds=${outcome.administration.birdsAdministered}, batch=${outcome.administration.batch?.batchNumber}, qty=${outcome.administration.displayQuantity} ${outcome.administration.displayUnit}, movementId=${outcome.administration.stockMovementId}, actorId=${actorId}`,
        ipAddress: ip,
      });
    } catch (auditErr) {
      console.error('[audit] Failed to record TREATMENT_ADMINISTERED audit log after commit:', {
        treatmentId,
        administrationId: outcome.administration.id,
        movementId: outcome.administration.stockMovementId,
        actorId,
        error: redactSensitive(auditErr instanceof Error ? auditErr.message : String(auditErr)),
      });
    }
  }

  return {
    administration: toAdministrationItem(outcome.administration),
    deduplicated: outcome.deduplicated,
  };
}

export async function listTreatmentEvents(treatmentId: number): Promise<TreatmentLifecycleEventItem[]> {
  const exists = await prisma.treatment.findUnique({ where: { id: treatmentId }, select: { id: true } });
  if (!exists) throw notFound('Treatment record not found.');

  const auditRows = await prisma.auditLog.findMany({
    where: { entity: 'Treatment', entityId: String(treatmentId) },
    include: { user: { select: { fullName: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });

  return auditRows.map(toLifecycleEventItem);
}

export async function createTreatment(
  input: CreateTreatmentInput,
  actorId: number,
  ip?: string,
): Promise<TreatmentItem> {
  const responsibleUserId = input.responsibleUserId ?? actorId;

  const [flock, med, responsibleUser] = await Promise.all([
    prisma.flock.findUnique({ where: { id: input.flockId } }),
    prisma.medication.findUnique({ where: { id: input.medicationId } }),
    prisma.user.findUnique({ where: { id: responsibleUserId } }),
  ]);

  if (!flock) throw notFound('Selected flock not found.');
  if (flock.status !== 'ACTIVE') {
    throw badRequest(`Flock ${flock.reference} is ${flock.status} and cannot receive new treatment plans.`);
  }
  if (!med) throw notFound('Selected medication not found.');
  if (!med.isActive) {
    throw badRequest(`Medication ${med.code} (${med.name}) is inactive and cannot be assigned to new treatments.`);
  }
  if (!responsibleUser || responsibleUser.status !== 'ACTIVE') {
    throw badRequest('Responsible staff member must be an active user.');
  }

  if (input.incidentId !== undefined) {
    const incident = await prisma.healthIncident.findUnique({ where: { id: input.incidentId } });
    if (!incident) throw notFound('Related health incident not found.');
    if (incident.flockId !== flock.id) {
      throw badRequest('Selected health incident does not belong to the chosen flock.');
    }
  }

  if (input.consultationId !== undefined) {
    const consultation = await prisma.veterinaryConsultation.findUnique({ where: { id: input.consultationId } });
    if (!consultation) throw notFound('Related veterinary consultation not found.');
    if (consultation.flockId !== flock.id) {
      throw badRequest('Selected veterinary consultation does not belong to the chosen flock.');
    }
  }

  const reference = input.reference ?? generateTreatmentReference(input.startDate);
  const duplicate = await prisma.treatment.findUnique({ where: { reference } });
  if (duplicate) throw conflict(`Treatment reference ${reference} already exists.`);

  const created = await prisma.treatment.create({
    data: {
      reference,
      flockId: flock.id,
      houseId: flock.houseId,
      incidentId: input.incidentId ?? null,
      consultationId: input.consultationId ?? null,
      medicationId: med.id,
      reason: input.reason,
      vetInstructionSource: input.vetInstructionSource,
      prescribingVet: input.prescribingVet ?? null,
      startDate: parseUtcDate(input.startDate),
      endDate: input.endDate ? parseUtcDate(input.endDate) : null,
      dosageInstructions: input.dosageInstructions,
      administrationMethod: input.administrationMethod,
      frequency: input.frequency,
      responsibleUserId,
      status: input.status,
      notes: input.notes ?? null,
      recordedById: actorId,
    },
    include: TREATMENT_INCLUDE,
  });

  await audit({
    userId: actorId,
    action: 'TREATMENT_CREATED',
    entity: 'Treatment',
    entityId: created.id,
    detail: `ref=${created.reference}, flock=${created.flock.reference}, med=${created.medication.code}, status=${created.status}`,
    ipAddress: ip,
  });

  return toTreatmentItem(created);
}

export async function updateTreatment(
  id: number,
  input: UpdateTreatmentInput,
  actorId: number,
  ip?: string,
): Promise<TreatmentItem> {
  const existing = await prisma.treatment.findUnique({ where: { id } });
  if (!existing) throw notFound('Treatment record not found.');

  if (existing.status === 'COMPLETED' || existing.status === 'DISCONTINUED') {
    throw badRequest(`Cannot edit a treatment in ${existing.status} status.`);
  }

  if (input.startDate !== undefined && existing.status !== 'PLANNED') {
    const currentStart = formatIsoDate(existing.startDate);
    if (input.startDate !== currentStart) {
      throw badRequest('Start date cannot be modified once a treatment is In progress.');
    }
  }

  const effectiveStart = input.startDate ?? formatIsoDate(existing.startDate);
  const effectiveEnd =
    input.endDate === undefined
      ? existing.endDate
        ? formatIsoDate(existing.endDate)
        : null
      : input.endDate;

  if (effectiveEnd !== null && effectiveEnd < effectiveStart) {
    throw badRequest('Treatment end date cannot be earlier than start date.');
  }

  if (input.responsibleUserId !== undefined) {
    const user = await prisma.user.findUnique({ where: { id: input.responsibleUserId } });
    if (!user || user.status !== 'ACTIVE') {
      throw badRequest('Responsible staff member must be an active user.');
    }
  }

  const changedFields: string[] = [];
  if (input.reason !== undefined && input.reason !== existing.reason) changedFields.push('reason');
  if (input.vetInstructionSource !== undefined && input.vetInstructionSource !== existing.vetInstructionSource) {
    changedFields.push('vetInstructionSource');
  }
  if (input.prescribingVet !== undefined) changedFields.push('prescribingVet');
  if (input.startDate !== undefined && input.startDate !== formatIsoDate(existing.startDate)) {
    changedFields.push('startDate');
  }
  if (input.endDate !== undefined) changedFields.push('endDate');
  if (input.dosageInstructions !== undefined && input.dosageInstructions !== existing.dosageInstructions) {
    changedFields.push('dosageInstructions');
  }
  if (input.administrationMethod !== undefined && input.administrationMethod !== existing.administrationMethod) {
    changedFields.push('administrationMethod');
  }
  if (input.frequency !== undefined && input.frequency !== existing.frequency) changedFields.push('frequency');
  if (input.responsibleUserId !== undefined && input.responsibleUserId !== existing.responsibleUserId) {
    changedFields.push('responsibleUserId');
  }
  if (input.notes !== undefined) changedFields.push('notes');

  const updated = await prisma.treatment.update({
    where: { id },
    data: {
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
      ...(input.vetInstructionSource !== undefined ? { vetInstructionSource: input.vetInstructionSource } : {}),
      ...(input.prescribingVet !== undefined ? { prescribingVet: input.prescribingVet } : {}),
      ...(input.startDate !== undefined ? { startDate: parseUtcDate(input.startDate) } : {}),
      ...(input.endDate !== undefined
        ? { endDate: input.endDate ? parseUtcDate(input.endDate) : null }
        : {}),
      ...(input.dosageInstructions !== undefined ? { dosageInstructions: input.dosageInstructions } : {}),
      ...(input.administrationMethod !== undefined ? { administrationMethod: input.administrationMethod } : {}),
      ...(input.frequency !== undefined ? { frequency: input.frequency } : {}),
      ...(input.responsibleUserId !== undefined ? { responsibleUserId: input.responsibleUserId } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    },
    include: TREATMENT_INCLUDE,
  });

  await audit({
    userId: actorId,
    action: 'TREATMENT_UPDATED',
    entity: 'Treatment',
    entityId: updated.id,
    detail: `ref=${updated.reference}, fields=${changedFields.join(',') || 'none'}`,
    ipAddress: ip,
  });

  return toTreatmentItem(updated);
}

export async function updateTreatmentStatus(
  id: number,
  input: UpdateTreatmentStatusInput,
  actorId: number,
  ip?: string,
): Promise<TreatmentItem> {
  const existing = await prisma.treatment.findUnique({ where: { id } });
  if (!existing) throw notFound('Treatment record not found.');

  const currentStatus = existing.status as TreatmentStatus;
  if (currentStatus === input.status) {
    throw badRequest(`Treatment is already in ${currentStatus} status.`);
  }

  const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];
  if (!allowed.includes(input.status)) {
    throw badRequest(`Cannot transition treatment from ${currentStatus} to ${input.status}.`);
  }

  if (input.endDate && input.endDate < formatIsoDate(existing.startDate)) {
    throw badRequest('Treatment end date cannot be earlier than start date.');
  }

  const updated = await prisma.treatment.update({
    where: { id },
    data: {
      status: input.status,
      statusReason: input.statusReason ?? null,
      ...(input.endDate !== undefined ? { endDate: parseUtcDate(input.endDate) } : {}),
    },
    include: TREATMENT_INCLUDE,
  });

  const auditAction =
    input.status === 'ACTIVE'
      ? 'TREATMENT_STARTED'
      : input.status === 'COMPLETED'
        ? 'TREATMENT_COMPLETED'
        : 'TREATMENT_DISCONTINUED';

  await audit({
    userId: actorId,
    action: auditAction,
    entity: 'Treatment',
    entityId: updated.id,
    detail: `ref=${updated.reference}, ${currentStatus}->${updated.status}${input.statusReason ? `, reason=${input.statusReason}` : ''}`,
    ipAddress: ip,
  });

  return toTreatmentItem(updated);
}

const SUMMARY_ADMIN_INCLUDE = {
  treatment: {
    select: {
      reference: true,
      flockId: true,
      flock: { select: { reference: true } },
      house: { select: { code: true } },
      medication: { select: { code: true, name: true, baseUnit: true } },
    },
  },
  batch: { select: { batchNumber: true, expiryDate: true } },
  administeredBy: { select: { fullName: true } },
  recordedBy: { select: { fullName: true } },
} satisfies Prisma.TreatmentAdministrationInclude;

export async function getTreatmentSummary(days = 30): Promise<TreatmentSummary> {
  const now = new Date();
  const todayIso = formatIsoDate(now);
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1)));

  const [statusGroups, openTreatmentsRaw, administrationsInPeriodCount, recentAdminsRaw] = await Promise.all([
    prisma.treatment.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.treatment.findMany({
      where: { status: { in: ['PLANNED', 'ACTIVE'] } },
      include: TREATMENT_INCLUDE,
      orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.treatmentAdministration.count({
      where: { eventDate: { gte: cutoff } },
    }),
    prisma.treatmentAdministration.findMany({
      take: 8,
      orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
      include: SUMMARY_ADMIN_INCLUDE,
    }),
  ]);

  const countsByStatus: Record<TreatmentStatus, number> = {
    PLANNED: 0,
    ACTIVE: 0,
    COMPLETED: 0,
    DISCONTINUED: 0,
  };
  for (const g of statusGroups) {
    if (g.status in countsByStatus) {
      countsByStatus[g.status as TreatmentStatus] = g._count._all;
    }
  }

  const openTreatments = openTreatmentsRaw.map(toTreatmentItem);
  const overdueTreatments = openTreatments.filter((t) => t.endDate !== null && t.endDate < todayIso);
  const upcomingTreatments = openTreatments.filter((t) => t.endDate === null || t.endDate >= todayIso);

  const recentAdministrations: TreatmentAdministrationSummaryItem[] = recentAdminsRaw.map((r) => ({
    ...toAdministrationItem(r),
    treatmentReference: r.treatment.reference,
    flockId: r.treatment.flockId,
    flockReference: r.treatment.flock.reference,
    houseCode: r.treatment.house.code,
  }));

  return {
    generatedAt: now.toISOString(),
    periodDays: days,
    plannedCount: countsByStatus.PLANNED,
    activeCount: countsByStatus.ACTIVE,
    completedCount: countsByStatus.COMPLETED,
    discontinuedCount: countsByStatus.DISCONTINUED,
    overdueCount: overdueTreatments.length,
    administrationsInPeriodCount,
    upcomingTreatments: upcomingTreatments.slice(0, 8),
    overdueTreatments: overdueTreatments.slice(0, 8),
    recentAdministrations,
  };
}
