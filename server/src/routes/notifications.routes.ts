import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth } from '../middleware/auth';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notifications.service';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

const idParam = z.coerce.number().int().positive();

notificationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await listNotifications(req.auth!.user.id));
  }),
);

notificationsRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    await markAllNotificationsRead(req.auth!.user.id);
    res.status(204).end();
  }),
);

notificationsRouter.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const notification = await markNotificationRead(idParam.parse(req.params.id), req.auth!.user.id);
    res.json({ notification });
  }),
);
