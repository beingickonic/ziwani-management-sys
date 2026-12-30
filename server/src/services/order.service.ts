import {
  computeReservationExpiresAt,
  deriveOrderPaymentStatus,
  type CancelOrderInput,
  type CreateDeliveryZoneInput,
  type CreateOrderInput,
  type DeliveryMode,
  type DeliveryZoneItem,
  type FulfilmentMethod,
  type OrderDetail,
  type OrderListQuery,
  type OrderStatus,
  type OrderSummary,
  type PaginatedResult,
  type PaymentMethod,
  type PaymentStatus,
  type RecordInPersonPaymentInput,
  type RejectOrderPaymentInput,
  type ReportMpesaPaymentInput,
  type Role,
  type UpdateDeliveryZoneInput,
  type UpdateOrderStatusInput,
  type VerifyOrderPaymentInput,
} from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { badRequest, conflict, forbidden, notFound } from '../lib/httpError';
import { lockRowById, lockRowsById } from '../lib/pgLocks';
import { prisma } from '../lib/prisma';
import { summarizeError } from '../lib/redact';
import { audit } from './audit.service';
import { recordOrderPaymentFinanceEntryInTx, voidOrderPaymentFinanceEntryInTx } from './finance.service';
import { isP2002, runWithLockRetry } from './medication.service';

function maskCode(code: string | null | undefined): string | null {
  if (!code) return null;
  if (code.length <= 4) return '******';
  return `******${code.slice(-4)}`;
}

function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  if (phone.length <= 3) return phone;
  return `${'*'.repeat(phone.length - 3)}${phone.slice(-3)}`;
}

async function safeNotify(entry: {
  userId: number;
  type: string;
  title: string;
  body: string;
}): Promise<void> {
  try {
    await prisma.notification.create({ data: entry });
  } catch (err) {
    console.error('[order.service] Post-commit notification failed:', summarizeError(err));
  }
}
async function safeAudit(entry: Parameters<typeof audit>[0]): Promise<void> {
  try {
    await audit(entry);
  } catch (err) {
    console.error('[order.service] Post-commit audit log failed:', summarizeError(err));
  }
}

function generateOrderNumber(now: Date): string {
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `ZWN-${ymd}-${suffix}`;
}

