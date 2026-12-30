import {
  normalizeKenyanMobilePhone,
  type ActiveDriverOption,
  type AssignDeliveryInput,
  type DeliveryFailureReason,
  type DeliveryListQuery,
  type DeliveryMode,
  type DeliveryStatus,
  type DispatchDeliveryItem,
  type DriverDeliveryItem,
  type FailDeliveryInput,
  type HandToCarrierInput,
  type MarkCollectedInput,
  type MarkDeliveredInput,
  type OrderDetail,
  type OrderStatus,
  type PaginatedResult,
  type PaymentStatus,
  type Role,
  type StartDeliveryInput,
} from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import { badRequest, conflict, forbidden, notFound } from '../lib/httpError';
import { lockRowById } from '../lib/pgLocks';
import { prisma } from '../lib/prisma';
import { summarizeError } from '../lib/redact';
import { audit } from './audit.service';
import { runWithLockRetry } from './medication.service';
import { getCustomerOrderById, transitionOrderStatusInTx } from './order.service';

const DISPATCH_INCLUDE = {
  driver: { select: { id: true, fullName: true, phone: true } },
  order: {
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      fulfilmentMethod: true,
      customerId: true,
      deliveryAddress: true,
      deliveryPhone: true,
      deliveryFeeMinor: true,
      customer: { select: { fullName: true, phone: true } },
      deliveryZone: { select: { id: true, name: true, description: true } },
      payments: { where: { status: 'FAILED' }, select: { id: true } },
      items: {
        select: { productId: true, nameSnapshot: true, saleUnitLabelSnapshot: true, quantityUnits: true },
        orderBy: [{ id: 'asc' }],
      },
    },
  },
} satisfies Prisma.DeliveryInclude;

type DispatchRow = Prisma.DeliveryGetPayload<{ include: typeof DISPATCH_INCLUDE }>;

function maskPhoneLast3(phone: string | null | undefined): string {
  if (!phone) return 'none';
  return phone.length > 3 ? `***${phone.slice(-3)}` : '***';
}

async function safeAudit(entry: Parameters<typeof audit>[0]): Promise<void> {
  try {
    await audit(entry);
  } catch (err) {
    console.error('[delivery.service] Post-commit audit failed:', summarizeError(err));
  }
}

async function safeNotify(input: {
  userId: number;
  type: string;
  title: string;
  body: string;
  link?: string;
}): Promise<void> {
  try {
    await prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
      },
    });
  } catch (err) {
    console.error('[delivery.service] Post-commit notification failed:', summarizeError(err));
  }
}

function toDispatchItem(d: DispatchRow): DispatchDeliveryItem {
  return {
    id: d.id,
    orderId: d.orderId,
    orderNumber: d.order.orderNumber,
    orderStatus: d.order.status as OrderStatus,
    paymentStatus: d.order.paymentStatus as PaymentStatus,
    deliveryMode: (d.deliveryMode === 'PARCEL' ? 'PARCEL' : 'BODA') as DeliveryMode,
    status: d.status as DeliveryStatus,
    zoneId: d.order.deliveryZone?.id ?? null,
    zoneName: d.order.deliveryZone?.name ?? null,
    zoneDescription: d.order.deliveryZone?.description ?? null,
    deliveryFeeMinor: d.order.deliveryFeeMinor,
    customerName: d.order.customer.fullName,
    customerPhone: d.order.deliveryPhone ?? d.order.customer.phone ?? null,
    deliveryAddress: d.order.deliveryAddress,
    driverId: d.driverId,
    driverName: d.driver?.fullName ?? null,
    riderName: d.riderName,
    riderPhone: d.driver?.phone ?? d.riderPhone ?? null,
    carrierName: d.carrierName,
    parcelReference: d.parcelReference,
    stageName: d.stageName,
    attemptCount: d.attemptCount,
    failureReason: d.failureReason,
    dispatcherNote: d.dispatcherNote,
    assignedAt: d.assignedAt ? d.assignedAt.toISOString() : null,
    dispatchedAt: d.dispatchedAt ? d.dispatchedAt.toISOString() : null,
    deliveredAt: d.deliveredAt ? d.deliveredAt.toISOString() : null,
    completedAt: d.completedAt ? d.completedAt.toISOString() : null,
    customerConfirmedAt: d.customerConfirmedAt ? d.customerConfirmedAt.toISOString() : null,
    createdAt: d.createdAt.toISOString(),
    paymentReversedAfterDispatch:
      (d.order.status === 'DISPATCHED' || d.order.status === 'DELIVERED') &&
      d.order.paymentStatus !== 'PAID' &&
      d.order.payments.length > 0,
    items: d.order.items.map((it) => ({
      productId: it.productId,
      name: it.nameSnapshot,
      saleUnitLabel: it.saleUnitLabelSnapshot,
      quantityUnits: it.quantityUnits,
    })),
  };
}

