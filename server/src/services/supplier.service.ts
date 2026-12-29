import {
  normalizeSupplierName,
  SUPPLIER_DEFAULT_FINANCE_CATEGORY,
  type CreateSupplierDeliveryInput,
  type CreateSupplierInput,
  type CreateSupplierPaymentInput,
  type PaginatedResult,
  type SupplierCategory,
  type SupplierDeliveryRecord,
  type SupplierDetail,
  type SupplierListQuery,
  type SupplierPaymentMethod,
  type SupplierPaymentRecord,
  type SupplierStatementQuery,
  type SupplierStatementResponse,
  type SupplierStatementRow,
  type SupplierSummary,
  type UpdateSupplierDeliveryInput,
  type UpdateSupplierInput,
  type VoidSupplierRecordInput,
} from '@ziwani/shared';
import { Prisma } from '@prisma/client';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { lockRowById } from '../lib/pgLocks';
import { prisma } from '../lib/prisma';
import { summarizeError } from '../lib/redact';
import { audit } from './audit.service';
import {
  ensureDefaultFinanceCategories,
  ensureDefaultFinanceCategoriesInTx,
  nairobiDayEnd,
  nairobiDayStart,
  recordSupplierPaymentFinanceEntryInTx,
  toNairobiDateString,
  voidSupplierPaymentFinanceEntryInTx,
} from './finance.service';
import { isP2002, runWithLockRetry } from './medication.service';

const OVERPAID_DELIVERY_MESSAGE =
  'Payments already recorded exceed this amount. Void or reduce the payments first.';

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function isP2025(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2025'
  );
}

async function safeAudit(entry: Parameters<typeof audit>[0]): Promise<void> {
  try {
    await audit(entry);
  } catch (err) {
    console.error('[supplier.service] Post-commit audit failed:', summarizeError(err));
  }
}

export function assertNotFutureNairobiDate(dateStr: string): void {
  const todayNairobi = toNairobiDateString(new Date());
  if (dateStr > todayNairobi) {
    throw badRequest('Date cannot be later than today.');
  }
}

function roundRating(avg: number | null): number | null {
  if (avg === null || !Number.isFinite(avg)) return null;
  return Math.round(avg * 10) / 10;
}

function formatMinorPlain(minorUnits: number): string {
  const negative = minorUnits < 0;
  const abs = Math.abs(minorUnits);
  const shillings = Math.trunc(abs / 100);
  const cents = abs % 100;
  const base = cents === 0 ? String(shillings) : `${shillings}.${String(cents).padStart(2, '0')}`;
  return `${negative ? '-' : ''}${base}`;
}

