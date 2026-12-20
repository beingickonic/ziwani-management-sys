import {
  MAX_SAFE_STOCK_BALANCE_UNITS,
  toMedicationBaseUnits,
  type AdjustMedicationStockInput,
  type CreateMedicationInput,
  type IssueMedicationStockInput,
  type MedicationBaseUnit,
  type MedicationBatchItem,
  type MedicationBatchStatus,
  type MedicationFormulation,
  type MedicationInventorySummary,
  type MedicationItem,
  type MedicationListQuery,
  type MedicationMovementListQuery,
  type MedicationMovementType,
  type MedicationProductType,
  type MedicationReconciliationMismatch,
  type MedicationReconciliationReport,
  type MedicationStockMovementItem,
  type PaginatedResult,
  type ReceiveMedicationStockInput,
  type ReverseMedicationMovementInput,
  type UpdateMedicationInput,
} from '@ziwani/shared';
import { Prisma } from '@prisma/client';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { lockRowById } from '../lib/pgLocks';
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

function addDaysIso(yyyyMmDd: string, days: number): string {
  const dt = parseUtcDate(yyyyMmDd);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatIsoDate(dt);
}

export function isP2002(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === 'P2002';
}

function extractErrorCodes(err: unknown): string[] {
  if (typeof err !== 'object' || err === null) return [];
  const codes: string[] = [];
  const e = err as { code?: unknown; meta?: { code?: unknown }; cause?: { code?: unknown } };
  if (typeof e.code === 'string') codes.push(e.code);
  if (typeof e.meta?.code === 'string') codes.push(e.meta.code);
  if (typeof e.cause?.code === 'string') codes.push(e.cause.code);
  return codes;
}

export function isRetryableLockError(err: unknown): boolean {
  const codes = extractErrorCodes(err);
  if (codes.some((code) => code === 'P2034' || code === '40P01' || code === '40001')) {
    return true;
  }
  const msg = err instanceof Error ? err.message : '';
  return (
    msg.includes('SQLITE_BUSY') ||
    msg.includes('database is locked') ||
    msg.includes('write conflict') ||
    msg.includes('40P01') ||
    msg.includes('40001') ||
    msg.toLowerCase().includes('deadlock detected') ||
    msg.toLowerCase().includes('could not serialize access')
  );
}

export async function runWithLockRetry<T>(
  fn: () => Promise<T>,
  options: { baseDelayMs?: number } = {},
): Promise<T> {
  const maxAttempts = 5;
  const baseDelayMs = options.baseDelayMs ?? 20;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      if (attempt < maxAttempts && isRetryableLockError(err)) {
        if (baseDelayMs > 0) {
          await new Promise((r) => setTimeout(r, baseDelayMs * attempt));
        }
        continue;
      }
      throw err;
    }
  }
  throw new Error('Transaction retry exhausted.');
}

function classifyBatchStatus(
  currentQuantityUnits: number,
  expiryIso: string,
  todayIso: string,
  nearExpiryCutoffIso: string,
): MedicationBatchStatus {
  if (currentQuantityUnits <= 0) return 'DEPLETED';
  if (expiryIso < todayIso) return 'EXPIRED';
  if (expiryIso <= nearExpiryCutoffIso) return 'NEAR_EXPIRY';
  return 'AVAILABLE';
}

const MOVEMENT_INCLUDE = {
  medication: { select: { code: true, name: true, baseUnit: true } },
  batch: { select: { batchNumber: true } },
  recordedBy: { select: { fullName: true } },
  reversedBy: { select: { id: true } },
} as const;

type MovementRow = Prisma.MedicationStockMovementGetPayload<{ include: typeof MOVEMENT_INCLUDE }>;

function toMovementItem(m: MovementRow): MedicationStockMovementItem {
  return {
    id: m.id,
    medicationId: m.medicationId,
    medicationCode: m.medication.code,
    medicationName: m.medication.name,
    baseUnit: m.medication.baseUnit as MedicationBaseUnit,
    batchId: m.batchId,
    batchNumber: m.batch?.batchNumber ?? null,
    movementType: m.movementType as MedicationMovementType,
    quantityDeltaUnits: m.quantityDeltaUnits,
    balanceBeforeUnits: m.balanceBeforeUnits,
    balanceAfterUnits: m.balanceAfterUnits,
    displayQuantity: m.displayQuantity,
    displayUnit: m.displayUnit,
    movementDate: formatIsoDate(m.movementDate),
    treatmentId: m.treatmentId,
    referenceNo: m.referenceNo,
    idempotencyKey: m.idempotencyKey,
    reason: m.reason,
    notes: m.notes,
    reversedMovementId: m.reversedMovementId,
    isReversed: Boolean(m.reversedBy),
    recordedById: m.recordedById,
    recordedByName: m.recordedBy.fullName,
    createdAt: m.createdAt.toISOString(),
  };
}

