import type { AdminDashboardSummary } from '@ziwani/shared';
import { api } from '../lib/api';

export const dashboardService = {
  admin: () => api<AdminDashboardSummary>('/api/dashboard/admin'),
};