function toDriverItem(d: DispatchRow): DriverDeliveryItem {
  const isCompleted = d.status === 'DELIVERED' || d.status === 'COLLECTED';
  const customerFirstName = d.order.customer.fullName.trim().split(/\s+/)[0] || d.order.customer.fullName;
  return {
    id: d.id,
    orderId: d.orderId,
    orderNumber: d.order.orderNumber,
    deliveryMode: (d.deliveryMode === 'PARCEL' ? 'PARCEL' : 'BODA') as DeliveryMode,
    status: d.status as DeliveryStatus,
    zoneName: d.order.deliveryZone?.name ?? null,
    zoneDescription: d.order.deliveryZone?.description ?? null,
    deliveryFeeMinor: d.order.deliveryFeeMinor,
    customerName: isCompleted ? customerFirstName : d.order.customer.fullName,
    customerFirstName,
    customerPhone: isCompleted ? null : (d.order.deliveryPhone ?? d.order.customer.phone ?? null),
    deliveryAddress: isCompleted ? null : d.order.deliveryAddress,
    dispatcherNote: d.dispatcherNote,
    attemptCount: d.attemptCount,
    failureReason: d.failureReason,
    assignedAt: d.assignedAt ? d.assignedAt.toISOString() : null,
    dispatchedAt: d.dispatchedAt ? d.dispatchedAt.toISOString() : null,
    deliveredAt: d.deliveredAt ? d.deliveredAt.toISOString() : null,
    completedAt: d.completedAt ? d.completedAt.toISOString() : null,
    createdAt: d.createdAt.toISOString(),
    items: d.order.items.map((it) => ({
      name: it.nameSnapshot,
      saleUnitLabel: it.saleUnitLabelSnapshot,
      quantityUnits: it.quantityUnits,
    })),
  };
}