function toBatchItem(
  b: {
    id: number;
    medicationId: number;
    batchNumber: string;
    expiryDate: Date;
    initialQuantityUnits: number;
    currentQuantityUnits: number;
    supplierRef: string | null;
    receivedDate: Date;
    isActive: boolean;
    createdAt: Date;
    medication?: { code: string; name: string; baseUnit: string };
  },
  todayIso: string,
  nearExpiryCutoffIso: string,
): MedicationBatchItem {
  const expiryIso = formatIsoDate(b.expiryDate);
  return {
    id: b.id,
    medicationId: b.medicationId,
    medicationCode: b.medication?.code,
    medicationName: b.medication?.name,
    baseUnit: b.medication ? (b.medication.baseUnit as MedicationBaseUnit) : undefined,
    batchNumber: b.batchNumber,
    expiryDate: expiryIso,
    initialQuantityUnits: b.initialQuantityUnits,
    currentQuantityUnits: b.currentQuantityUnits,
    supplierRef: b.supplierRef,
    receivedDate: formatIsoDate(b.receivedDate),
    batchStatus: classifyBatchStatus(b.currentQuantityUnits, expiryIso, todayIso, nearExpiryCutoffIso),
    isActive: b.isActive,
    createdAt: b.createdAt.toISOString(),
  };
}

function toMedicationItem(
  m: {
    id: number;
    code: string;
    name: string;
    activeIngredient: string;
    productType: string;
    manufacturer: string | null;
    formulation: string;
    baseUnit: string;
    lowStockThresholdUnits: number | null;
    currentStockUnits: number;
    storageInstructions: string | null;
    supplierRef: string | null;
    description: string | null;
    isActive: boolean;
    createdAt: Date;
    batches: Array<{ currentQuantityUnits: number; expiryDate: Date }>;
  },
  todayIso: string,
  nearExpiryCutoffIso: string,
): MedicationItem {
  let usableStockUnits = 0;
  let expiredBatchCount = 0;
  let nearExpiryBatchCount = 0;
  let availableBatchCount = 0;

  for (const b of m.batches) {
    const status = classifyBatchStatus(b.currentQuantityUnits, formatIsoDate(b.expiryDate), todayIso, nearExpiryCutoffIso);
    if (status === 'EXPIRED') expiredBatchCount += 1;
    if (status === 'NEAR_EXPIRY') {
      nearExpiryBatchCount += 1;
      availableBatchCount += 1;
      usableStockUnits += b.currentQuantityUnits;
    }
    if (status === 'AVAILABLE') {
      availableBatchCount += 1;
      usableStockUnits += b.currentQuantityUnits;
    }
  }

  const isLowStock =
    m.isActive && m.lowStockThresholdUnits !== null && usableStockUnits <= m.lowStockThresholdUnits;

  return {
    id: m.id,
    code: m.code,
    name: m.name,
    activeIngredient: m.activeIngredient,
    productType: m.productType as MedicationProductType,
    manufacturer: m.manufacturer,
    formulation: m.formulation as MedicationFormulation,
    baseUnit: m.baseUnit as MedicationBaseUnit,
    lowStockThresholdUnits: m.lowStockThresholdUnits,
    currentStockUnits: m.currentStockUnits,
    usableStockUnits,
    isLowStock,
    expiredBatchCount,
    nearExpiryBatchCount,
    availableBatchCount,
    storageInstructions: m.storageInstructions,
    supplierRef: m.supplierRef,
    description: m.description,
    isActive: m.isActive,
    createdAt: m.createdAt.toISOString(),
  };
}

export async function listMedications(query: MedicationListQuery): Promise<MedicationItem[]> {
  const where: Prisma.MedicationWhereInput = {};
  if (query.productType) where.productType = query.productType;
  if (query.isActive !== undefined) where.isActive = query.isActive;
  if (query.search) {
    where.OR = [
      { code: { contains: query.search, mode: 'insensitive' } },
      { name: { contains: query.search, mode: 'insensitive' } },
      { activeIngredient: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const todayIso = todayUtcIso();
  const nearExpiryCutoffIso = addDaysIso(todayIso, query.nearExpiryDays);

  const rows = await prisma.medication.findMany({
    where,
    include: { batches: { select: { currentQuantityUnits: true, expiryDate: true } } },
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
  });

  return rows.map((r) => toMedicationItem(r, todayIso, nearExpiryCutoffIso));
}

export async function getMedicationById(
  id: number,
  nearExpiryDays = 30,
): Promise<{ medication: MedicationItem; batches: MedicationBatchItem[] }> {
  const todayIso = todayUtcIso();
  const nearExpiryCutoffIso = addDaysIso(todayIso, nearExpiryDays);

  const row = await prisma.medication.findUnique({
    where: { id },
    include: {
      batches: {
        orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }],
        include: { medication: { select: { code: true, name: true, baseUnit: true } } },
      },
    },
  });
  if (!row) throw notFound('Medication not found.');

  return {
    medication: toMedicationItem(row, todayIso, nearExpiryCutoffIso),
    batches: row.batches.map((b) => toBatchItem(b, todayIso, nearExpiryCutoffIso)),
  };
}

export async function listMedicationBatches(
  medicationId: number,
  nearExpiryDays = 30,
): Promise<MedicationBatchItem[]> {
  const med = await prisma.medication.findUnique({ where: { id: medicationId }, select: { id: true } });
  if (!med) throw notFound('Medication not found.');

  const todayIso = todayUtcIso();
  const nearExpiryCutoffIso = addDaysIso(todayIso, nearExpiryDays);

  const rows = await prisma.medicationBatch.findMany({
    where: { medicationId },
    include: { medication: { select: { code: true, name: true, baseUnit: true } } },
    orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }],
  });
  return rows.map((b) => toBatchItem(b, todayIso, nearExpiryCutoffIso));
}

