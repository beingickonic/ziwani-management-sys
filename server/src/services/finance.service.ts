import {
  DEFAULT_FINANCE_CATEGORIES,
  FINANCE_SOURCE_TYPES,
  type CreateFinanceCategoryInput,
  type CreateFinanceEntryInput,
  type FinanceCategoryRecord,
  type FinanceCategorySummaryItem,
  type FinanceEntryListQuery,
  type FinanceEntryRecord,
  type FinanceEntryType,
  type FinanceMonthlySummaryItem,
  type FinanceSourceType,
  type FinanceSummaryQuery,
  type FinanceSummaryResponse,
  type PaginatedResult,
  type UpdateFinanceCategoryInput,
  type UpdateFinanceEntryInput,
  type VoidFinanceEntryInput,
} from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { summarizeError } from '../lib/redact';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { isP2002, runWithLockRetry } from './medication.service';
import { audit } from './audit.service';

const NAIROBI_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Nairobi',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function toNairobiDateString(date: Date): string {
  return NAIROBI_DATE_FMT.format(date);
}

export function nairobiDayStart(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000+03:00`);
}

export function nairobiDayEnd(dateStr: string): Date {
  return new Date(`${dateStr}T23:59:59.999+03:00`);
}

export function assertValidFinanceSourceType(sourceType: string): FinanceSourceType {
  if (!(FINANCE_SOURCE_TYPES as readonly string[]).includes(sourceType)) {
    throw badRequest(`Unsupported finance sourceType: ${sourceType}`);
  }
  return sourceType as FinanceSourceType;
}

export function assertPositiveMinor(amountMinor: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw badRequest('Amount must be a positive integer in minor units (> 0).');
  }
  return amountMinor;
}

async function safeAudit(entry: Parameters<typeof audit>[0]): Promise<void> {
  try {
    await audit(entry);
  } catch (err) {
    console.error('Finance audit log write failed:', summarizeError(err));
  }
}

export async function ensureDefaultFinanceCategoriesInTx(
  tx: Prisma.TransactionClient,
): Promise<Map<string, { id: number; name: string; type: FinanceEntryType }>> {
  const names = DEFAULT_FINANCE_CATEGORIES.map((c) => c.name);
  let rows = await tx.financeCategory.findMany({
    where: { name: { in: names } },
  });

  if (rows.length < DEFAULT_FINANCE_CATEGORIES.length) {
    const existingNames = new Set(rows.map((r) => r.name));
    const missing = DEFAULT_FINANCE_CATEGORIES.filter((c) => !existingNames.has(c.name)).map(
      (c) => ({ name: c.name, type: c.type, isActive: true }),
    );
    if (missing.length > 0) {
      await tx.financeCategory.createMany({ data: missing, skipDuplicates: true });
      rows = await tx.financeCategory.findMany({ where: { name: { in: names } } });
    }
  }

  const map = new Map<string, { id: number; name: string; type: FinanceEntryType }>();
  for (const row of rows) {
    map.set(row.name, { id: row.id, name: row.name, type: row.type as FinanceEntryType });
  }
  return map;
}

export async function ensureDefaultFinanceCategories(): Promise<void> {
  await prisma.financeCategory.createMany({
    data: DEFAULT_FINANCE_CATEGORIES.map((cat) => ({
      name: cat.name,
      type: cat.type,
      isActive: true,
    })),
    skipDuplicates: true,
  });
}

export async function listFinanceCategories(): Promise<FinanceCategoryRecord[]> {
  await ensureDefaultFinanceCategories();
  const rows = await prisma.financeCategory.findMany({
    orderBy: [{ type: 'asc' }, { name: 'asc' }],
    include: { _count: { select: { entries: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type as FinanceEntryType,
    isActive: r.isActive,
    entryCount: r._count.entries,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function createFinanceCategory(
  input: CreateFinanceCategoryInput,
  actorId: number,
  ip?: string,
): Promise<FinanceCategoryRecord> {
  try {
    const created = await prisma.financeCategory.create({
      data: { name: input.name.trim(), type: input.type, isActive: true },
      include: { _count: { select: { entries: true } } },
    });
    await safeAudit({
      userId: actorId,
      action: 'FINANCE_CATEGORY_CREATED',
      entity: 'FinanceCategory',
      entityId: created.id,
      detail: `name=${created.name}, type=${created.type}`,
      ipAddress: ip,
    });
    return {
      id: created.id,
      name: created.name,
      type: created.type as FinanceEntryType,
      isActive: created.isActive,
      entryCount: created._count.entries,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  } catch (err) {
    if (isP2002(err)) throw conflict('A finance category with that name already exists.');
    throw err;
  }
}

export async function updateFinanceCategory(
  id: number,
  input: UpdateFinanceCategoryInput,
  actorId: number,
  ip?: string,
): Promise<FinanceCategoryRecord> {
  const existing = await prisma.financeCategory.findUnique({
    where: { id },
    include: { _count: { select: { entries: true } } },
  });
  if (!existing) throw notFound('Finance category not found.');

  if (input.type !== undefined && input.type !== existing.type && existing._count.entries > 0) {
    throw conflict('Category type cannot be changed once finance entries exist.');
  }

  try {
    const updated = await prisma.financeCategory.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: { _count: { select: { entries: true } } },
    });
    await safeAudit({
      userId: actorId,
      action: 'FINANCE_CATEGORY_UPDATED',
      entity: 'FinanceCategory',
      entityId: updated.id,
      detail: `name=${updated.name}, type=${updated.type}, isActive=${updated.isActive}`,
      ipAddress: ip,
    });
    return {
      id: updated.id,
      name: updated.name,
      type: updated.type as FinanceEntryType,
      isActive: updated.isActive,
      entryCount: updated._count.entries,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  } catch (err) {
    if (isP2002(err)) throw conflict('A finance category with that name already exists.');
    throw err;
  }
}

const ENTRY_INCLUDE = {
  category: { select: { id: true, name: true } },
  createdBy: { select: { id: true, fullName: true } },
  voidedBy: { select: { id: true, fullName: true } },
} satisfies Prisma.FinanceEntryInclude;

type EntryWithIncludes = Prisma.FinanceEntryGetPayload<{ include: typeof ENTRY_INCLUDE }>;

async function resolveCancelledOrderFlags(rows: EntryWithIncludes[]): Promise<Set<number>> {
  const paymentIds = rows
    .filter((r) => r.sourceType === 'ORDER_PAYMENT' && r.sourceId !== null)
    .map((r) => r.sourceId as number);
  if (paymentIds.length === 0) return new Set();

  const payments = await prisma.paymentTransaction.findMany({
    where: { id: { in: paymentIds } },
    select: { id: true, order: { select: { status: true } } },
  });
  return new Set(payments.filter((p) => p.order.status === 'CANCELLED').map((p) => p.id));
}

function toEntryRecord(row: EntryWithIncludes, cancelledPaymentIds: Set<number>): FinanceEntryRecord {
  return {
    id: row.id,
    entryDate: row.entryDate.toISOString(),
    nairobiDate: toNairobiDateString(row.entryDate),
    type: row.type as FinanceEntryType,
    categoryId: row.categoryId,
    categoryName: row.category.name,
    amountMinor: row.amountMinor,
    description: row.description,
    sourceType: (row.sourceType as FinanceSourceType | null) ?? null,
    sourceId: row.sourceId ?? null,
    createdById: row.createdById,
    createdByName: row.createdBy.fullName,
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    voidedById: row.voidedById ?? null,
    voidedByName: row.voidedBy?.fullName ?? null,
    voidReason: row.voidReason ?? null,
    orderCancelledRefundArranged:
      row.sourceType === 'ORDER_PAYMENT' && row.sourceId !== null && cancelledPaymentIds.has(row.sourceId),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listFinanceEntries(
  query: FinanceEntryListQuery,
): Promise<PaginatedResult<FinanceEntryRecord>> {
  const where: Prisma.FinanceEntryWhereInput = {
    ...(query.from || query.to
      ? {
          entryDate: {
            ...(query.from ? { gte: nairobiDayStart(query.from) } : {}),
            ...(query.to ? { lte: nairobiDayEnd(query.to) } : {}),
          },
        }
      : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.source === 'MANUAL'
      ? { sourceType: null }
      : query.source !== 'ALL'
        ? { sourceType: query.source }
        : {}),
    ...(query.includeVoided ? {} : { voidedAt: null }),
  };

  const [total, rows] = await Promise.all([
    prisma.financeEntry.count({ where }),
    prisma.financeEntry.findMany({
      where,
      include: ENTRY_INCLUDE,
      orderBy: [{ entryDate: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  const cancelledFlags = await resolveCancelledOrderFlags(rows);
  return {
    items: rows.map((r) => toEntryRecord(r, cancelledFlags)),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function createManualFinanceEntry(
  input: CreateFinanceEntryInput,
  actorId: number,
  ip?: string,
): Promise<FinanceEntryRecord> {
  assertPositiveMinor(input.amountMinor);
  await ensureDefaultFinanceCategories();

  const category = await prisma.financeCategory.findUnique({ where: { id: input.categoryId } });
  if (!category) throw notFound('Finance category not found.');
  if (!category.isActive) throw badRequest('Cannot create an entry with an inactive category.');
  if (category.type !== input.type) {
    throw badRequest(`Category "${category.name}" is for ${category.type} entries, not ${input.type}.`);
  }

  const created = await prisma.financeEntry.create({
    data: {
      entryDate: nairobiDayStart(input.entryDate),
      type: input.type,
      categoryId: category.id,
      amountMinor: input.amountMinor,
      description: input.description.trim(),
      sourceType: null,
      sourceId: null,
      createdById: actorId,
    },
    include: ENTRY_INCLUDE,
  });

  await safeAudit({
    userId: actorId,
    action: 'FINANCE_ENTRY_CREATED',
    entity: 'FinanceEntry',
    entityId: created.id,
    detail: `type=${created.type}, categoryId=${created.categoryId}, amountMinor=${created.amountMinor}, date=${input.entryDate}`,
    ipAddress: ip,
  });

  return toEntryRecord(created, new Set());
}

export async function updateManualFinanceEntry(
  id: number,
  input: UpdateFinanceEntryInput,
  actorId: number,
  ip?: string,
): Promise<FinanceEntryRecord> {
  const existing = await prisma.financeEntry.findUnique({ where: { id } });
  if (!existing) throw notFound('Finance entry not found.');
  if (existing.sourceType !== null || existing.sourceId !== null) {
    throw conflict('Source-linked finance entries cannot be edited. Void the entry instead.');
  }
  if (existing.voidedAt !== null) {
    throw conflict('Voided finance entries cannot be edited.');
  }

  if (input.amountMinor !== undefined) {
    assertPositiveMinor(input.amountMinor);
  }

  if (input.categoryId !== undefined) {
    const category = await prisma.financeCategory.findUnique({ where: { id: input.categoryId } });
    if (!category) throw notFound('Finance category not found.');
    if (!category.isActive && category.id !== existing.categoryId) {
      throw badRequest('Cannot move an entry to an inactive category.');
    }
    if (category.type !== existing.type) {
      throw badRequest(`Category "${category.name}" is for ${category.type} entries, not ${existing.type}.`);
    }
  }

  const updated = await prisma.financeEntry.update({
    where: { id },
    data: {
      ...(input.entryDate !== undefined ? { entryDate: nairobiDayStart(input.entryDate) } : {}),
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
      ...(input.amountMinor !== undefined ? { amountMinor: input.amountMinor } : {}),
      ...(input.description !== undefined ? { description: input.description.trim() } : {}),
    },
    include: ENTRY_INCLUDE,
  });

  await safeAudit({
    userId: actorId,
    action: 'FINANCE_ENTRY_UPDATED',
    entity: 'FinanceEntry',
    entityId: updated.id,
    detail: `amountMinor=${updated.amountMinor}, categoryId=${updated.categoryId}, nairobiDate=${toNairobiDateString(updated.entryDate)}`,
    ipAddress: ip,
  });

  return toEntryRecord(updated, new Set());
}

export async function voidFinanceEntry(
  id: number,
  input: VoidFinanceEntryInput,
  actorId: number,
  ip?: string,
): Promise<FinanceEntryRecord> {
  const existing = await prisma.financeEntry.findUnique({ where: { id } });
  if (!existing) throw notFound('Finance entry not found.');
  if (existing.sourceType === 'SUPPLIER_PAYMENT') {
    throw conflict('Void the supplier payment instead.');
  }
  if (existing.sourceType === 'ORDER_PAYMENT') {
    throw conflict('Void or reject the payment from the order instead.');
  }
  if (existing.voidedAt !== null) {
    throw conflict('Finance entry is already voided.');
  }

  const now = new Date();
  const updated = await prisma.financeEntry.update({
    where: { id },
    data: {
      voidedAt: now,
      voidedById: actorId,
      voidReason: input.reason.trim(),
    },
    include: ENTRY_INCLUDE,
  });

  await safeAudit({
    userId: actorId,
    action: 'FINANCE_ENTRY_VOIDED',
    entity: 'FinanceEntry',
    entityId: updated.id,
    detail: `reason=${input.reason.trim()}, sourceType=${updated.sourceType ?? 'MANUAL'}, sourceId=${updated.sourceId ?? 'none'}`,
    ipAddress: ip,
  });

  const cancelledFlags = await resolveCancelledOrderFlags([updated]);
  return toEntryRecord(updated, cancelledFlags);
}

export interface FinanceRangeTotals {
  rows: Array<{
    entryDate: Date;
    type: string;
    categoryId: number;
    amountMinor: number;
    category: { name: string };
  }>;
  totalIncomeMinor: number;
  totalExpenseMinor: number;
  netProfitMinor: number;
  byCategory: FinanceCategorySummaryItem[];
}

export async function getFinanceRangeTotals(from: string, to: string): Promise<FinanceRangeTotals> {
  const rows = await prisma.financeEntry.findMany({
    where: {
      voidedAt: null,
      entryDate: {
        gte: nairobiDayStart(from),
        lte: nairobiDayEnd(to),
      },
    },
    select: {
      entryDate: true,
      type: true,
      categoryId: true,
      amountMinor: true,
      category: { select: { name: true } },
    },
  });

  let totalIncomeMinor = 0;
  let totalExpenseMinor = 0;
  const catMap = new Map<number, FinanceCategorySummaryItem>();

  for (const r of rows) {
    const amt = Number(r.amountMinor);
    if (r.type === 'INCOME') totalIncomeMinor += amt;
    else totalExpenseMinor += amt;

    const existing = catMap.get(r.categoryId);
    if (existing) {
      existing.totalMinor += amt;
      existing.entryCount += 1;
    } else {
      catMap.set(r.categoryId, {
        categoryId: r.categoryId,
        categoryName: r.category.name,
        type: r.type as FinanceEntryType,
        totalMinor: amt,
        entryCount: 1,
      });
    }
  }

  const byCategory = Array.from(catMap.values()).sort((a, b) => {
    if (a.type !== b.type) return a.type.localeCompare(b.type);
    return b.totalMinor - a.totalMinor;
  });

  return {
    rows,
    totalIncomeMinor,
    totalExpenseMinor,
    netProfitMinor: totalIncomeMinor - totalExpenseMinor,
    byCategory,
  };
}

export async function getFinanceSummary(query: FinanceSummaryQuery): Promise<FinanceSummaryResponse> {
  await ensureDefaultFinanceCategories();
  const todayNairobi = toNairobiDateString(new Date());
  const defaultYear = Number(todayNairobi.slice(0, 4));
  const year = query.year ?? defaultYear;
  const from = query.from ?? `${todayNairobi.slice(0, 7)}-01`;
  const to = query.to ?? todayNairobi;

  const [rangeTotals, yearRows] = await Promise.all([
    getFinanceRangeTotals(from, to),
    prisma.financeEntry.findMany({
      where: {
        voidedAt: null,
        entryDate: {
          gte: nairobiDayStart(`${year}-01-01`),
          lte: nairobiDayEnd(`${year}-12-31`),
        },
      },
      select: {
        type: true,
        entryDate: true,
        amountMinor: true,
      },
    }),
  ]);

  const { totalIncomeMinor, totalExpenseMinor, netProfitMinor, byCategory } = rangeTotals;

  const months = Array.from({ length: 12 }, (_, idx) => {
    const m = String(idx + 1).padStart(2, '0');
    return {
      month: `${year}-${m}`,
      incomeMinor: 0,
      expenseMinor: 0,
      netProfitMinor: 0,
    } satisfies FinanceMonthlySummaryItem;
  });

  for (const r of yearRows) {
    const nairobiStr = toNairobiDateString(r.entryDate);
    if (!nairobiStr.startsWith(`${year}-`)) continue;
    const monthIdx = Number(nairobiStr.slice(5, 7)) - 1;
    const bucket = months[monthIdx];
    if (!bucket) continue;
    const amt = Number(r.amountMinor);
    if (r.type === 'INCOME') bucket.incomeMinor += amt;
    else bucket.expenseMinor += amt;
    bucket.netProfitMinor = bucket.incomeMinor - bucket.expenseMinor;
  }

  return {
    from,
    to,
    year,
    totalIncomeMinor,
    totalExpenseMinor,
    netProfitMinor,
    byCategory,
    monthlyByYear: months,
  };
}

/**
 * Create or restore an INCOME FinanceEntry for a verified PaymentTransaction inside an existing transaction.
 * Guarantees at most one entry per (sourceType, sourceId) even under concurrent calls.
 */
export async function recordOrderPaymentFinanceEntryInTx(
  tx: Prisma.TransactionClient,
  params: {
    paymentId: number;
    orderNumber: string;
    amountMinor: number;
    entryDate: Date;
    actorId: number;
  },
): Promise<{ action: 'created' | 'restored' | 'existing'; entryId: number }> {
  const sourceType = assertValidFinanceSourceType('ORDER_PAYMENT');
  assertPositiveMinor(params.amountMinor);

  const categories = await ensureDefaultFinanceCategoriesInTx(tx);
  const salesCategory = categories.get('Product sales');
  if (!salesCategory) {
    throw new Error('Default "Product sales" finance category missing.');
  }

  const description = `Order ${params.orderNumber} payment`;

  const existing = await tx.financeEntry.findUnique({
    where: { sourceType_sourceId: { sourceType, sourceId: params.paymentId } },
  });

  if (existing) {
    if (existing.voidedAt !== null) {
      const restored = await tx.financeEntry.update({
        where: { id: existing.id },
        data: {
          voidedAt: null,
          voidedById: null,
          voidReason: null,
          amountMinor: params.amountMinor,
          entryDate: params.entryDate,
          description,
        },
      });
      return { action: 'restored', entryId: restored.id };
    }
    return { action: 'existing', entryId: existing.id };
  }

  try {
    const created = await tx.financeEntry.create({
      data: {
        entryDate: params.entryDate,
        type: 'INCOME',
        categoryId: salesCategory.id,
        amountMinor: params.amountMinor,
        description,
        sourceType,
        sourceId: params.paymentId,
        createdById: params.actorId,
      },
    });
    return { action: 'created', entryId: created.id };
  } catch (err) {
    if (isP2002(err)) {
      const winner = await tx.financeEntry.findUniqueOrThrow({
        where: { sourceType_sourceId: { sourceType, sourceId: params.paymentId } },
      });
      if (winner.voidedAt !== null) {
        const restored = await tx.financeEntry.update({
          where: { id: winner.id },
          data: {
            voidedAt: null,
            voidedById: null,
            voidReason: null,
            amountMinor: params.amountMinor,
            entryDate: params.entryDate,
            description,
          },
        });
        return { action: 'restored', entryId: restored.id };
      }
      return { action: 'existing', entryId: winner.id };
    }
    throw err;
  }
}

export async function voidOrderPaymentFinanceEntryInTx(
  tx: Prisma.TransactionClient,
  params: { paymentId: number; actorId: number; reason: string },
): Promise<number | null> {
  const sourceType = assertValidFinanceSourceType('ORDER_PAYMENT');
  const existing = await tx.financeEntry.findUnique({
    where: { sourceType_sourceId: { sourceType, sourceId: params.paymentId } },
  });
  if (!existing || existing.voidedAt !== null) return null;

  await tx.financeEntry.update({
    where: { id: existing.id },
    data: {
      voidedAt: new Date(),
      voidedById: params.actorId,
      voidReason: params.reason.trim(),
    },
  });
  return existing.id;
}

/**
 * Create an EXPENSE FinanceEntry for a SupplierPayment inside an existing transaction.
 * Guarantees at most one entry per (sourceType, sourceId) even under concurrent calls.
 * Voided supplier payment entries are never restored (voiding is permanent).
 */
export async function recordSupplierPaymentFinanceEntryInTx(
  tx: Prisma.TransactionClient,
  params: {
    supplierPaymentId: number;
    financeCategoryId: number;
    amountMinor: number;
    entryDate: Date;
    description: string;
    actorId: number;
  },
): Promise<{ action: 'created' | 'existing'; entryId: number }> {
  const sourceType = assertValidFinanceSourceType('SUPPLIER_PAYMENT');
  assertPositiveMinor(params.amountMinor);

  const existing = await tx.financeEntry.findUnique({
    where: { sourceType_sourceId: { sourceType, sourceId: params.supplierPaymentId } },
  });
  if (existing) {
    return { action: 'existing', entryId: existing.id };
  }

  try {
    const created = await tx.financeEntry.create({
      data: {
        entryDate: params.entryDate,
        type: 'EXPENSE',
        categoryId: params.financeCategoryId,
        amountMinor: params.amountMinor,
        description: params.description.trim(),
        sourceType,
        sourceId: params.supplierPaymentId,
        createdById: params.actorId,
      },
    });
    return { action: 'created', entryId: created.id };
  } catch (err) {
    if (isP2002(err)) {
      const winner = await tx.financeEntry.findUniqueOrThrow({
        where: { sourceType_sourceId: { sourceType, sourceId: params.supplierPaymentId } },
      });
      return { action: 'existing', entryId: winner.id };
    }
    throw err;
  }
}

export async function voidSupplierPaymentFinanceEntryInTx(
  tx: Prisma.TransactionClient,
  params: { supplierPaymentId: number; actorId: number; reason: string; now?: Date },
): Promise<number | null> {
  const sourceType = assertValidFinanceSourceType('SUPPLIER_PAYMENT');
  const existing = await tx.financeEntry.findUnique({
    where: { sourceType_sourceId: { sourceType, sourceId: params.supplierPaymentId } },
  });
  if (!existing || existing.voidedAt !== null) return null;

  await tx.financeEntry.update({
    where: { id: existing.id },
    data: {
      voidedAt: params.now ?? new Date(),
      voidedById: params.actorId,
      voidReason: params.reason.trim(),
    },
  });
  return existing.id;
}

/**
 * Idempotent backfill of INCOME entries for all verified PaymentTransactions created before Phase 5A.
 */
export async function backfillVerifiedOrderPaymentEntries(
  fallbackActorId?: number,
): Promise<{ scanned: number; created: number; alreadyPresent: number }> {
  await ensureDefaultFinanceCategories();
  const payments = await prisma.paymentTransaction.findMany({
    where: { status: 'VERIFIED' },
    include: { order: { select: { orderNumber: true } } },
    orderBy: { id: 'asc' },
  });

  let created = 0;
  let alreadyPresent = 0;

  for (const p of payments) {
    const actorId = p.verifiedById ?? p.recordedById ?? fallbackActorId;
    if (!actorId) {
      throw new Error(`Cannot backfill payment ${p.id}: no actor user ID available.`);
    }
    const outcome = await runWithLockRetry(() =>
      prisma.$transaction((tx) =>
        recordOrderPaymentFinanceEntryInTx(tx, {
          paymentId: p.id,
          orderNumber: p.order.orderNumber,
          amountMinor: p.amountMinor,
          entryDate: p.verifiedAt ?? p.createdAt,
          actorId,
        }),
      ),
    );
    if (outcome.action === 'created') created += 1;
    else alreadyPresent += 1;
  }

  return { scanned: payments.length, created, alreadyPresent };
}