const ORDER_SUMMARY_INCLUDE = {
  customer: { select: { fullName: true, phone: true } },
  payments: {
    where: { status: 'PENDING', externalRef: { not: null } },
    select: { id: true, externalRef: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 1,
  },
} satisfies Prisma.OrderInclude;

const ORDER_DETAIL_INCLUDE = {
  customer: { select: { fullName: true, phone: true } },
  deliveryZone: { select: { name: true, description: true } },
  items: { orderBy: [{ id: 'asc' }] },
  statusHistory: {
    include: { actor: { select: { fullName: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  payments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  refunds: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  delivery: { include: { driver: { select: { fullName: true, phone: true } } } },
} satisfies Prisma.OrderInclude;

type OrderSummaryRow = Prisma.OrderGetPayload<{ include: typeof ORDER_SUMMARY_INCLUDE }>;
type OrderDetailRow = Prisma.OrderGetPayload<{ include: typeof ORDER_DETAIL_INCLUDE }>;

function toDeliveryZoneItem(z: {
  id: number;
  name: string;
  deliveryMode?: string;
  description: string | null;
  feeMinor: number | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}): DeliveryZoneItem {
  return {
    id: z.id,
    name: z.name,
    deliveryMode: (z.deliveryMode === 'PARCEL' ? 'PARCEL' : 'BODA'),
    description: z.description,
    feeMinor: z.feeMinor,
    isActive: z.isActive,
    createdAt: z.createdAt.toISOString(),
    updatedAt: z.updatedAt.toISOString(),
  };
}

function toOrderSummary(
  o: OrderSummaryRow | OrderDetailRow,
  opts: { maskExternalRefs?: boolean; includeInternalFields?: boolean } = {},
): OrderSummary {
  const pending = o.payments.find((p) =>
    'status' in p && 'externalRef' in p ? p.status === 'PENDING' && Boolean(p.externalRef) : Boolean(p.externalRef),
  );
  const hasReportedPayment = Boolean(pending);
  const rawPendingCode = pending && 'externalRef' in pending ? pending.externalRef : null;
  const pendingPaymentCode =
    opts.includeInternalFields && rawPendingCode
      ? opts.maskExternalRefs
        ? maskCode(rawPendingCode)
        : rawPendingCode
      : null;

  return {
    id: o.id,
    orderNumber: o.orderNumber,
    customerId: o.customerId,
    customerName: o.customer.fullName,
    status: o.status as OrderStatus,
    paymentStatus: o.paymentStatus as PaymentStatus,
    hasReportedPayment,
    ...(opts.includeInternalFields
      ? {
          pendingPaymentCode,
          customerPhone: o.customer.phone ?? null,
        }
      : {}),
    fulfilmentMethod: o.fulfilmentMethod as FulfilmentMethod,
    paymentMethod: o.paymentMethod as PaymentMethod,
    subtotalMinor: o.subtotalMinor,
    deliveryFeeMinor: o.deliveryFeeMinor,
    totalMinor: o.totalMinor,
    reservationExpiresAt: o.reservationExpiresAt ? o.reservationExpiresAt.toISOString() : null,
    createdAt: o.createdAt.toISOString(),
  };
}

function toOrderDetail(o: OrderDetailRow, maskExternalRefs = false, customerView = false): OrderDetail {
  const verifiedPaidMinor = o.payments
    .filter((p) => p.status === 'VERIFIED')
    .reduce((sum, p) => sum + p.amountMinor, 0);
  const overpaidMinor = Math.max(0, verifiedPaidMinor - o.totalMinor);

  return {
    ...toOrderSummary(o),
    verifiedPaidMinor,
    overpaidMinor,
    customerPhone: o.customer.phone ?? null,
    deliveryZoneId: o.deliveryZoneId,
    deliveryZoneName: o.deliveryZone?.name ?? null,
    deliveryZoneDescription: o.deliveryZone?.description ?? null,
    deliveryAddress: o.deliveryAddress,
    deliveryPhone: o.deliveryPhone,
    notes: o.notes,
    items: o.items.map((it) => ({
      id: it.id,
      orderId: it.orderId,
      productId: it.productId,
      skuSnapshot: it.skuSnapshot,
      nameSnapshot: it.nameSnapshot,
      saleUnitLabelSnapshot: it.saleUnitLabelSnapshot,
      unitPriceMinorSnapshot: it.unitPriceMinorSnapshot,
      quantityUnits: it.quantityUnits,
      lineTotalMinor: it.lineTotalMinor,
    })),
    statusHistory: o.statusHistory.map((h) => ({
      id: h.id,
      orderId: h.orderId,
      fromStatus: (h.fromStatus as OrderStatus | null) ?? null,
      toStatus: h.toStatus as OrderStatus,
      actorId: h.actorId,
      actorName: h.actor?.fullName ?? null,
      reason: h.reason,
      createdAt: h.createdAt.toISOString(),
    })),
    payments: o.payments.map((p) => ({
      id: p.id,
      orderId: p.orderId,
      method: p.method as PaymentMethod,
      status: p.status as OrderDetail['payments'][number]['status'],
      amountMinor: p.amountMinor,
      externalRef: maskExternalRefs ? maskCode(p.externalRef) : p.externalRef,
      checkoutRequestId: p.checkoutRequestId,
      payerPhone: maskExternalRefs ? maskPhone(p.payerPhone) : p.payerPhone,
      verifiedAt: p.verifiedAt ? p.verifiedAt.toISOString() : null,
      failureReason: p.failureReason,
      createdAt: p.createdAt.toISOString(),
    })),
    refunds: o.refunds.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      paymentTransactionId: r.paymentTransactionId,
      amountMinor: r.amountMinor,
      status: r.status as OrderDetail['refunds'][number]['status'],
      reason: r.reason,
      externalRef: r.externalRef,
      processedAt: r.processedAt ? r.processedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    })),
    delivery: o.delivery
      ? (() => {
          const isOnRoute = o.delivery.status === 'ON_ROUTE';
          const rawRiderName = o.delivery.driver?.fullName ?? o.delivery.riderName ?? null;
          const riderFirstName =
            isOnRoute && rawRiderName ? rawRiderName.trim().split(/\s+/)[0] ?? null : null;
          const rawRiderPhone = o.delivery.driver?.phone ?? o.delivery.riderPhone ?? null;
          return {
            id: o.delivery.id,
            orderId: o.delivery.orderId,
            deliveryMode: (o.delivery.deliveryMode === 'PARCEL' ? 'PARCEL' : 'BODA') as DeliveryMode,
            driverId: customerView ? null : o.delivery.driverId,
            driverName: customerView ? null : (o.delivery.driver?.fullName ?? null),
            riderFirstName,
            riderName: customerView ? null : o.delivery.riderName,
            riderPhone: customerView ? (isOnRoute ? rawRiderPhone : null) : rawRiderPhone,
            carrierName: o.delivery.carrierName,
            parcelReference: o.delivery.parcelReference,
            stageName: o.delivery.stageName,
            status: o.delivery.status as NonNullable<OrderDetail['delivery']>['status'],
            attemptCount: o.delivery.attemptCount,
            scheduledDate: o.delivery.scheduledDate ? o.delivery.scheduledDate.toISOString().slice(0, 10) : null,
            assignedAt: o.delivery.assignedAt ? o.delivery.assignedAt.toISOString() : null,
            dispatchedAt: o.delivery.dispatchedAt ? o.delivery.dispatchedAt.toISOString() : null,
            deliveredAt: o.delivery.deliveredAt ? o.delivery.deliveredAt.toISOString() : null,
            completedAt: o.delivery.completedAt ? o.delivery.completedAt.toISOString() : null,
            customerConfirmedAt: o.delivery.customerConfirmedAt
              ? o.delivery.customerConfirmedAt.toISOString()
              : null,
            recipientName: o.delivery.recipientName,
            proofNotes: o.delivery.proofNotes,
            dispatcherNote: customerView ? null : o.delivery.dispatcherNote,
            failureReason: o.delivery.failureReason,
          };
        })()
      : null,
  };
}

// ─── Delivery Zones ──────────────────────────────────────────────────────────

async function assertUniqueZoneName(name: string, excludeId?: number): Promise<void> {
  const normalized = name.trim().toLowerCase();
  const zones = await prisma.deliveryZone.findMany({ select: { id: true, name: true } });
  const duplicate = zones.find((z) => z.id !== excludeId && z.name.trim().toLowerCase() === normalized);
  if (duplicate) {
    throw conflict(`A delivery zone named "${name.trim()}" already exists.`);
  }
}

export async function listDeliveryZones(activeOnly = false): Promise<DeliveryZoneItem[]> {
  const rows = await prisma.deliveryZone.findMany({
    where: activeOnly ? { isActive: true, feeMinor: { not: null } } : {},
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  return rows.map(toDeliveryZoneItem);
}

export async function createDeliveryZone(
  input: CreateDeliveryZoneInput,
  actorId: number,
  ip?: string,
): Promise<DeliveryZoneItem> {
  const feeMinor = input.feeMinor ?? null;
  if (input.isActive && (feeMinor === null || feeMinor < 0)) {
    throw badRequest('Set a delivery fee before activating this zone.');
  }
  await assertUniqueZoneName(input.name);
  try {
    const created = await prisma.deliveryZone.create({
      data: {
        name: input.name.trim(),
        deliveryMode: input.deliveryMode,
        description: input.description ?? null,
        feeMinor,
        isActive: input.isActive,
      },
    });
    await safeAudit({
      userId: actorId,
      action: 'DELIVERY_ZONE_CREATED',
      entity: 'DeliveryZone',
      entityId: created.id,
      detail: `name=${created.name}, deliveryMode=${created.deliveryMode}, feeMinor=${created.feeMinor}, active=${created.isActive}`,
      ipAddress: ip,
    });
    return toDeliveryZoneItem(created);
  } catch (err) {
    if (isP2002(err)) throw conflict(`A delivery zone named "${input.name}" already exists.`);
    throw err;
  }
}

export async function updateDeliveryZone(
  id: number,
  input: UpdateDeliveryZoneInput,
  actorId: number,
  ip?: string,
): Promise<DeliveryZoneItem> {
  const existing = await prisma.deliveryZone.findUnique({ where: { id } });
  if (!existing) throw notFound('Delivery zone not found.');

  if (input.name !== undefined) {
    await assertUniqueZoneName(input.name, id);
  }
  const nextIsActive = input.isActive ?? existing.isActive;
  const nextFeeMinor = input.feeMinor !== undefined ? input.feeMinor : existing.feeMinor;
  if (nextIsActive && (nextFeeMinor === null || nextFeeMinor < 0)) {
    throw badRequest('Set a delivery fee before activating this zone.');
  }

  try {
    const updated = await prisma.deliveryZone.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.deliveryMode !== undefined ? { deliveryMode: input.deliveryMode } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.feeMinor !== undefined ? { feeMinor: input.feeMinor } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    const auditAction =
      existing.isActive && !updated.isActive
        ? 'DELIVERY_ZONE_DEACTIVATED'
        : !existing.isActive && updated.isActive
          ? 'DELIVERY_ZONE_REACTIVATED'
          : 'DELIVERY_ZONE_UPDATED';
    await safeAudit({
      userId: actorId,
      action: auditAction,
      entity: 'DeliveryZone',
      entityId: updated.id,
      detail: `name=${updated.name}, deliveryMode=${updated.deliveryMode}, feeMinor=${updated.feeMinor}, active=${updated.isActive}`,
      ipAddress: ip,
    });
    return toDeliveryZoneItem(updated);
  } catch (err) {
    if (isP2002(err)) throw conflict(`A delivery zone named "${input.name}" already exists.`);
    throw err;
  }
}

// ─── Reservation Expiry & Release ────────────────────────────────────────────

export async function releaseOrderReservationsInTx(
  tx: Prisma.TransactionClient,
  orderId: number,
  targetStatus: 'RELEASED' | 'EXPIRED',
  now: Date,
): Promise<number> {
  const active = await tx.stockReservation.findMany({
    where: { orderId, status: 'ACTIVE' },
    orderBy: [{ productId: 'asc' }],
  });

  await lockRowsById(
    tx,
    'Product',
    active.map((r) => r.productId),
  );

  let releasedUnitsTotal = 0;
  for (const res of active) {
    const upd = await tx.stockReservation.updateMany({
      where: { id: res.id, status: 'ACTIVE' },
      data: { status: targetStatus, releasedAt: now },
    });
    if (upd.count === 1) {
      const prodUpd = await tx.product.updateMany({
        where: { id: res.productId, reservedUnits: { gte: res.quantityUnits } },
        data: { reservedUnits: { decrement: res.quantityUnits } },
      });
      if (prodUpd.count !== 1) {
        throw conflict(`Failed to release reserved units for product ${res.productId}.`);
      }
      releasedUnitsTotal += res.quantityUnits;
    }
  }
  return releasedUnitsTotal;
}

export async function expireOverdueReservationsInTx(
  tx: Prisma.TransactionClient,
  now: Date = new Date(),
): Promise<{ expiredOrders: number; releasedUnits: number }> {
  const overdueOrders = await tx.order.findMany({
    where: {
      status: 'PENDING_PAYMENT',
      reservationExpiresAt: { not: null, lte: now },
    },
    select: { id: true },
    orderBy: [{ id: 'asc' }],
  });

  await lockRowsById(
    tx,
    'Order',
    overdueOrders.map((o) => o.id),
  );

  let expiredOrders = 0;
  let releasedUnits = 0;

  for (const o of overdueOrders) {
    const ordUpd = await tx.order.updateMany({
      where: { id: o.id, status: 'PENDING_PAYMENT', reservationExpiresAt: { not: null, lte: now } },
      data: { status: 'EXPIRED' },
    });
    if (ordUpd.count !== 1) continue;

    releasedUnits += await releaseOrderReservationsInTx(tx, o.id, 'EXPIRED', now);
    await tx.orderStatusHistory.create({
      data: {
        orderId: o.id,
        fromStatus: 'PENDING_PAYMENT',
        toStatus: 'EXPIRED',
        actorId: null,
        reason: 'Reservation TTL expired before payment verification.',
      },
    });
    expiredOrders += 1;
  }

  return { expiredOrders, releasedUnits };
}

export async function expireOverdueReservations(
  actorId?: number,
  ip?: string,
): Promise<{ expiredOrders: number; releasedUnits: number }> {
  const result = await runWithLockRetry(() =>
    prisma.$transaction((tx) => expireOverdueReservationsInTx(tx, new Date())),
  );
  if (actorId && result.expiredOrders > 0) {
    await safeAudit({
      userId: actorId,
      action: 'ORDER_RESERVATIONS_EXPIRED',
      entity: 'Order',
      detail: `expiredOrders=${result.expiredOrders}, releasedUnits=${result.releasedUnits}`,
      ipAddress: ip,
    });
  }
  return result;
}

// ─── Atomic Order Checkout ───────────────────────────────────────────────────

function canonicalizeItems(items: ReadonlyArray<{ productId: number; quantityUnits: number }>): string {
  return [...items]
    .sort((a, b) => a.productId - b.productId)
    .map((it) => `${it.productId}:${it.quantityUnits}`)
    .join(',');
}

function assertOrderIdempotencyMatches(
  existing: OrderDetailRow,
  customerId: number,
  input: CreateOrderInput,
  currentCartItems: ReadonlyArray<{ productId: number; quantityUnits: number }>,
): void {
  const normZoneId = input.fulfilmentMethod === 'FARM_DELIVERY' ? (input.deliveryZoneId ?? null) : null;
  const normAddress = input.fulfilmentMethod === 'FARM_DELIVERY' ? (input.deliveryAddress?.trim() || null) : null;
  const normPhone = input.fulfilmentMethod === 'FARM_DELIVERY' ? (input.deliveryPhone?.trim() || null) : null;
  const normNotes = input.notes?.trim() || null;

  const itemsMismatch =
    currentCartItems.length > 0 &&
    canonicalizeItems(currentCartItems) !== canonicalizeItems(existing.items);

  if (
    existing.customerId !== customerId ||
    existing.fulfilmentMethod !== input.fulfilmentMethod ||
    existing.paymentMethod !== input.paymentMethod ||
    (existing.deliveryZoneId ?? null) !== normZoneId ||
    (existing.deliveryAddress ?? null) !== normAddress ||
    (existing.deliveryPhone ?? null) !== normPhone ||
    (existing.notes ?? null) !== normNotes ||
    itemsMismatch
  ) {
    throw conflict('Idempotency key already used for a different order payload.');
  }
}

export async function checkoutCustomerOrder(
  customerId: number,
  input: CreateOrderInput,
  ip?: string,
): Promise<{ order: OrderDetail; deduplicated: boolean }> {
  const existingPre = await prisma.order.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: ORDER_DETAIL_INCLUDE,
  });
  if (existingPre) {
    const preCart = await prisma.cart.findUnique({
      where: { userId: customerId },
      include: { items: { select: { productId: true, quantityUnits: true } } },
    });
    assertOrderIdempotencyMatches(existingPre, customerId, input, preCart?.items ?? []);
    return { order: toOrderDetail(existingPre), deduplicated: true };
  }

  let outcome: { order: OrderDetailRow; deduplicated: boolean };
  const now = new Date();

  try {
    outcome = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        const checkConcurrentDup = async () => {
          const existing = await tx.order.findUnique({
            where: { idempotencyKey: input.idempotencyKey },
            include: ORDER_DETAIL_INCLUDE,
          });
          if (!existing) return null;
          const curCart = await tx.cart.findUnique({
            where: { userId: customerId },
            include: { items: { select: { productId: true, quantityUnits: true } } },
          });
          assertOrderIdempotencyMatches(existing, customerId, input, curCart?.items ?? []);
          return { order: existing, deduplicated: true };
        };

        const dup = await checkConcurrentDup();
        if (dup) return dup;

        const customer = await tx.user.findUnique({
          where: { id: customerId },
          select: { id: true, role: true, status: true, codApproved: true },
        });
        if (!customer || customer.status !== 'ACTIVE' || customer.role !== 'CUSTOMER') {
          throw forbidden('Active customer account required to place an order.');
        }

        if (input.paymentMethod === 'CASH' && input.fulfilmentMethod === 'FARM_DELIVERY' && !customer.codApproved) {
          throw forbidden('Cash on delivery is only available for approved customer accounts.');
        }

        // Release any expired holds FIRST (locks Order -> Product in global order)
        await expireOverdueReservationsInTx(tx, now);

        const cart = await tx.cart.findUnique({
          where: { userId: customerId },
          include: { items: { orderBy: [{ productId: 'asc' }] } },
        });
        if (!cart || cart.items.length === 0) {
          const dupAfterCart = await checkConcurrentDup();
          if (dupAfterCart) return dupAfterCart;
          throw badRequest('Your cart is empty.');
        }

        // Lock all involved Product rows in deterministic id ASC order before checking availability
        await lockRowsById(
          tx,
          'Product',
          cart.items.map((item) => item.productId),
        );

        const dupAfterLock = await checkConcurrentDup();
        if (dupAfterLock) return dupAfterLock;

        let deliveryFeeMinor = 0;
        let deliveryZoneId: number | null = null;
        let deliveryZoneMode: DeliveryMode = 'BODA';
        if (input.fulfilmentMethod === 'FARM_DELIVERY') {
          const zone = await tx.deliveryZone.findUnique({ where: { id: input.deliveryZoneId! } });
          if (!zone) throw notFound('Delivery zone not found.');
          if (!zone.isActive) throw badRequest('Selected delivery zone is inactive.');
          if (zone.feeMinor === null || zone.feeMinor < 0) {
            throw badRequest('Delivery fee for this zone is not configured yet. Choose another zone or farm pickup.');
          }
          deliveryFeeMinor = zone.feeMinor;
          deliveryZoneId = zone.id;
          deliveryZoneMode = zone.deliveryMode === 'PARCEL' ? 'PARCEL' : 'BODA';
        }

        let subtotalMinor = 0;
        const orderItemsData: Array<{
          productId: number;
          skuSnapshot: string;
          nameSnapshot: string;
          saleUnitLabelSnapshot: string;
          unitPriceMinorSnapshot: number;
          quantityUnits: number;
          lineTotalMinor: number;
        }> = [];

        for (const item of cart.items) {
          const product = await tx.product.findUnique({ where: { id: item.productId } });
          if (!product || !product.isActive || !product.isCustomerVisible) {
            throw badRequest(`Product #${item.productId} is no longer available for ordering.`);
          }

          const unreserved = product.availableUnits - product.reservedUnits;
          if (item.quantityUnits > unreserved) {
            throw conflict(
              `Insufficient unreserved stock for ${product.name} (available ${Math.max(0, unreserved)}, requested ${item.quantityUnits}).`,
            );
          }

          // Atomic compare-and-swap guard on both availableUnits & reservedUnits
          const upd = await tx.product.updateMany({
            where: {
              id: product.id,
              availableUnits: product.availableUnits,
              reservedUnits: product.reservedUnits,
            },
            data: { reservedUnits: { increment: item.quantityUnits } },
          });
          if (upd.count !== 1) {
            throw conflict(`Concurrent stock change detected for ${product.name}. Please retry.`);
          }

          const lineTotalMinor = product.unitPriceMinor * item.quantityUnits;
          subtotalMinor += lineTotalMinor;
          orderItemsData.push({
            productId: product.id,
            skuSnapshot: product.sku,
            nameSnapshot: product.name,
            saleUnitLabelSnapshot: product.saleUnitLabel,
            unitPriceMinorSnapshot: product.unitPriceMinor,
            quantityUnits: item.quantityUnits,
            lineTotalMinor,
          });
        }

        // Customers pay transport directly to the rider or carrier; Ziwani collects product subtotal only.
        const totalMinor = subtotalMinor;
        const reservationExpiresAt = computeReservationExpiresAt(input.paymentMethod, input.fulfilmentMethod, now);
        const isApprovedCod = input.paymentMethod === 'CASH' && input.fulfilmentMethod === 'FARM_DELIVERY';
        const initialStatus: OrderStatus = isApprovedCod ? 'CONFIRMED' : 'PENDING_PAYMENT';

        const created = await tx.order.create({
          data: {
            orderNumber: generateOrderNumber(now),
            customerId,
            status: initialStatus,
            paymentStatus: 'UNPAID',
            fulfilmentMethod: input.fulfilmentMethod,
            paymentMethod: input.paymentMethod,
            deliveryZoneId,
            deliveryAddress: input.fulfilmentMethod === 'FARM_DELIVERY' ? (input.deliveryAddress ?? null) : null,
            deliveryPhone: input.fulfilmentMethod === 'FARM_DELIVERY' ? (input.deliveryPhone ?? null) : null,
            subtotalMinor,
            deliveryFeeMinor,
            totalMinor,
            idempotencyKey: input.idempotencyKey,
            reservationExpiresAt,
            notes: input.notes ?? null,
            confirmedAt: isApprovedCod ? now : null,
          },
        });

        await tx.orderItem.createMany({
          data: orderItemsData.map((it) => ({ ...it, orderId: created.id })),
        });

        await tx.stockReservation.createMany({
          data: orderItemsData.map((it) => ({
            orderId: created.id,
            productId: it.productId,
            quantityUnits: it.quantityUnits,
            status: 'ACTIVE',
            expiresAt: reservationExpiresAt,
          })),
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: created.id,
            fromStatus: null,
            toStatus: initialStatus,
            actorId: customerId,
            reason: isApprovedCod ? 'Order placed (approved COD).' : 'Order placed; awaiting payment.',
          },
        });

        if (isApprovedCod && input.fulfilmentMethod === 'FARM_DELIVERY') {
          await tx.delivery.create({
            data: {
              orderId: created.id,
              deliveryMode: deliveryZoneMode,
              status: 'PENDING',
            },
          });
        }

        // Clear cart ONLY after all order items and reservations succeed
        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

        const full = await tx.order.findUniqueOrThrow({
          where: { id: created.id },
          include: ORDER_DETAIL_INCLUDE,
        });
        return { order: full, deduplicated: false };
      }),
    );
  } catch (err) {
    if (isP2002(err)) {
      const existing = await prisma.order.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: ORDER_DETAIL_INCLUDE,
      });
      if (existing) {
        const postCart = await prisma.cart.findUnique({
          where: { userId: customerId },
          include: { items: { select: { productId: true, quantityUnits: true } } },
        });
        assertOrderIdempotencyMatches(existing, customerId, input, postCart?.items ?? []);
        return { order: toOrderDetail(existing), deduplicated: true };
      }
    }
    throw err;
  }

  if (!outcome.deduplicated) {
    await safeAudit({
      userId: customerId,
      action: 'ORDER_CREATED',
      entity: 'Order',
      entityId: outcome.order.id,
      detail: `orderNumber=${outcome.order.orderNumber}, totalMinor=${outcome.order.totalMinor}, status=${outcome.order.status}`,
      ipAddress: ip,
    });
  }

  return { order: toOrderDetail(outcome.order, false, true), deduplicated: outcome.deduplicated };
}

