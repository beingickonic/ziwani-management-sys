import {
  type CreateHealthIncidentInput,
  type CreateHealthObservationInput,
  type CreateVeterinaryConsultationInput,
  type FollowUpStatus,
  type HealthIncidentDetail,
  type HealthIncidentItem,
  type HealthIncidentListQuery,
  type HealthIncidentStatus,
  type HealthObservationItem,
  type HealthObservationListQuery,
  type HealthSeverity,
  type PaginatedResult,
  type PoultryHealthSummary,
  type Role,
  type UpdateHealthIncidentInput,
  type UpdateHealthObservationInput,
  type UpdateVeterinaryConsultationInput,
  type VeterinaryConsultationItem,
  type VeterinaryConsultationListQuery,
} from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import crypto from 'node:crypto';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { prisma } from '../lib/prisma';
import { audit } from './audit.service';
import { applyPopulationChangeTx } from './flockService';

function parseUtcDate(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T00:00:00.000Z`);
}

function formatIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function generateIncidentReference(incidentDate: string): string {
  const compact = incidentDate.replace(/-/g, '');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `INC-${compact}-${suffix}`;
}

type IncidentRow = Prisma.HealthIncidentGetPayload<{
  include: {
    flock: { select: { reference: true; name: true } };
    house: { select: { code: true; name: true } };
    recordedBy: { select: { fullName: true } };
  };
}>;

function toIncidentItem(r: IncidentRow): HealthIncidentItem {
  return {
    id: r.id,
    reference: r.reference,
    flockId: r.flockId,
    flockReference: r.flock.reference,
    flockName: r.flock.name,
    houseId: r.houseId,
    houseCode: r.house.code,
    houseName: r.house.name,
    incidentDate: formatIsoDate(r.incidentDate),
    title: r.title,
    observedSymptoms: r.observedSymptoms,
    suspectedCondition: r.suspectedCondition,
    confirmedDiagnosis: r.confirmedDiagnosis,
    severity: r.severity as HealthSeverity,
    status: r.status as HealthIncidentStatus,
    affectedCount: r.affectedCount,
    followUpDate: r.followUpDate ? formatIsoDate(r.followUpDate) : null,
    followUpStatus: r.followUpStatus as FollowUpStatus,
    resolutionNotes: r.resolutionNotes,
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    recordedById: r.recordedById,
    recordedByName: r.recordedBy.fullName,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

type ObservationRow = Prisma.HealthObservationGetPayload<{
  include: {
    incident: { select: { reference: true; title: true; flockId: true; flock: { select: { reference: true } } } };
    recordedBy: { select: { fullName: true } };
  };
}>;

function toObservationItem(r: ObservationRow): HealthObservationItem {
  return {
    id: r.id,
    incidentId: r.incidentId,
    incidentReference: r.incident.reference,
    incidentTitle: r.incident.title,
    flockId: r.incident.flockId,
    flockReference: r.incident.flock.reference,
    observationDate: formatIsoDate(r.observationDate),
    observedSymptoms: r.observedSymptoms,
    flockCondition: r.flockCondition,
    severity: r.severity as HealthSeverity,
    affectedCount: r.affectedCount,
    deceasedCount: r.deceasedCount,
    flockEventId: r.flockEventId,
    notes: r.notes,
    recordedById: r.recordedById,
    recordedByName: r.recordedBy.fullName,
    createdAt: r.createdAt.toISOString(),
  };
}

type ConsultationRow = Prisma.VeterinaryConsultationGetPayload<{
  include: {
    flock: { select: { reference: true; name: true } };
    house: { select: { code: true } };
    incident: { select: { reference: true } };
    recordedBy: { select: { fullName: true } };
  };
}>;

function toConsultationItem(r: ConsultationRow, includeContact: boolean): VeterinaryConsultationItem {
  return {
    id: r.id,
    flockId: r.flockId,
    flockReference: r.flock.reference,
    flockName: r.flock.name,
    houseId: r.houseId,
    houseCode: r.house?.code ?? null,
    incidentId: r.incidentId,
    incidentReference: r.incident?.reference ?? null,
    consultationDate: formatIsoDate(r.consultationDate),
    vetName: r.vetName,
    vetLicenseOrClinic: r.vetLicenseOrClinic,
    vetContact: includeContact ? r.vetContact : null,
    diagnosis: r.diagnosis,
    recommendations: r.recommendations,
    followUpDate: r.followUpDate ? formatIsoDate(r.followUpDate) : null,
    notes: r.notes,
    recordedById: r.recordedById,
    recordedByName: r.recordedBy.fullName,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function listHealthIncidents(
  query: HealthIncidentListQuery,
): Promise<PaginatedResult<HealthIncidentItem>> {
  const where: Prisma.HealthIncidentWhereInput = {};
  if (query.flockId) where.flockId = query.flockId;
  if (query.houseId) where.houseId = query.houseId;
  if (query.severity) where.severity = query.severity;
  if (query.status) where.status = query.status;
  if (query.search) {
    where.OR = [
      { reference: { contains: query.search, mode: 'insensitive' } },
      { title: { contains: query.search, mode: 'insensitive' } },
      { observedSymptoms: { contains: query.search, mode: 'insensitive' } },
      { flock: { reference: { contains: query.search, mode: 'insensitive' } } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.healthIncident.count({ where }),
    prisma.healthIncident.findMany({
      where,
      include: {
        flock: { select: { reference: true, name: true } },
        house: { select: { code: true, name: true } },
        recordedBy: { select: { fullName: true } },
      },
      orderBy: [{ incidentDate: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toIncidentItem),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getHealthIncidentById(id: number, role: Role): Promise<HealthIncidentDetail> {
  const row = await prisma.healthIncident.findUnique({
    where: { id },
    include: {
      flock: { select: { reference: true, name: true } },
      house: { select: { code: true, name: true } },
      recordedBy: { select: { fullName: true } },
      observations: {
        orderBy: [{ observationDate: 'desc' }, { id: 'desc' }],
        include: {
          incident: { select: { reference: true, title: true, flockId: true, flock: { select: { reference: true } } } },
          recordedBy: { select: { fullName: true } },
        },
      },
      consultations: {
        orderBy: [{ consultationDate: 'desc' }, { id: 'desc' }],
        include: {
          flock: { select: { reference: true, name: true } },
          house: { select: { code: true } },
          incident: { select: { reference: true } },
          recordedBy: { select: { fullName: true } },
        },
      },
    },
  });
  if (!row) throw notFound('Health incident not found.');

  const includeContact = role === 'ADMIN' || role === 'MANAGER';
  return {
    incident: toIncidentItem(row),
    observations: row.observations.map(toObservationItem),
    consultations: row.consultations.map((c) => toConsultationItem(c, includeContact)),
  };
}

export async function createHealthIncident(
  input: CreateHealthIncidentInput,
  actorId: number,
  ip?: string,
): Promise<HealthIncidentItem> {
  const flock = await prisma.flock.findUnique({
    where: { id: input.flockId },
    select: { id: true, status: true, houseId: true, currentPopulation: true, reference: true },
  });
  if (!flock) throw notFound('Flock not found.');
  if (flock.status !== 'ACTIVE') {
    throw badRequest('Health incidents can only be opened for active flocks.');
  }
  if (input.affectedCount !== undefined && input.affectedCount > flock.currentPopulation) {
    throw badRequest(`Affected bird count (${input.affectedCount}) cannot exceed flock population (${flock.currentPopulation}).`);
  }

  const created = await prisma.healthIncident.create({
    data: {
      reference: generateIncidentReference(input.incidentDate),
      flockId: flock.id,
      houseId: flock.houseId,
      incidentDate: parseUtcDate(input.incidentDate),
      title: input.title,
      observedSymptoms: input.observedSymptoms,
      suspectedCondition: input.suspectedCondition ?? null,
      severity: input.severity,
      status: 'OPEN',
      affectedCount: input.affectedCount ?? null,
      followUpDate: input.followUpDate ? parseUtcDate(input.followUpDate) : null,
      followUpStatus: input.followUpStatus,
      resolutionNotes: input.notes ?? null,
      recordedById: actorId,
    },
    include: {
      flock: { select: { reference: true, name: true } },
      house: { select: { code: true, name: true } },
      recordedBy: { select: { fullName: true } },
    },
  });

  await audit({
    userId: actorId,
    action: 'HEALTH_INCIDENT_CREATED',
    entity: 'HealthIncident',
    entityId: created.id,
    detail: `ref=${created.reference}, flock=${flock.reference}, severity=${created.severity}`,
    ipAddress: ip,
  });

  return toIncidentItem(created);
}

export async function updateHealthIncident(
  id: number,
  input: UpdateHealthIncidentInput,
  actorId: number,
  ip?: string,
): Promise<HealthIncidentItem> {
  const existing = await prisma.healthIncident.findUnique({
    where: { id },
    include: { flock: { select: { currentPopulation: true } } },
  });
  if (!existing) throw notFound('Health incident not found.');

  if (
    input.affectedCount !== undefined &&
    input.affectedCount !== null &&
    input.affectedCount > existing.flock.currentPopulation
  ) {
    throw badRequest(
      `Affected bird count (${input.affectedCount}) cannot exceed flock population (${existing.flock.currentPopulation}).`,
    );
  }

  if (input.status === 'CLOSED' && !input.resolutionNotes && !existing.resolutionNotes) {
    throw badRequest('Document a resolution note before closing a health incident.');
  }

  const isClosing = input.status === 'CLOSED' || input.status === 'RESOLVED';
  const updated = await prisma.healthIncident.update({
    where: { id },
    data: {
      ...(input.severity !== undefined ? { severity: input.severity } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.suspectedCondition !== undefined ? { suspectedCondition: input.suspectedCondition } : {}),
      ...(input.confirmedDiagnosis !== undefined ? { confirmedDiagnosis: input.confirmedDiagnosis } : {}),
      ...(input.affectedCount !== undefined ? { affectedCount: input.affectedCount } : {}),
      ...(input.followUpDate !== undefined
        ? { followUpDate: input.followUpDate ? parseUtcDate(input.followUpDate) : null }
        : {}),
      ...(input.followUpStatus !== undefined ? { followUpStatus: input.followUpStatus } : {}),
      ...(input.resolutionNotes !== undefined ? { resolutionNotes: input.resolutionNotes } : {}),
      ...(isClosing && !existing.resolvedAt ? { resolvedAt: new Date() } : {}),
      updatedById: actorId,
    },
    include: {
      flock: { select: { reference: true, name: true } },
      house: { select: { code: true, name: true } },
      recordedBy: { select: { fullName: true } },
    },
  });

  await audit({
    userId: actorId,
    action: input.status === 'CLOSED' ? 'HEALTH_INCIDENT_CLOSED' : 'HEALTH_INCIDENT_UPDATED',
    entity: 'HealthIncident',
    entityId: updated.id,
    detail: `ref=${updated.reference}, status=${updated.status}, severity=${updated.severity}`,
    ipAddress: ip,
  });

  return toIncidentItem(updated);
}

export async function listHealthObservations(
  query: HealthObservationListQuery,
): Promise<PaginatedResult<HealthObservationItem>> {
  const where: Prisma.HealthObservationWhereInput = {};
  if (query.incidentId) where.incidentId = query.incidentId;
  if (query.flockId) where.incident = { flockId: query.flockId };
  if (query.severity) where.severity = query.severity;
  if (query.from || query.to) {
    where.observationDate = {};
    if (query.from) where.observationDate.gte = parseUtcDate(query.from);
    if (query.to) where.observationDate.lte = parseUtcDate(query.to);
  }

  const [total, rows] = await Promise.all([
    prisma.healthObservation.count({ where }),
    prisma.healthObservation.findMany({
      where,
      include: {
        incident: { select: { reference: true, title: true, flockId: true, flock: { select: { reference: true } } } },
        recordedBy: { select: { fullName: true } },
      },
      orderBy: [{ observationDate: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toObservationItem),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function createHealthObservation(
  incidentId: number,
  input: CreateHealthObservationInput,
  actorId: number,
  ip?: string,
): Promise<HealthObservationItem> {
  const { observation, linkedMortality, recordedMortality } = await prisma.$transaction(async (tx) => {
    const incident = await tx.healthIncident.findUnique({
      where: { id: incidentId },
      include: { flock: { select: { id: true, status: true, currentPopulation: true, reference: true } } },
    });
    if (!incident) throw notFound('Health incident not found.');
    if (incident.status === 'CLOSED') {
      throw badRequest('Cannot add observations to a closed health incident.');
    }
    if (input.affectedCount !== undefined && input.affectedCount > incident.flock.currentPopulation) {
      throw badRequest(
        `Affected bird count (${input.affectedCount}) cannot exceed flock population (${incident.flock.currentPopulation}).`,
      );
    }

    let flockEventId: number | null = null;
    let deceasedCount = input.deceasedCount;
    let isLinkedExisting = false;
    let isNewMortality = false;

    if (input.existingMortalityEventId !== undefined) {
      const ev = await tx.flockEvent.findUnique({
        where: { id: input.existingMortalityEventId },
        include: { healthObservation: { select: { id: true } } },
      });
      if (!ev) throw notFound('Referenced mortality event not found.');
      if (ev.eventType !== 'MORTALITY') {
        throw badRequest('Referenced flock event is not a mortality event.');
      }
      if (ev.flockId !== incident.flockId) {
        throw badRequest('Referenced mortality event belongs to a different flock.');
      }
      if (ev.healthObservation) {
        throw conflict('This mortality event is already linked to another health observation.');
      }
      const eventDeceased = Math.abs(ev.quantityDelta);
      if (deceasedCount > 0 && deceasedCount !== eventDeceased) {
        throw badRequest(
          `Deceased count (${deceasedCount}) does not match the linked mortality event (${eventDeceased}).`,
        );
      }
      deceasedCount = eventDeceased;
      flockEventId = ev.id;
      isLinkedExisting = true;
    } else if (deceasedCount > 0) {
      const res = await applyPopulationChangeTx(tx, {
        id: incident.flockId,
        eventType: 'MORTALITY',
        quantityDelta: -deceasedCount,
        eventDate: input.observationDate,
        reason: input.mortalityReason!,
        notes: input.notes,
        actorId,
      });
      flockEventId = res.flockEventId;
      isNewMortality = true;
    }

    const created = await tx.healthObservation.create({
      data: {
        incidentId: incident.id,
        observationDate: parseUtcDate(input.observationDate),
        observedSymptoms: input.observedSymptoms,
        flockCondition: input.flockCondition,
        severity: input.severity,
        affectedCount: input.affectedCount ?? null,
        deceasedCount,
        flockEventId,
        notes: input.notes ?? null,
        recordedById: actorId,
      },
      include: {
        incident: { select: { reference: true, title: true, flockId: true, flock: { select: { reference: true } } } },
        recordedBy: { select: { fullName: true } },
      },
    });

    return { observation: created, linkedMortality: isLinkedExisting, recordedMortality: isNewMortality };
  });

  await audit({
    userId: actorId,
    action: 'HEALTH_OBSERVATION_CREATED',
    entity: 'HealthObservation',
    entityId: observation.id,
    detail: `incident=${observation.incident.reference}, severity=${observation.severity}, deceased=${observation.deceasedCount}`,
    ipAddress: ip,
  });

  if (recordedMortality) {
    await audit({
      userId: actorId,
      action: 'MORTALITY_RECORDED_FROM_HEALTH',
      entity: 'FlockEvent',
      entityId: observation.flockEventId ?? undefined,
      detail: `observation=${observation.id}, flock=${observation.incident.flock.reference}, deceased=${observation.deceasedCount}`,
      ipAddress: ip,
    });
  } else if (linkedMortality) {
    await audit({
      userId: actorId,
      action: 'EXISTING_MORTALITY_EVENT_LINKED',
      entity: 'FlockEvent',
      entityId: observation.flockEventId ?? undefined,
      detail: `observation=${observation.id}, flock=${observation.incident.flock.reference}, deceased=${observation.deceasedCount}`,
      ipAddress: ip,
    });
  }

  return toObservationItem(observation);
}

export async function updateHealthObservation(
  id: number,
  input: UpdateHealthObservationInput,
  actorId: number,
  ip?: string,
): Promise<HealthObservationItem> {
  const existing = await prisma.healthObservation.findUnique({
    where: { id },
    include: { incident: { include: { flock: { select: { currentPopulation: true } } } } },
  });
  if (!existing) throw notFound('Health observation not found.');
  if (existing.incident.status === 'CLOSED') {
    throw badRequest('Cannot modify observations on a closed incident.');
  }
  if (
    input.affectedCount !== undefined &&
    input.affectedCount !== null &&
    input.affectedCount > existing.incident.flock.currentPopulation
  ) {
    throw badRequest(
      `Affected bird count (${input.affectedCount}) cannot exceed flock population (${existing.incident.flock.currentPopulation}).`,
    );
  }

  const updated = await prisma.healthObservation.update({
    where: { id },
    data: {
      ...(input.observedSymptoms !== undefined ? { observedSymptoms: input.observedSymptoms } : {}),
      ...(input.flockCondition !== undefined ? { flockCondition: input.flockCondition } : {}),
      ...(input.severity !== undefined ? { severity: input.severity } : {}),
      ...(input.affectedCount !== undefined ? { affectedCount: input.affectedCount } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    },
    include: {
      incident: { select: { reference: true, title: true, flockId: true, flock: { select: { reference: true } } } },
      recordedBy: { select: { fullName: true } },
    },
  });

  await audit({
    userId: actorId,
    action: 'HEALTH_OBSERVATION_UPDATED',
    entity: 'HealthObservation',
    entityId: updated.id,
    detail: `incident=${updated.incident.reference}, severity=${updated.severity}`,
    ipAddress: ip,
  });

  return toObservationItem(updated);
}

export async function listVeterinaryConsultations(
  query: VeterinaryConsultationListQuery,
  role: Role,
): Promise<PaginatedResult<VeterinaryConsultationItem>> {
  const where: Prisma.VeterinaryConsultationWhereInput = {};
  if (query.flockId) where.flockId = query.flockId;
  if (query.incidentId) where.incidentId = query.incidentId;
  if (query.search) {
    where.OR = [
      { vetName: { contains: query.search, mode: 'insensitive' } },
      { diagnosis: { contains: query.search, mode: 'insensitive' } },
      { recommendations: { contains: query.search, mode: 'insensitive' } },
      { flock: { reference: { contains: query.search, mode: 'insensitive' } } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.veterinaryConsultation.count({ where }),
    prisma.veterinaryConsultation.findMany({
      where,
      include: {
        flock: { select: { reference: true, name: true } },
        house: { select: { code: true } },
        incident: { select: { reference: true } },
        recordedBy: { select: { fullName: true } },
      },
      orderBy: [{ consultationDate: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  const includeContact = role === 'ADMIN' || role === 'MANAGER';
  return {
    items: rows.map((r) => toConsultationItem(r, includeContact)),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function createVeterinaryConsultation(
  input: CreateVeterinaryConsultationInput,
  actorId: number,
  ip?: string,
): Promise<VeterinaryConsultationItem> {
  const flock = await prisma.flock.findUnique({
    where: { id: input.flockId },
    select: { id: true, houseId: true, reference: true },
  });
  if (!flock) throw notFound('Flock not found.');

  if (input.incidentId !== undefined) {
    const incident = await prisma.healthIncident.findUnique({
      where: { id: input.incidentId },
      select: { id: true, flockId: true },
    });
    if (!incident) throw notFound('Linked health incident not found.');
    if (incident.flockId !== flock.id) {
      throw badRequest('Linked health incident belongs to a different flock.');
    }
  }

  const created = await prisma.veterinaryConsultation.create({
    data: {
      flockId: flock.id,
      houseId: flock.houseId,
      incidentId: input.incidentId ?? null,
      consultationDate: parseUtcDate(input.consultationDate),
      vetName: input.vetName,
      vetLicenseOrClinic: input.vetLicenseOrClinic ?? null,
      vetContact: input.vetContact ?? null,
      diagnosis: input.diagnosis ?? null,
      recommendations: input.recommendations,
      followUpDate: input.followUpDate ? parseUtcDate(input.followUpDate) : null,
      notes: input.notes ?? null,
      recordedById: actorId,
    },
    include: {
      flock: { select: { reference: true, name: true } },
      house: { select: { code: true } },
      incident: { select: { reference: true } },
      recordedBy: { select: { fullName: true } },
    },
  });

  await audit({
    userId: actorId,
    action: 'VETERINARY_CONSULTATION_CREATED',
    entity: 'VeterinaryConsultation',
    entityId: created.id,
    detail: `flock=${flock.reference}, vet=${created.vetName}`,
    ipAddress: ip,
  });

  return toConsultationItem(created, true);
}

export async function updateVeterinaryConsultation(
  id: number,
  input: UpdateVeterinaryConsultationInput,
  actorId: number,
  ip?: string,
): Promise<VeterinaryConsultationItem> {
  const existing = await prisma.veterinaryConsultation.findUnique({ where: { id } });
  if (!existing) throw notFound('Veterinary consultation not found.');

  const updated = await prisma.veterinaryConsultation.update({
    where: { id },
    data: {
      ...(input.diagnosis !== undefined ? { diagnosis: input.diagnosis } : {}),
      ...(input.recommendations !== undefined ? { recommendations: input.recommendations } : {}),
      ...(input.followUpDate !== undefined
        ? { followUpDate: input.followUpDate ? parseUtcDate(input.followUpDate) : null }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    },
    include: {
      flock: { select: { reference: true, name: true } },
      house: { select: { code: true } },
      incident: { select: { reference: true } },
      recordedBy: { select: { fullName: true } },
    },
  });

  await audit({
    userId: actorId,
    action: 'VETERINARY_CONSULTATION_UPDATED',
    entity: 'VeterinaryConsultation',
    entityId: updated.id,
    detail: `vet=${updated.vetName}, flock=${updated.flock.reference}`,
    ipAddress: ip,
  });

  return toConsultationItem(updated, true);
}

export async function getPoultryHealthSummary(days: number): Promise<PoultryHealthSummary> {
  const now = new Date();
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1)));

  const [
    openIncidentsCount,
    monitoringIncidentsCount,
    resolvedIncidentsCount,
    criticalHighIncidentsCount,
    pendingIncidentFollowUps,
    mortalityEvents,
    recentIncidentsRaw,
    recentObservationsRaw,
    upcomingConsultationsRaw,
  ] = await Promise.all([
    prisma.healthIncident.count({ where: { status: 'OPEN' } }),
    prisma.healthIncident.count({ where: { status: 'MONITORING' } }),
    prisma.healthIncident.count({ where: { status: 'RESOLVED' } }),
    prisma.healthIncident.count({
      where: { status: { in: ['OPEN', 'MONITORING'] }, severity: { in: ['HIGH', 'CRITICAL'] } },
    }),
    prisma.healthIncident.findMany({
      where: {
        status: { in: ['OPEN', 'MONITORING'] },
        followUpStatus: { in: ['PENDING', 'SCHEDULED'] },
      },
      include: { flock: { select: { reference: true } } },
      orderBy: [{ followUpDate: 'asc' }, { id: 'desc' }],
      take: 10,
    }),
    prisma.flockEvent.findMany({
      where: { eventType: 'MORTALITY', eventDate: { gte: cutoff } },
      select: { quantityDelta: true },
    }),
    prisma.healthIncident.findMany({
      take: 5,
      orderBy: [{ incidentDate: 'desc' }, { id: 'desc' }],
      include: {
        flock: { select: { reference: true, name: true } },
        house: { select: { code: true, name: true } },
        recordedBy: { select: { fullName: true } },
      },
    }),
    prisma.healthObservation.findMany({
      take: 5,
      orderBy: [{ observationDate: 'desc' }, { id: 'desc' }],
      include: {
        incident: { select: { reference: true, title: true, flockId: true, flock: { select: { reference: true } } } },
        recordedBy: { select: { fullName: true } },
      },
    }),
    prisma.veterinaryConsultation.findMany({
      where: { followUpDate: { gte: cutoff } },
      include: { flock: { select: { reference: true } } },
      orderBy: [{ followUpDate: 'asc' }, { id: 'desc' }],
      take: 5,
    }),
  ]);

  const mortalityInPeriod = mortalityEvents.reduce((sum, ev) => sum + Math.abs(ev.quantityDelta), 0);

  const upcomingFollowUps: PoultryHealthSummary['upcomingFollowUps'] = [
    ...pendingIncidentFollowUps
      .filter((i) => i.followUpDate !== null)
      .map((i) => ({
        type: 'INCIDENT' as const,
        id: i.id,
        reference: i.reference,
        flockId: i.flockId,
        flockReference: i.flock.reference,
        followUpDate: formatIsoDate(i.followUpDate!),
        label: i.title,
      })),
    ...upcomingConsultationsRaw
      .filter((c) => c.followUpDate !== null)
      .map((c) => ({
        type: 'CONSULTATION' as const,
        id: c.id,
        reference: `VET-${c.id}`,
        flockId: c.flockId,
        flockReference: c.flock.reference,
        followUpDate: formatIsoDate(c.followUpDate!),
        label: `Vet follow-up (${c.vetName})`,
      })),
  ].sort((a, b) => a.followUpDate.localeCompare(b.followUpDate));

  return {
    generatedAt: now.toISOString(),
    periodDays: days,
    openIncidentsCount,
    monitoringIncidentsCount,
    resolvedIncidentsCount,
    criticalHighIncidentsCount,
    pendingFollowUpsCount: pendingIncidentFollowUps.length + upcomingConsultationsRaw.length,
    mortalityInPeriod,
    recentIncidents: recentIncidentsRaw.map(toIncidentItem),
    recentObservations: recentObservationsRaw.map(toObservationItem),
    upcomingFollowUps: upcomingFollowUps.slice(0, 8),
  };
}
