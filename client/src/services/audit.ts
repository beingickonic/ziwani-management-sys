import type { AuditLogEntry, AuditLogQuery, PaginatedResult } from '@ziwani/shared';
import { api } from '../lib/api';

function toQuery(q: Partial<AuditLogQuery>): string {
  const params = new URLSearchParams();
  if (q.action) params.set('action', q.action);
  if (q.entity) params.set('entity', q.entity);
  if (q.userId) params.set('userId', String(q.userId));
  if (q.from) params.set('from', q.from);
  if (q.to) params.set('to', q.to);
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const str = params.toString();
  return str ? `?${str}` : '';
}

export const auditService = {
  list: (query: Partial<AuditLogQuery> = {}) => api<PaginatedResult<AuditLogEntry>>(`/api/audit-logs${toQuery(query)}`),
};