export async function createMedication(
  input: CreateMedicationInput,
  actorId: number,
  ip?: string,
): Promise<MedicationItem> {
  const existing = await prisma.medication.findUnique({ where: { code: input.code } });
  if (existing) throw conflict(`Medication code ${input.code} already exists.`);

  const created = await prisma.medication.create({
    data: {
      code: input.code,
      name: input.name,
      activeIngredient: input.activeIngredient,
      productType: input.productType,
      manufacturer: input.manufacturer ?? null,
      formulation: input.formulation,
      baseUnit: input.baseUnit,
      lowStockThresholdUnits: input.lowStockThresholdUnits ?? null,
      storageInstructions: input.storageInstructions ?? null,
      supplierRef: input.supplierRef ?? null,
      description: input.description ?? null,
      createdById: actorId,
    },
    include: { batches: { select: { currentQuantityUnits: true, expiryDate: true } } },
  });

  await audit({
    userId: actorId,
    action: 'MEDICATION_CREATED',
    entity: 'Medication',
    entityId: created.id,
    detail: `code=${created.code}, unit=${created.baseUnit}`,
    ipAddress: ip,
  });

  const todayIso = todayUtcIso();
  return toMedicationItem(created, todayIso, addDaysIso(todayIso, 30));
}

export async function updateMedication(
  id: number,
  input: UpdateMedicationInput,
  actorId: number,
  ip?: string,
): Promise<MedicationItem> {
  const existing = await prisma.medication.findUnique({ where: { id } });
  if (!existing) throw notFound('Medication not found.');

  const updated = await prisma.medication.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.activeIngredient !== undefined ? { activeIngredient: input.activeIngredient } : {}),
      ...(input.productType !== undefined ? { productType: input.productType } : {}),
      ...(input.manufacturer !== undefined ? { manufacturer: input.manufacturer } : {}),
      ...(input.formulation !== undefined ? { formulation: input.formulation } : {}),
      ...(input.lowStockThresholdUnits !== undefined ? { lowStockThresholdUnits: input.lowStockThresholdUnits } : {}),
      ...(input.storageInstructions !== undefined ? { storageInstructions: input.storageInstructions } : {}),
      ...(input.supplierRef !== undefined ? { supplierRef: input.supplierRef } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
    include: { batches: { select: { currentQuantityUnits: true, expiryDate: true } } },
  });

  const action =
    input.isActive !== undefined && input.isActive !== existing.isActive
      ? input.isActive
        ? 'MEDICATION_ACTIVATED'
        : 'MEDICATION_DEACTIVATED'
      : 'MEDICATION_UPDATED';

  await audit({
    userId: actorId,
    action,
    entity: 'Medication',
    entityId: updated.id,
    detail: `code=${updated.code}, isActive=${updated.isActive}`,
    ipAddress: ip,
  });

  const todayIso = todayUtcIso();
  return toMedicationItem(updated, todayIso, addDaysIso(todayIso, 30));
}

function resolveBaseQuantity(
  quantity: number,
  unit: MedicationBaseUnit | undefined,
  targetBaseUnit: MedicationBaseUnit,
): { baseUnits: number; displayQuantity: string | null; displayUnit: string | null } {
  const inputUnit = unit ?? targetBaseUnit;
  try {
    const baseUnits = toMedicationBaseUnits(quantity, inputUnit, targetBaseUnit);
    return {
      baseUnits,
      displayQuantity: String(quantity),
      displayUnit: inputUnit,
    };
  } catch (err) {
    throw badRequest(err instanceof Error ? err.message : 'Incompatible medication unit.');
  }
}

