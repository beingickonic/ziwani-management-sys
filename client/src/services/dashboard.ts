import type { AdminDashboardSummary, FarmOverview, HealthOperationsDashboardSummary } from '@ziwani/shared';
import { api } from '../lib/api';

export const dashboardService = {
  admin: () => api<AdminDashboardSummary>('/api/dashboard/admin'),
  farmOverview: (days = 30) => api<FarmOverview>(`/api/dashboard/farm-overview?days=${days}`),
  healthOperations: (params?: { days?: number; nearExpiryDays?: number; expiringSoonDays?: number }) => {
    const sp = new URLSearchParams();
    if (params?.days !== undefined) sp.set('days', String(params.days));
    if (params?.nearExpiryDays !== undefined) sp.set('nearExpiryDays', String(params.nearExpiryDays));
    if (params?.expiringSoonDays !== undefined) sp.set('expiringSoonDays', String(params.expiringSoonDays));
    const q = sp.toString();
    return api<HealthOperationsDashboardSummary>(`/api/dashboard/health-operations${q ? `?${q}` : ''}`);
  },
};