// ─── Order Retrieval & Lifecycle ─────────────────────────────────────────────

export async function listCustomerOrders(
  customerId: number,
  query: OrderListQuery,
): Promise<PaginatedResult<OrderSummary>> {
  const where: Prisma.OrderWhereInput = {
    customerId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
    ...(query.fulfilmentMethod ? { fulfilmentMethod: query.fulfilmentMethod } : {}),
    ...(query.search ? { orderNumber: { contains: query.search, mode: 'insensitive' } } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      include: ORDER_SUMMARY_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return { items: rows.map((r) => toOrderSummary(r)), total, page: query.page, pageSize: query.pageSize };
}

export async function getCustomerOrderById(orderId: number, customerId: number): Promise<OrderDetail> {
  const row = await prisma.order.findFirst({
    where: { id: orderId, customerId },
    include: ORDER_DETAIL_INCLUDE,
  });
  if (!row) throw notFound('Order not found.');
  return toOrderDetail(row, false, true);
}

export async function listInternalOrders(
  query: OrderListQuery,
  maskExternalRefs = false,
): Promise<PaginatedResult<OrderSummary>> {
  const where: Prisma.OrderWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
    ...(query.fulfilmentMethod ? { fulfilmentMethod: query.fulfilmentMethod } : {}),
    ...(query.paymentReported
      ? { payments: { some: { status: 'PENDING', externalRef: { not: null } } } }
      : {}),
    ...(query.search
      ? {
          OR: [
            { orderNumber: { contains: query.search, mode: 'insensitive' } },
            { customer: { fullName: { contains: query.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const candidates = await prisma.order.findMany({
    where,
    select: {
      id: true,
      status: true,
      createdAt: true,
      payments: {
        where: { status: 'PENDING', externalRef: { not: null } },
        select: { id: true },
        take: 1,
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });

  // Orders waiting for action (Requested or Payment Reported) appear first
  candidates.sort((a, b) => {
    const aNeedsAction = a.status === 'PENDING_PAYMENT' || a.payments.length > 0 ? 0 : 1;
    const bNeedsAction = b.status === 'PENDING_PAYMENT' || b.payments.length > 0 ? 0 : 1;
    if (aNeedsAction !== bNeedsAction) return aNeedsAction - bNeedsAction;
    const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
    return timeDiff !== 0 ? timeDiff : b.id - a.id;
  });

  const total = candidates.length;
  const pageIds = candidates
    .slice((query.page - 1) * query.pageSize, query.page * query.pageSize)
    .map((c) => c.id);

  if (pageIds.length === 0) {
    return { items: [], total, page: query.page, pageSize: query.pageSize };
  }

  const rows = await prisma.order.findMany({
    where: { id: { in: pageIds } },
    include: ORDER_SUMMARY_INCLUDE,
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = pageIds.map((id) => byId.get(id)!).filter(Boolean);

  return {
    items: ordered.map((r) => toOrderSummary(r, { maskExternalRefs, includeInternalFields: true })),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getInternalOrderById(orderId: number, maskExternalRefs = false): Promise<OrderDetail> {
  const row = await prisma.order.findUnique({
    where: { id: orderId },
    include: ORDER_DETAIL_INCLUDE,
  });
  if (!row) throw notFound('Order not found.');
  return toOrderDetail(row, maskExternalRefs);
}

export async function cancelCustomerOrder(
  orderId: number,
  customerId: number,
  input: CancelOrderInput,
  ip?: string,
): Promise<OrderDetail> {
  const now = new Date();
  const CANCEL_BLOCKED_MSG = 'This order can no longer be cancelled online. Please call the farm.';

  const updated = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockRowById(tx, 'Order', orderId);
      const order = await tx.order.findFirst({ where: { id: orderId, customerId } });
      if (!order) throw notFound('Order not found.');
      if (order.status !== 'PENDING_PAYMENT' || order.paymentStatus !== 'UNPAID') {
        throw conflict(CANCEL_BLOCKED_MSG);
      }

      const blockingPaymentCount = await tx.paymentTransaction.count({
        where: {
          orderId: order.id,
          OR: [
            { status: 'VERIFIED' },
            { status: 'PENDING', externalRef: { not: null } },
          ],
        },
      });
      if (blockingPaymentCount > 0) {
        throw conflict(CANCEL_BLOCKED_MSG);
      }

      const upd = await tx.order.updateMany({
        where: { id: order.id, status: 'PENDING_PAYMENT', paymentStatus: 'UNPAID' },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancelledById: customerId,
          cancellationReason: input.reason,
        },
      });
      if (upd.count !== 1) throw conflict('Order status changed concurrently; please retry.');

      await releaseOrderReservationsInTx(tx, order.id, 'RELEASED', now);
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: 'CANCELLED',
          actorId: customerId,
          reason: input.reason,
        },
      });

      return { id: order.id, orderNumber: order.orderNumber };
    }),
  );

  const full = await prisma.order.findUniqueOrThrow({ where: { id: updated.id }, include: ORDER_DETAIL_INCLUDE });

  await safeAudit({
    userId: customerId,
    action: 'ORDER_CANCELLED',
    entity: 'Order',
    entityId: updated.id,
    detail: `orderNumber=${updated.orderNumber}, reason=${input.reason}`,
    ipAddress: ip,
  });

  return toOrderDetail(full);
}

export async function reportCustomerMpesaPayment(
  orderId: number,
  customerId: number,
  input: ReportMpesaPaymentInput,
  ip?: string,
): Promise<{ order: OrderDetail; deduplicated: boolean }> {
  const maskedCode = `******${input.transactionCode.slice(-4)}`;
  const maskedPayer = maskPhone(input.payerPhone);
  const logAttempt = (action: string, detail: string) =>
    safeAudit({
      userId: customerId,
      action,
      entity: 'Order',
      entityId: orderId,
      detail: `${detail}, code=${maskedCode}, amountMinor=${input.amountMinor}${maskedPayer ? `, payerPhone=${maskedPayer}` : ''}`,
      ipAddress: ip,
    });

  const existingIdem = await prisma.paymentTransaction.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existingIdem) {
    if (
      existingIdem.orderId !== orderId ||
      existingIdem.externalRef !== input.transactionCode ||
      existingIdem.amountMinor !== input.amountMinor ||
      (existingIdem.payerPhone ?? null) !== (input.payerPhone ?? null)
    ) {
      await logAttempt('PAYMENT_REPORT_FAILED', 'reason=idempotency_mismatch');
      throw conflict('Idempotency key already used for a different payment report.');
    }
    const order = await prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: ORDER_DETAIL_INCLUDE,
    });
    if (!order) {
      await logAttempt('PAYMENT_REPORT_FAILED', 'reason=order_not_found');
      throw notFound('Order not found.');
    }
    await logAttempt('PAYMENT_REPORT_REPLAYED', `orderNumber=${order.orderNumber}`);
    return { order: toOrderDetail(order), deduplicated: true };
  }

  try {
    const result = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        await lockRowById(tx, 'Order', orderId);
        const order = await tx.order.findFirst({ where: { id: orderId, customerId } });
        if (!order) {
          throw notFound('Order not found.');
        }

        if (order.paymentMethod !== 'MPESA_MANUAL') {
          throw badRequest('Payment reporting is only available for manual M-Pesa orders.');
        }

        if (
          order.paymentStatus === 'PAID' ||
          order.status === 'CANCELLED' ||
          order.status === 'EXPIRED' ||
          order.status === 'REFUNDED' ||
          order.status === 'COMPLETED' ||
          order.status === 'DELIVERED'
        ) {
          throw conflict(`Payment cannot be reported for an order in status ${order.status}.`);
        }

        const dupTx = await tx.paymentTransaction.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        });
        if (dupTx) {
          if (
            dupTx.orderId !== orderId ||
            dupTx.externalRef !== input.transactionCode ||
            dupTx.amountMinor !== input.amountMinor ||
            (dupTx.payerPhone ?? null) !== (input.payerPhone ?? null)
          ) {
            throw conflict('Idempotency key already used for a different payment report.');
          }
          const full = await tx.order.findUniqueOrThrow({
            where: { id: order.id },
            include: ORDER_DETAIL_INCLUDE,
          });
          return { order: full, deduplicated: true };
        }

        const pendingCount = await tx.paymentTransaction.count({
          where: {
            orderId: order.id,
            status: 'PENDING',
            externalRef: { not: null },
          },
        });
        if (pendingCount >= 3) {
          throw conflict('You have reached the maximum of 3 pending payment reports for this order.');
        }

        await tx.paymentTransaction.create({
          data: {
            orderId: order.id,
            method: 'MPESA_MANUAL',
            status: 'PENDING',
            amountMinor: input.amountMinor,
            externalRef: input.transactionCode,
            payerPhone: input.payerPhone ?? null,
            idempotencyKey: input.idempotencyKey,
            recordedById: customerId,
          },
        });

        const full = await tx.order.findUniqueOrThrow({
          where: { id: order.id },
          include: ORDER_DETAIL_INCLUDE,
        });
        return { order: full, deduplicated: false };
      }),
    );

    await logAttempt(
      result.deduplicated ? 'PAYMENT_REPORT_REPLAYED' : 'PAYMENT_REPORTED',
      `orderNumber=${result.order.orderNumber}`,
    );
    return { order: toOrderDetail(result.order), deduplicated: result.deduplicated };
  } catch (err) {
    if (isP2002(err)) {
      const idemRetry = await prisma.paymentTransaction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (idemRetry) {
        if (
          idemRetry.orderId === orderId &&
          idemRetry.externalRef === input.transactionCode &&
          idemRetry.amountMinor === input.amountMinor &&
          (idemRetry.payerPhone ?? null) === (input.payerPhone ?? null)
        ) {
          const order = await prisma.order.findFirst({
            where: { id: orderId, customerId },
            include: ORDER_DETAIL_INCLUDE,
          });
          if (order) {
            await logAttempt('PAYMENT_REPORT_REPLAYED', `orderNumber=${order.orderNumber}`);
            return { order: toOrderDetail(order), deduplicated: true };
          }
        }
        await logAttempt('PAYMENT_REPORT_FAILED', 'reason=idempotency_mismatch');
        throw conflict('Idempotency key already used for a different payment report.');
      }
      await logAttempt('PAYMENT_REPORT_FAILED', 'reason=duplicate_code');
      throw conflict('This code could not be used. Check it and try again.');
    }
    await logAttempt(
      'PAYMENT_REPORT_FAILED',
      `reason=${err instanceof Error ? err.message.slice(0, 80) : 'error'}`,
    );
    throw err;
  }
}

