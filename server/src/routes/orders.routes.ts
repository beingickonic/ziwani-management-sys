import {
  cancelOrderSchema,
  createDeliveryZoneSchema,
  createOrderSchema,
  orderListQuerySchema,
  recordInPersonPaymentSchema,
  rejectOrderPaymentSchema,
  reportMpesaPaymentSchema,
  updateDeliveryZoneSchema,
  updateOrderStatusSchema,
  verifyOrderPaymentSchema,
} from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { confirmCustomerParcelDelivery } from '../services/delivery.service';
import {
  cancelCustomerOrder,
  checkoutCustomerOrder,
  createDeliveryZone,
  expireOverdueReservations,
  getCustomerOrderById,
  getInternalOrderById,
  listCustomerOrders,
  listDeliveryZones,
  listInternalOrders,
  recordInPersonOrderPayment,
  rejectOrderPayment,
  reportCustomerMpesaPayment,
  transitionOrderStatus,
  updateDeliveryZone,
  verifyOrderPayment,
} from '../services/order.service';

export const deliveryZonesRouter = Router();
export const ordersRouter = Router();

const idParam = z.coerce.number().int().positive('Invalid ID.');

// ─── Delivery Zones ──────────────────────────────────────────────────────────

deliveryZonesRouter.use(requireAuth);

deliveryZonesRouter.get(
  '/',
  requireRole('CUSTOMER', 'ADMIN', 'MANAGER', 'DISPATCHER'),
  asyncHandler(async (req, res) => {
    const activeOnly = req.auth!.user.role === 'CUSTOMER' || req.query.activeOnly === 'true';
    res.json({ zones: await listDeliveryZones(activeOnly) });
  }),
);

deliveryZonesRouter.post(
  '/',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createDeliveryZoneSchema.parse(req.body);
    const zone = await createDeliveryZone(input, req.auth!.user.id, req.ip);
    res.status(201).json({ zone });
  }),
);

deliveryZonesRouter.patch(
  '/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateDeliveryZoneSchema.parse(req.body);
    const zone = await updateDeliveryZone(id, input, req.auth!.user.id, req.ip);
    res.json({ zone });
  }),
);

// ─── Orders ──────────────────────────────────────────────────────────────────

ordersRouter.use(requireAuth);

ordersRouter.post(
  '/',
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const input = createOrderSchema.parse(req.body);
    const result = await checkoutCustomerOrder(req.auth!.user.id, input, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

ordersRouter.get(
  '/mine',
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const query = orderListQuerySchema.parse(req.query);
    res.json(await listCustomerOrders(req.auth!.user.id, query));
  }),
);

ordersRouter.get(
  '/mine/:id',
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json({ order: await getCustomerOrderById(id, req.auth!.user.id) });
  }),
);

ordersRouter.post(
  '/mine/:id/cancel',
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = cancelOrderSchema.parse(req.body);
    res.json({ order: await cancelCustomerOrder(id, req.auth!.user.id, input, req.ip) });
  }),
);

ordersRouter.post(
  '/mine/:id/report-payment',
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = reportMpesaPaymentSchema.parse(req.body);
    const result = await reportCustomerMpesaPayment(id, req.auth!.user.id, input, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

ordersRouter.post(
  '/mine/:id/confirm-delivery',
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json({ order: await confirmCustomerParcelDelivery(id, req.auth!.user.id, req.ip) });
  }),
);

ordersRouter.post(
  '/expire-reservations',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    res.json(await expireOverdueReservations(req.auth!.user.id, req.ip));
  }),
);

ordersRouter.get(
  '/',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER'),
  asyncHandler(async (req, res) => {
    const query = orderListQuerySchema.parse(req.query);
    const maskCodes = req.auth!.user.role === 'DISPATCHER';
    res.json(await listInternalOrders(query, maskCodes));
  }),
);

ordersRouter.get(
  '/:id',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const maskCodes = req.auth!.user.role === 'DISPATCHER';
    res.json({ order: await getInternalOrderById(id, maskCodes) });
  }),
);

ordersRouter.patch(
  '/:id/status',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateOrderStatusSchema.parse(req.body);
    res.json({
      order: await transitionOrderStatus(id, input, req.auth!.user.id, req.auth!.user.role, req.ip),
    });
  }),
);

ordersRouter.post(
  '/:id/payments',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = recordInPersonPaymentSchema.parse(req.body);
    const result = await recordInPersonOrderPayment(id, input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

ordersRouter.post(
  '/:id/payments/:paymentId/verify',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const paymentId = idParam.parse(req.params.paymentId);
    const input = verifyOrderPaymentSchema.parse(req.body ?? {});
    const result = await verifyOrderPayment(id, paymentId, input, req.auth!.user.id, req.ip);
    res.json(result);
  }),
);

ordersRouter.post(
  '/:id/payments/:paymentId/reject',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const paymentId = idParam.parse(req.params.paymentId);
    const input = rejectOrderPaymentSchema.parse(req.body);
    res.json({ order: await rejectOrderPayment(id, paymentId, input, req.auth!.user.id, req.ip) });
  }),
);