export async function listDeliveries(query: DeliveryListQuery): Promise<PaginatedResult<DispatchDeliveryItem>> {
  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  const where: Prisma.DeliveryWhereInput = {
    order: { fulfilmentMethod: 'FARM_DELIVERY' },
  };

  if (query.tab === 'READY') {
    where.status = { in: ['PENDING', 'ASSIGNED'] };
  } else if (query.tab === 'ON_THE_WAY') {
    where.status = { in: ['ON_ROUTE', 'HANDED_TO_CARRIER'] };
  } else if (query.tab === 'DONE') {
    where.status = { in: ['DELIVERED', 'COLLECTED'] };
  } else if (query.tab === 'PROBLEMS') {
    where.OR = [
      { status: 'PROBLEM' },
      { deliveryMode: 'PARCEL', status: 'HANDED_TO_CARRIER', dispatchedAt: { lt: threeDaysAgo } },
    ];
  }

  if (query.stale === true) {
    where.deliveryMode = 'PARCEL';
    where.status = 'HANDED_TO_CARRIER';
    where.dispatchedAt = { lt: threeDaysAgo };
  }

  if (query.status) where.status = query.status;
  if (query.deliveryMode) where.deliveryMode = query.deliveryMode;
  if (query.driverId) where.driverId = query.driverId;
  if (query.zoneId) {
    where.order = { ...(where.order as Prisma.OrderWhereInput), deliveryZoneId: query.zoneId };
  }
  if (query.date) {
    const start = new Date(`${query.date}T00:00:00.000Z`);
    const end = new Date(`${query.date}T23:59:59.999Z`);
    where.createdAt = { gte: start, lte: end };
  }

  const skip = (query.page - 1) * query.pageSize;
  const [total, rows] = await Promise.all([
    prisma.delivery.count({ where }),
    prisma.delivery.findMany({
      where,
      include: DISPATCH_INCLUDE,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toDispatchItem),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getDeliveryById(id: number): Promise<DispatchDeliveryItem> {
  const row = await prisma.delivery.findUnique({ where: { id }, include: DISPATCH_INCLUDE });
  if (!row || row.order.status === 'EXPIRED') {
    throw notFound('Delivery not found.');
  }
  return toDispatchItem(row);
}

export async function listActiveDrivers(): Promise<ActiveDriverOption[]> {
  return prisma.user.findMany({
    where: { role: 'DRIVER', status: 'ACTIVE' },
    orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
    select: { id: true, fullName: true, phone: true },
  });
}

async function lockDeliveryAndOrderInTx(tx: Prisma.TransactionClient, deliveryId: number) {
  const ref = await tx.delivery.findUnique({
    where: { id: deliveryId },
    select: { id: true, orderId: true },
  });
  if (!ref) throw notFound('Delivery not found.');
  // Global lock order: Order -> Delivery -> Product (matches cancelCustomerOrder / transitionOrderStatusInTx)
  await lockRowById(tx, 'Order', ref.orderId);
  await lockRowById(tx, 'Delivery', ref.id);
}

export async function assignDelivery(
  deliveryId: number,
  input: AssignDeliveryInput,
  actorId: number,
  ip?: string,
): Promise<DispatchDeliveryItem> {
  const now = new Date();
  let normalizedOutsidePhone: string | null = null;
  if (input.riderPhone) {
    normalizedOutsidePhone = normalizeKenyanMobilePhone(input.riderPhone);
    if (!normalizedOutsidePhone) {
      throw badRequest('Enter a valid Kenyan mobile number.');
    }
  }

  const updated = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockDeliveryAndOrderInTx(tx, deliveryId);
      const existing = await tx.delivery.findUnique({
        where: { id: deliveryId },
        include: DISPATCH_INCLUDE,
      });
      if (!existing) throw notFound('Delivery not found.');
      if (existing.status === 'CANCELLED') {
        throw conflict('This delivery has been cancelled.');
      }
      if (existing.deliveryMode === 'PARCEL' && input.driverId === undefined) {
        throw badRequest('Parcel deliveries can only be assigned to an active driver account.');
      }
      if (!['PENDING', 'ASSIGNED', 'PROBLEM'].includes(existing.status)) {
        throw conflict(`Cannot assign or reassign a delivery in status ${existing.status}.`);
      }

      if (input.driverId !== undefined) {
        const driver = await tx.user.findUnique({ where: { id: input.driverId } });
        if (!driver || driver.role !== 'DRIVER' || driver.status !== 'ACTIVE') {
          throw badRequest('Selected user must be an active driver.');
        }
      }

      const upd = await tx.delivery.updateMany({
        where: { id: deliveryId, status: { in: ['PENDING', 'ASSIGNED', 'PROBLEM'] } },
        data: {
          status: 'ASSIGNED',
          driverId: input.driverId ?? null,
          riderName: input.driverId ? null : input.riderName!.trim(),
          riderPhone: input.driverId ? null : normalizedOutsidePhone,
          assignedById: actorId,
          assignedAt: now,
          failureReason: null,
          ...(input.dispatcherNote !== undefined
            ? { dispatcherNote: input.dispatcherNote?.trim() || null }
            : {}),
        },
      });
      if (upd.count !== 1) throw conflict('Delivery changed concurrently; please retry.');

      return tx.delivery.findUniqueOrThrow({ where: { id: deliveryId }, include: DISPATCH_INCLUDE });
    }),
  );

  await safeAudit({
    userId: actorId,
    action: 'DELIVERY_ASSIGNED',
    entity: 'Delivery',
    entityId: updated.id,
    detail: updated.driverId
      ? `orderNumber=${updated.order.orderNumber}, driverId=${updated.driverId}`
      : `orderNumber=${updated.order.orderNumber}, outsideRider=${updated.riderName}, phone=${maskPhoneLast3(updated.riderPhone)}`,
    ipAddress: ip,
  });

  return toDispatchItem(updated);
}

export async function startDelivery(
  deliveryId: number,
  input: StartDeliveryInput,
  actorId: number,
  actorRole: Role,
  ip?: string,
): Promise<DispatchDeliveryItem> {
  const now = new Date();
  const txResult = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockDeliveryAndOrderInTx(tx, deliveryId);
      const existing = await tx.delivery.findUnique({
        where: { id: deliveryId },
        include: DISPATCH_INCLUDE,
      });
      if (!existing) throw notFound('Delivery not found.');
      if (actorRole === 'DRIVER' && existing.driverId !== actorId) {
        throw notFound('Delivery not found.');
      }
      if (existing.status === 'CANCELLED') {
        throw conflict('This delivery has been cancelled.');
      }
      if (existing.deliveryMode !== 'BODA') {
        throw badRequest('Start delivery is only valid for Boda deliveries.');
      }
      if (existing.status !== 'ASSIGNED') {
        throw conflict(`Delivery must be ASSIGNED before starting (current: ${existing.status}).`);
      }

      const orderRes =
        existing.order.status === 'DISPATCHED'
          ? {
              updated: null,
              hadVerifiedPayment: false,
              paymentOverrideUsed: false,
              paymentOverrideReasonText: '',
            }
          : await transitionOrderStatusInTx(
              tx,
              existing.orderId,
              {
                toStatus: 'DISPATCHED',
                ...(input.paymentOverride !== undefined ? { paymentOverride: input.paymentOverride } : {}),
                ...(input.paymentOverrideReason ? { paymentOverrideReason: input.paymentOverrideReason } : {}),
              },
              actorId,
              actorRole,
              now,
              { skipDeliverySync: true },
            );

      const upd = await tx.delivery.updateMany({
        where: { id: deliveryId, status: 'ASSIGNED' },
        data: {
          status: 'ON_ROUTE',
          dispatchedAt: now,
          ...(input.dispatcherNote !== undefined
            ? { dispatcherNote: input.dispatcherNote?.trim() || null }
            : {}),
        },
      });
      if (upd.count !== 1) throw conflict('Delivery changed concurrently; please retry.');

      const full = await tx.delivery.findUniqueOrThrow({ where: { id: deliveryId }, include: DISPATCH_INCLUDE });
      return { full, orderRes };
    }),
  );

  const { full, orderRes } = txResult;
  const rawRider = full.driver?.fullName ?? full.riderName ?? 'our rider';
  const riderFirst = rawRider.trim().split(/\s+/)[0] || 'our rider';

  await safeAudit({
    userId: actorId,
    action: 'DELIVERY_STARTED',
    entity: 'Delivery',
    entityId: full.id,
    detail: `orderNumber=${full.order.orderNumber}, status=ON_ROUTE${orderRes.paymentOverrideUsed ? `, paymentOverride=true, reason=${orderRes.paymentOverrideReasonText}` : ''}`,
    ipAddress: ip,
  });

  if (orderRes.paymentOverrideUsed) {
    await safeAudit({
      userId: actorId,
      action: 'ORDER_PAYMENT_OVERRIDE_DISPATCH',
      entity: 'Order',
      entityId: full.orderId,
      detail: `orderNumber=${full.order.orderNumber}, toStatus=DISPATCHED, reason=${orderRes.paymentOverrideReasonText}`,
      ipAddress: ip,
    });
  }

  await safeNotify({
    userId: full.order.customerId,
    type: 'ORDER_DISPATCHED',
    title: `Order ${full.order.orderNumber} is on the way`,
    body: `Your order ${full.order.orderNumber} is on the way with ${riderFirst}.`,
    link: `/home/orders/${full.orderId}`,
  });

  return toDispatchItem(full);
}

