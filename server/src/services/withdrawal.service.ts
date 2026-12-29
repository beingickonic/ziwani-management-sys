import {
  calculateWithdrawalEndDate,
  isDateWithdrawalRestricted,
  type AmendWithdrawalRestrictionInput,
  type ClearWithdrawalRestrictionInput,
  type CreateWithdrawalRestrictionInput,
  type PaginatedResult,
  type WithdrawalEligibilityResult,
  type WithdrawalListQuery,
  type WithdrawalRestrictionItem,
  type WithdrawalRestrictionType,
  type WithdrawalStatus,
  type WithdrawalSummary,
  type WithdrawalSummaryItem,
} from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { lockRowById } from '../lib/pgLocks';
import { prisma } from '../lib/prisma';
import { redactSensitive } from '../lib/redact';
import { audit } from './audit.service';
import { isP2002, runWithLockRetry } from './medication.service';

function parseUtcDate(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T00:00:00.000Z`);
}

function formatIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function assertValidCalendarDate(yyyyMmDd: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDd)) {
    throw badRequest('Date must be in YYYY-MM-DD format.');
  }
  const dt = parseUtcDate(yyyyMmDd);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== yyyyMmDd) {
    throw badRequest(`Invalid calendar date: ${yyyyMmDd}.`);
  }
}

const WITHDRAWAL_INCLUDE = {
  flock: { select: { reference: true, name: true } },
  treatment: { select: { reference: true } },
  administration: { select: { eventDate: true } },
  medication: { select: { code: true, name: true } },
  responsibleUser: { select: { fullName: true } },
  recordedBy: { select: { fullName: true } },
  clearedBy: { select: { fullName: true } },
} satisfies Prisma.WithdrawalRestrictionInclude;

type WithdrawalRow = Prisma.WithdrawalRestrictionGetPayload<{ include: typeof WITHDRAWAL_INCLUDE }>;

function toWithdrawalItem(r: WithdrawalRow): WithdrawalRestrictionItem {
  const rType = r.restrictionType as WithdrawalRestrictionType;
  const withdrawalDays = rType === 'EGG' ? r.eggWithdrawalDays : r.meatWithdrawalDays;
  const endDateObj = rType === 'EGG' ? r.eggRestrictionEndDate : r.meatRestrictionEndDate;
  return {
    id: r.id,
    flockId: r.flockId,
    flockReference: r.flock.reference,
    flockName: r.flock.name,
    treatmentId: r.treatmentId,
    treatmentReference: r.treatment?.reference ?? null,
    administrationId: r.administrationId,
    administrationDate: r.administration ? formatIsoDate(r.administration.eventDate) : null,
    medicationId: r.medicationId,
    medicationCode: r.medication.code,
    medicationName: r.medication.name,
    restrictionType: rType,
    withdrawalDays,
    restrictionEndDate: endDateObj ? formatIsoDate(endDateObj) : null,
    instructionSource: r.instructionSource,
    prescribingVet: r.prescribingVet,
    startDate: formatIsoDate(r.startDate),
    lastAdministrationDate: formatIsoDate(r.lastAdministrationDate),
    eggWithdrawalDays: r.eggWithdrawalDays,
    meatWithdrawalDays: r.meatWithdrawalDays,
    eggRestrictionEndDate: r.eggRestrictionEndDate ? formatIsoDate(r.eggRestrictionEndDate) : null,
    meatRestrictionEndDate: r.meatRestrictionEndDate ? formatIsoDate(r.meatRestrictionEndDate) : null,
    vetInstructions: r.vetInstructions,
    responsibleUserId: r.responsibleUserId,
    responsibleUserName: r.responsibleUser.fullName,
    status: r.status as WithdrawalStatus,
    supersedesRestrictionId: r.supersedesRestrictionId,
    amendmentReason: r.amendmentReason,
    clearedAt: r.clearedAt ? r.clearedAt.toISOString() : null,
    clearedById: r.clearedById,
    clearedByName: r.clearedBy?.fullName ?? null,
    clearanceReason: r.clearanceReason,
    clearanceEvidenceSource: r.clearanceEvidenceSource,
    notes: r.notes,
    recordedById: r.recordedById,
    recordedByName: r.recordedBy.fullName,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

async function safeAudit(event: Parameters<typeof audit>[0]): Promise<void> {
  try {
    await audit(event);
  } catch (err) {
    console.error(`[audit] Failed to record ${event.action}:`, {
      entity: event.entity,
      entityId: event.entityId,
      userId: event.userId,
      error: redactSensitive(err instanceof Error ? err.message : String(err)),
    });
  }
}

export async function createWithdrawalRestrictions(
  input: CreateWithdrawalRestrictionInput,
  actorId: number,
  ip?: string,
): Promise<{ restrictions: WithdrawalRestrictionItem[]; zeroDaySkipped: boolean }> {
  const targets: Array<{ type: WithdrawalRestrictionType; days: number }> = [];
  if (input.restrictionType !== undefined) {
    targets.push({ type: input.restrictionType, days: input.withdrawalDays ?? 0 });
  } else {
    if (input.eggWithdrawalDays !== undefined) {
      targets.push({ type: 'EGG', days: input.eggWithdrawalDays });
    }
    if (input.meatWithdrawalDays !== undefined) {
      targets.push({ type: 'MEAT', days: input.meatWithdrawalDays });
    }
  }

  const nonZeroTargets = targets.filter((t) => t.days > 0);

  let createdRows: WithdrawalRow[] = [];
  try {
    createdRows = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        const admin = await tx.treatmentAdministration.findUnique({
          where: { id: input.administrationId },
          include: {
            treatment: {
              include: {
                flock: { select: { id: true, reference: true } },
                medication: { select: { id: true, code: true } },
              },
            },
          },
        });
        if (!admin) throw notFound('Medication administration record not found.');
        if (admin.eventType !== 'ADMINISTERED') {
          throw badRequest('Withdrawal restrictions must link to an ADMINISTERED medication record.');
        }
        if (admin.treatmentId !== input.treatmentId) {
          throw badRequest('Selected administration does not belong to the specified treatment.');
        }
        if (admin.treatment.flockId !== input.flockId) {
          throw badRequest('Selected treatment does not belong to the specified flock.');
        }
        if (admin.treatment.medicationId !== input.medicationId) {
          throw badRequest('Selected treatment does not use the specified medication.');
        }

        if (nonZeroTargets.length === 0) {
          return [];
        }

        // Serialize concurrent withdrawal creation for the same administration under READ COMMITTED.
        await lockRowById(tx, 'TreatmentAdministration', admin.id);

        const adminDateIso = formatIsoDate(admin.eventDate);
        const rows: WithdrawalRow[] = [];

        for (const target of nonZeroTargets) {
          const existingActive = await tx.withdrawalRestriction.findFirst({
            where: {
              administrationId: admin.id,
              restrictionType: target.type,
              status: 'ACTIVE',
            },
          });
          if (existingActive) {
            throw conflict(
              `An ACTIVE ${target.type} withdrawal restriction already exists for administration #${admin.id}.`,
            );
          }

          const endDateIso = calculateWithdrawalEndDate(adminDateIso, target.days);
          if (!endDateIso) continue;
          const endDate = parseUtcDate(endDateIso);

          const created = await tx.withdrawalRestriction.create({
            data: {
              flockId: input.flockId,
              treatmentId: input.treatmentId,
              administrationId: admin.id,
              medicationId: input.medicationId,
              restrictionType: target.type,
              instructionSource: input.instructionSource,
              prescribingVet: input.prescribingVet ?? null,
              startDate: admin.eventDate,
              lastAdministrationDate: admin.eventDate,
              eggWithdrawalDays: target.type === 'EGG' ? target.days : 0,
              meatWithdrawalDays: target.type === 'MEAT' ? target.days : 0,
              eggRestrictionEndDate: target.type === 'EGG' ? endDate : null,
              meatRestrictionEndDate: target.type === 'MEAT' ? endDate : null,
              vetInstructions: input.vetInstructions,
              responsibleUserId: actorId,
              status: 'ACTIVE',
              notes: input.notes ?? null,
              recordedById: actorId,
            },
            include: WITHDRAWAL_INCLUDE,
          });
          rows.push(created);
        }

        return rows;
      }),
    );
  } catch (err) {
    if (isP2002(err)) {
      throw conflict('An ACTIVE withdrawal restriction already exists for this administration and category.');
    }
    throw err;
  }

  for (const r of createdRows) {
    const days = r.restrictionType === 'EGG' ? r.eggWithdrawalDays : r.meatWithdrawalDays;
    const endIso =
      r.restrictionType === 'EGG' && r.eggRestrictionEndDate
        ? formatIsoDate(r.eggRestrictionEndDate)
        : r.meatRestrictionEndDate
          ? formatIsoDate(r.meatRestrictionEndDate)
          : '';
    await safeAudit({
      userId: actorId,
      action: 'WITHDRAWAL_CREATED',
      entity: 'WithdrawalRestriction',
      entityId: r.id,
      detail: `restrictionId=${r.id}, type=${r.restrictionType}, adminId=${r.administrationId}, treatmentId=${r.treatmentId}, flockId=${r.flockId}, medicationId=${r.medicationId}, days=${days}, start=${formatIsoDate(r.startDate)}, end=${endIso}, source=${r.instructionSource}`,
      ipAddress: ip,
    });
  }

  return {
    restrictions: createdRows.map(toWithdrawalItem),
    zeroDaySkipped: nonZeroTargets.length === 0,
  };
}