export function escapeSupplierCsvCell(
  rawValue: string | number | boolean | null | undefined,
): string {
  const str = rawValue === null || rawValue === undefined ? '' : String(rawValue);
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

type DbOrTx = Prisma.TransactionClient | typeof prisma;

interface TotalsEntry {
  totalDeliveriesMinor: number;
  totalPaymentsMinor: number;
  outstandingBalanceMinor: number;
  averageRating: number | null;
  ratingCount: number;
}

export async function getSupplierTotalsMap(supplierIds: number[]): Promise<Map<number, TotalsEntry>> {
  const map = new Map<number, TotalsEntry>();
  if (supplierIds.length === 0) return map;

  for (const id of supplierIds) {
    map.set(id, {
      totalDeliveriesMinor: 0,
      totalPaymentsMinor: 0,
      outstandingBalanceMinor: 0,
      averageRating: null,
      ratingCount: 0,
    });
  }

  const idList = Prisma.join(supplierIds);

  const [deliverySums, paymentSums, ratingAggs] = await Promise.all([
    prisma.$queryRaw<Array<{ supplierId: number | bigint; totalStr: string }>>(
      Prisma.sql`
        SELECT "supplierId", CAST(COALESCE(SUM("amountMinor"), 0) AS TEXT) AS "totalStr"
        FROM "SupplierDelivery"
        WHERE "voidedAt" IS NULL AND "supplierId" IN (${idList})
        GROUP BY "supplierId"
      `,
    ),
    prisma.$queryRaw<Array<{ supplierId: number | bigint; totalStr: string }>>(
      Prisma.sql`
        SELECT "supplierId", CAST(COALESCE(SUM("amountMinor"), 0) AS TEXT) AS "totalStr"
        FROM "SupplierPayment"
        WHERE "voidedAt" IS NULL AND "supplierId" IN (${idList})
        GROUP BY "supplierId"
      `,
    ),
    prisma.supplierDelivery.groupBy({
      by: ['supplierId'],
      where: {
        voidedAt: null,
        rating: { not: null },
        supplierId: { in: supplierIds },
      },
      _avg: { rating: true },
      _count: { rating: true },
    }),
  ]);

  for (const row of deliverySums) {
    const entry = map.get(Number(row.supplierId));
    if (entry) entry.totalDeliveriesMinor = Number(row.totalStr);
  }
  for (const row of paymentSums) {
    const entry = map.get(Number(row.supplierId));
    if (entry) entry.totalPaymentsMinor = Number(row.totalStr);
  }
  for (const entry of map.values()) {
    entry.outstandingBalanceMinor = entry.totalDeliveriesMinor - entry.totalPaymentsMinor;
  }
  for (const agg of ratingAggs) {
    const entry = map.get(agg.supplierId);
    if (entry) {
      entry.averageRating = roundRating(agg._avg.rating);
      entry.ratingCount = agg._count.rating;
    }
  }

  return map;
}

export async function getSupplierBalanceInTx(
  db: DbOrTx,
  supplierId: number,
  beforeDate?: Date,
): Promise<{
  totalDeliveriesMinor: number;
  totalPaymentsMinor: number;
  outstandingBalanceMinor: number;
}> {
  const [delivRows, payRows] = await Promise.all([
    beforeDate
      ? db.$queryRaw<Array<{ totalStr: string }>>(
          Prisma.sql`
            SELECT CAST(COALESCE(SUM("amountMinor"), 0) AS TEXT) AS "totalStr"
            FROM "SupplierDelivery"
            WHERE "supplierId" = ${supplierId} AND "voidedAt" IS NULL AND "deliveryDate" < ${beforeDate}
          `,
        )
      : db.$queryRaw<Array<{ totalStr: string }>>(
          Prisma.sql`
            SELECT CAST(COALESCE(SUM("amountMinor"), 0) AS TEXT) AS "totalStr"
            FROM "SupplierDelivery"
            WHERE "supplierId" = ${supplierId} AND "voidedAt" IS NULL
          `,
        ),
    beforeDate
      ? db.$queryRaw<Array<{ totalStr: string }>>(
          Prisma.sql`
            SELECT CAST(COALESCE(SUM("amountMinor"), 0) AS TEXT) AS "totalStr"
            FROM "SupplierPayment"
            WHERE "supplierId" = ${supplierId} AND "voidedAt" IS NULL AND "paymentDate" < ${beforeDate}
          `,
        )
      : db.$queryRaw<Array<{ totalStr: string }>>(
          Prisma.sql`
            SELECT CAST(COALESCE(SUM("amountMinor"), 0) AS TEXT) AS "totalStr"
            FROM "SupplierPayment"
            WHERE "supplierId" = ${supplierId} AND "voidedAt" IS NULL
          `,
        ),
  ]);

  const totalDeliveriesMinor = Number(delivRows[0]?.totalStr ?? '0');
  const totalPaymentsMinor = Number(payRows[0]?.totalStr ?? '0');
  return {
    totalDeliveriesMinor,
    totalPaymentsMinor,
    outstandingBalanceMinor: totalDeliveriesMinor - totalPaymentsMinor,
  };
}

async function lockSupplierInTx(
  tx: Prisma.TransactionClient,
  supplierId: number,
  _now: Date,
) {
  await lockRowById(tx, 'Supplier', supplierId);
  const supplier = await tx.supplier.findUnique({ where: { id: supplierId } });
  if (!supplier) throw notFound('Supplier not found.');
  return supplier;
}

const DELIVERY_INCLUDE = {
  createdBy: { select: { id: true, fullName: true } },
  voidedBy: { select: { id: true, fullName: true } },
} satisfies Prisma.SupplierDeliveryInclude;

type DeliveryWithUsers = Prisma.SupplierDeliveryGetPayload<{ include: typeof DELIVERY_INCLUDE }>;

function toDeliveryRecord(row: DeliveryWithUsers): SupplierDeliveryRecord {
  return {
    id: row.id,
    supplierId: row.supplierId,
    deliveryDate: row.deliveryDate.toISOString(),
    nairobiDate: toNairobiDateString(row.deliveryDate),
    reference: row.reference,
    description: row.description,
    amountMinor: row.amountMinor,
    notes: row.notes,
    rating: row.rating,
    ratingNote: row.ratingNote,
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    voidedById: row.voidedById,
    voidedByName: row.voidedBy?.fullName ?? null,
    voidReason: row.voidReason,
    createdById: row.createdById,
    createdByName: row.createdBy.fullName,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const PAYMENT_INCLUDE = {
  financeCategory: { select: { id: true, name: true } },
  createdBy: { select: { id: true, fullName: true } },
  voidedBy: { select: { id: true, fullName: true } },
} satisfies Prisma.SupplierPaymentInclude;

type PaymentWithIncludes = Prisma.SupplierPaymentGetPayload<{ include: typeof PAYMENT_INCLUDE }>;

function toPaymentRecord(row: PaymentWithIncludes): SupplierPaymentRecord {
  return {
    id: row.id,
    supplierId: row.supplierId,
    paymentDate: row.paymentDate.toISOString(),
    nairobiDate: toNairobiDateString(row.paymentDate),
    amountMinor: row.amountMinor,
    method: row.method as SupplierPaymentMethod,
    reference: row.reference,
    notes: row.notes,
    financeCategoryId: row.financeCategoryId,
    financeCategoryName: row.financeCategory.name,
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    voidedById: row.voidedById,
    voidedByName: row.voidedBy?.fullName ?? null,
    voidReason: row.voidReason,
    createdById: row.createdById,
    createdByName: row.createdBy.fullName,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSupplierSummary(
  row: {
    id: number;
    name: string;
    contactPerson: string | null;
    phone: string | null;
    email: string | null;
    category: string;
    address: string | null;
    notes: string | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  },
  totals: TotalsEntry,
): SupplierSummary {
  return {
    id: row.id,
    name: row.name,
    contactPerson: row.contactPerson,
    phone: row.phone,
    email: row.email,
    category: row.category as SupplierCategory,
    address: row.address,
    notes: row.notes,
    isActive: row.isActive,
    totalDeliveriesMinor: totals.totalDeliveriesMinor,
    totalPaymentsMinor: totals.totalPaymentsMinor,
    outstandingBalanceMinor: totals.outstandingBalanceMinor,
    averageRating: totals.averageRating,
    ratingCount: totals.ratingCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listSuppliers(
  query: SupplierListQuery,
): Promise<PaginatedResult<SupplierSummary>> {
  const search = query.search?.trim();
  const where: Prisma.SupplierWhereInput = {
    ...(query.category ? { category: query.category } : {}),
    ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { nameNormalized: { contains: normalizeSupplierName(search), mode: 'insensitive' } },
            { contactPerson: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.supplier.count({ where }),
    prisma.supplier.findMany({
      where,
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }, { id: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  const totalsMap = await getSupplierTotalsMap(rows.map((r) => r.id));

  return {
    items: rows.map((r) =>
      toSupplierSummary(
        r,
        totalsMap.get(r.id) ?? {
          totalDeliveriesMinor: 0,
          totalPaymentsMinor: 0,
          outstandingBalanceMinor: 0,
          averageRating: null,
          ratingCount: 0,
        },
      ),
    ),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getSupplierById(id: number): Promise<SupplierDetail> {
  await ensureDefaultFinanceCategories();
  const row = await prisma.supplier.findUnique({ where: { id } });
  if (!row) throw notFound('Supplier not found.');

  const totalsMap = await getSupplierTotalsMap([id]);
  const totals = totalsMap.get(id) ?? {
    totalDeliveriesMinor: 0,
    totalPaymentsMinor: 0,
    outstandingBalanceMinor: 0,
    averageRating: null,
    ratingCount: 0,
  };

  const defaultCatName = SUPPLIER_DEFAULT_FINANCE_CATEGORY[row.category as SupplierCategory];
  const defaultCat = await prisma.financeCategory.findUnique({
    where: { name: defaultCatName },
    select: { id: true, name: true },
  });

  return {
    ...toSupplierSummary(row, totals),
    defaultFinanceCategoryId: defaultCat?.id ?? null,
    defaultFinanceCategoryName: defaultCat?.name ?? null,
  };
}

export async function createSupplier(
  input: CreateSupplierInput,
  actorId: number,
  ip?: string,
): Promise<SupplierDetail> {
  const displayName = input.name.trim().replace(/\s+/g, ' ');
  const nameNormalized = normalizeSupplierName(input.name);

  try {
    const created = await prisma.supplier.create({
      data: {
        name: displayName,
        nameNormalized,
        category: input.category,
        contactPerson: input.contactPerson ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        notes: input.notes ?? null,
        isActive: true,
        createdById: actorId,
      },
    });

    await safeAudit({
      userId: actorId,
      action: 'SUPPLIER_CREATED',
      entity: 'Supplier',
      entityId: created.id,
      detail: `name=${created.name}, category=${created.category}`,
      ipAddress: ip,
    });

    return getSupplierById(created.id);
  } catch (err) {
    if (isP2002(err)) {
      throw conflict('A supplier with that name already exists.');
    }
    throw err;
  }
}

export async function updateSupplier(
  id: number,
  input: UpdateSupplierInput,
  actorId: number,
  ip?: string,
): Promise<SupplierDetail> {
  const existing = await prisma.supplier.findUnique({ where: { id } });
  if (!existing) throw notFound('Supplier not found.');

  const data: Prisma.SupplierUpdateInput = {};
  if (input.name !== undefined) {
    data.name = input.name.trim().replace(/\s+/g, ' ');
    data.nameNormalized = normalizeSupplierName(input.name);
  }
  if (input.category !== undefined) data.category = input.category;
  if (input.contactPerson !== undefined) data.contactPerson = input.contactPerson;
  if (input.phone !== undefined) data.phone = input.phone;
  if (input.email !== undefined) data.email = input.email;
  if (input.address !== undefined) data.address = input.address;
  if (input.notes !== undefined) data.notes = input.notes;

  try {
    const updated = await prisma.supplier.update({
      where: { id },
      data,
    });

    await safeAudit({
      userId: actorId,
      action: 'SUPPLIER_UPDATED',
      entity: 'Supplier',
      entityId: updated.id,
      detail: `name=${updated.name}, category=${updated.category}`,
      ipAddress: ip,
    });

    return getSupplierById(updated.id);
  } catch (err) {
    if (isP2002(err)) {
      throw conflict('A supplier with that name already exists.');
    }
    throw err;
  }
}

export async function deactivateSupplier(
  id: number,
  actorId: number,
  ip?: string,
): Promise<SupplierDetail> {
  const now = new Date();
  await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockSupplierInTx(tx, id, now);
      const balance = await getSupplierBalanceInTx(tx, id);
      if (balance.outstandingBalanceMinor > 0) {
        throw conflict(
          'Cannot deactivate a supplier while the outstanding balance is above zero.',
        );
      }
      await tx.supplier.update({
        where: { id },
        data: { isActive: false },
      });
    }),
  );

  await safeAudit({
    userId: actorId,
    action: 'SUPPLIER_DEACTIVATED',
    entity: 'Supplier',
    entityId: id,
    detail: 'isActive=false',
    ipAddress: ip,
  });

  return getSupplierById(id);
}

export async function reactivateSupplier(
  id: number,
  actorId: number,
  ip?: string,
): Promise<SupplierDetail> {
  const existing = await prisma.supplier.findUnique({ where: { id } });
  if (!existing) throw notFound('Supplier not found.');

  await prisma.supplier.update({
    where: { id },
    data: { isActive: true },
  });

  await safeAudit({
    userId: actorId,
    action: 'SUPPLIER_REACTIVATED',
    entity: 'Supplier',
    entityId: id,
    detail: 'isActive=true',
    ipAddress: ip,
  });

  return getSupplierById(id);
}

export async function listSupplierDeliveries(
  supplierId: number,
  includeVoided = true,
): Promise<SupplierDeliveryRecord[]> {
  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true },
  });
  if (!supplier) throw notFound('Supplier not found.');

  const rows = await prisma.supplierDelivery.findMany({
    where: {
      supplierId,
      ...(includeVoided ? {} : { voidedAt: null }),
    },
    include: DELIVERY_INCLUDE,
    orderBy: [{ deliveryDate: 'desc' }, { id: 'desc' }],
  });

  return rows.map(toDeliveryRecord);
}

export async function createSupplierDelivery(
  supplierId: number,
  input: CreateSupplierDeliveryInput,
  actorId: number,
  ip?: string,
): Promise<SupplierDeliveryRecord> {
  assertNotFutureNairobiDate(input.deliveryDate);
  const now = new Date();

  const created = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      const supplier = await lockSupplierInTx(tx, supplierId, now);
      if (!supplier.isActive) {
        throw conflict('Cannot record a delivery for a deactivated supplier.');
      }

      return tx.supplierDelivery.create({
        data: {
          supplierId,
          deliveryDate: nairobiDayStart(input.deliveryDate),
          reference: input.reference ?? null,
          description: input.description.trim(),
          amountMinor: input.amountMinor,
          notes: input.notes ?? null,
          rating: input.rating ?? null,
          ratingNote: input.ratingNote ?? null,
          createdById: actorId,
        },
        include: DELIVERY_INCLUDE,
      });
    }),
  );

  await safeAudit({
    userId: actorId,
    action: 'SUPPLIER_DELIVERY_CREATED',
    entity: 'SupplierDelivery',
    entityId: created.id,
    detail: `supplierId=${supplierId}, date=${input.deliveryDate}, amountMinor=${created.amountMinor}${created.rating !== null ? `, rating=${created.rating}` : ''}`,
    ipAddress: ip,
  });

  return toDeliveryRecord(created);
}

export async function updateSupplierDelivery(
  supplierId: number,
  deliveryId: number,
  input: UpdateSupplierDeliveryInput,
  actorId: number,
  ip?: string,
): Promise<SupplierDeliveryRecord> {
  if (input.deliveryDate !== undefined) {
    assertNotFutureNairobiDate(input.deliveryDate);
  }
  const now = new Date();

  const updated = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockSupplierInTx(tx, supplierId, now);

      const existing = await tx.supplierDelivery.findFirst({
        where: { id: deliveryId, supplierId },
      });
      if (!existing) throw notFound('Supplier delivery not found.');
      if (existing.voidedAt !== null) {
        throw conflict('Voided deliveries cannot be edited.');
      }

      if (input.amountMinor !== undefined && input.amountMinor < existing.amountMinor) {
        const balance = await getSupplierBalanceInTx(tx, supplierId);
        const reduction = existing.amountMinor - input.amountMinor;
        if (balance.outstandingBalanceMinor - reduction < 0) {
          throw conflict(OVERPAID_DELIVERY_MESSAGE);
        }
      }

      return tx.supplierDelivery.update({
        where: { id: deliveryId },
        data: {
          ...(input.deliveryDate !== undefined
            ? { deliveryDate: nairobiDayStart(input.deliveryDate) }
            : {}),
          ...(input.reference !== undefined ? { reference: input.reference } : {}),
          ...(input.description !== undefined ? { description: input.description.trim() } : {}),
          ...(input.amountMinor !== undefined ? { amountMinor: input.amountMinor } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.rating !== undefined ? { rating: input.rating } : {}),
          ...(input.ratingNote !== undefined ? { ratingNote: input.ratingNote } : {}),
        },
        include: DELIVERY_INCLUDE,
      });
    }),
  );

  await safeAudit({
    userId: actorId,
    action: 'SUPPLIER_DELIVERY_UPDATED',
    entity: 'SupplierDelivery',
    entityId: updated.id,
    detail: `supplierId=${supplierId}, amountMinor=${updated.amountMinor}, date=${toNairobiDateString(updated.deliveryDate)}${updated.rating !== null ? `, rating=${updated.rating}` : ''}`,
    ipAddress: ip,
  });

  return toDeliveryRecord(updated);
}

export async function voidSupplierDelivery(
  supplierId: number,
  deliveryId: number,
  input: VoidSupplierRecordInput,
  actorId: number,
  ip?: string,
): Promise<SupplierDeliveryRecord> {
  const now = new Date();

  const updated = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockSupplierInTx(tx, supplierId, now);

      const existing = await tx.supplierDelivery.findFirst({
        where: { id: deliveryId, supplierId },
      });
      if (!existing) throw notFound('Supplier delivery not found.');
      if (existing.voidedAt !== null) {
        throw conflict('Supplier delivery is already voided.');
      }

      const balance = await getSupplierBalanceInTx(tx, supplierId);
      if (balance.outstandingBalanceMinor - existing.amountMinor < 0) {
        throw conflict(OVERPAID_DELIVERY_MESSAGE);
      }

      return tx.supplierDelivery.update({
        where: { id: deliveryId },
        data: {
          voidedAt: now,
          voidedById: actorId,
          voidReason: input.reason.trim(),
        },
        include: DELIVERY_INCLUDE,
      });
    }),
  );

  await safeAudit({
    userId: actorId,
    action: 'SUPPLIER_DELIVERY_VOIDED',
    entity: 'SupplierDelivery',
    entityId: updated.id,
    detail: `supplierId=${supplierId}, amountMinor=${updated.amountMinor}, reason=${input.reason.trim()}`,
    ipAddress: ip,
  });

  return toDeliveryRecord(updated);
}

