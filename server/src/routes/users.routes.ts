import { Router } from 'express';
import { rejectCustomerSchema, resetPasswordSchema } from '@ziwani/shared';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { adminResetPassword, approveCustomer, listPendingCustomers, rejectCustomer } from '../services/users.service';

export const usersRouter = Router();

usersRouter.use(requireAuth, requireRole('ADMIN'));

const idParam = z.coerce.number().int().positive();

usersRouter.get(
  '/pending-customers',
  asyncHandler(async (_req, res) => {
    res.json({ customers: await listPendingCustomers() });
  }),
);

usersRouter.post(
  '/:id/approve',
  asyncHandler(async (req, res) => {
    await approveCustomer(idParam.parse(req.params.id), req.auth!.user.id, req.ip);
    res.status(204).end();
  }),
);

usersRouter.post(
  '/:id/reject',
  asyncHandler(async (req, res) => {
    const { reason } = rejectCustomerSchema.parse(req.body ?? {});
    await rejectCustomer(idParam.parse(req.params.id), req.auth!.user.id, reason, req.ip);
    res.status(204).end();
  }),
);

usersRouter.post(
  '/:id/reset-password',
  asyncHandler(async (req, res) => {
    const { newPassword } = resetPasswordSchema.parse(req.body);
    await adminResetPassword(idParam.parse(req.params.id), newPassword, req.auth!.user.id, req.ip);
    res.status(204).end();
  }),
);