const ALLOWED_4C4_TRANSITIONS: Partial<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING_PAYMENT: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'READY_FOR_DISPATCH', 'DISPATCHED', 'CANCELLED'],
  PREPARING: ['READY_FOR_DISPATCH', 'DISPATCHED', 'CANCELLED'],
  READY_FOR_DISPATCH: ['DISPATCHED', 'DELIVERED', 'CANCELLED'],
  DISPATCHED: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
};

async function fulfillOrderReservationsInTx(
  tx: Prisma.TransactionClient,
  order: { id: number; orderNumber: string },
  actorId: number,
  now: Date,
): Promise<void> {
  const active = await tx.stockReservation.findMany({
    where: { orderId: order.id, status: 'ACTIVE' },
    orderBy: [{ productId: 'asc' }],
  });

  await lockRowsById(
    tx,
    'Product',
    active.map((r) => r.productId),
  );

  for (const res of active) {
    const updRes = await tx.stockReservation.updateMany({
      where: { id: res.id, status: 'ACTIVE' },
      data: { status: 'FULFILLED', fulfilledAt: now },
    });
    if (updRes.count !== 1) continue;

    const product = await tx.product.findUnique({ where: { id: res.productId } });
    if (!product) {
      throw conflict(`Product ${res.productId} not found during order fulfilment.`);
    }

    const updProd = await tx.product.updateMany({
      where: {
        id: res.productId,
        availableUnits: { gte: res.quantityUnits },
        reservedUnits: { gte: res.quantityUnits },
      },
      data: {
        availableUnits: { decrement: res.quantityUnits },
        reservedUnits: { decrement: res.quantityUnits },
        updatedById: actorId,
      },
    });
    if (updProd.count !== 1) {
      throw conflict(`Insufficient stock balance to fulfil ${product.sku}.`);
    }

    await tx.productAllocationMovement.create({
      data: {
        productId: res.productId,
        movementType: 'DEALLOCATE_OUT',
        quantityDeltaUnits: -res.quantityUnits,
        balanceBeforeUnits: product.availableUnits,
        balanceAfterUnits: product.availableUnits - res.quantityUnits,
        movementDate: now,
        orderId: order.id,
        idempotencyKey: `order-fulfil-${order.id}-${res.id}`,
        reason: `Order ${order.orderNumber} fulfilled`,
        recordedById: actorId,
      },
    });
  }
}