export async function markDelivered(
  deliveryId: number,
  input: MarkDeliveredInput,
  actorId: number,
  actorRole: Role,
  ip?: string,
): Promise<DispatchDeliveryItem> {
  const now = new Date();
  const full = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockDeliveryAndOrderInTx(tx, deliveryId);
      const existing = await tx.delivery.findUnique({
        where: { id: deliveryId },
        include: DISPATCH_INCLUDE,
      });
      if (!existing) throw notFound('Delivery not found.');
      if (actorRole === 'DRIVER' && existing.driverId !== actorId) {
        throw notFound('Delivery not found.');
      }
      if (existing.status === 'CANCELLED') {
        throw conflict('This delivery has been cancelled.');
      }
      if (existing.deliveryMode !== 'BODA') {
        throw badRequest('Mark delivered is only valid for Boda deliveries.');
      }
      if (existing.status !== 'ON_ROUTE') {
        throw conflict(`Delivery must be ON_ROUTE before marking delivered (current: ${existing.status}).`);
      }

      const upd = await tx.delivery.updateMany({
        where: { id: deliveryId, status: 'ON_ROUTE' },
        data: {
          status: 'DELIVERED',
          deliveredAt: now,
          completedAt: now,
          ...(input.recipientName !== undefined ? { recipientName: input.recipientName?.trim() || null } : {}),
          ...(input.proofNotes !== undefined ? { proofNotes: input.proofNotes?.trim() || null } : {}),
        },
      });
      if (upd.count !== 1) throw conflict('Delivery changed concurrently; please retry.');

      if (existing.order.status !== 'DELIVERED') {
        await transitionOrderStatusInTx(
          tx,
          existing.orderId,
          { toStatus: 'DELIVERED' },
          actorId,
          actorRole,
          now,
          { skipDeliverySync: true, skipPaymentGateForDispatchedOrder: true },
        );
      }

      return tx.delivery.findUniqueOrThrow({ where: { id: deliveryId }, include: DISPATCH_INCLUDE });
    }),
  );

  await safeAudit({
    userId: actorId,
    action: 'DELIVERY_MARKED_DELIVERED',
    entity: 'Delivery',
    entityId: full.id,
    detail: `orderNumber=${full.order.orderNumber}, status=DELIVERED`,
    ipAddress: ip,
  });

  await safeNotify({
    userId: full.order.customerId,
    type: 'ORDER_DELIVERED',
    title: `Order ${full.order.orderNumber} delivered`,
    body: `Your order ${full.order.orderNumber} has been delivered. Thank you for shopping with Ziwani Poultry Farm.`,
    link: `/home/orders/${full.orderId}`,
  });

  return toDispatchItem(full);
}

