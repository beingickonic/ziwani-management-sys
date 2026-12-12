import type { PendingCustomer } from '@ziwani/shared';
import { api } from '../lib/api';

export const usersService = {
  pendingCustomers: () => api<{ customers: PendingCustomer[] }>('/api/users/pending-customers').then((r) => r.customers),
  approve: (id: number) => api<void>(`/api/users/${id}/approve`, { method: 'POST' }),
  reject: (id: number) => api<void>(`/api/users/${id}/reject`, { method: 'POST', body: {} }),
};
