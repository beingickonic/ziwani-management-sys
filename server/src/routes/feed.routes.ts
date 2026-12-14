import {
  createFeedTypeSchema,
  feedMovementListQuerySchema,
  feedSummaryQuerySchema,
  recordFeedAdjustmentSchema,
  recordFeedIssueSchema,
  recordFeedReceiptSchema,
  reverseFeedMovementSchema,
  updateFeedTypeSchema,
} from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  createFeedType,
  getFeedSummary,
  getFeedTypeById,
  listFeedMovements,
  listFeedTypes,
  recordFeedAdjustment,
  recordFeedIssue,
  recordFeedReceipt,
  reverseFeedMovement,
  updateFeedType,
} from '../services/feed.service';

export const feedRouter = Router();

feedRouter.use(requireAuth);

const idParam = z.coerce.number().int().positive('Invalid ID.');

feedRouter.get(
  '/types',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (_req, res) => {
    res.json({ feedTypes: await listFeedTypes() });
  }),
);

feedRouter.get(
  '/types/:id',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    res.json({ feedType: await getFeedTypeById(idParam.parse(req.params.id)) });
  }),
);

feedRouter.post(
  '/types',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createFeedTypeSchema.parse(req.body);
    const feedType = await createFeedType(input, req.auth!.user.id, req.ip);
    res.status(201).json({ feedType });
  }),
);

feedRouter.patch(
  '/types/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = updateFeedTypeSchema.parse(req.body);
    const feedType = await updateFeedType(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ feedType });
  }),
);

feedRouter.post(
  '/receipts',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = recordFeedReceiptSchema.parse(req.body);
    const result = await recordFeedReceipt(input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

feedRouter.post(
  '/issues',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = recordFeedIssueSchema.parse(req.body);
    const result = await recordFeedIssue(input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

feedRouter.post(
  '/adjustments',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = recordFeedAdjustmentSchema.parse(req.body);
    const result = await recordFeedAdjustment(input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

feedRouter.post(
  '/movements/:id/reverse',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = reverseFeedMovementSchema.parse(req.body);
    const result = await reverseFeedMovement(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

feedRouter.get(
  '/movements',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = feedMovementListQuerySchema.parse(req.query);
    res.json(await listFeedMovements(query));
  }),
);

feedRouter.get(
  '/summary',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = feedSummaryQuerySchema.parse(req.query);
    res.json(await getFeedSummary(query));
  }),
);
