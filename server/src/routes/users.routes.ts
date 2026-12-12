import { Router } from 'express';
import {
  createStaffSchema,
  rejectCustomerSchema,
  resetPasswordSchema,
  updateUserSchema,
  userListQuerySchema,
} from '@ziwani/shared';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  adminResetPassword,
  approveCustomer,
  createStaffUser,
  getUserById,
  listPendingCustomers,
  listUsers,
  rejectCustomer,
  updateUser,
} from '../services/users.service';

export const usersRouter = Router();

usersRouter.use(requireAuth, requireRole('ADMIN'));

const idParam = z.coerce.number().int().positive();

usersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = userListQuerySchema.parse(req.query);
    res.json(await listUsers(query));
  }),
);

usersRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = createStaffSchema.parse(req.body);
    const user = await createStaffUser(input, req.auth!.user.id, req.ip);
    res.status(201).json({ user });
  }),
);

usersRouter.get(
  '/pending-customers',
  asyncHandler(async (_req, res) => {
    res.json({ customers: await listPendingCustomers() });
  }),
);

usersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json({ user: await getUserById(idParam.parse(req.params.id)) });
  }),
);

usersRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const input = updateUserSchema.parse(req.body);
    const user = await updateUser(idParam.parse(req.params.id), input, req.auth!.user.id, req.ip);
    res.json({ user });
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
