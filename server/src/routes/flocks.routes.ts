import {
  closeFlockSchema,
  createFlockSchema,
  flockListQuerySchema,
  recordAdditionSchema,
  recordAdjustmentSchema,
  recordMortalitySchema,
  transferFlockSchema,
  updateFlockSchema,
} from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  closeFlock,
  createFlock,
  getFlockById,
  getFlockEvents,
  listFlocks,
  recordFlockAddition,
  recordFlockAdjustment,
  recordFlockMortality,
  transferFlock,
  updateFlock,
} from '../services/flockService';

export const flocksRouter = Router();

flocksRouter.use(requireAuth);

const idParam = z.coerce.number().int().positive('Invalid flock ID.');

flocksRouter.get(
  '/',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = flockListQuerySchema.parse(req.query);
    res.json(await listFlocks(query));
  }),
);

flocksRouter.post(
  '/',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createFlockSchema.parse(req.body);
    const flock = await createFlock(input, req.auth!.user.id, req.ip);
    res.status(201).json({ flock });
  }),
);

flocksRouter.get(
  '/:id',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const flock = await getFlockById(idParam.parse(req.params.id));
    res.json({ flock });
  }),
);

flocksRouter.patch(
  '/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = updateFlockSchema.parse(req.body);
    const flock = await updateFlock(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ flock });
  }),
);

flocksRouter.get(
  '/:id/events',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const events = await getFlockEvents(idParam.parse(req.params.id));
    res.json({ events });
  }),
);

flocksRouter.post(
  '/:id/transfer',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = transferFlockSchema.parse(req.body);
    const flock = await transferFlock(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ flock });
  }),
);

flocksRouter.post(
  '/:id/close',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = closeFlockSchema.parse(req.body);
    const flock = await closeFlock(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ flock });
  }),
);

flocksRouter.post(
  '/:id/mortality',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = recordMortalitySchema.parse(req.body);
    const flock = await recordFlockMortality(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ flock });
  }),
);

flocksRouter.post(
  '/:id/additions',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = recordAdditionSchema.parse(req.body);
    const flock = await recordFlockAddition(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ flock });
  }),
);

flocksRouter.post(
  '/:id/adjustments',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = recordAdjustmentSchema.parse(req.body);
    const flock = await recordFlockAdjustment(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ flock });
  }),
);