export async function listWithdrawals(query: WithdrawalListQuery): Promise<PaginatedResult<WithdrawalRestrictionItem>> {
  if (query.activeOnDate) {
    assertValidCalendarDate(query.activeOnDate);
  }

  const activeDate = query.activeOnDate ? parseUtcDate(query.activeOnDate) : undefined;

  const where: Prisma.WithdrawalRestrictionWhereInput = {
    ...(query.flockId ? { flockId: query.flockId } : {}),
    ...(query.treatmentId ? { treatmentId: query.treatmentId } : {}),
    ...(query.administrationId ? { administrationId: query.administrationId } : {}),
    ...(query.medicationId ? { medicationId: query.medicationId } : {}),
    ...(query.restrictionType ? { restrictionType: query.restrictionType } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(activeDate
      ? {
          status: 'ACTIVE',
          lastAdministrationDate: { lte: activeDate },
          OR: [
            { restrictionType: 'EGG', eggRestrictionEndDate: { gte: activeDate } },
            { restrictionType: 'MEAT', meatRestrictionEndDate: { gte: activeDate } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.withdrawalRestriction.count({ where }),
    prisma.withdrawalRestriction.findMany({
      where,
      include: WITHDRAWAL_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toWithdrawalItem),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getWithdrawalById(id: number): Promise<WithdrawalRestrictionItem> {
  const row = await prisma.withdrawalRestriction.findUnique({
    where: { id },
    include: WITHDRAWAL_INCLUDE,
  });
  if (!row) throw notFound('Withdrawal restriction not found.');
  return toWithdrawalItem(row);
}

export async function amendWithdrawalRestriction(
  id: number,
  input: AmendWithdrawalRestrictionInput,
  actorId: number,
  ip?: string,
): Promise<WithdrawalRestrictionItem> {
  const outcome = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      const existing = await tx.withdrawalRestriction.findUnique({ where: { id } });
      if (!existing) throw notFound('Withdrawal restriction not found.');
      if (existing.status !== 'ACTIVE') {
        throw conflict(`Cannot amend a withdrawal restriction in ${existing.status} status.`);
      }

      const supRes = await tx.withdrawalRestriction.updateMany({
        where: { id: existing.id, status: 'ACTIVE' },
        data: { status: 'SUPERSEDED' },
      });
      if (supRes.count === 0) {
        throw conflict('Withdrawal restriction was concurrently modified and is no longer ACTIVE.');
      }

      const rType = existing.restrictionType as WithdrawalRestrictionType;
      const lastAdminIso = formatIsoDate(existing.lastAdministrationDate);
      const endIso = calculateWithdrawalEndDate(lastAdminIso, input.withdrawalDays);
      if (!endIso) {
        throw badRequest('Amended withdrawal duration must be at least 1 day.');
      }
      const endDate = parseUtcDate(endIso);

      const replacement = await tx.withdrawalRestriction.create({
        data: {
          flockId: existing.flockId,
          treatmentId: existing.treatmentId,
          administrationId: existing.administrationId,
          medicationId: existing.medicationId,
          restrictionType: rType,
          instructionSource: input.instructionSource,
          prescribingVet: input.prescribingVet ?? existing.prescribingVet,
          startDate: existing.startDate,
          lastAdministrationDate: existing.lastAdministrationDate,
          eggWithdrawalDays: rType === 'EGG' ? input.withdrawalDays : 0,
          meatWithdrawalDays: rType === 'MEAT' ? input.withdrawalDays : 0,
          eggRestrictionEndDate: rType === 'EGG' ? endDate : null,
          meatRestrictionEndDate: rType === 'MEAT' ? endDate : null,
          vetInstructions: input.vetInstructions,
          responsibleUserId: actorId,
          status: 'ACTIVE',
          supersedesRestrictionId: existing.id,
          amendmentReason: input.amendmentReason,
          notes: input.notes ?? null,
          recordedById: actorId,
        },
        include: WITHDRAWAL_INCLUDE,
      });

      return { previous: existing, replacement };
    }),
  );

  const prev = outcome.previous;
  const rep = outcome.replacement;
  const repEndIso =
    rep.restrictionType === 'EGG' && rep.eggRestrictionEndDate
      ? formatIsoDate(rep.eggRestrictionEndDate)
      : rep.meatRestrictionEndDate
        ? formatIsoDate(rep.meatRestrictionEndDate)
        : '';

  await safeAudit({
    userId: actorId,
    action: 'WITHDRAWAL_SUPERSEDED',
    entity: 'WithdrawalRestriction',
    entityId: prev.id,
    detail: `previousRestrictionId=${prev.id}, replacementRestrictionId=${rep.id}, type=${rep.restrictionType}, adminId=${rep.administrationId}, treatmentId=${rep.treatmentId}, flockId=${rep.flockId}, medicationId=${rep.medicationId}, reason=${input.amendmentReason}, source=${input.instructionSource}`,
    ipAddress: ip,
  });

  await safeAudit({
    userId: actorId,
    action: 'WITHDRAWAL_CREATED',
    entity: 'WithdrawalRestriction',
    entityId: rep.id,
    detail: `restrictionId=${rep.id}, supersedesRestrictionId=${prev.id}, type=${rep.restrictionType}, adminId=${rep.administrationId}, treatmentId=${rep.treatmentId}, flockId=${rep.flockId}, medicationId=${rep.medicationId}, days=${input.withdrawalDays}, start=${formatIsoDate(rep.startDate)}, end=${repEndIso}, source=${rep.instructionSource}`,
    ipAddress: ip,
  });

  return toWithdrawalItem(rep);
}

export async function clearWithdrawalRestriction(
  id: number,
  input: ClearWithdrawalRestrictionInput,
  actorId: number,
  ip?: string,
): Promise<WithdrawalRestrictionItem> {
  const cleared = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      const existing = await tx.withdrawalRestriction.findUnique({ where: { id } });
      if (!existing) throw notFound('Withdrawal restriction not found.');
      if (existing.status !== 'ACTIVE') {
        throw conflict(`Cannot clear a withdrawal restriction in ${existing.status} status.`);
      }

      const res = await tx.withdrawalRestriction.updateMany({
        where: { id: existing.id, status: 'ACTIVE' },
        data: {
          status: 'CLEARED',
          clearedAt: new Date(),
          clearedById: actorId,
          clearanceReason: input.clearanceReason,
          clearanceEvidenceSource: input.clearanceEvidenceSource,
        },
      });
      if (res.count === 0) {
        throw conflict('Withdrawal restriction was concurrently modified and is no longer ACTIVE.');
      }

      return tx.withdrawalRestriction.findUniqueOrThrow({
        where: { id: existing.id },
        include: WITHDRAWAL_INCLUDE,
      });
    }),
  );

  const days = cleared.restrictionType === 'EGG' ? cleared.eggWithdrawalDays : cleared.meatWithdrawalDays;
  const endIso =
    cleared.restrictionType === 'EGG' && cleared.eggRestrictionEndDate
      ? formatIsoDate(cleared.eggRestrictionEndDate)
      : cleared.meatRestrictionEndDate
        ? formatIsoDate(cleared.meatRestrictionEndDate)
        : '';

  await safeAudit({
    userId: actorId,
    action: 'WITHDRAWAL_CLEARED',
    entity: 'WithdrawalRestriction',
    entityId: cleared.id,
    detail: `restrictionId=${cleared.id}, type=${cleared.restrictionType}, adminId=${cleared.administrationId}, treatmentId=${cleared.treatmentId}, flockId=${cleared.flockId}, medicationId=${cleared.medicationId}, days=${days}, start=${formatIsoDate(cleared.startDate)}, end=${endIso}, evidence=${input.clearanceEvidenceSource}, reason=${input.clearanceReason}`,
    ipAddress: ip,
  });

  return toWithdrawalItem(cleared);
}

export async function checkFlockWithdrawalEligibility(
  flockId: number,
  restrictionType: WithdrawalRestrictionType,
  checkDateIso: string,
): Promise<WithdrawalEligibilityResult> {
  if (!Number.isInteger(flockId) || flockId <= 0) {
    throw badRequest('Invalid flockId.');
  }
  if (restrictionType !== 'EGG' && restrictionType !== 'MEAT') {
    throw badRequest('Restriction type must be EGG or MEAT.');
  }
  assertValidCalendarDate(checkDateIso);

  const flock = await prisma.flock.findUnique({
    where: { id: flockId },
    select: { id: true, reference: true },
  });
  if (!flock) throw notFound('Flock not found.');

  const activeRows = await prisma.withdrawalRestriction.findMany({
    where: {
      flockId,
      restrictionType,
      status: 'ACTIVE',
    },
    include: WITHDRAWAL_INCLUDE,
    orderBy: [{ id: 'asc' }],
  });

  const blocking = activeRows
    .filter((row) => {
      const startIso = formatIsoDate(row.startDate);
      if (checkDateIso < startIso) return false;
      const endObj = restrictionType === 'EGG' ? row.eggRestrictionEndDate : row.meatRestrictionEndDate;
      const endIso = endObj ? formatIsoDate(endObj) : null;
      return isDateWithdrawalRestricted(checkDateIso, endIso);
    })
    .map(toWithdrawalItem);

  const eligible = blocking.length === 0;
  const explanation = eligible
    ? `Flock ${flock.reference} has no active ${restrictionType} withdrawal restrictions on ${checkDateIso}.`
    : `Flock ${flock.reference} is under ${blocking.length} active ${restrictionType} withdrawal restriction(s) on ${checkDateIso}.`;

  return {
    eligible,
    flockId: flock.id,
    flockReference: flock.reference,
    restrictionType,
    checkDate: checkDateIso,
    blockingRestrictions: blocking,
    explanation,
  };
}

function addDaysUtcIso(yyyyMmDd: string, days: number): string {
  const dt = parseUtcDate(yyyyMmDd);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatIsoDate(dt);
}

export async function getWithdrawalSummary(expiringSoonDays = 3): Promise<WithdrawalSummary> {
  const now = new Date();
  const referenceDate = formatIsoDate(now);
  const soonCutoffIso = addDaysUtcIso(referenceDate, expiringSoonDays);
  const recentCutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 14));

  const [activeRows, clearedRecentCount, supersededRecentCount] = await Promise.all([
    prisma.withdrawalRestriction.findMany({
      where: { status: 'ACTIVE' },
      include: WITHDRAWAL_INCLUDE,
      orderBy: [{ id: 'asc' }],
    }),
    prisma.withdrawalRestriction.count({
      where: { status: 'CLEARED', clearedAt: { gte: recentCutoff } },
    }),
    prisma.withdrawalRestriction.count({
      where: { status: 'SUPERSEDED', updatedAt: { gte: recentCutoff } },
    }),
  ]);

  const activeEggRestrictions: WithdrawalSummaryItem[] = [];
  const activeMeatRestrictions: WithdrawalSummaryItem[] = [];
  const expiringSoonRestrictions: WithdrawalSummaryItem[] = [];
  const expiredStillActiveRestrictions: WithdrawalSummaryItem[] = [];

  for (const row of activeRows) {
    const item = toWithdrawalItem(row);
    const endIso = item.restrictionEndDate;
    const summaryItem: WithdrawalSummaryItem = {
      ...item,
      nextEligibleDate: endIso ? addDaysUtcIso(endIso, 1) : null,
    };

    if (endIso && endIso < referenceDate) {
      expiredStillActiveRestrictions.push(summaryItem);
      continue;
    }

    if (referenceDate >= item.startDate && isDateWithdrawalRestricted(referenceDate, endIso)) {
      if (item.restrictionType === 'EGG') {
        activeEggRestrictions.push(summaryItem);
      } else {
        activeMeatRestrictions.push(summaryItem);
      }
      if (endIso && endIso <= soonCutoffIso) {
        expiringSoonRestrictions.push(summaryItem);
      }
    }
  }

  return {
    generatedAt: now.toISOString(),
    referenceDate,
    expiringSoonDays,
    activeEggCount: activeEggRestrictions.length,
    activeMeatCount: activeMeatRestrictions.length,
    expiringSoonCount: expiringSoonRestrictions.length,
    expiredStillActiveCount: expiredStillActiveRestrictions.length,
    clearedRecentCount,
    supersededRecentCount,
    activeEggRestrictions: activeEggRestrictions.slice(0, 12),
    activeMeatRestrictions: activeMeatRestrictions.slice(0, 12),
    expiringSoonRestrictions: expiringSoonRestrictions.slice(0, 8),
    expiredStillActiveRestrictions: expiredStillActiveRestrictions.slice(0, 8),
  };
}