const FAILURE_REASON_LABEL: Record<DeliveryFailureReason, string> = {
  CUSTOMER_UNREACHABLE: 'Customer unreachable',
  WRONG_ADDRESS: 'Wrong address',
  REFUSED: 'Refused',
  OTHER: 'Other',
};

export async function failDeliveryAttempt(
  deliveryId: number,
  input: FailDeliveryInput,
  actorId: number,
  actorRole: Role,
  ip?: string,
): Promise<DispatchDeliveryItem> {
  const full = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockDeliveryAndOrderInTx(tx, deliveryId);
      const existing = await tx.delivery.findUnique({
        where: { id: deliveryId },
        include: DISPATCH_INCLUDE,
      });
      if (!existing) throw notFound('Delivery not found.');
      if (actorRole === 'DRIVER' && existing.driverId !== actorId) {
        throw notFound('Delivery not found.');
      }
      if (!['ASSIGNED', 'ON_ROUTE', 'HANDED_TO_CARRIER'].includes(existing.status)) {
        throw conflict(`Cannot record a failed attempt for delivery in status ${existing.status}.`);
      }

      const nextAttempts = existing.attemptCount + 1;
      const nextStatus: DeliveryStatus =
        nextAttempts >= 2 ? 'PROBLEM' : existing.deliveryMode === 'BODA' ? 'ASSIGNED' : 'PROBLEM';
      const reasonText = input.note?.trim()
        ? `${FAILURE_REASON_LABEL[input.reason]}: ${input.note.trim()}`
        : FAILURE_REASON_LABEL[input.reason];

      const upd = await tx.delivery.updateMany({
        where: { id: deliveryId, attemptCount: existing.attemptCount },
        data: {
          attemptCount: nextAttempts,
          status: nextStatus,
          failureReason: reasonText,
        },
      });
      if (upd.count !== 1) throw conflict('Delivery changed concurrently; please retry.');

      return tx.delivery.findUniqueOrThrow({ where: { id: deliveryId }, include: DISPATCH_INCLUDE });
    }),
  );

  await safeAudit({
    userId: actorId,
    action: 'DELIVERY_FAILED_ATTEMPT',
    entity: 'Delivery',
    entityId: full.id,
    detail: `orderNumber=${full.order.orderNumber}, attempt=${full.attemptCount}, nextStatus=${full.status}, reason=${input.reason}`,
    ipAddress: ip,
  });

  await safeNotify({
    userId: full.order.customerId,
    type: 'DELIVERY_FAILED_ATTEMPT',
    title: `Delivery update for ${full.order.orderNumber}`,
    body: `Delivery attempt ${full.attemptCount} for order ${full.order.orderNumber} could not be completed. Our team will contact you to arrange delivery.`,
    link: `/home/orders/${full.orderId}`,
  });

  return toDispatchItem(full);
}

