import {
  POULTRY_TYPES,
  ROLES,
  type AdminDashboardSummary,
  type FarmOverview,
  type FarmOverviewQuery,
  type FlockEventType,
  type FlockStatus,
  type HealthOperationsDashboardQuery,
  type HealthOperationsDashboardSummary,
  type HouseStatus,
  type OperationalAlert,
  type PoultryType,
  type Role,
} from '@ziwani/shared';
import { forbidden } from '../lib/httpError';
import { prisma } from '../lib/prisma';
import { listAuditLogs } from './audit.service';
import { getMedicationInventorySummary } from './medication.service';
import { getPoultryHealthSummary } from './poultryHealth.service';
import { getTreatmentSummary } from './treatment.service';
import { listPendingCustomers } from './users.service';
import { getVaccinationSummary } from './vaccination.service';
import { getWithdrawalSummary } from './withdrawal.service';

export async function getAdminDashboard(adminUserId: number): Promise<AdminDashboardSummary> {
  const now = new Date();
  const [
    _dbOk,
    total,
    active,
    pendingCustomersCount,
    disabled,
    lockedOut,
    roleGroups,
    pendingCustomers,
    recentAudit,
    unreadNotifications,
  ] = await Promise.all([
    prisma.$queryRaw`SELECT 1`,
    prisma.user.count(),
    prisma.user.count({ where: { status: 'ACTIVE' } }),
    prisma.user.count({ where: { role: 'CUSTOMER', status: 'PENDING' } }),
    prisma.user.count({ where: { status: 'DISABLED' } }),
    prisma.user.count({ where: { lockedUntil: { gt: now } } }),
    prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
    listPendingCustomers(),
    listAuditLogs({ page: 1, pageSize: 10 }),
    prisma.notification.count({ where: { userId: adminUserId, readAt: null } }),
  ]);

  const byRole = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
  for (const g of roleGroups) {
    if (g.role in byRole) byRole[g.role as Role] = g._count._all;
  }

  return {
    generatedAt: now.toISOString(),
    systemHealth: { status: 'ok', database: 'connected' },
    users: {
      total,
      active,
      pendingCustomers: pendingCustomersCount,
      disabled,
      lockedOut,
      byRole,
    },
    pendingCustomers,
    recentActivity: recentAudit.items,
    unreadNotifications,
    pendingModules: {
      houses: null,
      flocks: null,
      eggs: null,
      feed: null,
      health: null,
      finance: null,
      orders: null,
      deliveries: null,
    },
  };
}