export async function receiveMedicationStock(
  input: ReceiveMedicationStockInput,
  actorId: number,
  ip?: string,
): Promise<{ movement: MedicationStockMovementItem; deduplicated: boolean }> {
  if (input.expiryDate < input.movementDate) {
    throw badRequest('Cannot receive an already-expired medication batch.');
  }

  let outcome: { movement: MovementRow; deduplicated: boolean };
  try {
    outcome = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        const dup = await tx.medicationStockMovement.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: MOVEMENT_INCLUDE,
        });
        if (dup) return { movement: dup, deduplicated: true };

        await lockRowById(tx, 'Medication', input.medicationId);
        const med = await tx.medication.findUnique({ where: { id: input.medicationId } });
        if (!med) throw notFound('Medication not found.');
        if (!med.isActive) throw badRequest(`Medication ${med.code} is inactive and cannot receive stock.`);

        const { baseUnits, displayQuantity, displayUnit } = resolveBaseQuantity(
          input.quantity,
          input.unit,
          med.baseUnit as MedicationBaseUnit,
        );

        const expiryDate = parseUtcDate(input.expiryDate);
        const movementDate = parseUtcDate(input.movementDate);

        let batch = await tx.medicationBatch.findUnique({
          where: { medicationId_batchNumber: { medicationId: med.id, batchNumber: input.batchNumber } },
        });

        if (batch) {
          await lockRowById(tx, 'MedicationBatch', batch.id);
          batch = await tx.medicationBatch.findUniqueOrThrow({ where: { id: batch.id } });
          if (formatIsoDate(batch.expiryDate) !== input.expiryDate) {
            throw conflict(
              `Batch ${input.batchNumber} already exists with expiry date ${formatIsoDate(batch.expiryDate)}.`,
            );
          }
          if (batch.currentQuantityUnits + baseUnits > MAX_SAFE_STOCK_BALANCE_UNITS) {
            throw badRequest('Batch stock balance would exceed maximum safe integer limit.');
          }
          batch = await tx.medicationBatch.update({
            where: { id: batch.id },
            data: {
              initialQuantityUnits: { increment: baseUnits },
              currentQuantityUnits: { increment: baseUnits },
            },
          });
        } else {
          batch = await tx.medicationBatch.create({
            data: {
              medicationId: med.id,
              batchNumber: input.batchNumber,
              expiryDate,
              initialQuantityUnits: baseUnits,
              currentQuantityUnits: baseUnits,
              supplierRef: input.supplierRef ?? null,
              receivedDate: movementDate,
              createdById: actorId,
            },
          });
        }

        if (med.currentStockUnits + baseUnits > MAX_SAFE_STOCK_BALANCE_UNITS) {
          throw badRequest('Medication stock balance would exceed maximum safe integer limit.');
        }

        const updatedMed = await tx.medication.update({
          where: { id: med.id },
          data: { currentStockUnits: { increment: baseUnits } },
        });

        const balanceAfter = updatedMed.currentStockUnits;
        const balanceBefore = balanceAfter - baseUnits;

        const created = await tx.medicationStockMovement.create({
          data: {
            medicationId: med.id,
            batchId: batch.id,
            movementType: 'STOCK_RECEIVED',
            quantityDeltaUnits: baseUnits,
            balanceBeforeUnits: balanceBefore,
            balanceAfterUnits: balanceAfter,
            displayQuantity,
            displayUnit,
            movementDate,
            referenceNo: input.referenceNo ?? null,
            idempotencyKey: input.idempotencyKey,
            notes: input.notes ?? null,
            recordedById: actorId,
          },
          include: MOVEMENT_INCLUDE,
        });

        return { movement: created, deduplicated: false };
      }),
    );
  } catch (err) {
    if (isP2002(err)) {
      const dup = await prisma.medicationStockMovement.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: MOVEMENT_INCLUDE,
      });
      if (dup) return { movement: toMovementItem(dup), deduplicated: true };
    }
    throw err;
  }

  if (!outcome.deduplicated) {
    await audit({
      userId: actorId,
      action: 'MEDICATION_BATCH_RECEIVED',
      entity: 'MedicationStockMovement',
      entityId: outcome.movement.id,
      detail: `med=${outcome.movement.medication.code}, batch=${outcome.movement.batch?.batchNumber}, +${outcome.movement.quantityDeltaUnits}`,
      ipAddress: ip,
    });
  }

  return { movement: toMovementItem(outcome.movement), deduplicated: outcome.deduplicated };
}

async function applyOutboundBatchDeduction(
  tx: Prisma.TransactionClient,
  params: { medicationId: number; batchId: number; decrementUnits: number },
): Promise<{ balanceBefore: number; balanceAfter: number }> {
  const { medicationId, batchId, decrementUnits } = params;

  const batchRes = await tx.medicationBatch.updateMany({
    where: { id: batchId, medicationId, currentQuantityUnits: { gte: decrementUnits } },
    data: { currentQuantityUnits: { decrement: decrementUnits } },
  });
  if (batchRes.count === 0) {
    const batch = await tx.medicationBatch.findUnique({ where: { id: batchId } });
    throw badRequest(
      `Insufficient batch stock; available is ${batch?.currentQuantityUnits ?? 0}, requested ${decrementUnits}.`,
    );
  }

  const medRes = await tx.medication.updateMany({
    where: { id: medicationId, currentStockUnits: { gte: decrementUnits } },
    data: { currentStockUnits: { decrement: decrementUnits } },
  });
  if (medRes.count === 0) {
    throw badRequest(`Insufficient medication stock for deduction of ${decrementUnits} units.`);
  }

  const medAfter = await tx.medication.findUniqueOrThrow({ where: { id: medicationId } });
  return {
    balanceAfter: medAfter.currentStockUnits,
    balanceBefore: medAfter.currentStockUnits + decrementUnits,
  };
}