export interface TransitionOrderTxResult {
  updated: OrderDetailRow;
  hadVerifiedPayment: boolean;
  paymentOverrideUsed: boolean;
  paymentOverrideReasonText: string;
}

export interface TransitionOrderTxOptions {
  skipDeliverySync?: boolean;
  skipPaymentGateForDispatchedOrder?: boolean;
}

export async function transitionOrderStatusInTx(
  tx: Prisma.TransactionClient,
  orderId: number,
  input: UpdateOrderStatusInput,
  actorId: number,
  actorRole: Role,
  now: Date,
  options: TransitionOrderTxOptions = {},
): Promise<TransitionOrderTxResult> {
  const skipDeliverySync = options.skipDeliverySync ?? false;
  const skipPaymentGateForDispatchedOrder = options.skipPaymentGateForDispatchedOrder ?? false;
  let hadVerifiedPayment = false;
  let paymentOverrideUsed = false;
  let paymentOverrideReasonText = '';

  await lockRowById(tx, 'Order', orderId);
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { deliveryZone: { select: { deliveryMode: true } } },
  });
  if (!order) throw notFound('Order not found.');

  const currentStatus = order.status as OrderStatus;
  const allowed = ALLOWED_4C4_TRANSITIONS[currentStatus] ?? [];
  if (!allowed.includes(input.toStatus)) {
    throw conflict(`Transition from ${currentStatus} to ${input.toStatus} is not permitted.`);
  }

  if (
    (input.toStatus === 'READY_FOR_DISPATCH' ||
      input.toStatus === 'DISPATCHED' ||
      (input.toStatus === 'DELIVERED' && !(skipPaymentGateForDispatchedOrder && currentStatus === 'DISPATCHED'))) &&
    order.paymentStatus !== 'PAID'
  ) {
    if (input.paymentOverride) {
      if (actorRole !== 'ADMIN' && actorRole !== 'MANAGER') {
        throw forbidden('Only an Admin or Manager may override payment before dispatch.');
      }
      const trimmedOverride = input.paymentOverrideReason?.trim() ?? '';
      if (trimmedOverride.length < 3) {
        throw badRequest('Enter a written reason (at least 3 characters) to override payment before dispatch.');
      }
      paymentOverrideUsed = true;
      paymentOverrideReasonText = trimmedOverride;
    } else {
      throw conflict(
        'Order must be fully paid before dispatch or handover. An Admin or Manager can override with a written reason.',
      );
    }
  }

  if (input.toStatus === 'CANCELLED') {
    if (!input.reason || input.reason.trim().length < 3) {
      throw badRequest('A cancellation reason of at least 3 characters is required.');
    }
    const verifiedCount = await tx.paymentTransaction.count({
      where: { orderId: order.id, status: 'VERIFIED' },
    });
    hadVerifiedPayment =
      verifiedCount > 0 || order.paymentStatus === 'PAID' || order.paymentStatus === 'PARTIALLY_PAID';
    const hasRefundNote =
      input.refundArranged === true || input.reason.toLowerCase().includes('refund arranged');
    if (hadVerifiedPayment && !hasRefundNote) {
      throw badRequest(
        'This order has verified payments. Confirm that a refund has been arranged before declining or cancelling.',
      );
    }
  }

  const upd = await tx.order.updateMany({
    where: { id: order.id, status: currentStatus },
    data: {
      status: input.toStatus,
      ...(input.toStatus === 'CONFIRMED' ? { confirmedAt: now } : {}),
      ...(input.toStatus === 'DELIVERED' ? { completedAt: now } : {}),
      ...(input.toStatus === 'CANCELLED'
        ? {
            cancelledAt: now,
            cancelledById: actorId,
            cancellationReason: input.reason!.trim(),
          }
        : {}),
    },
  });
  if (upd.count !== 1) throw conflict('Order status changed concurrently; please retry.');

  if (input.toStatus === 'CANCELLED') {
    const existingDelivery = await tx.delivery.findUnique({ where: { orderId: order.id } });
    if (existingDelivery) {
      if (existingDelivery.status === 'ON_ROUTE') {
        throw conflict('Cannot cancel or decline this order while the rider is on the route. Recall the rider first.');
      }
      if (existingDelivery.status !== 'CANCELLED') {
        await tx.delivery.update({
          where: { id: existingDelivery.id },
          data: { status: 'CANCELLED' },
        });
      }
    }
    await releaseOrderReservationsInTx(tx, order.id, 'RELEASED', now);
  } else if (input.toStatus === 'DELIVERED') {
    await fulfillOrderReservationsInTx(tx, order, actorId, now);
  }

  // Phase 6A: Create Delivery record once when a FARM_DELIVERY order is confirmed; never for FARM_COLLECTION.
  if (!skipDeliverySync && order.fulfilmentMethod === 'FARM_DELIVERY') {
    if (input.toStatus === 'CONFIRMED') {
      const existingDelivery = await tx.delivery.findUnique({ where: { orderId: order.id } });
      if (!existingDelivery) {
        await tx.delivery.create({
          data: {
            orderId: order.id,
            deliveryMode: order.deliveryZone?.deliveryMode === 'PARCEL' ? 'PARCEL' : 'BODA',
            status: 'PENDING',
          },
        });
      }
    } else if (input.deliveryNote || input.toStatus === 'DISPATCHED' || input.toStatus === 'DELIVERED') {
      const existingDelivery = await tx.delivery.findUnique({
        where: { orderId: order.id },
        select: { status: true, deliveryMode: true },
      });
      const effectiveMode =
        existingDelivery?.deliveryMode ?? (order.deliveryZone?.deliveryMode === 'PARCEL' ? 'PARCEL' : 'BODA');
      if (
        input.toStatus === 'DISPATCHED' &&
        effectiveMode === 'PARCEL' &&
        existingDelivery?.status !== 'HANDED_TO_CARRIER'
      ) {
        throw conflict('Hand the parcel to a carrier on the Deliveries page before marking it dispatched.');
      }
      const deliveryStatus =
        input.toStatus === 'DELIVERED'
          ? 'DELIVERED'
          : input.toStatus === 'DISPATCHED' && effectiveMode !== 'PARCEL'
            ? 'ON_ROUTE'
            : undefined;
      await tx.delivery.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          deliveryMode: order.deliveryZone?.deliveryMode === 'PARCEL' ? 'PARCEL' : 'BODA',
          status: deliveryStatus ?? 'PENDING',
          dispatchedAt: input.toStatus === 'DISPATCHED' ? now : null,
          deliveredAt: input.toStatus === 'DELIVERED' ? now : null,
          ...(input.toStatus === 'DELIVERED' ? { completedAt: now } : {}),
          proofNotes: input.deliveryNote?.trim() || null,
        },
        update: {
          ...(deliveryStatus ? { status: deliveryStatus } : {}),
          ...(input.toStatus === 'DISPATCHED' ? { dispatchedAt: now } : {}),
          ...(input.toStatus === 'DELIVERED' ? { deliveredAt: now, completedAt: now } : {}),
          ...(input.deliveryNote !== undefined ? { proofNotes: input.deliveryNote?.trim() || null } : {}),
        },
      });
    }
  }

  const historyReason = paymentOverrideUsed
    ? `[Payment override: ${paymentOverrideReasonText}]${input.deliveryNote?.trim() ? ` ${input.deliveryNote.trim()}` : ''}`
    : input.reason?.trim() || input.deliveryNote?.trim() || null;

  await tx.orderStatusHistory.create({
    data: {
      orderId: order.id,
      fromStatus: currentStatus,
      toStatus: input.toStatus,
      actorId,
      reason: historyReason,
    },
  });

  const updated = await tx.order.findUniqueOrThrow({ where: { id: order.id }, include: ORDER_DETAIL_INCLUDE });
  return { updated, hadVerifiedPayment, paymentOverrideUsed, paymentOverrideReasonText };
}