export async function getFarmOverview(query: FarmOverviewQuery): Promise<FarmOverview> {
  const now = new Date();
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (query.days - 1)));

  const [houses, flocks, periodEvents, recentEventsRaw] = await Promise.all([
    prisma.house.findMany({ orderBy: { code: 'asc' } }),
    prisma.flock.findMany({
      include: { house: { select: { code: true, name: true } } },
      orderBy: { reference: 'asc' },
    }),
    prisma.flockEvent.findMany({
      where: { eventDate: { gte: cutoff } },
      orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
      select: { eventType: true, quantityDelta: true, eventDate: true },
    }),
    prisma.flockEvent.findMany({
      take: 15,
      orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
      include: {
        flock: { select: { reference: true } },
        fromHouse: { select: { code: true } },
        toHouse: { select: { code: true } },
        recordedBy: { select: { fullName: true } },
      },
    }),
  ]);

  const activeFlocksByHouse = new Map<number, { count: number; birds: number }>();
  let activeFlocks = 0;
  let completedFlocks = 0;
  let closedFlocks = 0;
  let activeInitialPopulation = 0;
  let currentBirdPopulation = 0;

  const byTypeMap = new Map<PoultryType, { flockCount: number; birdCount: number }>();
  for (const pt of POULTRY_TYPES) byTypeMap.set(pt, { flockCount: 0, birdCount: 0 });

  const activeFlockList: FarmOverview['activeFlockList'] = [];
  const alerts: OperationalAlert[] = [];

  for (const f of flocks) {
    if (f.status === 'ACTIVE') {
      activeFlocks += 1;
      activeInitialPopulation += f.initialPopulation;
      currentBirdPopulation += f.currentPopulation;

      const houseAgg = activeFlocksByHouse.get(f.houseId) ?? { count: 0, birds: 0 };
      houseAgg.count += 1;
      houseAgg.birds += f.currentPopulation;
      activeFlocksByHouse.set(f.houseId, houseAgg);

      const typeAgg = byTypeMap.get(f.poultryType as PoultryType);
      if (typeAgg) {
        typeAgg.flockCount += 1;
        typeAgg.birdCount += f.currentPopulation;
      }

      activeFlockList.push({
        id: f.id,
        reference: f.reference,
        name: f.name,
        poultryType: f.poultryType as PoultryType,
        currentPopulation: f.currentPopulation,
        houseId: f.houseId,
        houseCode: f.house.code,
        houseName: f.house.name,
        status: f.status as FlockStatus,
      });

      if (f.currentPopulation === 0) {
        alerts.push({
          id: `flock-zero-${f.id}`,
          severity: 'warning',
          category: 'POPULATION',
          title: `Active flock ${f.reference} has 0 birds`,
          message: `Flock ${f.reference} (${f.name}) is still marked Active with zero remaining birds. Review or close the flock.`,
          entityType: 'Flock',
          entityId: f.id,
        });
      }
    } else {
      closedFlocks += 1;
      if (f.status === 'COMPLETED') completedFlocks += 1;
    }
  }

  let activeHouses = 0;
  let inactiveHouses = 0;
  let maintenanceHouses = 0;
  let occupiedHouses = 0;
  let totalCapacity = 0;
  let occupiedCapacity = 0;
  let availableCapacity = 0;

  const houseOccupancy: FarmOverview['houseOccupancy'] = [];
  const byHouse: FarmOverview['flocks']['byHouse'] = [];

  for (const h of houses) {
    const agg = activeFlocksByHouse.get(h.id) ?? { count: 0, birds: 0 };
    const occ = agg.birds;
    const avail = h.status === 'ACTIVE' ? Math.max(0, h.capacity - occ) : 0;
    const pct = h.capacity > 0 ? Math.min(100, Math.round((occ / h.capacity) * 100)) : 0;

    if (h.status === 'ACTIVE') {
      activeHouses += 1;
      totalCapacity += h.capacity;
      availableCapacity += avail;
    } else if (h.status === 'INACTIVE') {
      inactiveHouses += 1;
    } else if (h.status === 'MAINTENANCE') {
      maintenanceHouses += 1;
      alerts.push({
        id: `house-maint-${h.id}`,
        severity: 'info',
        category: 'HOUSE_STATUS',
        title: `House ${h.code} under maintenance`,
        message: `${h.code} (${h.name}) is under maintenance and cannot receive new flock placements.`,
        entityType: 'House',
        entityId: h.id,
      });
    }

    if (occ > 0) occupiedHouses += 1;
    occupiedCapacity += occ;

    if (agg.count > 0 && h.status !== 'ACTIVE') {
      alerts.push({
        id: `house-inactive-flock-${h.id}`,
        severity: 'warning',
        category: 'HOUSE_STATUS',
        title: `Active flock in ${h.status.toLowerCase()} house ${h.code}`,
        message: `${h.code} (${h.name}) is ${h.status} but currently holds ${agg.count} active flock(s) (${occ} birds).`,
        entityType: 'House',
        entityId: h.id,
      });
    } else if (h.status === 'ACTIVE' && occ >= h.capacity) {
      alerts.push({
        id: `house-full-${h.id}`,
        severity: 'warning',
        category: 'CAPACITY',
        title: `House ${h.code} is at full capacity`,
        message: `${h.code} (${h.name}) has ${occ} of ${h.capacity} birds (${pct}% occupied).`,
        entityType: 'House',
        entityId: h.id,
      });
    } else if (h.status === 'ACTIVE' && pct >= query.nearCapacityPct) {
      alerts.push({
        id: `house-near-${h.id}`,
        severity: 'warning',
        category: 'CAPACITY',
        title: `House ${h.code} approaching capacity`,
        message: `${h.code} (${h.name}) is at ${pct}% capacity (${avail} bird spaces remaining).`,
        entityType: 'House',
        entityId: h.id,
      });
    }

    houseOccupancy.push({
      houseId: h.id,
      code: h.code,
      name: h.name,
      status: h.status as HouseStatus,
      capacity: h.capacity,
      currentOccupancy: occ,
      availableCapacity: Math.max(0, h.capacity - occ),
      occupancyPercent: pct,
      activeFlockCount: agg.count,
    });

    if (agg.count > 0) {
      byHouse.push({
        houseId: h.id,
        houseCode: h.code,
        houseName: h.name,
        flockCount: agg.count,
        birdCount: occ,
      });
    }
  }

  let mortality = 0;
  let additions = 0;
  let adjustmentsNet = 0;
  let transfers = 0;
  const timelineMap = new Map<string, { mortality: number; additions: number; adjustmentsNet: number }>();

  for (const ev of periodEvents) {
    const day = ev.eventDate.toISOString().slice(0, 10);
    const bucket = timelineMap.get(day) ?? { mortality: 0, additions: 0, adjustmentsNet: 0 };
    if (ev.eventType === 'MORTALITY') {
      const m = Math.abs(ev.quantityDelta);
      mortality += m;
      bucket.mortality += m;
    } else if (ev.eventType === 'ADDITION') {
      additions += ev.quantityDelta;
      bucket.additions += ev.quantityDelta;
    } else if (ev.eventType === 'ADJUSTMENT') {
      adjustmentsNet += ev.quantityDelta;
      bucket.adjustmentsNet += ev.quantityDelta;
    } else if (ev.eventType === 'HOUSE_TRANSFER') {
      transfers += 1;
    }
    timelineMap.set(day, bucket);
  }

  const timeline = Array.from(timelineMap.entries()).map(([date, v]) => ({ date, ...v }));
  const byType = POULTRY_TYPES.map((pt) => ({
    poultryType: pt,
    flockCount: byTypeMap.get(pt)?.flockCount ?? 0,
    birdCount: byTypeMap.get(pt)?.birdCount ?? 0,
  })).filter((item) => item.flockCount > 0);

  const recentEvents: FarmOverview['recentEvents'] = recentEventsRaw.map((e) => ({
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

  return {
    generatedAt: now.toISOString(),
    periodDays: query.days,
    nearCapacityThresholdPct: query.nearCapacityPct,
    houses: {
      total: houses.length,
      active: activeHouses,
      inactive: inactiveHouses,
      maintenance: maintenanceHouses,
      occupiedHouses,
      totalCapacity,
      occupiedCapacity,
      availableCapacity,
    },
    flocks: {
      active: activeFlocks,
      completed: completedFlocks,
      closed: closedFlocks,
      activeInitialPopulation,
      currentBirdPopulation,
      byType,
      byHouse,
    },
    population: {
      mortality,
      additions,
      adjustmentsNet,
      transfers,
      timeline,
    },
    houseOccupancy,
    activeFlockList,
    alerts,
    recentEvents,
  };
}

export async function getHealthOperationsDashboard(
  query: HealthOperationsDashboardQuery,
  role: Role,
): Promise<HealthOperationsDashboardSummary> {
  if (role !== 'ADMIN' && role !== 'MANAGER' && role !== 'WORKER') {
    throw forbidden('You do not have permission to view farm health operations.');
  }

  const [health, vaccinations, medications, treatments, withdrawals] = await Promise.all([
    getPoultryHealthSummary(query.days),
    getVaccinationSummary(),
    getMedicationInventorySummary(query.nearExpiryDays),
    getTreatmentSummary(query.days),
    getWithdrawalSummary(query.expiringSoonDays),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    periodDays: query.days,
    nearExpiryDays: query.nearExpiryDays,
    expiringSoonDays: query.expiringSoonDays,
    health,
    vaccinations,
    medications,
    treatments,
    withdrawals,
  };
}
