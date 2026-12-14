import { createHouseSchema, houseListQuerySchema, houseStatusSchema, updateHouseSchema } from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  changeHouseStatus,
  createHouse,
  getHouseById,
  getHouseFlocks,
  getHouseHistory,
  listHouses,
  updateHouse,
} from '../services/houseService';

export const housesRouter = Router();

housesRouter.use(requireAuth);

const idParam = z.coerce.number().int().positive('Invalid house ID.');

housesRouter.get(
  '/',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = houseListQuerySchema.parse(req.query);
    res.json(await listHouses(query));
  }),
);

housesRouter.post(
  '/',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createHouseSchema.parse(req.body);
    const house = await createHouse(input, req.auth!.user.id, req.ip);
    res.status(201).json({ house });
  }),
);

housesRouter.get(
  '/:id',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const house = await getHouseById(idParam.parse(req.params.id));
    res.json({ house });
  }),
);

housesRouter.patch(
  '/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = updateHouseSchema.parse(req.body);
    const house = await updateHouse(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ house });
  }),
);

housesRouter.patch(
  '/:id/status',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const { status } = houseStatusSchema.parse(req.body);
    const house = await changeHouseStatus(idParam.parse(req.params.id), status, req.auth!.user.id, req.ip);
    res.json({ house });
  }),
);

housesRouter.get(
  '/:id/flocks',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const flocks = await getHouseFlocks(idParam.parse(req.params.id));
    res.json({ flocks });
  }),
);

housesRouter.get(
  '/:id/history',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const history = await getHouseHistory(idParam.parse(req.params.id));
    res.json({ history });
  }),
);