export async function listSupplierPayments(
  supplierId: number,
  includeVoided = true,
): Promise<SupplierPaymentRecord[]> {
  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true },
  });
  if (!supplier) throw notFound('Supplier not found.');

  const rows = await prisma.supplierPayment.findMany({
    where: {
      supplierId,
      ...(includeVoided ? {} : { voidedAt: null }),
    },
    include: PAYMENT_INCLUDE,
    orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
  });

  return rows.map(toPaymentRecord);
}

export async function createSupplierPayment(
  supplierId: number,
  input: CreateSupplierPaymentInput,
  actorId: number,
  ip?: string,
): Promise<SupplierPaymentRecord> {
  assertNotFutureNairobiDate(input.paymentDate);
  const now = new Date();
  let createdFinanceEntryId: number | null = null;

  const created = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      // Acquire supplier row lock first so concurrent payments / delivery voids serialize cleanly
      const supplier = await lockSupplierInTx(tx, supplierId, now);
      if (!supplier.isActive) {
        throw conflict('Cannot record a payment for a deactivated supplier.');
      }

      const defaultCategories = await ensureDefaultFinanceCategoriesInTx(tx);
      let categoryId: number;

      if (input.financeCategoryId !== undefined) {
        const cat = await tx.financeCategory.findUnique({ where: { id: input.financeCategoryId } });
        if (!cat) throw badRequest('Finance category not found.');
        if (!cat.isActive) throw badRequest('Finance category must be active.');
        if (cat.type !== 'EXPENSE') {
          throw badRequest('Supplier payment category must be an EXPENSE category.');
        }
        categoryId = cat.id;
      } else {
        const defaultName = SUPPLIER_DEFAULT_FINANCE_CATEGORY[supplier.category as SupplierCategory];
        const fallback = defaultCategories.get(defaultName);
        if (!fallback) {
          throw new Error(`Default finance category "${defaultName}" missing.`);
        }
        const cat = await tx.financeCategory.findUnique({ where: { id: fallback.id } });
        if (!cat || !cat.isActive || cat.type !== 'EXPENSE') {
          throw badRequest(`Default finance category "${defaultName}" is inactive or invalid.`);
        }
        categoryId = cat.id;
      }

      const balance = await getSupplierBalanceInTx(tx, supplierId);
      if (input.amountMinor > balance.outstandingBalanceMinor) {
        throw conflict("Payment amount exceeds the supplier's current outstanding balance.");
      }

      const paymentDate = nairobiDayStart(input.paymentDate);

      const payment = await tx.supplierPayment.create({
        data: {
          supplierId,
          paymentDate,
          amountMinor: input.amountMinor,
          method: input.method,
          reference: input.reference ?? null,
          notes: input.notes ?? null,
          financeCategoryId: categoryId,
          createdById: actorId,
        },
        include: PAYMENT_INCLUDE,
      });

      const description = `Supplier payment: ${supplier.name}${payment.reference ? ` (${payment.reference})` : ''}`;
      const fin = await recordSupplierPaymentFinanceEntryInTx(tx, {
        supplierPaymentId: payment.id,
        financeCategoryId: categoryId,
        amountMinor: payment.amountMinor,
        entryDate: paymentDate,
        description,
        actorId,
      });
      createdFinanceEntryId = fin.entryId;

      return payment;
    }),
  );

  await safeAudit({
    userId: actorId,
    action: 'SUPPLIER_PAYMENT_CREATED',
    entity: 'SupplierPayment',
    entityId: created.id,
    detail: `supplierId=${supplierId}, date=${input.paymentDate}, amountMinor=${created.amountMinor}, method=${created.method}, categoryId=${created.financeCategoryId}`,
    ipAddress: ip,
  });

  if (createdFinanceEntryId !== null) {
    await safeAudit({
      userId: actorId,
      action: 'FINANCE_ENTRY_CREATED',
      entity: 'FinanceEntry',
      entityId: createdFinanceEntryId,
      detail: `type=EXPENSE, sourceType=SUPPLIER_PAYMENT, sourceId=${created.id}, categoryId=${created.financeCategoryId}, amountMinor=${created.amountMinor}, date=${input.paymentDate}`,
      ipAddress: ip,
    });
  }

  return toPaymentRecord(created);
}