export async function transitionOrderStatus(
  orderId: number,
  input: UpdateOrderStatusInput,
  actorId: number,
  actorRole: Role = 'ADMIN',
  ip?: string,
): Promise<OrderDetail> {
  if (actorRole === 'DISPATCHER' && input.toStatus !== 'DISPATCHED' && input.toStatus !== 'DELIVERED') {
    throw forbidden('Dispatchers may only mark orders as Dispatched/Ready for collection or Delivered/Collected.');
  }

  const now = new Date();
  const txResult = await runWithLockRetry(() =>
    prisma.$transaction((tx) => transitionOrderStatusInTx(tx, orderId, input, actorId, actorRole, now)),
  );
  const { updated, hadVerifiedPayment, paymentOverrideUsed, paymentOverrideReasonText } = txResult;

  await safeAudit({
    userId: actorId,
    action: input.toStatus === 'CANCELLED' ? 'ORDER_CANCELLED' : 'ORDER_STATUS_UPDATED',
    entity: 'Order',
    entityId: updated.id,
    detail: `orderNumber=${updated.orderNumber}, toStatus=${input.toStatus}${hadVerifiedPayment ? ', refundArranged=true' : ''}${paymentOverrideUsed ? `, paymentOverride=true, overrideReason=${paymentOverrideReasonText}` : ''}`,
    ipAddress: ip,
  });

  if (paymentOverrideUsed) {
    await safeAudit({
      userId: actorId,
      action: 'ORDER_DISPATCH_PAYMENT_OVERRIDE',
      entity: 'Order',
      entityId: updated.id,
      detail: `orderNumber=${updated.orderNumber}, toStatus=${input.toStatus}, paymentStatus=${updated.paymentStatus}, reason=${paymentOverrideReasonText}`,
      ipAddress: ip,
    });
  }

  const isPickup = updated.fulfilmentMethod === 'FARM_COLLECTION';
  if (input.toStatus === 'CONFIRMED') {
    await safeNotify({
      userId: updated.customerId,
      type: 'ORDER_CONFIRMED',
      title: `Order ${updated.orderNumber} confirmed`,
      body: isPickup
        ? 'Your order has been confirmed by the farm and is being prepared for pickup.'
        : 'Your order has been confirmed by the farm and is being prepared for delivery.',
    });
  } else if (input.toStatus === 'CANCELLED') {
    await safeNotify({
      userId: updated.customerId,
      type: 'ORDER_DECLINED',
      title: `Order ${updated.orderNumber} cancelled`,
      body: `Your order was cancelled. Reason: ${input.reason!.trim()}`,
    });
  } else if (input.toStatus === 'DISPATCHED') {
    await safeNotify({
      userId: updated.customerId,
      type: isPickup ? 'ORDER_READY_FOR_COLLECTION' : 'ORDER_DISPATCHED',
      title: isPickup
        ? `Order ${updated.orderNumber} is ready for collection`
        : `Order ${updated.orderNumber} has been dispatched`,
      body: isPickup
        ? 'Your order is ready for pickup at Ziwani Poultry Farm.'
        : 'Your order is on the way to your delivery address.',
    });
  } else if (input.toStatus === 'DELIVERED') {
    await safeNotify({
      userId: updated.customerId,
      type: isPickup ? 'ORDER_COLLECTED' : 'ORDER_DELIVERED',
      title: isPickup
        ? `Order ${updated.orderNumber} collected`
        : `Order ${updated.orderNumber} delivered`,
      body: isPickup
        ? 'Thank you for collecting your order from Ziwani Poultry Farm.'
        : 'Your order has been delivered. Thank you for shopping with Ziwani Poultry Farm.',
    });
  }

  return toOrderDetail(updated, actorRole === 'DISPATCHER');
}