export async function deductMedicationForTreatmentInTx(
  tx: Prisma.TransactionClient,
  params: {
    medicationId: number;
    batchId: number;
    quantity: number;
    unit: MedicationBaseUnit;
    movementDate: string;
    treatmentId: number;
    referenceNo: string;
    idempotencyKey: string;
    reason: string;
    notes: string | null;
    actorId: number;
  },
): Promise<{
  movementId: number;
  batchId: number;
  batchNumber: string;
  medicationCode: string;
  baseUnits: number;
  displayQuantity: string | null;
  displayUnit: string | null;
}> {
  await lockRowById(tx, 'Medication', params.medicationId);
  await lockRowById(tx, 'MedicationBatch', params.batchId);
  const [med, batch] = await Promise.all([
    tx.medication.findUnique({ where: { id: params.medicationId } }),
    tx.medicationBatch.findUnique({ where: { id: params.batchId } }),
  ]);

  if (!med) throw notFound('Medication not found.');
  if (!med.isActive) {
    throw badRequest(`Medication ${med.code} is inactive and cannot be administered.`);
  }
  if (!batch || batch.medicationId !== med.id) {
    throw badRequest('Selected batch does not belong to this treatment medication.');
  }
  if (!batch.isActive) {
    throw badRequest(`Batch ${batch.batchNumber} is inactive and cannot be administered.`);
  }

  const batchExpiryIso = formatIsoDate(batch.expiryDate);
  if (batchExpiryIso < params.movementDate) {
    throw badRequest(`Batch ${batch.batchNumber} expired on ${batchExpiryIso} and cannot be administered.`);
  }

  const { baseUnits, displayQuantity, displayUnit } = resolveBaseQuantity(
    params.quantity,
    params.unit,
    med.baseUnit as MedicationBaseUnit,
  );

  const { balanceBefore, balanceAfter } = await applyOutboundBatchDeduction(tx, {
    medicationId: med.id,
    batchId: batch.id,
    decrementUnits: baseUnits,
  });

  const movement = await tx.medicationStockMovement.create({
    data: {
      medicationId: med.id,
      batchId: batch.id,
      movementType: 'TREATMENT_ISSUED',
      quantityDeltaUnits: -baseUnits,
      balanceBeforeUnits: balanceBefore,
      balanceAfterUnits: balanceAfter,
      displayQuantity,
      displayUnit,
      movementDate: parseUtcDate(params.movementDate),
      treatmentId: params.treatmentId,
      referenceNo: params.referenceNo,
      idempotencyKey: params.idempotencyKey,
      reason: params.reason,
      notes: params.notes,
      recordedById: params.actorId,
    },
  });

  return {
    movementId: movement.id,
    batchId: batch.id,
    batchNumber: batch.batchNumber,
    medicationCode: med.code,
    baseUnits,
    displayQuantity,
    displayUnit,
  };
}

export async function issueMedicationStock(
  input: IssueMedicationStockInput,
  actorId: number,
  ip?: string,
): Promise<{ movement: MedicationStockMovementItem; deduplicated: boolean }> {
  let outcome: { movement: MovementRow; deduplicated: boolean };

  try {
    outcome = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        const dup = await tx.medicationStockMovement.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: MOVEMENT_INCLUDE,
        });
        if (dup) return { movement: dup, deduplicated: true };

        await lockRowById(tx, 'Medication', input.medicationId);
        await lockRowById(tx, 'MedicationBatch', input.batchId);
        const [med, batch] = await Promise.all([
          tx.medication.findUnique({ where: { id: input.medicationId } }),
          tx.medicationBatch.findUnique({ where: { id: input.batchId } }),
        ]);

        if (!med) throw notFound('Medication not found.');
        if (!med.isActive) throw badRequest(`Medication ${med.code} is inactive and cannot issue stock.`);
        if (!batch || batch.medicationId !== med.id) {
          throw badRequest('Selected batch does not belong to this medication.');
        }

        const batchExpiryIso = formatIsoDate(batch.expiryDate);
        if (batchExpiryIso < input.movementDate) {
          throw badRequest(`Batch ${batch.batchNumber} expired on ${batchExpiryIso} and cannot be issued.`);
        }

        const { baseUnits, displayQuantity, displayUnit } = resolveBaseQuantity(
          input.quantity,
          input.unit,
          med.baseUnit as MedicationBaseUnit,
        );

        const { balanceBefore, balanceAfter } = await applyOutboundBatchDeduction(tx, {
          medicationId: med.id,
          batchId: batch.id,
          decrementUnits: baseUnits,
        });

        const created = await tx.medicationStockMovement.create({
          data: {
            medicationId: med.id,
            batchId: batch.id,
            movementType: 'STOCK_ISSUED',
            quantityDeltaUnits: -baseUnits,
            balanceBeforeUnits: balanceBefore,
            balanceAfterUnits: balanceAfter,
            displayQuantity,
            displayUnit,
            movementDate: parseUtcDate(input.movementDate),
            referenceNo: input.referenceNo ?? null,
            idempotencyKey: input.idempotencyKey,
            reason: input.reason,
            notes: input.notes ?? null,
            recordedById: actorId,
          },
          include: MOVEMENT_INCLUDE,
        });

        return { movement: created, deduplicated: false };
      }),
    );
  } catch (err) {
    if (isP2002(err)) {
      const dup = await prisma.medicationStockMovement.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: MOVEMENT_INCLUDE,
      });
      if (dup) return { movement: toMovementItem(dup), deduplicated: true };
    }
    throw err;
  }

  if (!outcome.deduplicated) {
    await audit({
      userId: actorId,
      action: 'MEDICATION_STOCK_ISSUED',
      entity: 'MedicationStockMovement',
      entityId: outcome.movement.id,
      detail: `med=${outcome.movement.medication.code}, batch=${outcome.movement.batch?.batchNumber}, ${outcome.movement.quantityDeltaUnits}`,
      ipAddress: ip,
    });
  }

  return { movement: toMovementItem(outcome.movement), deduplicated: outcome.deduplicated };
}