export async function handToCarrier(
  deliveryId: number,
  input: HandToCarrierInput,
  actorId: number,
  actorRole: Role,
  ip?: string,
): Promise<DispatchDeliveryItem> {
  const now = new Date();
  const txResult = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockDeliveryAndOrderInTx(tx, deliveryId);
      const existing = await tx.delivery.findUnique({
        where: { id: deliveryId },
        include: DISPATCH_INCLUDE,
      });
      if (!existing) throw notFound('Delivery not found.');
      if (actorRole === 'DRIVER' && existing.driverId !== actorId) {
        throw notFound('Delivery not found.');
      }
      if (actorRole === 'DRIVER' && input.paymentOverride) {
        throw forbidden('Only an Admin or Manager can override payment before dispatch.');
      }
      if (existing.status === 'CANCELLED') {
        throw conflict('This delivery has been cancelled.');
      }
      if (existing.deliveryMode !== 'PARCEL') {
        throw badRequest('Hand to carrier is only valid for Parcel deliveries.');
      }
      if (!['PENDING', 'ASSIGNED', 'PROBLEM'].includes(existing.status)) {
        throw conflict(`Parcel delivery must be PENDING, ASSIGNED, or PROBLEM to hand to carrier (current: ${existing.status}).`);
      }

      let orderRes: {
        paymentOverrideUsed: boolean;
        paymentOverrideReasonText: string;
      };
      if (existing.order.status === 'DISPATCHED') {
        let paymentOverrideUsed = false;
        let paymentOverrideReasonText = '';
        if (existing.order.paymentStatus !== 'PAID') {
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
        orderRes = { paymentOverrideUsed, paymentOverrideReasonText };
      } else {
        orderRes = await transitionOrderStatusInTx(
          tx,
          existing.orderId,
          {
            toStatus: 'DISPATCHED',
            ...(input.paymentOverride !== undefined ? { paymentOverride: input.paymentOverride } : {}),
            ...(input.paymentOverrideReason ? { paymentOverrideReason: input.paymentOverrideReason } : {}),
          },
          actorId,
          actorRole,
          now,
          { skipDeliverySync: true },
        );
      }

      const upd = await tx.delivery.updateMany({
        where: { id: deliveryId, status: { in: ['PENDING', 'ASSIGNED', 'PROBLEM'] } },
        data: {
          status: 'HANDED_TO_CARRIER',
          carrierName: input.carrierName.trim(),
          parcelReference: input.parcelReference.trim(),
          stageName: input.stageName.trim(),
          dispatchedAt: now,
          failureReason: null,
          ...(input.dispatcherNote !== undefined
            ? { dispatcherNote: input.dispatcherNote?.trim() || null }
            : {}),
        },
      });
      if (upd.count !== 1) throw conflict('Delivery changed concurrently; please retry.');

      const full = await tx.delivery.findUniqueOrThrow({ where: { id: deliveryId }, include: DISPATCH_INCLUDE });
      return { full, orderRes };
    }),
  );

  const { full, orderRes } = txResult;

  await safeAudit({
    userId: actorId,
    action: 'DELIVERY_HANDED_TO_CARRIER',
    entity: 'Delivery',
    entityId: full.id,
    detail: `orderNumber=${full.order.orderNumber}, carrier=${full.carrierName}, ref=${full.parcelReference}, stage=${full.stageName}${orderRes.paymentOverrideUsed ? `, paymentOverride=true, reason=${orderRes.paymentOverrideReasonText}` : ''}`,
    ipAddress: ip,
  });

  if (orderRes.paymentOverrideUsed) {
    await safeAudit({
      userId: actorId,
      action: 'ORDER_PAYMENT_OVERRIDE_DISPATCH',
      entity: 'Order',
      entityId: full.orderId,
      detail: `orderNumber=${full.order.orderNumber}, toStatus=DISPATCHED, reason=${orderRes.paymentOverrideReasonText}`,
      ipAddress: ip,
    });
  }

  await safeNotify({
    userId: full.order.customerId,
    type: 'ORDER_DISPATCHED',
    title: `Order ${full.order.orderNumber} sent by parcel`,
    body: `Your order ${full.order.orderNumber} has been sent via ${full.carrierName} (ref ${full.parcelReference}) to ${full.stageName} stage.`,
    link: `/home/orders/${full.orderId}`,
  });

  // Notify active ADMIN and MANAGER users (no phone numbers in notification copy).
  const managersAndAdmins = await prisma.user.findMany({
    where: { role: { in: ['ADMIN', 'MANAGER'] }, status: 'ACTIVE' },
    select: { id: true },
  });
  await Promise.all(
    managersAndAdmins.map((u) =>
      safeNotify({
        userId: u.id,
        type: 'PARCEL_HANDED_TO_CARRIER',
        title: `Parcel handed to carrier (${full.order.orderNumber})`,
        body: `Order ${full.order.orderNumber} was handed to ${full.carrierName} (ref ${full.parcelReference}) at ${full.stageName}.`,
        link: `/orders/${full.orderId}`,
      }),
    ),
  );

  return toDispatchItem(full);
}

