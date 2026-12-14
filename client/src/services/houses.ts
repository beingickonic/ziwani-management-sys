import type {
  CreateHouseInput,
  FlockEventItem,
  FlockItem,
  HouseItem,
  HouseListQuery,
  HouseStatus,
  PaginatedResult,
  UpdateHouseInput,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toQuery(q: Partial<HouseListQuery>): string {
  const params = new URLSearchParams();
  if (q.search) params.set('search', q.search);
  if (q.status) params.set('status', q.status);
  if (q.houseType) params.set('houseType', q.houseType);
  if (q.sortBy) params.set('sortBy', q.sortBy);
  if (q.sortDir) params.set('sortDir', q.sortDir);
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const housesService = {
  list: (query: Partial<HouseListQuery> = {}) => api<PaginatedResult<HouseItem>>(`/api/houses${toQuery(query)}`),
  get: (id: number) => api<{ house: HouseItem }>(`/api/houses/${id}`).then((r) => r.house),
  create: (input: CreateHouseInput) =>
    api<{ house: HouseItem }>('/api/houses', { method: 'POST', body: input }).then((r) => r.house),
  update: (id: number, input: UpdateHouseInput) =>
    api<{ house: HouseItem }>(`/api/houses/${id}`, { method: 'PATCH', body: input }).then((r) => r.house),
  changeStatus: (id: number, status: HouseStatus) =>
    api<{ house: HouseItem }>(`/api/houses/${id}/status`, { method: 'PATCH', body: { status } }).then((r) => r.house),
  flocks: (id: number) => api<{ flocks: FlockItem[] }>(`/api/houses/${id}/flocks`).then((r) => r.flocks),
  history: (id: number) => api<{ history: FlockEventItem[] }>(`/api/houses/${id}/history`).then((r) => r.history),
};
