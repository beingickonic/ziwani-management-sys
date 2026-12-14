import type {
  CloseFlockInput,
  CreateFlockInput,
  FlockEventItem,
  FlockItem,
  FlockListQuery,
  PaginatedResult,
  RecordAdditionInput,
  RecordAdjustmentInput,
  RecordMortalityInput,
  TransferFlockInput,
  UpdateFlockInput,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toQuery(q: Partial<FlockListQuery>): string {
  const params = new URLSearchParams();
  if (q.search) params.set('search', q.search);
  if (q.status) params.set('status', q.status);
  if (q.poultryType) params.set('poultryType', q.poultryType);
  if (q.purpose) params.set('purpose', q.purpose);
  if (q.houseId) params.set('houseId', String(q.houseId));
  if (q.sortBy) params.set('sortBy', q.sortBy);
  if (q.sortDir) params.set('sortDir', q.sortDir);
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const flocksService = {
  list: (query: Partial<FlockListQuery> = {}) => api<PaginatedResult<FlockItem>>(`/api/flocks${toQuery(query)}`),
  get: (id: number) => api<{ flock: FlockItem }>(`/api/flocks/${id}`).then((r) => r.flock),
  create: (input: CreateFlockInput) =>
    api<{ flock: FlockItem }>('/api/flocks', { method: 'POST', body: input }).then((r) => r.flock),
  update: (id: number, input: UpdateFlockInput) =>
    api<{ flock: FlockItem }>(`/api/flocks/${id}`, { method: 'PATCH', body: input }).then((r) => r.flock),
  events: (id: number) => api<{ events: FlockEventItem[] }>(`/api/flocks/${id}/events`).then((r) => r.events),
  transfer: (id: number, input: TransferFlockInput) =>
    api<{ flock: FlockItem }>(`/api/flocks/${id}/transfer`, { method: 'POST', body: input }).then((r) => r.flock),
  close: (id: number, input: CloseFlockInput) =>
    api<{ flock: FlockItem }>(`/api/flocks/${id}/close`, { method: 'POST', body: input }).then((r) => r.flock),
  recordMortality: (id: number, input: RecordMortalityInput) =>
    api<{ flock: FlockItem }>(`/api/flocks/${id}/mortality`, { method: 'POST', body: input }).then((r) => r.flock),
  recordAddition: (id: number, input: RecordAdditionInput) =>
    api<{ flock: FlockItem }>(`/api/flocks/${id}/additions`, { method: 'POST', body: input }).then((r) => r.flock),
  recordAdjustment: (id: number, input: RecordAdjustmentInput) =>
    api<{ flock: FlockItem }>(`/api/flocks/${id}/adjustments`, { method: 'POST', body: input }).then((r) => r.flock),
};
