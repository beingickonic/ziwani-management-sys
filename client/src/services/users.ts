import type {
  CreateStaffInput,
  PaginatedResult,
  PendingCustomer,
  UpdateUserInput,
  UserListItem,
  UserListQuery,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toQuery(q: Partial<UserListQuery>): string {
  const params = new URLSearchParams();
  if (q.search) params.set('search', q.search);
  if (q.role) params.set('role', q.role);
  if (q.status) params.set('status', q.status);
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const str = params.toString();
  return str ? `?${str}` : '';
}

export const usersService = {
  list: (query: Partial<UserListQuery> = {}) => api<PaginatedResult<UserListItem>>(`/api/users${toQuery(query)}`),
  createStaff: (input: CreateStaffInput) =>
    api<{ user: UserListItem }>('/api/users', { method: 'POST', body: input }).then((r) => r.user),
  update: (id: number, input: UpdateUserInput) =>
    api<{ user: UserListItem }>(`/api/users/${id}`, { method: 'PATCH', body: input }).then((r) => r.user),
  resetPassword: (id: number, newPassword: string) =>
    api<void>(`/api/users/${id}/reset-password`, { method: 'POST', body: { newPassword } }),
  pendingCustomers: () => api<{ customers: PendingCustomer[] }>('/api/users/pending-customers').then((r) => r.customers),
  approve: (id: number) => api<void>(`/api/users/${id}/approve`, { method: 'POST' }),
  reject: (id: number) => api<void>(`/api/users/${id}/reject`, { method: 'POST', body: {} }),
};
