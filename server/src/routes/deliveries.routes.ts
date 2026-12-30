import {
  assignDeliverySchema,
  deliveryListQuerySchema,
  failDeliverySchema,
  handToCarrierSchema,
  markCollectedSchema,
  markDeliveredSchema,
  startDeliverySchema,
} from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  assignDelivery,
  failDeliveryAttempt,
  getDeliveryById,
  getDriverDeliveryById,
  handToCarrier,
  listActiveDrivers,
  listDeliveries,
  listDriverDeliveries,
  markCollected,
  markDelivered,
  startDelivery,
} from '../services/delivery.service';

export const deliveriesRouter = Router();
export const driverRouter = Router();

const idParam = z.coerce.number().int().positive('Invalid ID.');

// ─── Dispatcher & Office Deliveries (/api/deliveries) ────────────────────────

deliveriesRouter.use(requireAuth);

deliveriesRouter.get(
  '/drivers',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER'),
  asyncHandler(async (_req, res) => {
    res.json({ drivers: await listActiveDrivers() });
  }),
);

deliveriesRouter.get(
  '/',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER'),
  asyncHandler(async (req, res) => {
    const query = deliveryListQuerySchema.parse(req.query);
    res.json(await listDeliveries(query));
  }),
);

deliveriesRouter.get(
  '/:id',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json({ delivery: await getDeliveryById(id) });
  }),
);

deliveriesRouter.post(
  '/:id/assign',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = assignDeliverySchema.parse(req.body);
    res.json({ delivery: await assignDelivery(id, input, req.auth!.user.id, req.ip) });
  }),
);

deliveriesRouter.post(
  '/:id/start',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER', 'DRIVER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = startDeliverySchema.parse(req.body ?? {});
    res.json({
      delivery: await startDelivery(id, input, req.auth!.user.id, req.auth!.user.role, req.ip),
    });
  }),
);

deliveriesRouter.post(
  '/:id/deliver',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER', 'DRIVER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = markDeliveredSchema.parse(req.body ?? {});
    res.json({
      delivery: await markDelivered(id, input, req.auth!.user.id, req.auth!.user.role, req.ip),
    });
  }),
);

deliveriesRouter.post(
  '/:id/fail',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER', 'DRIVER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = failDeliverySchema.parse(req.body);
    res.json({
      delivery: await failDeliveryAttempt(id, input, req.auth!.user.id, req.auth!.user.role, req.ip),
    });
  }),
);

deliveriesRouter.post(
  '/:id/hand-to-carrier',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER', 'DRIVER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = handToCarrierSchema.parse(req.body);
    res.json({
      delivery: await handToCarrier(id, input, req.auth!.user.id, req.auth!.user.role, req.ip),
    });
  }),
);

deliveriesRouter.post(
  '/:id/collect',
  requireRole('ADMIN', 'MANAGER', 'DISPATCHER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = markCollectedSchema.parse(req.body ?? {});
    res.json({
      delivery: await markCollected(id, input, req.auth!.user.id, req.auth!.user.role, req.ip),
    });
  }),
);

// ─── Driver Scoped Endpoints (/api/driver) ───────────────────────────────────

driverRouter.use(requireAuth, requireRole('DRIVER'));

driverRouter.get(
  '/deliveries',
  asyncHandler(async (req, res) => {
    res.json({ deliveries: await listDriverDeliveries(req.auth!.user.id) });
  }),
);

driverRouter.get(
  '/deliveries/:id',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json({ delivery: await getDriverDeliveryById(id, req.auth!.user.id) });
  }),
);
