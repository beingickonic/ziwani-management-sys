import {
  computeLayingRatePct,
  convertEggsToUnit,
  isLayingEligible,
  REPORT_CSV_MAX_ROWS,
  REPORT_DAILY_GRANULARITY_MAX_DAYS,
  REPORT_DEFINITIONS,
  REPORT_MAX_RANGE_DAYS,
  type FlockPurpose,
  type PoultryType,
  type ReportColumnDef,
  type ReportMetricFormat,
  type ReportMetricPolarity,
  type ReportQuery,
  type ReportResponse,
  type ReportSeriesConfig,
  type ReportSlug,
  type ReportSummaryMetric,
} from '@ziwani/shared';
import { badRequest } from '../lib/httpError';
import { prisma } from '../lib/prisma';
import {
  ensureDefaultFinanceCategories,
  getFinanceRangeTotals,
  nairobiDayEnd,
  nairobiDayStart,
  toNairobiDateString,
} from './finance.service';

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const CONFIRMED_OR_LATER_STATUSES = [
  'CONFIRMED',
  'PREPARING',
  'READY_FOR_DISPATCH',
  'DISPATCHED',
  'DELIVERED',
  'COMPLETED',
] as const;

function shiftDays(dateStr: string, deltaDays: number): string {
  const dt = new Date(`${dateStr}T12:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function diffDaysInclusive(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00.000Z`);
  const b = Date.parse(`${to}T00:00:00.000Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function safeRate(numerator: number, denominator: number, multiplier = 1): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  const result = (numerator / denominator) * multiplier;
  return Number.isFinite(result) ? result : null;
}

function formatMinorPlain2(minorUnits: number): string {
  const negative = minorUnits < 0;
  const abs = Math.abs(Math.round(minorUnits));
  const shillings = Math.trunc(abs / 100);
  const cents = abs % 100;
  return `${negative ? '-' : ''}${shillings}.${String(cents).padStart(2, '0')}`;
}

export function escapeReportCsvCell(rawValue: string | number | boolean | null | undefined): string {
  const str = rawValue === null || rawValue === undefined ? '' : String(rawValue);
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

function formatShortBucketLabel(bucket: string, granularity: 'daily' | 'monthly'): string {
  if (granularity === 'daily') {
    const [, m, d] = bucket.split('-');
    return `${d}/${m}`;
  }
  const [y, m] = bucket.split('-');
  return `${m}/${y?.slice(2) ?? ''}`;
}

function buildBuckets(from: string, to: string, granularity: 'daily' | 'monthly'): string[] {
  const buckets: string[] = [];
  if (granularity === 'daily') {
    let cur = from;
    while (cur <= to) {
      buckets.push(cur);
      cur = shiftDays(cur, 1);
    }
    return buckets;
  }
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endYm = to.slice(0, 7);
  while (true) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    if (ym > endYm) break;
    buckets.push(ym);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return buckets;
}

function bucketForDate(nairobiDate: string, granularity: 'daily' | 'monthly'): string {
  return granularity === 'daily' ? nairobiDate : nairobiDate.slice(0, 7);
}

interface ResolvedRange {
  from: string;
  to: string;
  days: number;
  clampedToToday: boolean;
  granularity: 'daily' | 'monthly';
  comparisonRange: { from: string; to: string; days: number } | null;
  notes: string[];
}

export function resolveReportRange(query: ReportQuery): ResolvedRange {
  const today = toNairobiDateString(new Date());
  const notes: string[] = [];
  let clampedToToday = false;

  let from = query.from;
  let to = query.to;

  if (!from && !to) {
    to = today;
    from = shiftDays(today, -29);
  } else if (!from && to) {
    from = shiftDays(to, -29);
  } else if (from && !to) {
    to = shiftDays(from, 29);
  }

  if (from! > to!) {
    throw badRequest('Start date cannot be after end date.');
  }

  if (from! > today) {
    from = today;
    clampedToToday = true;
  }
  if (to! > today) {
    to = today;
    clampedToToday = true;
  }
  if (clampedToToday) {
    notes.push(`Future dates beyond today (${today}, Africa/Nairobi) were clamped to today.`);
  }

  const days = diffDaysInclusive(from!, to!);
  if (days > REPORT_MAX_RANGE_DAYS) {
    throw badRequest(`Date range cannot exceed ${REPORT_MAX_RANGE_DAYS} days.`);
  }

  const granularity: 'daily' | 'monthly' =
    days <= REPORT_DAILY_GRANULARITY_MAX_DAYS ? 'daily' : 'monthly';

  const comparisonRange = query.compare
    ? {
        from: shiftDays(from!, -days),
        to: shiftDays(from!, -1),
        days,
      }
    : null;

  return { from: from!, to: to!, days, clampedToToday, granularity, comparisonRange, notes };
}

function makeMetric(
  key: string,
  label: string,
  format: ReportMetricFormat,
  value: number | null,
  previousValue: number | null,
  polarity: ReportMetricPolarity,
): ReportSummaryMetric {
  if (value === null || previousValue === null) {
    return { key, label, format, value, previousValue, change: null, changePct: null, polarity };
  }
  const change = round2(value - previousValue);
  const changePct =
    previousValue === 0 ? null : round1(((value - previousValue) / Math.abs(previousValue)) * 100);
  return { key, label, format, value, previousValue, change, changePct, polarity };
}

interface FlockLite {
  id: number;
  reference: string;
  name: string;
  poultryType: string;
  purpose: string | null;
  status: string;
  initialPopulation: number;
  arrivalDate: Date;
  closedAt: Date | null;
  house: { code: string; name: string };
}

interface FlockEventLite {
  id: number;
  flockId: number;
  eventType: string;
  quantityDelta: number;
  eventDate: Date;
  reason: string | null;
}

interface ReconstructedFlockPeriod {
  flockId: number;
  openingBirds: number;
  closingBirds: number;
  averageLiveBirds: number;
  activeDays: number;
  activeBirdDays: number;
  periodPlacements: number;
  periodAdditions: number;
  periodPositiveAdjustments: number;
  periodNegativeAdjustments: number;
  periodDeaths: number;
  mortalityEventsCount: number;
  birdsAtRisk: number;
  mortalityRatePct: number | null;
  mortalityEventIds: number[];
  mortalityByDate: Map<string, number>;
  mortalityReasonCounts: Map<string, number>;
}

function reconstructFlockPeriodMetrics(
  flocks: FlockLite[],
  events: FlockEventLite[],
  from: string,
  to: string,
): {
  byFlock: Map<number, ReconstructedFlockPeriod>;
  flocksMissingPlacement: string[];
} {
  const eventsByFlock = new Map<number, FlockEventLite[]>();
  for (const e of events) {
    const arr = eventsByFlock.get(e.flockId) ?? [];
    arr.push(e);
    eventsByFlock.set(e.flockId, arr);
  }

  const byFlock = new Map<number, ReconstructedFlockPeriod>();
  const flocksMissingPlacement: string[] = [];

  for (const flock of flocks) {
    const fEvents = (eventsByFlock.get(flock.id) ?? []).slice().sort((a, b) => {
      const dA = toNairobiDateString(a.eventDate);
      const dB = toNairobiDateString(b.eventDate);
      if (dA !== dB) return dA.localeCompare(dB);
      return a.id - b.id;
    });

    const hasPlacement = fEvents.some((e) => e.eventType === 'PLACEMENT');
    if (!hasPlacement) {
      flocksMissingPlacement.push(flock.reference);
    }

    const arrivalStr = toNairobiDateString(flock.arrivalDate);
    const byDate = new Map<string, FlockEventLite[]>();
    for (const e of fEvents) {
      if (!hasPlacement && e.eventType === 'PLACEMENT') continue;
      const dStr = toNairobiDateString(e.eventDate);
      const list = byDate.get(dStr) ?? [];
      list.push(e);
      byDate.set(dStr, list);
    }

    let live = 0;
    let closed = false;
    let fallbackSeeded = hasPlacement;

    const applyDay = (dStr: string, inPeriod: boolean, rec?: ReconstructedFlockPeriod) => {
      if (!fallbackSeeded && dStr >= arrivalStr && !closed) {
        live += flock.initialPopulation;
        fallbackSeeded = true;
        if (inPeriod && rec) {
          rec.periodPlacements += flock.initialPopulation;
        }
      }

      const dayEvents = byDate.get(dStr) ?? [];
      for (const e of dayEvents) {
        if (e.eventType === 'HOUSE_TRANSFER') continue;
        if (e.eventType === 'CLOSURE') {
          live = 0;
          closed = true;
          continue;
        }
        if (e.eventType === 'PLACEMENT') {
          live += e.quantityDelta;
          if (inPeriod && rec && e.quantityDelta > 0) rec.periodPlacements += e.quantityDelta;
        } else if (e.eventType === 'ADDITION') {
          live += e.quantityDelta;
          if (inPeriod && rec && e.quantityDelta > 0) rec.periodAdditions += e.quantityDelta;
        } else if (e.eventType === 'MORTALITY') {
          const deaths = Math.abs(e.quantityDelta);
          live -= deaths;
          if (inPeriod && rec) {
            rec.periodDeaths += deaths;
            rec.mortalityEventsCount += 1;
            rec.mortalityEventIds.push(e.id);
            rec.mortalityByDate.set(dStr, (rec.mortalityByDate.get(dStr) ?? 0) + deaths);
            const reasonKey = (e.reason ?? '').trim() || 'Unspecified';
            rec.mortalityReasonCounts.set(
              reasonKey,
              (rec.mortalityReasonCounts.get(reasonKey) ?? 0) + deaths,
            );
          }
        } else if (e.eventType === 'ADJUSTMENT') {
          live += e.quantityDelta;
          if (inPeriod && rec) {
            if (e.quantityDelta > 0) rec.periodPositiveAdjustments += e.quantityDelta;
            else rec.periodNegativeAdjustments += Math.abs(e.quantityDelta);
          }
        } else {
          live += e.quantityDelta;
        }
        if (live < 0) live = 0;
        if (closed) live = 0;
      }
    };

    // Apply all events strictly before `from`
    const preDates = Array.from(byDate.keys())
      .filter((d) => d < from)
      .sort();
    if (!fallbackSeeded && arrivalStr < from) {
      applyDay(arrivalStr, false);
    }
    for (const dStr of preDates) {
      applyDay(dStr, false);
    }

    const openingBirds = live;
    const rec: ReconstructedFlockPeriod = {
      flockId: flock.id,
      openingBirds,
      closingBirds: openingBirds,
      averageLiveBirds: 0,
      activeDays: 0,
      activeBirdDays: 0,
      periodPlacements: 0,
      periodAdditions: 0,
      periodPositiveAdjustments: 0,
      periodNegativeAdjustments: 0,
      periodDeaths: 0,
      mortalityEventsCount: 0,
      birdsAtRisk: 0,
      mortalityRatePct: null,
      mortalityEventIds: [],
      mortalityByDate: new Map(),
      mortalityReasonCounts: new Map(),
    };

    let cur = from;
    while (cur <= to) {
      applyDay(cur, true, rec);
      if (live > 0) {
        rec.activeDays += 1;
        rec.activeBirdDays += live;
      }
      cur = shiftDays(cur, 1);
    }

    rec.closingBirds = live;
    rec.birdsAtRisk =
      rec.openingBirds + rec.periodPlacements + rec.periodAdditions + rec.periodPositiveAdjustments;
    rec.averageLiveBirds = rec.activeDays > 0 ? round1(rec.activeBirdDays / rec.activeDays) : 0;
    const mortPct = safeRate(rec.periodDeaths, rec.birdsAtRisk, 100);
    rec.mortalityRatePct = mortPct !== null ? round1(mortPct) : null;

    byFlock.set(flock.id, rec);
  }

  return { byFlock, flocksMissingPlacement };
}

async function getDefaultEggsPerUnit(): Promise<{ eggsPerUnit: number; name: string }> {
  const unit = await prisma.eggPackagingUnit.findFirst({
    where: { isDefault: true, isActive: true },
    select: { eggsPerUnit: true, name: true },
  });
  return unit ?? { eggsPerUnit: 30, name: '30-Egg Tray' };
}

// ─── 1. Egg Production Report ────────────────────────────────────────────────

async function buildEggProductionReport(
  range: ResolvedRange,
  flockId?: number,
): Promise<ReportResponse> {
  const fetchFrom = range.comparisonRange ? range.comparisonRange.from : range.from;
  let queryCount = 0;

  queryCount += 4;
  const [defaultUnit, collections, flocks, events] = await Promise.all([
    getDefaultEggsPerUnit(),
    prisma.eggCollection.findMany({
      where: {
        collectionDate: { gte: nairobiDayStart(fetchFrom), lte: nairobiDayEnd(range.to) },
        ...(flockId ? { flockId } : {}),
      },
      select: {
        collectionDate: true,
        flockId: true,
        normalEggs: true,
        smallEggs: true,
        crackedEggs: true,
        damagedEggs: true,
        totalEggs: true,
        liveBirdsAtCollection: true,
        flock: { select: { reference: true, name: true, poultryType: true, purpose: true } },
        house: { select: { code: true } },
      },
      orderBy: [{ collectionDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.flock.findMany({
      where: flockId ? { id: flockId } : {},
      select: {
        id: true,
        reference: true,
        name: true,
        poultryType: true,
        purpose: true,
        status: true,
        initialPopulation: true,
        arrivalDate: true,
        closedAt: true,
        house: { select: { code: true, name: true } },
      },
    }),
    prisma.flockEvent.findMany({
      where: {
        eventDate: { lte: nairobiDayEnd(range.to) },
        ...(flockId ? { flockId } : {}),
      },
      select: {
        id: true,
        flockId: true,
        eventType: true,
        quantityDelta: true,
        eventDate: true,
        reason: true,
      },
      orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const computePeriod = (pFrom: string, pTo: string, pDays: number) => {
    const recon = reconstructFlockPeriodMetrics(flocks, events, pFrom, pTo);
    let normalEggs = 0;
    let smallEggs = 0;
    let crackedEggs = 0;
    let damagedEggs = 0;
    let totalEggs = 0;
    let eligibleEggs = 0;
    let eligibleBirdDays = 0;
    let nonLayingEggsFound = false;

    const byFlock = new Map<
      number,
      {
        flockReference: string;
        flockName: string;
        poultryType: PoultryType;
        purpose: FlockPurpose | null;
        houseCode: string;
        collectionsCount: number;
        normalEggs: number;
        smallEggs: number;
        crackedEggs: number;
        damagedEggs: number;
        totalEggs: number;
        birdDays: number;
      }
    >();

    const bucketMap = new Map<string, { totalEggs: number; normalEggs: number }>();

    for (const c of collections) {
      const dStr = toNairobiDateString(c.collectionDate);
      if (dStr < pFrom || dStr > pTo) continue;

      normalEggs += c.normalEggs;
      smallEggs += c.smallEggs;
      crackedEggs += c.crackedEggs;
      damagedEggs += c.damagedEggs;
      totalEggs += c.totalEggs;

      const pt = c.flock.poultryType as PoultryType;
      const purpose = (c.flock.purpose as FlockPurpose | null) ?? null;
      if (isLayingEligible(pt, purpose)) {
        if (c.liveBirdsAtCollection > 0) {
          eligibleEggs += c.totalEggs;
          eligibleBirdDays += c.liveBirdsAtCollection;
        }
      } else {
        nonLayingEggsFound = true;
      }

      const agg = byFlock.get(c.flockId) ?? {
        flockReference: c.flock.reference,
        flockName: c.flock.name,
        poultryType: pt,
        purpose,
        houseCode: c.house.code,
        collectionsCount: 0,
        normalEggs: 0,
        smallEggs: 0,
        crackedEggs: 0,
        damagedEggs: 0,
        totalEggs: 0,
        birdDays: 0,
      };
      agg.collectionsCount += 1;
      agg.normalEggs += c.normalEggs;
      agg.smallEggs += c.smallEggs;
      agg.crackedEggs += c.crackedEggs;
      agg.damagedEggs += c.damagedEggs;
      agg.totalEggs += c.totalEggs;
      agg.birdDays += c.liveBirdsAtCollection;
      byFlock.set(c.flockId, agg);

      const b = bucketForDate(dStr, range.granularity);
      const bVal = bucketMap.get(b) ?? { totalEggs: 0, normalEggs: 0 };
      bVal.totalEggs += c.totalEggs;
      bVal.normalEggs += c.normalEggs;
      bucketMap.set(b, bVal);
    }

    let eligibleAvgLiveBirds = 0;
    for (const f of flocks) {
      if (isLayingEligible(f.poultryType as PoultryType, (f.purpose as FlockPurpose | null) ?? null)) {
        eligibleAvgLiveBirds += recon.byFlock.get(f.id)?.averageLiveBirds ?? 0;
      }
    }

    const crackedAndDamaged = crackedEggs + damagedEggs;
    const lossPctRaw = safeRate(crackedAndDamaged, totalEggs, 100);
    const layingRatePct =
      eligibleBirdDays > 0 ? round1((eligibleEggs / eligibleBirdDays) * 100) : null;
    const eggsPerBirdRaw = safeRate(eligibleEggs, eligibleAvgLiveBirds);
    const trays = convertEggsToUnit(totalEggs, defaultUnit.eggsPerUnit).fullUnits;

    return {
      normalEggs,
      smallEggs,
      crackedEggs,
      damagedEggs,
      crackedAndDamaged,
      totalEggs,
      trays,
      averageDailyEggs: round1(totalEggs / pDays),
      lossPct: lossPctRaw !== null ? round1(lossPctRaw) : null,
      layingRatePct,
      eggsPerBird: eggsPerBirdRaw !== null ? round1(eggsPerBirdRaw) : null,
      byFlock,
      bucketMap,
      nonLayingEggsFound,
      flocksMissingPlacement: recon.flocksMissingPlacement,
    };
  };

  const cur = computePeriod(range.from, range.to, range.days);
  const prev = range.comparisonRange
    ? computePeriod(range.comparisonRange.from, range.comparisonRange.to, range.comparisonRange.days)
    : null;

  const notes = [
    ...range.notes,
    'Laying rate uses the live bird count recorded on each egg collection day; days without a collection are not included in bird-days.',
    `Default packaging unit: ${defaultUnit.name} (${defaultUnit.eggsPerUnit} eggs per unit).`,
  ];
  if (cur.nonLayingEggsFound) {
    notes.push(
      'One or more egg collections were logged against a non-laying flock and were excluded from the laying-rate denominator.',
    );
  }
  if (cur.flocksMissingPlacement.length > 0) {
    notes.push(
      `Flocks without a PLACEMENT event used initialPopulation fallback: ${cur.flocksMissingPlacement.join(', ')}.`,
    );
  }

  const buckets = buildBuckets(range.from, range.to, range.granularity);
  const series: ReportSeriesConfig = {
    granularity: range.granularity,
    unit: 'eggs',
    series: [
      { key: 'totalEggs', label: 'Total eggs', color: '#1F4D3A' },
      { key: 'normalEggs', label: 'Normal eggs', color: '#5F6D66' },
    ],
    points: buckets.map((bucket) => ({
      bucket,
      label: formatShortBucketLabel(bucket, range.granularity),
      values: cur.bucketMap.get(bucket) ?? { totalEggs: 0, normalEggs: 0 },
    })),
  };

  const columns: ReportColumnDef[] = [
    { key: 'flockReference', label: 'Flock', format: 'text' },
    { key: 'flockName', label: 'Name', format: 'text' },
    { key: 'poultryType', label: 'Type', format: 'text' },
    { key: 'houseCode', label: 'House', format: 'text' },
    { key: 'collectionsCount', label: 'Collections', format: 'integer' },
    { key: 'normalEggs', label: 'Normal', format: 'integer' },
    { key: 'smallEggs', label: 'Small', format: 'integer' },
    { key: 'crackedEggs', label: 'Cracked', format: 'integer' },
    { key: 'damagedEggs', label: 'Damaged', format: 'integer' },
    { key: 'totalEggs', label: 'Total eggs', format: 'integer' },
    { key: 'trays', label: 'Trays', format: 'trays' },
    { key: 'layingRatePct', label: 'Laying rate %', format: 'percent' },
  ];

  const rows = Array.from(cur.byFlock.values())
    .sort((a, b) => b.totalEggs - a.totalEggs)
    .map((f) => ({
      flockReference: f.flockReference,
      flockName: f.flockName,
      poultryType: f.poultryType,
      houseCode: f.houseCode,
      collectionsCount: f.collectionsCount,
      normalEggs: f.normalEggs,
      smallEggs: f.smallEggs,
      crackedEggs: f.crackedEggs,
      damagedEggs: f.damagedEggs,
      totalEggs: f.totalEggs,
      trays: convertEggsToUnit(f.totalEggs, defaultUnit.eggsPerUnit).fullUnits,
      layingRatePct: computeLayingRatePct(f.totalEggs, f.birdDays, f.poultryType, f.purpose),
    }));

  const totals = {
    flockReference: 'Total',
    collectionsCount: rows.reduce((s, r) => s + r.collectionsCount, 0),
    normalEggs: cur.normalEggs,
    smallEggs: cur.smallEggs,
    crackedEggs: cur.crackedEggs,
    damagedEggs: cur.damagedEggs,
    totalEggs: cur.totalEggs,
    trays: cur.trays,
    layingRatePct: cur.layingRatePct,
  };

  return {
    slug: 'egg-production',
    title: REPORT_DEFINITIONS['egg-production'].title,
    range: { from: range.from, to: range.to, days: range.days, clampedToToday: range.clampedToToday },
    comparisonRange: range.comparisonRange,
    granularity: range.granularity,
    generatedAt: new Date().toISOString(),
    queryCount,
    summary: [
      makeMetric('totalEggs', 'Total eggs', 'integer', cur.totalEggs, prev?.totalEggs ?? null, 'higher_is_better'),
      makeMetric('trays', 'Default trays', 'trays', cur.trays, prev?.trays ?? null, 'higher_is_better'),
      makeMetric('averageDailyEggs', 'Average daily eggs', 'decimal', cur.averageDailyEggs, prev?.averageDailyEggs ?? null, 'higher_is_better'),
      makeMetric('layingRatePct', 'Laying rate', 'percent', cur.layingRatePct, prev?.layingRatePct ?? null, 'higher_is_better'),
      makeMetric('lossPct', 'Cracked & damaged %', 'percent', cur.lossPct, prev?.lossPct ?? null, 'lower_is_better'),
      makeMetric('eggsPerBird', 'Eggs per bird', 'decimal', cur.eggsPerBird, prev?.eggsPerBird ?? null, 'higher_is_better'),
    ],
    series,
    columns,
    rows,
    totals,
    notes,
    definitions: REPORT_DEFINITIONS['egg-production'],
  };
}

// ─── 2. Mortality Report ─────────────────────────────────────────────────────

async function buildMortalityReport(range: ResolvedRange, flockId?: number): Promise<ReportResponse> {
  const fetchTo = range.to;
  let queryCount = 2;

  const [flocks, events] = await Promise.all([
    prisma.flock.findMany({
      where: flockId ? { id: flockId } : {},
      select: {
        id: true,
        reference: true,
        name: true,
        poultryType: true,
        purpose: true,
        status: true,
        initialPopulation: true,
        arrivalDate: true,
        closedAt: true,
        house: { select: { code: true, name: true } },
      },
      orderBy: { reference: 'asc' },
    }),
    prisma.flockEvent.findMany({
      where: {
        eventDate: { lte: nairobiDayEnd(fetchTo) },
        ...(flockId ? { flockId } : {}),
      },
      select: {
        id: true,
        flockId: true,
        eventType: true,
        quantityDelta: true,
        eventDate: true,
        reason: true,
      },
      orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const curRecon = reconstructFlockPeriodMetrics(flocks, events, range.from, range.to);
  const prevRecon = range.comparisonRange
    ? reconstructFlockPeriodMetrics(flocks, events, range.comparisonRange.from, range.comparisonRange.to)
    : null;

  const curEventIds = Array.from(curRecon.byFlock.values()).flatMap((r) => r.mortalityEventIds);
  let healthLinkedDeaths = 0;
  const diagByEventId = new Map<number, string>();

  if (curEventIds.length > 0) {
    queryCount += 1;
    const obs = await prisma.healthObservation.findMany({
      where: { flockEventId: { in: curEventIds } },
      select: {
        flockEventId: true,
        deceasedCount: true,
        incident: { select: { confirmedDiagnosis: true, suspectedCondition: true, title: true } },
      },
    });
    for (const o of obs) {
      if (o.flockEventId !== null) {
        healthLinkedDeaths += o.deceasedCount;
        const label = o.incident.confirmedDiagnosis || o.incident.suspectedCondition || o.incident.title;
        diagByEventId.set(o.flockEventId, label);
      }
    }
  }

  let totalDeaths = 0;
  let mortalityEventsCount = 0;
  let totalBirdsAtRisk = 0;
  const bucketMap = new Map<string, number>();
  const rows: Array<Record<string, string | number | null>> = [];

  for (const f of flocks) {
    const r = curRecon.byFlock.get(f.id)!;
    totalDeaths += r.periodDeaths;
    mortalityEventsCount += r.mortalityEventsCount;
    totalBirdsAtRisk += r.birdsAtRisk;

    for (const [dStr, deaths] of r.mortalityByDate.entries()) {
      const b = bucketForDate(dStr, range.granularity);
      bucketMap.set(b, (bucketMap.get(b) ?? 0) + deaths);
    }

    if (r.birdsAtRisk > 0 || r.periodDeaths > 0) {
      let topReason = '—';
      let topCount = 0;
      for (const [reason, count] of r.mortalityReasonCounts.entries()) {
        if (count > topCount) {
          topCount = count;
          topReason = reason;
        }
      }
      if (topReason === 'Unspecified' && r.mortalityEventIds.length > 0) {
        const diag = r.mortalityEventIds.map((id) => diagByEventId.get(id)).find(Boolean);
        if (diag) topReason = diag;
      }

      rows.push({
        flockReference: f.reference,
        flockName: f.name,
        poultryType: f.poultryType,
        openingBirds: r.openingBirds,
        birdsAtRisk: r.birdsAtRisk,
        deaths: r.periodDeaths,
        mortalityRatePct: r.mortalityRatePct,
        closingBirds: r.closingBirds,
        topReason,
      });
    }
  }

  const totalMortPctRaw = safeRate(totalDeaths, totalBirdsAtRisk, 100);
  const totalMortalityRatePct = totalMortPctRaw !== null ? round1(totalMortPctRaw) : null;

  let prevDeaths: number | null = null;
  let prevBirdsAtRisk: number | null = null;
  let prevMortRatePct: number | null = null;
  if (prevRecon) {
    prevDeaths = 0;
    prevBirdsAtRisk = 0;
    for (const r of prevRecon.byFlock.values()) {
      prevDeaths += r.periodDeaths;
      prevBirdsAtRisk += r.birdsAtRisk;
    }
    const pm = safeRate(prevDeaths, prevBirdsAtRisk, 100);
    prevMortRatePct = pm !== null ? round1(pm) : null;
  }

  const buckets = buildBuckets(range.from, range.to, range.granularity);
  const series: ReportSeriesConfig = {
    granularity: range.granularity,
    unit: 'birds',
    series: [{ key: 'deaths', label: 'Deaths', color: '#8A302B' }],
    points: buckets.map((bucket) => ({
      bucket,
      label: formatShortBucketLabel(bucket, range.granularity),
      values: { deaths: bucketMap.get(bucket) ?? 0 },
    })),
  };

  const notes = [
    ...range.notes,
    'Historical daily bird counts are reconstructed chronologically from recorded flock events (placements, additions, mortality, adjustments, and closures). Backdated or unrecorded count changes affect past figures.',
    'Positive administrative adjustments are included in birds at risk; house transfers have zero delta and are excluded from deaths.',
    'Health-linked deaths are counted from their linked FlockEvent(MORTALITY) only (never double-counted).',
  ];
  if (curRecon.flocksMissingPlacement.length > 0) {
    notes.push(
      `Flocks without a PLACEMENT event used initialPopulation fallback: ${curRecon.flocksMissingPlacement.join(', ')}.`,
    );
  }

  const columns: ReportColumnDef[] = [
    { key: 'flockReference', label: 'Flock', format: 'text' },
    { key: 'flockName', label: 'Name', format: 'text' },
    { key: 'poultryType', label: 'Type', format: 'text' },
    { key: 'openingBirds', label: 'Opening birds', format: 'integer' },
    { key: 'birdsAtRisk', label: 'Birds at risk', format: 'integer' },
    { key: 'deaths', label: 'Deaths', format: 'integer' },
    { key: 'mortalityRatePct', label: 'Mortality %', format: 'percent' },
    { key: 'closingBirds', label: 'Closing birds', format: 'integer' },
    { key: 'topReason', label: 'Top reason / diagnosis', format: 'text' },
  ];

  const totals = {
    flockReference: 'Total',
    openingBirds: rows.reduce((s, r) => s + Number(r.openingBirds ?? 0), 0),
    birdsAtRisk: totalBirdsAtRisk,
    deaths: totalDeaths,
    mortalityRatePct: totalMortalityRatePct,
    closingBirds: rows.reduce((s, r) => s + Number(r.closingBirds ?? 0), 0),
  };

  return {
    slug: 'mortality',
    title: REPORT_DEFINITIONS.mortality.title,
    range: { from: range.from, to: range.to, days: range.days, clampedToToday: range.clampedToToday },
    comparisonRange: range.comparisonRange,
    granularity: range.granularity,
    generatedAt: new Date().toISOString(),
    queryCount,
    summary: [
      makeMetric('totalDeaths', 'Total deaths', 'integer', totalDeaths, prevDeaths, 'lower_is_better'),
      makeMetric('mortalityRatePct', 'Mortality rate', 'percent', totalMortalityRatePct, prevMortRatePct, 'lower_is_better'),
      makeMetric('birdsAtRisk', 'Birds at risk', 'integer', totalBirdsAtRisk, prevBirdsAtRisk, 'neutral'),
      makeMetric('healthLinkedDeaths', 'Health-linked deaths', 'integer', healthLinkedDeaths, null, 'neutral'),
      makeMetric('mortalityEventsCount', 'Mortality events', 'integer', mortalityEventsCount, null, 'neutral'),
    ],
    series,
    columns,
    rows,
    totals,
    notes,
    definitions: REPORT_DEFINITIONS.mortality,
  };
}

// ─── 3. Flock Performance Report ─────────────────────────────────────────────

async function buildFlockPerformanceReport(
  range: ResolvedRange,
  flockId?: number,
): Promise<ReportResponse> {
  const fetchFrom = range.comparisonRange ? range.comparisonRange.from : range.from;
  const queryCount = 6;

  const [defaultUnit, flocks, events, collections, feedMovements, incidents] = await Promise.all([
    getDefaultEggsPerUnit(),
    prisma.flock.findMany({
      where: flockId ? { id: flockId } : {},
      select: {
        id: true,
        reference: true,
        name: true,
        poultryType: true,
        purpose: true,
        status: true,
        initialPopulation: true,
        arrivalDate: true,
        closedAt: true,
        house: { select: { code: true, name: true } },
      },
      orderBy: { reference: 'asc' },
    }),
    prisma.flockEvent.findMany({
      where: {
        eventDate: { lte: nairobiDayEnd(range.to) },
        ...(flockId ? { flockId } : {}),
      },
      select: {
        id: true,
        flockId: true,
        eventType: true,
        quantityDelta: true,
        eventDate: true,
        reason: true,
      },
      orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.eggCollection.findMany({
      where: {
        collectionDate: { gte: nairobiDayStart(fetchFrom), lte: nairobiDayEnd(range.to) },
        ...(flockId ? { flockId } : {}),
      },
      select: { flockId: true, collectionDate: true, totalEggs: true, liveBirdsAtCollection: true },
    }),
    prisma.feedStockMovement.findMany({
      where: {
        movementDate: { gte: nairobiDayStart(fetchFrom), lte: nairobiDayEnd(range.to) },
        movementType: 'FEED_ISSUED',
        flockId: flockId ? flockId : { not: null },
      },
      select: {
        flockId: true,
        movementDate: true,
        quantityDeltaGrams: true,
        reversedBy: { select: { id: true } },
      },
    }),
    prisma.healthIncident.findMany({
      where: {
        incidentDate: { gte: nairobiDayStart(fetchFrom), lte: nairobiDayEnd(range.to) },
        ...(flockId ? { flockId } : {}),
      },
      select: { flockId: true, incidentDate: true },
    }),
  ]);

  const computePerf = (pFrom: string, pTo: string) => {
    const recon = reconstructFlockPeriodMetrics(flocks, events, pFrom, pTo);
    const eggsByFlock = new Map<number, { totalEggs: number; birdDays: number }>();
    const feedGramsByFlock = new Map<number, number>();
    const incidentsByFlock = new Map<number, number>();
    const bucketMap = new Map<string, { eggs: number; feedKg: number }>();
    let reversedExcludedCount = 0;

    for (const c of collections) {
      const dStr = toNairobiDateString(c.collectionDate);
      if (dStr < pFrom || dStr > pTo) continue;
      const e = eggsByFlock.get(c.flockId) ?? { totalEggs: 0, birdDays: 0 };
      e.totalEggs += c.totalEggs;
      e.birdDays += c.liveBirdsAtCollection;
      eggsByFlock.set(c.flockId, e);
      const b = bucketForDate(dStr, range.granularity);
      const bv = bucketMap.get(b) ?? { eggs: 0, feedKg: 0 };
      bv.eggs += c.totalEggs;
      bucketMap.set(b, bv);
    }

    for (const m of feedMovements) {
      const dStr = toNairobiDateString(m.movementDate);
      if (dStr < pFrom || dStr > pTo) continue;
      if (m.reversedBy) {
        reversedExcludedCount += 1;
        continue;
      }
      if (m.flockId === null) continue;
      const grams = Math.abs(m.quantityDeltaGrams);
      feedGramsByFlock.set(m.flockId, (feedGramsByFlock.get(m.flockId) ?? 0) + grams);
      const b = bucketForDate(dStr, range.granularity);
      const bv = bucketMap.get(b) ?? { eggs: 0, feedKg: 0 };
      bv.feedKg = round2(bv.feedKg + grams / 1000);
      bucketMap.set(b, bv);
    }

    for (const inc of incidents) {
      const dStr = toNairobiDateString(inc.incidentDate);
      if (dStr < pFrom || dStr > pTo) continue;
      incidentsByFlock.set(inc.flockId, (incidentsByFlock.get(inc.flockId) ?? 0) + 1);
    }

    let totalDeaths = 0;
    let totalBirdsAtRisk = 0;
    let totalActiveBirdDays = 0;
    let totalAvgLiveBirds = 0;
    let totalFeedGrams = 0;
    let totalEggs = 0;
    let eligibleEggs = 0;
    let eligibleBirdDays = 0;
    let eligibleFeedGrams = 0;
    let hasMeatFlock = false;

    const rows: Array<Record<string, string | number | null>> = [];

    for (const f of flocks) {
      const r = recon.byFlock.get(f.id)!;
      const pt = f.poultryType as PoultryType;
      const purpose = (f.purpose as FlockPurpose | null) ?? null;
      const laying = isLayingEligible(pt, purpose);
      if (!laying) hasMeatFlock = true;

      const fEggs = eggsByFlock.get(f.id)?.totalEggs ?? 0;
      const fEggBirdDays = eggsByFlock.get(f.id)?.birdDays ?? 0;
      const fFeedGrams = feedGramsByFlock.get(f.id) ?? 0;
      const fInc = incidentsByFlock.get(f.id) ?? 0;

      totalDeaths += r.periodDeaths;
      totalBirdsAtRisk += r.birdsAtRisk;
      totalActiveBirdDays += r.activeBirdDays;
      totalAvgLiveBirds += r.averageLiveBirds;
      totalFeedGrams += fFeedGrams;
      totalEggs += fEggs;
      if (laying) {
        eligibleEggs += fEggs;
        eligibleBirdDays += fEggBirdDays;
        eligibleFeedGrams += fFeedGrams;
      }

      const feedPerBirdRaw = safeRate(fFeedGrams, r.activeBirdDays);
      const eggsPerBirdRaw = laying ? safeRate(fEggs, r.averageLiveBirds) : null;
      const feedPerEggRaw = laying ? safeRate(fFeedGrams, fEggs) : null;
      const feedPerTrayRaw =
        laying && fEggs > 0 ? safeRate(fFeedGrams / 1000, fEggs / defaultUnit.eggsPerUnit) : null;

      rows.push({
        flockReference: f.reference,
        flockName: f.name,
        poultryType: pt,
        purpose: purpose ?? '—',
        status: f.status,
        openingBirds: r.openingBirds,
        closingBirds: r.closingBirds,
        averageLiveBirds: r.averageLiveBirds,
        deaths: r.periodDeaths,
        mortalityRatePct: r.mortalityRatePct,
        feedIssuedKg: round2(fFeedGrams / 1000),
        feedPerBirdGramsPerDay: feedPerBirdRaw !== null ? round1(feedPerBirdRaw) : null,
        totalEggs: laying ? fEggs : null,
        layingRatePct: computeLayingRatePct(fEggs, fEggBirdDays, pt, purpose),
        eggsPerBird: eggsPerBirdRaw !== null ? round1(eggsPerBirdRaw) : null,
        feedPerEggGrams: feedPerEggRaw !== null ? round1(feedPerEggRaw) : null,
        feedPerTrayKg: feedPerTrayRaw !== null ? round2(feedPerTrayRaw) : null,
        healthIncidents: fInc,
      });
    }

    const mortPctRaw = safeRate(totalDeaths, totalBirdsAtRisk, 100);
    const layingPctRaw = safeRate(eligibleEggs, eligibleBirdDays, 100);
    const feedPerBirdRaw = safeRate(totalFeedGrams, totalActiveBirdDays);
    const feedPerEggRaw = safeRate(eligibleFeedGrams, eligibleEggs);

    return {
      rows,
      bucketMap,
      flocksTracked: flocks.length,
      totalAvgLiveBirds: round1(totalAvgLiveBirds),
      totalDeaths,
      mortalityRatePct: mortPctRaw !== null ? round1(mortPctRaw) : null,
      totalEggs,
      layingRatePct: layingPctRaw !== null ? round1(layingPctRaw) : null,
      totalFeedIssuedKg: round2(totalFeedGrams / 1000),
      feedPerBirdGramsPerDay: feedPerBirdRaw !== null ? round1(feedPerBirdRaw) : null,
      feedPerEggGrams: feedPerEggRaw !== null ? round1(feedPerEggRaw) : null,
      reversedExcludedCount,
      hasMeatFlock,
      flocksMissingPlacement: recon.flocksMissingPlacement,
    };
  };

  const cur = computePerf(range.from, range.to);
  const prev = range.comparisonRange
    ? computePerf(range.comparisonRange.from, range.comparisonRange.to)
    : null;

  const buckets = buildBuckets(range.from, range.to, range.granularity);
  const series: ReportSeriesConfig = {
    granularity: range.granularity,
    unit: 'mixed',
    series: [
      { key: 'eggs', label: 'Eggs collected', color: '#1F4D3A' },
      { key: 'feedKg', label: 'Feed issued (kg)', color: '#B45309' },
    ],
    points: buckets.map((bucket) => ({
      bucket,
      label: formatShortBucketLabel(bucket, range.granularity),
      values: cur.bucketMap.get(bucket) ?? { eggs: 0, feedKg: 0 },
    })),
  };

  const notes = [
    ...range.notes,
    'Historical daily bird counts are reconstructed chronologically from recorded flock events. Backdated or unrecorded count changes affect past figures.',
    'Reversed feed movements and STOCK_REVERSAL rows are excluded from net feed issued.',
  ];
  if (cur.hasMeatFlock) {
    notes.push(
      'Meat/broiler flocks show population, mortality, feed, and health incidents only; bird weight and FCR are not tracked in this system.',
    );
  }
  if (cur.reversedExcludedCount > 0) {
    notes.push(`Excluded ${cur.reversedExcludedCount} reversed feed issue movement(s).`);
  }

  const columns: ReportColumnDef[] = [
    { key: 'flockReference', label: 'Flock', format: 'text' },
    { key: 'flockName', label: 'Name', format: 'text' },
    { key: 'poultryType', label: 'Type', format: 'text' },
    { key: 'purpose', label: 'Purpose', format: 'text' },
    { key: 'status', label: 'Status', format: 'text' },
    { key: 'openingBirds', label: 'Opening', format: 'integer' },
    { key: 'closingBirds', label: 'Closing', format: 'integer' },
    { key: 'averageLiveBirds', label: 'Avg live birds', format: 'decimal' },
    { key: 'deaths', label: 'Deaths', format: 'integer' },
    { key: 'mortalityRatePct', label: 'Mortality %', format: 'percent' },
    { key: 'feedIssuedKg', label: 'Feed (kg)', format: 'kg' },
    { key: 'feedPerBirdGramsPerDay', label: 'Feed g/bird/day', format: 'grams' },
    { key: 'totalEggs', label: 'Eggs', format: 'integer' },
    { key: 'layingRatePct', label: 'Laying %', format: 'percent' },
    { key: 'eggsPerBird', label: 'Eggs/bird', format: 'decimal' },
    { key: 'feedPerEggGrams', label: 'Feed g/egg', format: 'grams' },
    { key: 'feedPerTrayKg', label: 'Feed kg/tray', format: 'kg' },
    { key: 'healthIncidents', label: 'Health incidents', format: 'integer' },
  ];

  const totals = {
    flockReference: 'Total',
    deaths: cur.totalDeaths,
    mortalityRatePct: cur.mortalityRatePct,
    feedIssuedKg: cur.totalFeedIssuedKg,
    feedPerBirdGramsPerDay: cur.feedPerBirdGramsPerDay,
    totalEggs: cur.totalEggs,
    layingRatePct: cur.layingRatePct,
    feedPerEggGrams: cur.feedPerEggGrams,
  };

  return {
    slug: 'flock-performance',
    title: REPORT_DEFINITIONS['flock-performance'].title,
    range: { from: range.from, to: range.to, days: range.days, clampedToToday: range.clampedToToday },
    comparisonRange: range.comparisonRange,
    granularity: range.granularity,
    generatedAt: new Date().toISOString(),
    queryCount,
    summary: [
      makeMetric('averageLiveBirds', 'Avg live birds', 'decimal', cur.totalAvgLiveBirds, prev?.totalAvgLiveBirds ?? null, 'neutral'),
      makeMetric('mortalityRatePct', 'Mortality rate', 'percent', cur.mortalityRatePct, prev?.mortalityRatePct ?? null, 'lower_is_better'),
      makeMetric('totalEggs', 'Total eggs', 'integer', cur.totalEggs, prev?.totalEggs ?? null, 'higher_is_better'),
      makeMetric('layingRatePct', 'Laying rate', 'percent', cur.layingRatePct, prev?.layingRatePct ?? null, 'higher_is_better'),
      makeMetric('totalFeedIssuedKg', 'Net feed issued', 'kg', cur.totalFeedIssuedKg, prev?.totalFeedIssuedKg ?? null, 'neutral'),
      makeMetric('feedPerBirdGramsPerDay', 'Feed g/bird/day', 'grams', cur.feedPerBirdGramsPerDay, prev?.feedPerBirdGramsPerDay ?? null, 'lower_is_better'),
      makeMetric('feedPerEggGrams', 'Feed g/egg', 'grams', cur.feedPerEggGrams, prev?.feedPerEggGrams ?? null, 'lower_is_better'),
    ],
    series,
    columns,
    rows: cur.rows,
    totals,
    notes,
    definitions: REPORT_DEFINITIONS['flock-performance'],
  };
}

// ─── 4. Sales Report ─────────────────────────────────────────────────────────

async function buildSalesReport(range: ResolvedRange): Promise<ReportResponse> {
  const fetchFrom = range.comparisonRange ? range.comparisonRange.from : range.from;
  const startBound = nairobiDayStart(fetchFrom);
  const endBound = nairobiDayEnd(range.to);
  const queryCount = 3;

  // Intentionally select NO customer phone numbers and NO M-Pesa externalRef codes.
  const [orders, verifiedPayments, processedRefunds] = await Promise.all([
    prisma.order.findMany({
      where: {
        status: { in: [...CONFIRMED_OR_LATER_STATUSES] },
        OR: [
          { confirmedAt: { gte: startBound, lte: endBound } },
          { confirmedAt: null, createdAt: { gte: startBound, lte: endBound } },
        ],
      },
      select: {
        id: true,
        status: true,
        fulfilmentMethod: true,
        paymentMethod: true,
        subtotalMinor: true,
        totalMinor: true,
        confirmedAt: true,
        createdAt: true,
        items: {
          select: {
            productId: true,
            skuSnapshot: true,
            nameSnapshot: true,
            saleUnitLabelSnapshot: true,
            quantityUnits: true,
            lineTotalMinor: true,
          },
        },
      },
    }),
    prisma.paymentTransaction.findMany({
      where: {
        status: 'VERIFIED',
        OR: [
          { verifiedAt: { gte: startBound, lte: endBound } },
          { verifiedAt: null, createdAt: { gte: startBound, lte: endBound } },
        ],
      },
      select: {
        id: true,
        method: true,
        amountMinor: true,
        verifiedAt: true,
        createdAt: true,
      },
    }),
    prisma.refund.findMany({
      where: {
        status: 'PROCESSED',
        OR: [
          { processedAt: { gte: startBound, lte: endBound } },
          { processedAt: null, createdAt: { gte: startBound, lte: endBound } },
        ],
      },
      select: {
        id: true,
        amountMinor: true,
        processedAt: true,
        createdAt: true,
        paymentTransaction: { select: { status: true } },
      },
    }),
  ]);

  const computeSales = (pFrom: string, pTo: string) => {
    let bookedOrderValueMinor = 0;
    let confirmedOrdersCount = 0;
    let totalUnitsSold = 0;
    let grossVerifiedPaymentsMinor = 0;
    let processedRefundsDeductedMinor = 0;
    let skippedReversedPaymentRefunds = 0;

    const bucketMap = new Map<string, { bookedOrderValueMinor: number; verifiedCashReceivedMinor: number }>();
    const byProduct = new Map<
      number,
      {
        sku: string;
        productName: string;
        saleUnitLabel: string;
        ordersSet: Set<number>;
        unitsSold: number;
        revenueMinor: number;
      }
    >();

    for (const o of orders) {
      const dStr = toNairobiDateString(o.confirmedAt ?? o.createdAt);
      if (dStr < pFrom || dStr > pTo) continue;

      const val = Number(o.subtotalMinor);
      bookedOrderValueMinor += val;
      confirmedOrdersCount += 1;

      const b = bucketForDate(dStr, range.granularity);
      const bv = bucketMap.get(b) ?? { bookedOrderValueMinor: 0, verifiedCashReceivedMinor: 0 };
      bv.bookedOrderValueMinor += val;
      bucketMap.set(b, bv);

      for (const it of o.items) {
        totalUnitsSold += it.quantityUnits;
        const pAgg = byProduct.get(it.productId) ?? {
          sku: it.skuSnapshot,
          productName: it.nameSnapshot,
          saleUnitLabel: it.saleUnitLabelSnapshot,
          ordersSet: new Set<number>(),
          unitsSold: 0,
          revenueMinor: 0,
        };
        pAgg.ordersSet.add(o.id);
        pAgg.unitsSold += it.quantityUnits;
        pAgg.revenueMinor += Number(it.lineTotalMinor);
        byProduct.set(it.productId, pAgg);
      }
    }

    for (const p of verifiedPayments) {
      const dStr = toNairobiDateString(p.verifiedAt ?? p.createdAt);
      if (dStr < pFrom || dStr > pTo) continue;
      const amt = Number(p.amountMinor);
      grossVerifiedPaymentsMinor += amt;
      const b = bucketForDate(dStr, range.granularity);
      const bv = bucketMap.get(b) ?? { bookedOrderValueMinor: 0, verifiedCashReceivedMinor: 0 };
      bv.verifiedCashReceivedMinor += amt;
      bucketMap.set(b, bv);
    }

    for (const r of processedRefunds) {
      const dStr = toNairobiDateString(r.processedAt ?? r.createdAt);
      if (dStr < pFrom || dStr > pTo) continue;
      // Avoid double-deducting a refund linked to a payment already marked REVERSED
      if (r.paymentTransaction.status !== 'VERIFIED') {
        skippedReversedPaymentRefunds += 1;
        continue;
      }
      const amt = Number(r.amountMinor);
      processedRefundsDeductedMinor += amt;
      const b = bucketForDate(dStr, range.granularity);
      const bv = bucketMap.get(b) ?? { bookedOrderValueMinor: 0, verifiedCashReceivedMinor: 0 };
      bv.verifiedCashReceivedMinor -= amt;
      bucketMap.set(b, bv);
    }

    const verifiedCashReceivedMinor = grossVerifiedPaymentsMinor - processedRefundsDeductedMinor;
    const avgRaw = safeRate(bookedOrderValueMinor, confirmedOrdersCount);

    return {
      bookedOrderValueMinor,
      confirmedOrdersCount,
      grossVerifiedPaymentsMinor,
      processedRefundsDeductedMinor,
      verifiedCashReceivedMinor,
      averageOrderValueMinor: avgRaw !== null ? Math.round(avgRaw) : null,
      totalUnitsSold,
      byProduct,
      bucketMap,
      skippedReversedPaymentRefunds,
    };
  };

  const cur = computeSales(range.from, range.to);
  const prev = range.comparisonRange
    ? computeSales(range.comparisonRange.from, range.comparisonRange.to)
    : null;

  const buckets = buildBuckets(range.from, range.to, range.granularity);
  const series: ReportSeriesConfig = {
    granularity: range.granularity,
    unit: 'KES_minor',
    series: [
      { key: 'bookedOrderValueMinor', label: 'Booked order value', color: '#1F4D3A' },
      { key: 'verifiedCashReceivedMinor', label: 'Verified cash received', color: '#2F6F4E' },
    ],
    points: buckets.map((bucket) => ({
      bucket,
      label: formatShortBucketLabel(bucket, range.granularity),
      values: cur.bucketMap.get(bucket) ?? { bookedOrderValueMinor: 0, verifiedCashReceivedMinor: 0 },
    })),
  };

  const notes = [
    ...range.notes,
    'Booked order value (confirmed-or-later orders by confirmation date) and verified cash received (verified payments by verification date) are shown separately because dates can differ and orders may be partially paid, overpaid, or cancelled.',
    'Transport fees (deliveryFeeMinor) are excluded because customers pay riders/carriers directly.',
    'Customer phone numbers and M-Pesa transaction codes are excluded from this report and export.',
  ];
  if (cur.skippedReversedPaymentRefunds > 0) {
    notes.push(
      `Skipped ${cur.skippedReversedPaymentRefunds} processed refund(s) linked to already-REVERSED payment(s) to prevent double deduction.`,
    );
  }

  const columns: ReportColumnDef[] = [
    { key: 'sku', label: 'SKU', format: 'text' },
    { key: 'productName', label: 'Product', format: 'text' },
    { key: 'saleUnitLabel', label: 'Unit', format: 'text' },
    { key: 'ordersCount', label: 'Orders', format: 'integer' },
    { key: 'unitsSold', label: 'Units sold', format: 'integer' },
    { key: 'revenueMinor', label: 'Booked revenue', format: 'currency_minor' },
  ];

  const rows = Array.from(cur.byProduct.values())
    .sort((a, b) => b.revenueMinor - a.revenueMinor)
    .map((p) => ({
      sku: p.sku,
      productName: p.productName,
      saleUnitLabel: p.saleUnitLabel,
      ordersCount: p.ordersSet.size,
      unitsSold: p.unitsSold,
      revenueMinor: p.revenueMinor,
    }));

  const totals = {
    sku: 'Total',
    ordersCount: cur.confirmedOrdersCount,
    unitsSold: cur.totalUnitsSold,
    revenueMinor: cur.bookedOrderValueMinor,
  };

  return {
    slug: 'sales',
    title: REPORT_DEFINITIONS.sales.title,
    range: { from: range.from, to: range.to, days: range.days, clampedToToday: range.clampedToToday },
    comparisonRange: range.comparisonRange,
    granularity: range.granularity,
    generatedAt: new Date().toISOString(),
    queryCount,
    summary: [
      makeMetric('bookedOrderValueMinor', 'Booked order value', 'currency_minor', cur.bookedOrderValueMinor, prev?.bookedOrderValueMinor ?? null, 'higher_is_better'),
      makeMetric('verifiedCashReceivedMinor', 'Verified cash received', 'currency_minor', cur.verifiedCashReceivedMinor, prev?.verifiedCashReceivedMinor ?? null, 'higher_is_better'),
      makeMetric('confirmedOrdersCount', 'Confirmed orders', 'integer', cur.confirmedOrdersCount, prev?.confirmedOrdersCount ?? null, 'higher_is_better'),
      makeMetric('averageOrderValueMinor', 'Average order value', 'currency_minor', cur.averageOrderValueMinor, prev?.averageOrderValueMinor ?? null, 'higher_is_better'),
      makeMetric('totalUnitsSold', 'Units sold', 'integer', cur.totalUnitsSold, prev?.totalUnitsSold ?? null, 'higher_is_better'),
      makeMetric('processedRefundsDeductedMinor', 'Processed refunds deducted', 'currency_minor', cur.processedRefundsDeductedMinor, prev?.processedRefundsDeductedMinor ?? null, 'lower_is_better'),
    ],
    series,
    columns,
    rows,
    totals,
    notes,
    definitions: REPORT_DEFINITIONS.sales,
  };
}

// ─── 5. Income & Expenses (P&L) Report ───────────────────────────────────────

async function buildFinancePnlReport(range: ResolvedRange): Promise<ReportResponse> {
  await ensureDefaultFinanceCategories();
  let queryCount = 1;

  // Reuse the exact Finance range aggregation (single source of truth)
  const cur = await getFinanceRangeTotals(range.from, range.to);
  queryCount += 1;

  const prev = range.comparisonRange
    ? await getFinanceRangeTotals(range.comparisonRange.from, range.comparisonRange.to)
    : null;
  if (prev) queryCount += 1;

  const bucketMap = new Map<string, { incomeMinor: number; expenseMinor: number }>();
  for (const r of cur.rows) {
    const dStr = toNairobiDateString(r.entryDate);
    const b = bucketForDate(dStr, range.granularity);
    const bv = bucketMap.get(b) ?? { incomeMinor: 0, expenseMinor: 0 };
    const amt = Number(r.amountMinor);
    if (r.type === 'INCOME') bv.incomeMinor += amt;
    else bv.expenseMinor += amt;
    bucketMap.set(b, bv);
  }

  const curMarginRaw =
    cur.totalIncomeMinor > 0 ? safeRate(cur.netProfitMinor, cur.totalIncomeMinor, 100) : null;
  const prevMarginRaw =
    prev && prev.totalIncomeMinor > 0
      ? safeRate(prev.netProfitMinor, prev.totalIncomeMinor, 100)
      : null;

  const buckets = buildBuckets(range.from, range.to, range.granularity);
  const series: ReportSeriesConfig = {
    granularity: range.granularity,
    unit: 'KES_minor',
    series: [
      { key: 'incomeMinor', label: 'Income', color: '#1F4D3A' },
      { key: 'expenseMinor', label: 'Expenses', color: '#8A302B' },
    ],
    points: buckets.map((bucket) => ({
      bucket,
      label: formatShortBucketLabel(bucket, range.granularity),
      values: bucketMap.get(bucket) ?? { incomeMinor: 0, expenseMinor: 0 },
    })),
  };

  const columns: ReportColumnDef[] = [
    { key: 'categoryName', label: 'Category', format: 'text' },
    { key: 'type', label: 'Type', format: 'text' },
    { key: 'entryCount', label: 'Entries', format: 'integer' },
    { key: 'totalMinor', label: 'Total', format: 'currency_minor' },
    { key: 'sharePct', label: 'Share of type %', format: 'percent' },
  ];

  const rows = cur.byCategory.map((c) => {
    const denom = c.type === 'INCOME' ? cur.totalIncomeMinor : cur.totalExpenseMinor;
    const shareRaw = safeRate(c.totalMinor, denom, 100);
    return {
      categoryName: c.categoryName,
      type: c.type,
      entryCount: c.entryCount,
      totalMinor: c.totalMinor,
      sharePct: shareRaw !== null ? round1(shareRaw) : null,
    };
  });

  const totals = {
    categoryName: 'Net profit',
    entryCount: cur.rows.length,
    totalMinor: cur.netProfitMinor,
  };

  const notes = [
    ...range.notes,
    'Reuses Finance getFinanceRangeTotals directly; voided finance entries are excluded.',
    'Transport fees paid directly to riders/carriers are excluded and never enter Finance.',
  ];

  return {
    slug: 'finance-pnl',
    title: REPORT_DEFINITIONS['finance-pnl'].title,
    range: { from: range.from, to: range.to, days: range.days, clampedToToday: range.clampedToToday },
    comparisonRange: range.comparisonRange,
    granularity: range.granularity,
    generatedAt: new Date().toISOString(),
    queryCount,
    summary: [
      makeMetric('totalIncomeMinor', 'Total income', 'currency_minor', cur.totalIncomeMinor, prev?.totalIncomeMinor ?? null, 'higher_is_better'),
      makeMetric('totalExpenseMinor', 'Total expenses', 'currency_minor', cur.totalExpenseMinor, prev?.totalExpenseMinor ?? null, 'lower_is_better'),
      makeMetric('netProfitMinor', 'Net profit', 'currency_minor', cur.netProfitMinor, prev?.netProfitMinor ?? null, 'higher_is_better'),
      makeMetric('profitMarginPct', 'Profit margin', 'percent', curMarginRaw !== null ? round1(curMarginRaw) : null, prevMarginRaw !== null ? round1(prevMarginRaw) : null, 'higher_is_better'),
      makeMetric('activeEntriesCount', 'Active entries', 'integer', cur.rows.length, prev ? prev.rows.length : null, 'neutral'),
    ],
    series,
    columns,
    rows,
    totals,
    notes,
    definitions: REPORT_DEFINITIONS['finance-pnl'],
  };
}

// ─── 6. Suppliers Report ─────────────────────────────────────────────────────

async function buildSuppliersReport(range: ResolvedRange): Promise<ReportResponse> {
  const endBound = nairobiDayEnd(range.to);
  const queryCount = 3;

  const [suppliers, deliveries, payments] = await Promise.all([
    prisma.supplier.findMany({
      select: { id: true, name: true, category: true, isActive: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    }),
    prisma.supplierDelivery.findMany({
      where: { voidedAt: null, deliveryDate: { lte: endBound } },
      select: { supplierId: true, deliveryDate: true, amountMinor: true, rating: true },
    }),
    prisma.supplierPayment.findMany({
      where: { voidedAt: null, paymentDate: { lte: endBound } },
      select: { supplierId: true, paymentDate: true, amountMinor: true },
    }),
  ]);

  const computeSuppliers = (pFrom: string, pTo: string) => {
    const map = new Map<
      number,
      {
        openingDel: number;
        openingPay: number;
        periodDel: number;
        periodPay: number;
        ratingSum: number;
        ratingCount: number;
      }
    >();
    for (const s of suppliers) {
      map.set(s.id, { openingDel: 0, openingPay: 0, periodDel: 0, periodPay: 0, ratingSum: 0, ratingCount: 0 });
    }

    const bucketMap = new Map<string, { deliveriesMinor: number; paymentsMinor: number }>();

    for (const d of deliveries) {
      const dStr = toNairobiDateString(d.deliveryDate);
      if (dStr > pTo) continue;
      const entry = map.get(d.supplierId);
      if (!entry) continue;
      const amt = Number(d.amountMinor);
      if (dStr < pFrom) {
        entry.openingDel += amt;
      } else {
        entry.periodDel += amt;
        const b = bucketForDate(dStr, range.granularity);
        const bv = bucketMap.get(b) ?? { deliveriesMinor: 0, paymentsMinor: 0 };
        bv.deliveriesMinor += amt;
        bucketMap.set(b, bv);
      }
      if (d.rating !== null) {
        entry.ratingSum += d.rating;
        entry.ratingCount += 1;
      }
    }

    for (const p of payments) {
      const dStr = toNairobiDateString(p.paymentDate);
      if (dStr > pTo) continue;
      const entry = map.get(p.supplierId);
      if (!entry) continue;
      const amt = Number(p.amountMinor);
      if (dStr < pFrom) {
        entry.openingPay += amt;
      } else {
        entry.periodPay += amt;
        const b = bucketForDate(dStr, range.granularity);
        const bv = bucketMap.get(b) ?? { deliveriesMinor: 0, paymentsMinor: 0 };
        bv.paymentsMinor += amt;
        bucketMap.set(b, bv);
      }
    }

    let openingBalanceMinor = 0;
    let periodDeliveriesMinor = 0;
    let periodPaymentsMinor = 0;
    let closingBalanceMinor = 0;

    const rows = suppliers.map((s) => {
      const e = map.get(s.id)!;
      const open = e.openingDel - e.openingPay;
      const close = open + e.periodDel - e.periodPay;
      openingBalanceMinor += open;
      periodDeliveriesMinor += e.periodDel;
      periodPaymentsMinor += e.periodPay;
      closingBalanceMinor += close;

      return {
        supplierName: s.name,
        category: s.category,
        isActive: s.isActive ? 'Active' : 'Inactive',
        openingBalanceMinor: open,
        periodDeliveriesMinor: e.periodDel,
        periodPaymentsMinor: e.periodPay,
        closingBalanceMinor: close,
        averageRating: e.ratingCount > 0 ? round1(e.ratingSum / e.ratingCount) : null,
      };
    });

    return {
      rows,
      bucketMap,
      openingBalanceMinor,
      periodDeliveriesMinor,
      periodPaymentsMinor,
      closingBalanceMinor,
      activeSuppliersCount: suppliers.filter((s) => s.isActive).length,
    };
  };

  const cur = computeSuppliers(range.from, range.to);
  const prev = range.comparisonRange
    ? computeSuppliers(range.comparisonRange.from, range.comparisonRange.to)
    : null;

  const buckets = buildBuckets(range.from, range.to, range.granularity);
  const series: ReportSeriesConfig = {
    granularity: range.granularity,
    unit: 'KES_minor',
    series: [
      { key: 'deliveriesMinor', label: 'Deliveries', color: '#B45309' },
      { key: 'paymentsMinor', label: 'Payments', color: '#1F4D3A' },
    ],
    points: buckets.map((bucket) => ({
      bucket,
      label: formatShortBucketLabel(bucket, range.granularity),
      values: cur.bucketMap.get(bucket) ?? { deliveriesMinor: 0, paymentsMinor: 0 },
    })),
  };

  const notes = [
    ...range.notes,
    'Voided deliveries and voided payments are excluded from all totals and balances.',
    'Closing balance equals the live supplier outstanding balance when the end date is today (Africa/Nairobi).',
  ];

  const columns: ReportColumnDef[] = [
    { key: 'supplierName', label: 'Supplier', format: 'text' },
    { key: 'category', label: 'Category', format: 'text' },
    { key: 'isActive', label: 'Status', format: 'text' },
    { key: 'openingBalanceMinor', label: 'Opening balance', format: 'currency_minor' },
    { key: 'periodDeliveriesMinor', label: 'Deliveries', format: 'currency_minor' },
    { key: 'periodPaymentsMinor', label: 'Payments', format: 'currency_minor' },
    { key: 'closingBalanceMinor', label: 'Closing balance', format: 'currency_minor' },
    { key: 'averageRating', label: 'Avg rating', format: 'decimal' },
  ];

  const totals = {
    supplierName: 'Total',
    openingBalanceMinor: cur.openingBalanceMinor,
    periodDeliveriesMinor: cur.periodDeliveriesMinor,
    periodPaymentsMinor: cur.periodPaymentsMinor,
    closingBalanceMinor: cur.closingBalanceMinor,
  };

  return {
    slug: 'suppliers',
    title: REPORT_DEFINITIONS.suppliers.title,
    range: { from: range.from, to: range.to, days: range.days, clampedToToday: range.clampedToToday },
    comparisonRange: range.comparisonRange,
    granularity: range.granularity,
    generatedAt: new Date().toISOString(),
    queryCount,
    summary: [
      makeMetric('openingBalanceMinor', 'Opening balance', 'currency_minor', cur.openingBalanceMinor, prev?.openingBalanceMinor ?? null, 'neutral'),
      makeMetric('periodDeliveriesMinor', 'Period deliveries', 'currency_minor', cur.periodDeliveriesMinor, prev?.periodDeliveriesMinor ?? null, 'neutral'),
      makeMetric('periodPaymentsMinor', 'Period payments', 'currency_minor', cur.periodPaymentsMinor, prev?.periodPaymentsMinor ?? null, 'neutral'),
      makeMetric('closingBalanceMinor', 'Closing balance', 'currency_minor', cur.closingBalanceMinor, prev?.closingBalanceMinor ?? null, 'lower_is_better'),
      makeMetric('activeSuppliersCount', 'Active suppliers', 'integer', cur.activeSuppliersCount, null, 'neutral'),
    ],
    series,
    columns,
    rows: cur.rows,
    totals,
    notes,
    definitions: REPORT_DEFINITIONS.suppliers,
  };
}

// ─── 7. Feed Use Report ──────────────────────────────────────────────────────

async function buildFeedUseReport(range: ResolvedRange, flockId?: number): Promise<ReportResponse> {
  const fetchFrom = range.comparisonRange ? range.comparisonRange.from : range.from;
  const queryCount = 4;

  const [feedTypes, movements, flocks, events] = await Promise.all([
    prisma.feedType.findMany({
      select: {
        id: true,
        code: true,
        name: true,
        poultryCategory: true,
        currentStockGrams: true,
        lowStockThresholdGrams: true,
        isActive: true,
      },
      orderBy: { name: 'asc' },
    }),
    prisma.feedStockMovement.findMany({
      where: {
        movementDate: { gte: nairobiDayStart(fetchFrom), lte: nairobiDayEnd(range.to) },
        ...(flockId ? { flockId } : {}),
      },
      select: {
        feedTypeId: true,
        flockId: true,
        movementType: true,
        quantityDeltaGrams: true,
        movementDate: true,
        reversedBy: { select: { id: true } },
      },
      orderBy: [{ movementDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.flock.findMany({
      where: flockId ? { id: flockId } : {},
      select: {
        id: true,
        reference: true,
        name: true,
        poultryType: true,
        purpose: true,
        status: true,
        initialPopulation: true,
        arrivalDate: true,
        closedAt: true,
        house: { select: { code: true, name: true } },
      },
    }),
    prisma.flockEvent.findMany({
      where: {
        eventDate: { lte: nairobiDayEnd(range.to) },
        ...(flockId ? { flockId } : {}),
      },
      select: {
        id: true,
        flockId: true,
        eventType: true,
        quantityDelta: true,
        eventDate: true,
        reason: true,
      },
      orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const computeFeed = (pFrom: string, pTo: string) => {
    const recon = reconstructFlockPeriodMetrics(flocks, events, pFrom, pTo);
    const byType = new Map<
      number,
      { issuedGrams: number; receivedGrams: number; adjustmentsGrams: number }
    >();
    for (const ft of feedTypes) {
      byType.set(ft.id, { issuedGrams: 0, receivedGrams: 0, adjustmentsGrams: 0 });
    }

    const bucketMap = new Map<string, { issuedKg: number; receivedKg: number }>();
    const flocksReceivingFeed = new Set<number>();
    let totalIssuedGrams = 0;
    let totalFlockIssuedGrams = 0;
    let totalReceivedGrams = 0;
    let totalAdjustmentsGrams = 0;
    let reversedExcludedCount = 0;

    for (const m of movements) {
      const dStr = toNairobiDateString(m.movementDate);
      if (dStr < pFrom || dStr > pTo) continue;

      if (m.movementType === 'STOCK_REVERSAL') {
        continue;
      }
      if (m.reversedBy) {
        reversedExcludedCount += 1;
        continue;
      }

      const agg = byType.get(m.feedTypeId);
      const b = bucketForDate(dStr, range.granularity);
      const bv = bucketMap.get(b) ?? { issuedKg: 0, receivedKg: 0 };

      if (m.movementType === 'FEED_ISSUED') {
        const g = Math.abs(m.quantityDeltaGrams);
        totalIssuedGrams += g;
        if (m.flockId !== null) {
          totalFlockIssuedGrams += g;
          flocksReceivingFeed.add(m.flockId);
        }
        if (agg) agg.issuedGrams += g;
        bv.issuedKg = round2(bv.issuedKg + g / 1000);
      } else if (m.movementType === 'STOCK_RECEIVED') {
        const g = m.quantityDeltaGrams;
        totalReceivedGrams += g;
        if (agg) agg.receivedGrams += g;
        bv.receivedKg = round2(bv.receivedKg + g / 1000);
      } else if (m.movementType === 'STOCK_ADJUSTMENT') {
        totalAdjustmentsGrams += m.quantityDeltaGrams;
        if (agg) agg.adjustmentsGrams += m.quantityDeltaGrams;
      }

      bucketMap.set(b, bv);
    }

    let birdDays = 0;
    for (const fid of flocksReceivingFeed) {
      birdDays += recon.byFlock.get(fid)?.activeBirdDays ?? 0;
    }
    const fpbRaw = safeRate(totalFlockIssuedGrams, birdDays);

    return {
      byType,
      bucketMap,
      netFeedIssuedKg: round2(totalIssuedGrams / 1000),
      netFeedReceivedKg: round2(totalReceivedGrams / 1000),
      netAdjustmentsKg: round2(totalAdjustmentsGrams / 1000),
      feedPerBirdGramsPerDay: fpbRaw !== null ? round1(fpbRaw) : null,
      reversedExcludedCount,
    };
  };

  const cur = computeFeed(range.from, range.to);
  const prev = range.comparisonRange
    ? computeFeed(range.comparisonRange.from, range.comparisonRange.to)
    : null;

  let currentStockGrams = 0;
  let lowStockFeedTypesCount = 0;
  const rows = feedTypes.map((ft) => {
    currentStockGrams += ft.currentStockGrams;
    const isLow =
      ft.isActive &&
      ft.lowStockThresholdGrams !== null &&
      ft.currentStockGrams <= ft.lowStockThresholdGrams;
    if (isLow) lowStockFeedTypesCount += 1;
    const agg = cur.byType.get(ft.id) ?? { issuedGrams: 0, receivedGrams: 0, adjustmentsGrams: 0 };

    return {
      code: ft.code,
      name: ft.name,
      poultryCategory: ft.poultryCategory ?? '—',
      receivedKg: round2(agg.receivedGrams / 1000),
      issuedKg: round2(agg.issuedGrams / 1000),
      adjustmentsKg: round2(agg.adjustmentsGrams / 1000),
      currentStockKg: round2(ft.currentStockGrams / 1000),
      isLowStock: isLow ? 'Low' : 'OK',
    };
  });

  const currentStockOnHandKg = round2(currentStockGrams / 1000);
  const buckets = buildBuckets(range.from, range.to, range.granularity);
  const series: ReportSeriesConfig = {
    granularity: range.granularity,
    unit: 'kg',
    series: [
      { key: 'issuedKg', label: 'Net issued (kg)', color: '#B45309' },
      { key: 'receivedKg', label: 'Net received (kg)', color: '#1F4D3A' },
    ],
    points: buckets.map((bucket) => ({
      bucket,
      label: formatShortBucketLabel(bucket, range.granularity),
      values: cur.bucketMap.get(bucket) ?? { issuedKg: 0, receivedKg: 0 },
    })),
  };

  const notes = [
    ...range.notes,
    'Reversed movements and their STOCK_REVERSAL rows are excluded from totals. Note: getFeedSummary on the Feed screen currently sums raw FEED_ISSUED rows without subtracting reversals.',
    'Current stock on hand reflects live balances today (not end-of-period stock for past dates).',
    'Feed unit cost per kg is not tracked in the feed ledger.',
  ];
  if (cur.reversedExcludedCount > 0) {
    notes.push(`Excluded ${cur.reversedExcludedCount} reversed feed stock movement(s).`);
  }

  const columns: ReportColumnDef[] = [
    { key: 'code', label: 'Code', format: 'text' },
    { key: 'name', label: 'Feed type', format: 'text' },
    { key: 'poultryCategory', label: 'Category', format: 'text' },
    { key: 'receivedKg', label: 'Received (kg)', format: 'kg' },
    { key: 'issuedKg', label: 'Issued (kg)', format: 'kg' },
    { key: 'adjustmentsKg', label: 'Adjustments (kg)', format: 'kg' },
    { key: 'currentStockKg', label: 'Stock on hand (kg)', format: 'kg' },
    { key: 'isLowStock', label: 'Stock status', format: 'text' },
  ];

  const totals = {
    code: 'Total',
    receivedKg: cur.netFeedReceivedKg,
    issuedKg: cur.netFeedIssuedKg,
    adjustmentsKg: cur.netAdjustmentsKg,
    currentStockKg: currentStockOnHandKg,
  };

  return {
    slug: 'feed-use',
    title: REPORT_DEFINITIONS['feed-use'].title,
    range: { from: range.from, to: range.to, days: range.days, clampedToToday: range.clampedToToday },
    comparisonRange: range.comparisonRange,
    granularity: range.granularity,
    generatedAt: new Date().toISOString(),
    queryCount,
    summary: [
      makeMetric('netFeedIssuedKg', 'Net feed issued', 'kg', cur.netFeedIssuedKg, prev?.netFeedIssuedKg ?? null, 'neutral'),
      makeMetric('netFeedReceivedKg', 'Net feed received', 'kg', cur.netFeedReceivedKg, prev?.netFeedReceivedKg ?? null, 'neutral'),
      makeMetric('netAdjustmentsKg', 'Net adjustments', 'kg', cur.netAdjustmentsKg, prev?.netAdjustmentsKg ?? null, 'neutral'),
      makeMetric('currentStockOnHandKg', 'Current stock on hand', 'kg', currentStockOnHandKg, null, 'neutral'),
      makeMetric('lowStockFeedTypesCount', 'Low-stock feed types', 'integer', lowStockFeedTypesCount, null, 'lower_is_better'),
      makeMetric('feedPerBirdGramsPerDay', 'Feed g/bird/day', 'grams', cur.feedPerBirdGramsPerDay, prev?.feedPerBirdGramsPerDay ?? null, 'lower_is_better'),
    ],
    series,
    columns,
    rows,
    totals,
    notes,
    definitions: REPORT_DEFINITIONS['feed-use'],
  };
}

// ─── Public Entrypoint & CSV Builder ─────────────────────────────────────────

export async function generateReport(slug: ReportSlug, query: ReportQuery): Promise<ReportResponse> {
  const range = resolveReportRange(query);

  switch (slug) {
    case 'egg-production':
      return buildEggProductionReport(range, query.flockId);
    case 'mortality':
      return buildMortalityReport(range, query.flockId);
    case 'flock-performance':
      return buildFlockPerformanceReport(range, query.flockId);
    case 'sales':
      return buildSalesReport(range);
    case 'finance-pnl':
      return buildFinancePnlReport(range);
    case 'suppliers':
      return buildSuppliersReport(range);
    case 'feed-use':
      return buildFeedUseReport(range, query.flockId);
  }
}

function formatCsvValue(
  value: string | number | boolean | null | undefined,
  format: ReportColumnDef['format'],
): string {
  if (value === null || value === undefined) return '';
  if (format === 'currency_minor' && typeof value === 'number') {
    return formatMinorPlain2(value);
  }
  return String(value);
}

function formatGeneratedAtNairobi(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')}, ${get('hour')}:${get('minute')} EAT`;
}

export function buildReportCsv(report: ReportResponse): string {
  const lines: string[] = [];

  lines.push(escapeReportCsvCell(report.title));
  lines.push(
    [
      escapeReportCsvCell('Date range (Africa/Nairobi)'),
      escapeReportCsvCell(`${report.range.from} to ${report.range.to}`),
    ].join(','),
  );
  lines.push(
    [
      escapeReportCsvCell('Generated at'),
      escapeReportCsvCell(formatGeneratedAtNairobi(report.generatedAt)),
    ].join(','),
  );
  lines.push('');

  lines.push(
    report.columns
      .map((col) =>
        escapeReportCsvCell(col.format === 'currency_minor' ? `${col.label} (KSh)` : col.label),
      )
      .join(','),
  );

  const truncated = report.rows.length > REPORT_CSV_MAX_ROWS;
  const visibleRows = truncated ? report.rows.slice(0, REPORT_CSV_MAX_ROWS) : report.rows;

  for (const row of visibleRows) {
    lines.push(
      report.columns
        .map((col) => escapeReportCsvCell(formatCsvValue(row[col.key], col.format)))
        .join(','),
    );
  }

  if (truncated) {
    lines.push(
      escapeReportCsvCell(
        `Export capped at ${REPORT_CSV_MAX_ROWS} rows (${report.rows.length} total rows matched). Narrow the date range to see all rows.`,
      ),
    );
  }

  lines.push(
    report.columns
      .map((col) => {
        const val = report.totals[col.key];
        return escapeReportCsvCell(
          val !== undefined ? formatCsvValue(val, col.format) : '',
        );
      })
      .join(','),
  );

  return `\uFEFF${lines.join('\r\n')}`;
}
