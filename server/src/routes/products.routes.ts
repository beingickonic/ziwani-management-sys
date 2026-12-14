import {
  adjustProductStockSchema,
  allocateProductStockSchema,
  catalogueQuerySchema,
  createProductSchema,
  productListQuerySchema,
  productMovementListQuerySchema,
  reverseProductMovementSchema,
  updateProductSchema,
} from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  adjustProductStock,
  allocateProductStock,
  createProduct,
  getCatalogueItemById,
  getProductById,
  getProductStockSummary,
  listCatalogue,
  listProductMovements,
  listProducts,
  reconcileProductBalances,
  reverseProductMovement,
  updateProduct,
} from '../services/product.service';

export const productsRouter = Router();
export const catalogueRouter = Router();

const idParam = z.coerce.number().int().positive('Invalid ID.');

productsRouter.use(requireAuth);

productsRouter.get(
  '/summary',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (_req, res) => {
    res.json(await getProductStockSummary());
  }),
);

productsRouter.post(
  '/reconcile',
  requireRole('ADMIN'),
  asyncHandler(async (_req, res) => {
    res.json(await reconcileProductBalances());
  }),
);

productsRouter.post(
  '/movements/:id/reverse',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = reverseProductMovementSchema.parse(req.body);
    const result = await reverseProductMovement(id, input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

productsRouter.get(
  '/',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = productListQuerySchema.parse(req.query);
    res.json({ products: await listProducts(query) });
  }),
);

productsRouter.post(
  '/',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createProductSchema.parse(req.body);
    const product = await createProduct(input, req.auth!.user.id, req.ip);
    res.status(201).json({ product });
  }),
);

productsRouter.get(
  '/:id',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json({ product: await getProductById(id) });
  }),
);

productsRouter.patch(
  '/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateProductSchema.parse(req.body);
    const product = await updateProduct(id, input, req.auth!.user.id, req.ip);
    res.json({ product });
  }),
);

productsRouter.get(
  '/:id/movements',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const query = productMovementListQuerySchema.parse(req.query);
    res.json(await listProductMovements(id, query));
  }),
);

productsRouter.post(
  '/:id/allocations',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = allocateProductStockSchema.parse(req.body);
    const result = await allocateProductStock(id, input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

productsRouter.post(
  '/:id/adjustments',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = adjustProductStockSchema.parse(req.body);
    const result = await adjustProductStock(id, input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

// ─── Customer-facing Catalogue ───────────────────────────────────────────────

catalogueRouter.use(requireAuth);

catalogueRouter.get(
  '/',
  requireRole('CUSTOMER', 'ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const query = catalogueQuerySchema.parse(req.query);
    res.json({ items: await listCatalogue(query) });
  }),
);

catalogueRouter.get(
  '/:id',
  requireRole('CUSTOMER', 'ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json({ item: await getCatalogueItemById(id) });
  }),
);