export async function voidSupplierPayment(
  supplierId: number,
  paymentId: number,
  input: VoidSupplierRecordInput,
  actorId: number,
  ip?: string,
): Promise<SupplierPaymentRecord> {
  const now = new Date();
  let voidedFinanceEntryId: number | null = null;

  const updated = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockSupplierInTx(tx, supplierId, now);

      const existing = await tx.supplierPayment.findFirst({
        where: { id: paymentId, supplierId },
      });
      if (!existing) throw notFound('Supplier payment not found.');
      if (existing.voidedAt !== null) {
        throw conflict('Supplier payment is already voided.');
      }

      const payment = await tx.supplierPayment.update({
        where: { id: paymentId },
        data: {
          voidedAt: now,
          voidedById: actorId,
          voidReason: input.reason.trim(),
        },
        include: PAYMENT_INCLUDE,
      });

      voidedFinanceEntryId = await voidSupplierPaymentFinanceEntryInTx(tx, {
        supplierPaymentId: payment.id,
        actorId,
        reason: input.reason.trim(),
        now,
      });

      return payment;
    }),
  );

  await safeAudit({
    userId: actorId,
    action: 'SUPPLIER_PAYMENT_VOIDED',
    entity: 'SupplierPayment',
    entityId: updated.id,
    detail: `supplierId=${supplierId}, amountMinor=${updated.amountMinor}, reason=${input.reason.trim()}`,
    ipAddress: ip,
  });

  if (voidedFinanceEntryId !== null) {
    await safeAudit({
      userId: actorId,
      action: 'FINANCE_ENTRY_VOIDED',
      entity: 'FinanceEntry',
      entityId: voidedFinanceEntryId,
      detail: `reason=${input.reason.trim()}, sourceType=SUPPLIER_PAYMENT, sourceId=${updated.id}`,
      ipAddress: ip,
    });
  }

  return toPaymentRecord(updated);
}

