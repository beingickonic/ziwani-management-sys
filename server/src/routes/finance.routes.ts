import {
  createFinanceCategorySchema,
  createFinanceEntrySchema,
  financeEntryListQuerySchema,
  financeSummaryQuerySchema,
  updateFinanceCategorySchema,
  updateFinanceEntrySchema,
  voidFinanceEntrySchema,
} from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  createFinanceCategory,
  createManualFinanceEntry,
  getFinanceSummary,
  listFinanceCategories,
  listFinanceEntries,
  updateFinanceCategory,
  updateManualFinanceEntry,
  voidFinanceEntry,
} from '../services/finance.service';

export const financeRouter = Router();

const idParam = z.coerce.number().int().positive('Invalid ID.');

financeRouter.use(requireAuth);
financeRouter.use(requireRole('ADMIN', 'MANAGER'));

financeRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    res.json({ categories: await listFinanceCategories() });
  }),
);

financeRouter.post(
  '/categories',
  asyncHandler(async (req, res) => {
    const input = createFinanceCategorySchema.parse(req.body);
    const category = await createFinanceCategory(input, req.auth!.user.id, req.ip);
    res.status(201).json({ category });
  }),
);

financeRouter.patch(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateFinanceCategorySchema.parse(req.body);
    const category = await updateFinanceCategory(id, input, req.auth!.user.id, req.ip);
    res.json({ category });
  }),
);

financeRouter.get(
  '/entries',
  asyncHandler(async (req, res) => {
    const query = financeEntryListQuerySchema.parse(req.query);
    res.json(await listFinanceEntries(query));
  }),
);

financeRouter.post(
  '/entries',
  asyncHandler(async (req, res) => {
    const input = createFinanceEntrySchema.parse(req.body);
    const entry = await createManualFinanceEntry(input, req.auth!.user.id, req.ip);
    res.status(201).json({ entry });
  }),
);

financeRouter.patch(
  '/entries/:id',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateFinanceEntrySchema.parse(req.body);
    const entry = await updateManualFinanceEntry(id, input, req.auth!.user.id, req.ip);
    res.json({ entry });
  }),
);

financeRouter.post(
  '/entries/:id/void',
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = voidFinanceEntrySchema.parse(req.body);
    const entry = await voidFinanceEntry(id, input, req.auth!.user.id, req.ip);
    res.json({ entry });
  }),
);

financeRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const query = financeSummaryQuerySchema.parse(req.query);
    res.json(await getFinanceSummary(query));
  }),
);
