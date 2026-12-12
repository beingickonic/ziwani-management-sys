import { Router } from 'express';
import { auditRouter } from './audit.routes';
import { authRouter } from './auth.routes';
import { dashboardRouter } from './dashboard.routes';
import { healthRouter } from './health.routes';
import { notificationsRouter } from './notifications.routes';
import { usersRouter } from './users.routes';

export const apiRouter = Router();
apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/audit-logs', auditRouter);
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/dashboard', dashboardRouter);
