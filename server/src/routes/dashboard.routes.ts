import { Router } from 'express';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { getAdminDashboard } from '../services/dashboard.service';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/admin',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    res.json(await getAdminDashboard(req.auth!.user.id));
  }),
);