export async function adjustMedicationStock(
  input: AdjustMedicationStockInput,
  actorId: number,
  ip?: string,
): Promise<{ movement: MedicationStockMovementItem; deduplicated: boolean }> {
  let outcome: { movement: MovementRow; deduplicated: boolean };

  try {
    outcome = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        const dup = await tx.medicationStockMovement.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: MOVEMENT_INCLUDE,
        });
        if (dup) return { movement: dup, deduplicated: true };

        await lockRowById(tx, 'Medication', input.medicationId);
        await lockRowById(tx, 'MedicationBatch', input.batchId);
        const [med, batch] = await Promise.all([
          tx.medication.findUnique({ where: { id: input.medicationId } }),
          tx.medicationBatch.findUnique({ where: { id: input.batchId } }),
        ]);

        if (!med) throw notFound('Medication not found.');
        if (!med.isActive) throw badRequest(`Medication ${med.code} is inactive and cannot be adjusted.`);
        if (!batch || batch.medicationId !== med.id) {
          throw badRequest('Selected batch does not belong to this medication.');
        }

        const { baseUnits, displayQuantity, displayUnit } = resolveBaseQuantity(
          input.quantity,
          input.unit,
          med.baseUnit as MedicationBaseUnit,
        );

        let balanceBefore: number;
        let balanceAfter: number;
        let delta: number;
        let movementType: 'POSITIVE_ADJUSTMENT' | 'NEGATIVE_ADJUSTMENT';

        if (input.direction === 'POSITIVE') {
          movementType = 'POSITIVE_ADJUSTMENT';
          delta = baseUnits;
          if (
            batch.currentQuantityUnits + baseUnits > MAX_SAFE_STOCK_BALANCE_UNITS ||
            med.currentStockUnits + baseUnits > MAX_SAFE_STOCK_BALANCE_UNITS
          ) {
            throw badRequest('Stock balance would exceed maximum safe integer limit.');
          }
          await tx.medicationBatch.update({
            where: { id: batch.id },
            data: { currentQuantityUnits: { increment: baseUnits } },
          });
          if (med.currentStockUnits + baseUnits > MAX_SAFE_STOCK_BALANCE_UNITS) {
          throw badRequest('Medication stock balance would exceed maximum safe integer limit.');
        }

        const updatedMed = await tx.medication.update({
            where: { id: med.id },
            data: { currentStockUnits: { increment: baseUnits } },
          });
          balanceAfter = updatedMed.currentStockUnits;
          balanceBefore = balanceAfter - baseUnits;
        } else {
          movementType = 'NEGATIVE_ADJUSTMENT';
          delta = -baseUnits;
          const res = await applyOutboundBatchDeduction(tx, {
            medicationId: med.id,
            batchId: batch.id,
            decrementUnits: baseUnits,
          });
          balanceBefore = res.balanceBefore;
          balanceAfter = res.balanceAfter;
        }

        const created = await tx.medicationStockMovement.create({
          data: {
            medicationId: med.id,
            batchId: batch.id,
            movementType,
            quantityDeltaUnits: delta,
            balanceBeforeUnits: balanceBefore,
            balanceAfterUnits: balanceAfter,
            displayQuantity,
            displayUnit,
            movementDate: parseUtcDate(input.movementDate),
            idempotencyKey: input.idempotencyKey,
            reason: input.reason,
            notes: input.notes ?? null,
            recordedById: actorId,
          },
          include: MOVEMENT_INCLUDE,
        });

        return { movement: created, deduplicated: false };
      }),
    );
  } catch (err) {
    if (isP2002(err)) {
      const dup = await prisma.medicationStockMovement.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: MOVEMENT_INCLUDE,
      });
      if (dup) return { movement: toMovementItem(dup), deduplicated: true };
    }
    throw err;
  }

  if (!outcome.deduplicated) {
    await audit({
      userId: actorId,
      action:
        outcome.movement.movementType === 'POSITIVE_ADJUSTMENT'
          ? 'MEDICATION_POSITIVE_ADJUSTMENT'
          : 'MEDICATION_NEGATIVE_ADJUSTMENT',
      entity: 'MedicationStockMovement',
      entityId: outcome.movement.id,
      detail: `med=${outcome.movement.medication.code}, delta=${outcome.movement.quantityDeltaUnits}, reason=${input.reason}`,
      ipAddress: ip,
    });
  }

  return { movement: toMovementItem(outcome.movement), deduplicated: outcome.deduplicated };
}