export async function verifyOrderPayment(
  orderId: number,
  paymentId: number,
  input: VerifyOrderPaymentInput,
  actorId: number,
  ip?: string,
): Promise<{ order: OrderDetail; deduplicated: boolean }> {
  const now = new Date();
  let verifiedAmount = 0;
  let maskedExternalRef: string | null = null;
  let restoredFinanceEntryId: number | null = null;

  const result = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockRowById(tx, 'Order', orderId);
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) throw notFound('Order not found.');
      if (order.status === 'EXPIRED') {
        throw conflict('Order expired. Contact the customer.');
      }
      if (order.status === 'CANCELLED' || order.status === 'REFUNDED') {
        throw conflict('Cannot verify payment on a cancelled order.');
      }

      const payment = await tx.paymentTransaction.findFirst({
        where: { id: paymentId, orderId: order.id },
      });
      if (!payment) throw notFound('Payment transaction not found.');

      maskedExternalRef = maskCode(payment.externalRef);

      if (payment.status === 'VERIFIED') {
        return {
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerId: order.customerId,
          paymentStatus: order.paymentStatus,
          deduplicated: true,
        };
      }
      if (payment.status !== 'PENDING' && payment.status !== 'FAILED') {
        throw conflict('Only pending or rejected payments can be verified.');
      }

      verifiedAmount = input.amountReceivedMinor ?? payment.amountMinor;

      const updPay = await tx.paymentTransaction.updateMany({
        where: { id: payment.id, orderId: order.id, status: payment.status },
        data: {
          status: 'VERIFIED',
          amountMinor: verifiedAmount,
          failureReason: null,
          verifiedById: actorId,
          verifiedAt: now,
        },
      });
      if (updPay.count !== 1) {
        const recheck = await tx.paymentTransaction.findUnique({ where: { id: payment.id } });
        if (recheck?.status === 'VERIFIED') {
          return {
            orderId: order.id,
            orderNumber: order.orderNumber,
            customerId: order.customerId,
            paymentStatus: order.paymentStatus,
            deduplicated: true,
          };
        }
        throw conflict('Payment status changed concurrently; please retry.');
      }

      const verifiedAgg = await tx.paymentTransaction.aggregate({
        where: { orderId: order.id, status: 'VERIFIED' },
        _sum: { amountMinor: true },
      });
      const verifiedPaidMinor = verifiedAgg._sum.amountMinor ?? 0;
      const nextPaymentStatus = deriveOrderPaymentStatus(order.totalMinor, verifiedPaidMinor, 0);

      await tx.order.update({
        where: { id: order.id },
        data: { paymentStatus: nextPaymentStatus },
      });

      const fin = await recordOrderPaymentFinanceEntryInTx(tx, {
        paymentId: payment.id,
        orderNumber: order.orderNumber,
        amountMinor: verifiedAmount,
        entryDate: now,
        actorId,
      });
      if (fin.action === 'restored') {
        restoredFinanceEntryId = fin.entryId;
      }

      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        paymentStatus: nextPaymentStatus,
        deduplicated: false,
      };
    }),
  );

  const full = await prisma.order.findUniqueOrThrow({ where: { id: result.orderId }, include: ORDER_DETAIL_INCLUDE });

  if (!result.deduplicated) {
    if (restoredFinanceEntryId !== null) {
      await safeAudit({
        userId: actorId,
        action: 'FINANCE_ENTRY_RESTORED',
        entity: 'FinanceEntry',
        entityId: restoredFinanceEntryId,
        detail: `orderNumber=${result.orderNumber}, paymentId=${paymentId}, amountMinor=${verifiedAmount}`,
        ipAddress: ip,
      });
    }
    await safeAudit({
      userId: actorId,
      action: 'PAYMENT_VERIFIED',
      entity: 'Order',
      entityId: result.orderId,
      detail: `orderNumber=${result.orderNumber}, paymentId=${paymentId}, amountMinor=${verifiedAmount}${maskedExternalRef ? `, code=${maskedExternalRef}` : ''}`,
      ipAddress: ip,
    });
    await safeNotify({
      userId: result.customerId,
      type: 'PAYMENT_VERIFIED',
      title: `Payment verified for order ${result.orderNumber}`,
      body:
        result.paymentStatus === 'PAID'
          ? 'Your payment has been confirmed by the farm.'
          : 'A partial payment has been confirmed by the farm.',
    });
  }

  return { order: toOrderDetail(full), deduplicated: result.deduplicated };
}