export async function markCollected(
  deliveryId: number,
  input: MarkCollectedInput,
  actorId: number,
  actorRole: Role,
  ip?: string,
): Promise<DispatchDeliveryItem> {
  const now = new Date();
  const outcome = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockDeliveryAndOrderInTx(tx, deliveryId);
      const existing = await tx.delivery.findUnique({
        where: { id: deliveryId },
        include: DISPATCH_INCLUDE,
      });
      if (!existing) throw notFound('Delivery not found.');
      if (existing.status === 'CANCELLED') {
        throw conflict('This delivery has been cancelled.');
      }
      if (existing.deliveryMode !== 'PARCEL') {
        throw badRequest('Mark collected is only valid for Parcel deliveries.');
      }

      // If customer already confirmed parcel receipt, do not change order/stock twice
      if (existing.status === 'COLLECTED' && existing.customerConfirmedAt !== null) {
        return { full: existing, alreadyConfirmed: true };
      }

      if (existing.status !== 'HANDED_TO_CARRIER') {
        throw conflict(`Parcel delivery must be HANDED_TO_CARRIER before marking collected (current: ${existing.status}).`);
      }

      const upd = await tx.delivery.updateMany({
        where: { id: deliveryId, status: 'HANDED_TO_CARRIER' },
        data: {
          status: 'COLLECTED',
          deliveredAt: now,
          completedAt: now,
          ...(input.recipientName !== undefined ? { recipientName: input.recipientName?.trim() || null } : {}),
          ...(input.proofNotes !== undefined ? { proofNotes: input.proofNotes?.trim() || null } : {}),
        },
      });
      if (upd.count !== 1) throw conflict('Delivery changed concurrently; please retry.');

      if (existing.order.status !== 'DELIVERED') {
        await transitionOrderStatusInTx(
          tx,
          existing.orderId,
          { toStatus: 'DELIVERED' },
          actorId,
          actorRole,
          now,
          { skipDeliverySync: true, skipPaymentGateForDispatchedOrder: true },
        );
      }

      const full = await tx.delivery.findUniqueOrThrow({ where: { id: deliveryId }, include: DISPATCH_INCLUDE });
      return { full, alreadyConfirmed: false };
    }),
  );

  if (!outcome.alreadyConfirmed) {
    await safeAudit({
      userId: actorId,
      action: 'DELIVERY_COLLECTED',
      entity: 'Delivery',
      entityId: outcome.full.id,
      detail: `orderNumber=${outcome.full.order.orderNumber}, status=COLLECTED`,
      ipAddress: ip,
    });

    await safeNotify({
      userId: outcome.full.order.customerId,
      type: 'ORDER_DELIVERED',
      title: `Order ${outcome.full.order.orderNumber} collected`,
      body: `Your order ${outcome.full.order.orderNumber} has been collected at ${outcome.full.stageName ?? 'the stage'}.`,
      link: `/home/orders/${outcome.full.orderId}`,
    });
  }

  return toDispatchItem(outcome.full);
}

