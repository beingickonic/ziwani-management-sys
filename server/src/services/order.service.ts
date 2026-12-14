import {
  computeReservationExpiresAt,
  type CancelOrderInput,
  type CreateDeliveryZoneInput,
  type CreateOrderInput,
  type DeliveryZoneItem,
  type FulfilmentMethod,
  type OrderDetail,
  type OrderListQuery,
  type OrderStatus,
  type OrderSummary,
  type PaginatedResult,
  type PaymentMethod,
  type PaymentStatus,
  type UpdateDeliveryZoneInput,
  type UpdateOrderStatusInput,
} from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { badRequest, conflict, forbidden, notFound } from '../lib/httpError';
import { prisma } from '../lib/prisma';
import { audit } from './audit.service';
import { isP2002, runWithLockRetry } from './medication.service';

async function safeAudit(entry: Parameters<typeof audit>[0]): Promise<void> {
  try {
    await audit(entry);
  } catch (err) {
    console.error('[order.service] Post-commit audit log failed:', err);
  }
}

function generateOrderNumber(now: Date): string {
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `ZWN-${ymd}-${suffix}`;
}

const ORDER_SUMMARY_INCLUDE = {
  customer: { select: { fullName: true } },
} satisfies Prisma.OrderInclude;

const ORDER_DETAIL_INCLUDE = {
  customer: { select: { fullName: true } },
  deliveryZone: { select: { name: true } },
  items: { orderBy: [{ id: 'asc' }] },
  statusHistory: {
    include: { actor: { select: { fullName: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  payments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  refunds: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  delivery: { include: { driver: { select: { fullName: true } } } },
} satisfies Prisma.OrderInclude;

type OrderSummaryRow = Prisma.OrderGetPayload<{ include: typeof ORDER_SUMMARY_INCLUDE }>;
type OrderDetailRow = Prisma.OrderGetPayload<{ include: typeof ORDER_DETAIL_INCLUDE }>;

function toDeliveryZoneItem(z: {
  id: number;
  name: string;
  description: string | null;
  feeMinor: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}): DeliveryZoneItem {
  return {
    id: z.id,
    name: z.name,
    description: z.description,
    feeMinor: z.feeMinor,
    isActive: z.isActive,
    createdAt: z.createdAt.toISOString(),
    updatedAt: z.updatedAt.toISOString(),
  };
}

function toOrderSummary(o: OrderSummaryRow): OrderSummary {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    customerId: o.customerId,
    customerName: o.customer.fullName,
    status: o.status as OrderStatus,
    paymentStatus: o.paymentStatus as PaymentStatus,
    fulfilmentMethod: o.fulfilmentMethod as FulfilmentMethod,
    paymentMethod: o.paymentMethod as PaymentMethod,
    subtotalMinor: o.subtotalMinor,
    deliveryFeeMinor: o.deliveryFeeMinor,
    totalMinor: o.totalMinor,
    reservationExpiresAt: o.reservationExpiresAt ? o.reservationExpiresAt.toISOString() : null,
    createdAt: o.createdAt.toISOString(),
  };
}

function toOrderDetail(o: OrderDetailRow): OrderDetail {
  return {
    ...toOrderSummary(o),
    deliveryZoneId: o.deliveryZoneId,
    deliveryZoneName: o.deliveryZone?.name ?? null,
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
      externalRef: p.externalRef,
      checkoutRequestId: p.checkoutRequestId,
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
      ? {
          id: o.delivery.id,
          orderId: o.delivery.orderId,
          driverId: o.delivery.driverId,
          driverName: o.delivery.driver?.fullName ?? null,
          status: o.delivery.status as NonNullable<OrderDetail['delivery']>['status'],
          scheduledDate: o.delivery.scheduledDate ? o.delivery.scheduledDate.toISOString().slice(0, 10) : null,
          dispatchedAt: o.delivery.dispatchedAt ? o.delivery.dispatchedAt.toISOString() : null,
          deliveredAt: o.delivery.deliveredAt ? o.delivery.deliveredAt.toISOString() : null,
          recipientName: o.delivery.recipientName,
          proofNotes: o.delivery.proofNotes,
          failureReason: o.delivery.failureReason,
        }
      : null,
  };
}

// ─── Delivery Zones ──────────────────────────────────────────────────────────

export async function listDeliveryZones(activeOnly = false): Promise<DeliveryZoneItem[]> {
  const rows = await prisma.deliveryZone.findMany({
    where: activeOnly ? { isActive: true } : {},
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  return rows.map(toDeliveryZoneItem);
}

export async function createDeliveryZone(
  input: CreateDeliveryZoneInput,
  actorId: number,
  ip?: string,
): Promise<DeliveryZoneItem> {
  try {
    const created = await prisma.deliveryZone.create({
      data: {
        name: input.name,
        description: input.description ?? null,
        feeMinor: input.feeMinor,
        isActive: input.isActive,
      },
    });
    await safeAudit({
      userId: actorId,
      action: 'DELIVERY_ZONE_CREATED',
      entity: 'DeliveryZone',
      entityId: created.id,
      detail: `name=${created.name}, feeMinor=${created.feeMinor}`,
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
  try {
    const updated = await prisma.deliveryZone.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.feeMinor !== undefined ? { feeMinor: input.feeMinor } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await safeAudit({
      userId: actorId,
      action: 'DELIVERY_ZONE_UPDATED',
      entity: 'DeliveryZone',
      entityId: updated.id,
      detail: `name=${updated.name}, feeMinor=${updated.feeMinor}, active=${updated.isActive}`,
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
        const dup = await tx.order.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: ORDER_DETAIL_INCLUDE,
        });
        if (dup) {
          const dupCart = await tx.cart.findUnique({
            where: { userId: customerId },
            include: { items: { select: { productId: true, quantityUnits: true } } },
          });
          assertOrderIdempotencyMatches(dup, customerId, input, dupCart?.items ?? []);
          return { order: dup, deduplicated: true };
        }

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

        // Release any expired holds before checking unreserved sellable stock
        await expireOverdueReservationsInTx(tx, now);

        const cart = await tx.cart.findUnique({
          where: { userId: customerId },
          include: { items: { orderBy: [{ productId: 'asc' }] } },
        });
        if (!cart || cart.items.length === 0) {
          throw badRequest('Your cart is empty.');
        }

        let deliveryFeeMinor = 0;
        let deliveryZoneId: number | null = null;
        if (input.fulfilmentMethod === 'FARM_DELIVERY') {
          const zone = await tx.deliveryZone.findUnique({ where: { id: input.deliveryZoneId! } });
          if (!zone) throw notFound('Delivery zone not found.');
          if (!zone.isActive) throw badRequest('Selected delivery zone is inactive.');
          deliveryFeeMinor = zone.feeMinor;
          deliveryZoneId = zone.id;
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

        const totalMinor = subtotalMinor + deliveryFeeMinor;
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

  return { order: toOrderDetail(outcome.order), deduplicated: outcome.deduplicated };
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
    ...(query.search ? { orderNumber: { contains: query.search } } : {}),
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

  return { items: rows.map(toOrderSummary), total, page: query.page, pageSize: query.pageSize };
}

export async function getCustomerOrderById(orderId: number, customerId: number): Promise<OrderDetail> {
  const row = await prisma.order.findFirst({
    where: { id: orderId, customerId },
    include: ORDER_DETAIL_INCLUDE,
  });
  if (!row) throw notFound('Order not found.');
  return toOrderDetail(row);
}

export async function listInternalOrders(query: OrderListQuery): Promise<PaginatedResult<OrderSummary>> {
  const where: Prisma.OrderWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
    ...(query.fulfilmentMethod ? { fulfilmentMethod: query.fulfilmentMethod } : {}),
    ...(query.search
      ? {
          OR: [
            { orderNumber: { contains: query.search } },
            { customer: { fullName: { contains: query.search } } },
          ],
        }
      : {}),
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

  return { items: rows.map(toOrderSummary), total, page: query.page, pageSize: query.pageSize };
}

export async function getInternalOrderById(orderId: number): Promise<OrderDetail> {
  const row = await prisma.order.findUnique({
    where: { id: orderId },
    include: ORDER_DETAIL_INCLUDE,
  });
  if (!row) throw notFound('Order not found.');
  return toOrderDetail(row);
}

export async function cancelCustomerOrder(
  orderId: number,
  customerId: number,
  input: CancelOrderInput,
  ip?: string,
): Promise<OrderDetail> {
  const now = new Date();
  const updated = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, customerId } });
      if (!order) throw notFound('Order not found.');
      if (order.status !== 'PENDING_PAYMENT' && order.status !== 'CONFIRMED') {
        throw conflict(`Order cannot be self-cancelled once it is ${order.status}.`);
      }

      const upd = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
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

      return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: ORDER_DETAIL_INCLUDE });
    }),
  );

  await safeAudit({
    userId: customerId,
    action: 'ORDER_CANCELLED',
    entity: 'Order',
    entityId: updated.id,
    detail: `orderNumber=${updated.orderNumber}, reason=${input.reason}`,
    ipAddress: ip,
  });

  return toOrderDetail(updated);
}

const ALLOWED_4C2_TRANSITIONS: Partial<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING_PAYMENT: ['CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY_FOR_DISPATCH', 'CANCELLED'],
  READY_FOR_DISPATCH: ['CANCELLED'],
};

export async function transitionOrderStatus(
  orderId: number,
  input: UpdateOrderStatusInput,
  actorId: number,
  ip?: string,
): Promise<OrderDetail> {
  const now = new Date();
  const updated = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) throw notFound('Order not found.');

      const currentStatus = order.status as OrderStatus;
      const allowed = ALLOWED_4C2_TRANSITIONS[currentStatus] ?? [];
      if (!allowed.includes(input.toStatus)) {
        throw conflict(
          `Transition from ${currentStatus} to ${input.toStatus} is not permitted in Phase 4C.2.`,
        );
      }

      if (input.toStatus === 'CANCELLED' && (!input.reason || input.reason.trim().length < 3)) {
        throw badRequest('A cancellation reason of at least 3 characters is required.');
      }

      const upd = await tx.order.updateMany({
        where: { id: order.id, status: currentStatus },
        data: {
          status: input.toStatus,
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
        await releaseOrderReservationsInTx(tx, order.id, 'RELEASED', now);
      }

      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: currentStatus,
          toStatus: input.toStatus,
          actorId,
          reason: input.reason ?? null,
        },
      });

      return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: ORDER_DETAIL_INCLUDE });
    }),
  );

  await safeAudit({
    userId: actorId,
    action: input.toStatus === 'CANCELLED' ? 'ORDER_CANCELLED' : 'ORDER_STATUS_UPDATED',
    entity: 'Order',
    entityId: updated.id,
    detail: `orderNumber=${updated.orderNumber}, toStatus=${input.toStatus}`,
    ipAddress: ip,
  });

  return toOrderDetail(updated);
}
