import { auditLogQuerySchema } from '@ziwani/shared';
import { Router } from 'express';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { listAuditLogs } from '../services/audit.service';

export const auditRouter = Router();

auditRouter.use(requireAuth, requireRole('ADMIN'));

auditRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = auditLogQuerySchema.parse(req.query);
    res.json(await listAuditLogs(query));
  }),
);