export async function confirmCustomerParcelDelivery(
  orderId: number,
  customerId: number,
  ip?: string,
): Promise<OrderDetail> {
  const now = new Date();
  const deliveryId = await runWithLockRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockRowById(tx, 'Order', orderId);
      const order = await tx.order.findFirst({
        where: { id: orderId, customerId },
        include: { delivery: true },
      });
      if (!order) throw notFound('Order not found.');
      if (order.fulfilmentMethod !== 'FARM_DELIVERY' || !order.delivery) {
        throw badRequest('Delivery confirmation is only available for parcel delivery orders.');
      }
      await lockRowById(tx, 'Delivery', order.delivery.id);
      if (order.delivery.deliveryMode !== 'PARCEL') {
        throw badRequest('Customer receipt confirmation is only available for parcel deliveries.');
      }
      if (order.delivery.customerConfirmedAt !== null) {
        throw conflict('You have already confirmed receipt of this parcel order.');
      }
      if (order.delivery.status !== 'HANDED_TO_CARRIER') {
        throw conflict('You can confirm receipt only after the parcel has been handed to the carrier.');
      }

      const upd = await tx.delivery.updateMany({
        where: {
          id: order.delivery.id,
          status: 'HANDED_TO_CARRIER',
          customerConfirmedAt: null,
        },
        data: {
          status: 'COLLECTED',
          customerConfirmedAt: now,
          deliveredAt: now,
          completedAt: now,
        },
      });
      if (upd.count !== 1) throw conflict('Delivery changed concurrently; please retry.');

      if (order.status !== 'DELIVERED') {
        await transitionOrderStatusInTx(
          tx,
          order.id,
          { toStatus: 'DELIVERED' },
          customerId,
          'CUSTOMER',
          now,
          { skipDeliverySync: true, skipPaymentGateForDispatchedOrder: true },
        );
      }

      return order.delivery.id;
    }),
  );

  await safeAudit({
    userId: customerId,
    action: 'DELIVERY_CUSTOMER_CONFIRMED',
    entity: 'Delivery',
    entityId: deliveryId,
    detail: `orderId=${orderId}, status=COLLECTED`,
    ipAddress: ip,
  });

  return getCustomerOrderById(orderId, customerId);
}

export async function listDriverDeliveries(driverId: number): Promise<DriverDeliveryItem[]> {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const rows = await prisma.delivery.findMany({
    where: {
      driverId,
      status: { not: 'CANCELLED' },
      order: { fulfilmentMethod: 'FARM_DELIVERY' },
      OR: [
        { status: { in: ['ASSIGNED', 'ON_ROUTE', 'PROBLEM'] } },
        { status: { in: ['DELIVERED', 'COLLECTED', 'HANDED_TO_CARRIER'] }, completedAt: { gte: thirtyDaysAgo } },
        { status: 'HANDED_TO_CARRIER', dispatchedAt: { gte: thirtyDaysAgo } },
      ],
    },
    include: DISPATCH_INCLUDE,
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
  });
  return rows.map(toDriverItem);
}

export async function getDriverDeliveryById(deliveryId: number, driverId: number): Promise<DriverDeliveryItem> {
  const row = await prisma.delivery.findUnique({
    where: { id: deliveryId },
    include: DISPATCH_INCLUDE,
  });
  if (!row || row.driverId !== driverId || row.status === 'CANCELLED' || row.order.fulfilmentMethod !== 'FARM_DELIVERY') {
    throw notFound('Delivery not found.');
  }
  return toDriverItem(row);
}
