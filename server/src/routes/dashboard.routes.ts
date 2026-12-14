import { farmOverviewQuerySchema, healthOperationsDashboardQuerySchema } from '@ziwani/shared';
import { Router } from 'express';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { getAdminDashboard, getFarmOverview, getHealthOperationsDashboard } from '../services/dashboard.service';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/admin',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    res.json(await getAdminDashboard(req.auth!.user.id));
  }),
);

dashboardRouter.get(
  '/farm-overview',
  requireAuth,
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = farmOverviewQuerySchema.parse(req.query);
    res.json(await getFarmOverview(query));
  }),
);

dashboardRouter.get(
  '/health-operations',
  requireAuth,
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = healthOperationsDashboardQuerySchema.parse(req.query);
    res.json(await getHealthOperationsDashboard(query, req.auth!.user.role));
  }),
);