export async function reverseMedicationMovement(
  movementId: number,
  input: ReverseMedicationMovementInput,
  actorId: number,
  ip?: string,
): Promise<{ movement: MedicationStockMovementItem; deduplicated: boolean }> {
  let outcome: { movement: MovementRow; deduplicated: boolean };

  try {
    outcome = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        const dup = await tx.medicationStockMovement.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: MOVEMENT_INCLUDE,
        });
        if (dup) return { movement: dup, deduplicated: true };

        const original = await tx.medicationStockMovement.findUnique({
          where: { id: movementId },
          include: { reversedBy: { select: { id: true } } },
        });
        if (!original) throw notFound('Stock movement not found.');
        if (original.movementType === 'STOCK_REVERSAL') {
          throw badRequest('A reversal movement cannot be reversed.');
        }
        if (original.reversedBy) {
          throw conflict('This stock movement has already been reversed.');
        }
        if (!original.batchId) {
          throw badRequest('Movement has no batch reference and cannot be reversed automatically.');
        }

        await lockRowById(tx, 'Medication', original.medicationId);
        await lockRowById(tx, 'MedicationBatch', original.batchId);

        const reversalDelta = -original.quantityDeltaUnits;
        let balanceBefore: number;
        let balanceAfter: number;

        if (reversalDelta < 0) {
          const res = await applyOutboundBatchDeduction(tx, {
            medicationId: original.medicationId,
            batchId: original.batchId,
            decrementUnits: Math.abs(reversalDelta),
          });
          balanceBefore = res.balanceBefore;
          balanceAfter = res.balanceAfter;
        } else {
          const [batchBefore, medBefore] = await Promise.all([
            tx.medicationBatch.findUniqueOrThrow({ where: { id: original.batchId } }),
            tx.medication.findUniqueOrThrow({ where: { id: original.medicationId } }),
          ]);
          if (
            batchBefore.currentQuantityUnits + reversalDelta > MAX_SAFE_STOCK_BALANCE_UNITS ||
            medBefore.currentStockUnits + reversalDelta > MAX_SAFE_STOCK_BALANCE_UNITS
          ) {
            throw badRequest('Reversal would exceed maximum safe integer balance limit.');
          }
          await tx.medicationBatch.update({
            where: { id: original.batchId },
            data: { currentQuantityUnits: { increment: reversalDelta } },
          });
          const updatedMed = await tx.medication.update({
            where: { id: original.medicationId },
            data: { currentStockUnits: { increment: reversalDelta } },
          });
          balanceAfter = updatedMed.currentStockUnits;
          balanceBefore = balanceAfter - reversalDelta;
        }

        const created = await tx.medicationStockMovement.create({
          data: {
            medicationId: original.medicationId,
            batchId: original.batchId,
            movementType: 'STOCK_REVERSAL',
            quantityDeltaUnits: reversalDelta,
            balanceBeforeUnits: balanceBefore,
            balanceAfterUnits: balanceAfter,
            movementDate: parseUtcDate(todayUtcIso()),
            idempotencyKey: input.idempotencyKey,
            reason: input.reason,
            notes: input.notes ?? null,
            reversedMovementId: original.id,
            recordedById: actorId,
          },
          include: MOVEMENT_INCLUDE,
        });

        return { movement: created, deduplicated: false };
      }),
    );
  } catch (err) {
    if (isP2002(err)) {
      const dup = await prisma.medicationStockMovement.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: MOVEMENT_INCLUDE,
      });
      if (dup) return { movement: toMovementItem(dup), deduplicated: true };
      throw conflict('This stock movement has already been reversed.');
    }
    throw err;
  }

  if (!outcome.deduplicated) {
    await audit({
      userId: actorId,
      action: 'MEDICATION_MOVEMENT_REVERSED',
      entity: 'MedicationStockMovement',
      entityId: outcome.movement.id,
      detail: `reversed=${movementId}, med=${outcome.movement.medication.code}, delta=${outcome.movement.quantityDeltaUnits}`,
      ipAddress: ip,
    });
  }

  return { movement: toMovementItem(outcome.movement), deduplicated: outcome.deduplicated };
}