export async function rejectOrderPayment(
  orderId: number,
  paymentId: number,
  input: RejectOrderPaymentInput,
  actorId: number,
  ip?: string,
): Promise<OrderDetail> {
  const now = new Date();
  let maskedExternalRef: string | null = null;
  let voidedFinanceEntryId: number | null = null;

  const updated = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockRowById(tx, 'Order', orderId);
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) throw notFound('Order not found.');
      if (order.status === 'EXPIRED') {
        throw conflict('Order expired. Contact the customer.');
      }
      if (order.status === 'CANCELLED' || order.status === 'REFUNDED') {
        throw conflict('Cannot reject payment on a cancelled order.');
      }

      const payment = await tx.paymentTransaction.findFirst({
        where: { id: paymentId, orderId: order.id },
      });
      if (!payment) throw notFound('Payment transaction not found.');
      if (payment.status !== 'PENDING' && payment.status !== 'VERIFIED') {
        throw conflict('Only pending or verified payments can be rejected.');
      }

      maskedExternalRef = maskCode(payment.externalRef);

      const upd = await tx.paymentTransaction.updateMany({
        where: { id: payment.id, orderId: order.id, status: payment.status },
        data: {
          status: 'FAILED',
          failureReason: input.reason.trim(),
          verifiedById: actorId,
          verifiedAt: now,
        },
      });
      if (upd.count !== 1) throw conflict('Payment status changed concurrently; please retry.');

      if (payment.status === 'VERIFIED') {
        const verifiedAgg = await tx.paymentTransaction.aggregate({
          where: { orderId: order.id, status: 'VERIFIED' },
          _sum: { amountMinor: true },
        });
        const verifiedPaidMinor = verifiedAgg._sum.amountMinor ?? 0;
        const nextPaymentStatus = deriveOrderPaymentStatus(order.totalMinor, verifiedPaidMinor, 0);
        await tx.order.update({
          where: { id: order.id },
          data: { paymentStatus: nextPaymentStatus },
        });
        voidedFinanceEntryId = await voidOrderPaymentFinanceEntryInTx(tx, {
          paymentId: payment.id,
          actorId,
          reason: `Payment rejected: ${input.reason.trim()}`,
        });
      }

      return {
        id: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        status: order.status,
      };
    }),
  );

  const full = await prisma.order.findUniqueOrThrow({ where: { id: updated.id }, include: ORDER_DETAIL_INCLUDE });

  if (voidedFinanceEntryId !== null) {
    await safeAudit({
      userId: actorId,
      action: 'FINANCE_ENTRY_VOIDED',
      entity: 'FinanceEntry',
      entityId: voidedFinanceEntryId,
      detail: `orderNumber=${updated.orderNumber}, paymentId=${paymentId}, reason=Payment rejected: ${input.reason.trim()}`,
      ipAddress: ip,
    });
  }

  const reversedAfterDispatch = updated.status === 'DISPATCHED';
  await safeAudit({
    userId: actorId,
    action: 'PAYMENT_REJECTED',
    entity: 'Order',
    entityId: updated.id,
    detail: `orderNumber=${updated.orderNumber}, paymentId=${paymentId}, reason=${input.reason.trim()}${maskedExternalRef ? `, code=${maskedExternalRef}` : ''}${reversedAfterDispatch ? ', flag=payment reversed after dispatch' : ''}`,
    ipAddress: ip,
  });
  await safeNotify({
    userId: updated.customerId,
    type: 'PAYMENT_REJECTED',
    title: `Payment not confirmed for order ${updated.orderNumber}`,
    body: `Your reported payment could not be confirmed: ${input.reason.trim()}`,
  });

  return toOrderDetail(full);
}

export async function recordInPersonOrderPayment(
  orderId: number,
  input: RecordInPersonPaymentInput,
  actorId: number,
  ip?: string,
): Promise<{ order: OrderDetail; deduplicated: boolean }> {
  const now = new Date();
  const maskedRef = maskCode(input.externalRef);

  const existingIdem = await prisma.paymentTransaction.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existingIdem) {
    if (
      existingIdem.orderId !== orderId ||
      existingIdem.method !== input.method ||
      existingIdem.amountMinor !== input.amountMinor ||
      (existingIdem.externalRef ?? null) !== (input.externalRef ?? null)
    ) {
      throw conflict('Idempotency key already used for a different payment.');
    }
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: ORDER_DETAIL_INCLUDE });
    return { order: toOrderDetail(order), deduplicated: true };
  }

  try {
    const result = await runWithLockRetry(() =>
      prisma.$transaction(async (tx) => {
        await lockRowById(tx, 'Order', orderId);
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (!order) throw notFound('Order not found.');
        if (order.status === 'EXPIRED') {
          throw conflict('Order expired. Contact the customer.');
        }
        if (order.status === 'CANCELLED' || order.status === 'REFUNDED') {
          throw conflict('Cannot record payment on a cancelled order.');
        }

        const createdPayment = await tx.paymentTransaction.create({
          data: {
            orderId: order.id,
            method: input.method,
            status: 'VERIFIED',
            amountMinor: input.amountMinor,
            externalRef: input.externalRef ?? null,
            idempotencyKey: input.idempotencyKey,
            recordedById: actorId,
            verifiedById: actorId,
            verifiedAt: now,
          },
        });

        const verifiedAgg = await tx.paymentTransaction.aggregate({
          where: { orderId: order.id, status: 'VERIFIED' },
          _sum: { amountMinor: true },
        });
        const verifiedPaidMinor = verifiedAgg._sum.amountMinor ?? 0;
        const nextPaymentStatus = deriveOrderPaymentStatus(order.totalMinor, verifiedPaidMinor, 0);

        await tx.order.update({
          where: { id: order.id },
          data: { paymentStatus: nextPaymentStatus },
        });

        await recordOrderPaymentFinanceEntryInTx(tx, {
          paymentId: createdPayment.id,
          orderNumber: order.orderNumber,
          amountMinor: input.amountMinor,
          entryDate: now,
          actorId,
        });

        return {
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerId: order.customerId,
          paymentStatus: nextPaymentStatus,
          deduplicated: false,
        };
      }),
    );

    const full = await prisma.order.findUniqueOrThrow({ where: { id: result.orderId }, include: ORDER_DETAIL_INCLUDE });

    await safeAudit({
      userId: actorId,
      action: 'PAYMENT_RECORDED',
      entity: 'Order',
      entityId: result.orderId,
      detail: `orderNumber=${result.orderNumber}, method=${input.method}, amountMinor=${input.amountMinor}${maskedRef ? `, code=${maskedRef}` : ''}`,
      ipAddress: ip,
    });
    await safeNotify({
      userId: result.customerId,
      type: 'PAYMENT_VERIFIED',
      title: `Payment recorded for order ${result.orderNumber}`,
      body:
        result.paymentStatus === 'PAID'
          ? 'Your payment has been received by the farm.'
          : 'A partial payment has been received by the farm.',
    });

    return { order: toOrderDetail(full), deduplicated: false };
  } catch (err) {
    if (isP2002(err)) {
      throw conflict('This payment reference or idempotency key could not be used.');
    }
    throw err;
  }
}