export async function getSupplierStatement(
  supplierId: number,
  query: SupplierStatementQuery,
): Promise<SupplierStatementResponse> {
  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true, name: true },
  });
  if (!supplier) throw notFound('Supplier not found.');

  const todayNairobi = toNairobiDateString(new Date());
  const from = query.from ?? `${todayNairobi.slice(0, 7)}-01`;
  const to = query.to ?? todayNairobi;

  if (from > to) {
    throw badRequest('Start date cannot be after end date.');
  }

  const startBound = nairobiDayStart(from);
  const endBound = nairobiDayEnd(to);

  const [opening, deliveries, payments] = await Promise.all([
    getSupplierBalanceInTx(prisma, supplierId, startBound),
    prisma.supplierDelivery.findMany({
      where: {
        supplierId,
        deliveryDate: { gte: startBound, lte: endBound },
      },
      orderBy: [{ deliveryDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.supplierPayment.findMany({
      where: {
        supplierId,
        paymentDate: { gte: startBound, lte: endBound },
      },
      orderBy: [{ paymentDate: 'asc' }, { id: 'asc' }],
    }),
  ]);

  type RawEvent = {
    kind: 'DELIVERY' | 'PAYMENT';
    recordId: number;
    nairobiDate: string;
    createdAtMs: number;
    reference: string | null;
    description: string;
    amountMinor: number;
    isVoided: boolean;
    voidReason: string | null;
  };

  const events: RawEvent[] = [
    ...deliveries.map((d) => ({
      kind: 'DELIVERY' as const,
      recordId: d.id,
      nairobiDate: toNairobiDateString(d.deliveryDate),
      createdAtMs: d.createdAt.getTime(),
      reference: d.reference,
      description: d.description,
      amountMinor: d.amountMinor,
      isVoided: d.voidedAt !== null,
      voidReason: d.voidReason,
    })),
    ...payments.map((p) => ({
      kind: 'PAYMENT' as const,
      recordId: p.id,
      nairobiDate: toNairobiDateString(p.paymentDate),
      createdAtMs: p.createdAt.getTime(),
      reference: p.reference,
      description: `Payment (${p.method})${p.notes ? ` — ${p.notes}` : ''}`,
      amountMinor: p.amountMinor,
      isVoided: p.voidedAt !== null,
      voidReason: p.voidReason,
    })),
  ];

  events.sort((a, b) => {
    if (a.nairobiDate !== b.nairobiDate) return a.nairobiDate.localeCompare(b.nairobiDate);
    if (a.kind !== b.kind) return a.kind === 'DELIVERY' ? -1 : 1;
    if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs;
    return a.recordId - b.recordId;
  });

  let running = opening.outstandingBalanceMinor;
  let totalDeliveriesMinor = 0;
  let totalPaymentsMinor = 0;

  const rows: SupplierStatementRow[] = events.map((ev) => {
    const debitMinor = ev.kind === 'DELIVERY' ? ev.amountMinor : 0;
    const creditMinor = ev.kind === 'PAYMENT' ? ev.amountMinor : 0;
    if (!ev.isVoided) {
      if (ev.kind === 'DELIVERY') {
        running += ev.amountMinor;
        totalDeliveriesMinor += ev.amountMinor;
      } else {
        running -= ev.amountMinor;
        totalPaymentsMinor += ev.amountMinor;
      }
    }

    return {
      id: `${ev.kind}-${ev.recordId}`,
      kind: ev.kind,
      recordId: ev.recordId,
      nairobiDate: ev.nairobiDate,
      reference: ev.reference,
      description: ev.description,
      status: ev.isVoided ? 'Voided' : 'Active',
      debitMinor,
      creditMinor,
      runningBalanceMinor: running,
      voidReason: ev.voidReason,
    };
  });

  return {
    supplierId: supplier.id,
    supplierName: supplier.name,
    from,
    to,
    openingBalanceMinor: opening.outstandingBalanceMinor,
    closingBalanceMinor: running,
    totalDeliveriesMinor,
    totalPaymentsMinor,
    rows,
  };
}

export function buildSupplierStatementCsv(statement: SupplierStatementResponse): string {
  const header = [
    'Date',
    'Type',
    'Reference',
    'Description',
    'Status',
    'Debit (KSh)',
    'Credit (KSh)',
    'Running balance (KSh)',
  ]
    .map(escapeSupplierCsvCell)
    .join(',');

  const openingRow = [
    statement.from,
    'Opening balance',
    '',
    `Opening balance before ${statement.from}`,
    'Active',
    '',
    '',
    formatMinorPlain(statement.openingBalanceMinor),
  ]
    .map(escapeSupplierCsvCell)
    .join(',');

  const dataRows = statement.rows.map((r) =>
    [
      r.nairobiDate,
      r.kind === 'DELIVERY' ? 'Delivery' : 'Payment',
      r.reference ?? '',
      r.description,
      r.status,
      r.debitMinor > 0 ? formatMinorPlain(r.debitMinor) : '',
      r.creditMinor > 0 ? formatMinorPlain(r.creditMinor) : '',
      formatMinorPlain(r.runningBalanceMinor),
    ]
      .map(escapeSupplierCsvCell)
      .join(','),
  );

  const closingRow = [
    statement.to,
    'Closing balance',
    '',
    `Closing balance as of ${statement.to}`,
    'Active',
    formatMinorPlain(statement.totalDeliveriesMinor),
    formatMinorPlain(statement.totalPaymentsMinor),
    formatMinorPlain(statement.closingBalanceMinor),
  ]
    .map(escapeSupplierCsvCell)
    .join(',');

  return [header, openingRow, ...dataRows, closingRow].join('\r\n');
}