export async function listMedicationMovements(
  query: MedicationMovementListQuery,
): Promise<PaginatedResult<MedicationStockMovementItem>> {
  const where: Prisma.MedicationStockMovementWhereInput = {};
  if (query.medicationId) where.medicationId = query.medicationId;
  if (query.batchId) where.batchId = query.batchId;
  if (query.movementType) where.movementType = query.movementType;
  if (query.from || query.to) {
    where.movementDate = {};
    if (query.from) where.movementDate.gte = parseUtcDate(query.from);
    if (query.to) where.movementDate.lte = parseUtcDate(query.to);
  }
  if (query.search) {
    where.OR = [
      { referenceNo: { contains: query.search, mode: 'insensitive' } },
      { reason: { contains: query.search, mode: 'insensitive' } },
      { medication: { code: { contains: query.search, mode: 'insensitive' } } },
      { medication: { name: { contains: query.search, mode: 'insensitive' } } },
      { batch: { batchNumber: { contains: query.search, mode: 'insensitive' } } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.medicationStockMovement.count({ where }),
    prisma.medicationStockMovement.findMany({
      where,
      include: MOVEMENT_INCLUDE,
      orderBy: [{ movementDate: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toMovementItem),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function reconcileMedicationBalances(
  actorId?: number,
  ip?: string,
): Promise<MedicationReconciliationReport> {
  const [meds, batches, medSums, batchSums] = await Promise.all([
    prisma.medication.findMany({ select: { id: true, code: true, name: true, currentStockUnits: true } }),
    prisma.medicationBatch.findMany({
      select: {
        id: true,
        medicationId: true,
        batchNumber: true,
        currentQuantityUnits: true,
        medication: { select: { code: true, name: true } },
      },
    }),
    prisma.medicationStockMovement.groupBy({
      by: ['medicationId'],
      _sum: { quantityDeltaUnits: true },
    }),
    prisma.medicationStockMovement.groupBy({
      by: ['batchId'],
      where: { batchId: { not: null } },
      _sum: { quantityDeltaUnits: true },
    }),
  ]);

  const medSumMap = new Map<number, number>(medSums.map((s) => [s.medicationId, s._sum.quantityDeltaUnits ?? 0]));
  const batchSumMap = new Map<number, number>(
    batchSums.filter((s) => s.batchId !== null).map((s) => [s.batchId!, s._sum.quantityDeltaUnits ?? 0]),
  );

  const mismatches: MedicationReconciliationMismatch[] = [];

  for (const m of meds) {
    const ledger = medSumMap.get(m.id) ?? 0;
    if (m.currentStockUnits !== ledger) {
      mismatches.push({
        medicationId: m.id,
        medicationCode: m.code,
        medicationName: m.name,
        batchId: null,
        batchNumber: null,
        storedBalanceUnits: m.currentStockUnits,
        ledgerBalanceUnits: ledger,
        differenceUnits: m.currentStockUnits - ledger,
        status: 'MISMATCH',
      });
    }
  }

  for (const b of batches) {
    const ledger = batchSumMap.get(b.id) ?? 0;
    if (b.currentQuantityUnits !== ledger) {
      mismatches.push({
        medicationId: b.medicationId,
        medicationCode: b.medication.code,
        medicationName: b.medication.name,
        batchId: b.id,
        batchNumber: b.batchNumber,
        storedBalanceUnits: b.currentQuantityUnits,
        ledgerBalanceUnits: ledger,
        differenceUnits: b.currentQuantityUnits - ledger,
        status: 'MISMATCH',
      });
    }
  }

  if (actorId !== undefined) {
    await audit({
      userId: actorId,
      action: 'MEDICATION_RECONCILIATION_PERFORMED',
      entity: 'Medication',
      detail: `checkedMeds=${meds.length}, checkedBatches=${batches.length}, mismatches=${mismatches.length}`,
      ipAddress: ip,
    });
  }

  return {
    checkedAt: new Date().toISOString(),
    ok: mismatches.length === 0,
    checkedMedications: meds.length,
    checkedBatches: batches.length,
    mismatches,
  };
}

export async function getMedicationInventorySummary(nearExpiryDays = 30): Promise<MedicationInventorySummary> {
  const todayIso = todayUtcIso();
  const nearExpiryCutoffIso = addDaysIso(todayIso, nearExpiryDays);

  const [medsRaw, batchesRaw, recentMovementsRaw] = await Promise.all([
    prisma.medication.findMany({
      include: { batches: { select: { currentQuantityUnits: true, expiryDate: true } } },
      orderBy: { name: 'asc' },
    }),
    prisma.medicationBatch.findMany({
      where: { currentQuantityUnits: { gt: 0 }, medication: { isActive: true } },
      include: { medication: { select: { code: true, name: true, baseUnit: true } } },
      orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.medicationStockMovement.findMany({
      take: 10,
      orderBy: [{ movementDate: 'desc' }, { id: 'desc' }],
      include: MOVEMENT_INCLUDE,
    }),
  ]);

  const meds = medsRaw.map((m) => toMedicationItem(m, todayIso, nearExpiryCutoffIso));
  const activeMeds = meds.filter((m) => m.isActive);
  const lowStockAlerts = activeMeds
    .filter((m) => m.isLowStock && m.lowStockThresholdUnits !== null)
    .map((m) => ({
      medicationId: m.id,
      code: m.code,
      name: m.name,
      baseUnit: m.baseUnit,
      usableStockUnits: m.usableStockUnits,
      lowStockThresholdUnits: m.lowStockThresholdUnits!,
    }));

  const batches = batchesRaw.map((b) => toBatchItem(b, todayIso, nearExpiryCutoffIso));
  const expiredBatches = batches.filter((b) => b.batchStatus === 'EXPIRED');
  const nearExpiryBatches = batches.filter((b) => b.batchStatus === 'NEAR_EXPIRY');
  const availableBatches = batches.filter((b) => b.batchStatus === 'AVAILABLE' || b.batchStatus === 'NEAR_EXPIRY');

  const expiryAlerts = [...expiredBatches, ...nearExpiryBatches].map((b) => ({
    batchId: b.id,
    medicationId: b.medicationId,
    medicationCode: b.medicationCode ?? '',
    medicationName: b.medicationName ?? '',
    batchNumber: b.batchNumber,
    expiryDate: b.expiryDate,
    currentQuantityUnits: b.currentQuantityUnits,
    baseUnit: b.baseUnit!,
    status: b.batchStatus as 'EXPIRED' | 'NEAR_EXPIRY',
  }));

  return {
    generatedAt: new Date().toISOString(),
    nearExpiryDays,
    activeMedicationsCount: activeMeds.length,
    availableBatchesCount: availableBatches.length,
    lowStockMedicationsCount: lowStockAlerts.length,
    expiredBatchesCount: expiredBatches.length,
    nearExpiryBatchesCount: nearExpiryBatches.length,
    lowStockAlerts,
    expiryAlerts,
    recentMovements: recentMovementsRaw.map(toMovementItem),
  };
}
