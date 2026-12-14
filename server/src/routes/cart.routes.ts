import { cartUpsertItemSchema } from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  clearCustomerCart,
  getCustomerCart,
  removeCustomerCartItem,
  upsertCustomerCartItem,
} from '../services/cart.service';

export const cartRouter = Router();

const productIdParam = z.coerce.number().int().positive('Invalid product ID.');

cartRouter.use(requireAuth, requireRole('CUSTOMER'));

cartRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ cart: await getCustomerCart(req.auth!.user.id) });
  }),
);

cartRouter.put(
  '/items',
  asyncHandler(async (req, res) => {
    const input = cartUpsertItemSchema.parse(req.body);
    res.json({ cart: await upsertCustomerCartItem(req.auth!.user.id, input) });
  }),
);

cartRouter.delete(
  '/items/:productId',
  asyncHandler(async (req, res) => {
    const productId = productIdParam.parse(req.params.productId);
    res.json({ cart: await removeCustomerCartItem(req.auth!.user.id, productId) });
  }),
);

cartRouter.delete(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ cart: await clearCustomerCart(req.auth!.user.id) });
  }),
);
