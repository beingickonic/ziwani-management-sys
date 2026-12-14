import {
  createEggCollectionSchema,
  createEggPackagingSchema,
  eggCollectionListQuerySchema,
  eggSummaryQuerySchema,
  updateEggCollectionSchema,
  updateEggPackagingSchema,
} from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  createEggCollection,
  createPackagingUnit,
  getEggCollectionById,
  getEggSummary,
  listEggCollections,
  listPackagingUnits,
  updateEggCollection,
  updatePackagingUnit,
} from '../services/eggs.service';

export const eggsRouter = Router();

eggsRouter.use(requireAuth);

const idParam = z.coerce.number().int().positive('Invalid ID.');

eggsRouter.get(
  '/collections',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = eggCollectionListQuerySchema.parse(req.query);
    res.json(await listEggCollections(query));
  }),
);

eggsRouter.post(
  '/collections',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createEggCollectionSchema.parse(req.body);
    const collection = await createEggCollection(input, req.auth!.user.id, req.ip);
    res.status(201).json({ collection });
  }),
);

eggsRouter.get(
  '/collections/:id',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const collection = await getEggCollectionById(idParam.parse(req.params.id));
    res.json({ collection });
  }),
);

eggsRouter.patch(
  '/collections/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = updateEggCollectionSchema.parse(req.body);
    const collection = await updateEggCollection(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ collection });
  }),
);

eggsRouter.get(
  '/summary',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = eggSummaryQuerySchema.parse(req.query);
    res.json(await getEggSummary(query));
  }),
);

eggsRouter.get(
  '/packaging',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    res.json({ units: await listPackagingUnits() });
  }),
);

eggsRouter.post(
  '/packaging',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const input = createEggPackagingSchema.parse(req.body);
    const unit = await createPackagingUnit(input, req.auth!.user.id, req.ip);
    res.status(201).json({ unit });
  }),
);

eggsRouter.patch(
  '/packaging/:id',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const input = updateEggPackagingSchema.parse(req.body);
    const unit = await updatePackagingUnit(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ unit });
  }),
);
