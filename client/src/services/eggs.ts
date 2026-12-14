import type {
  CreateEggCollectionInput,
  CreateEggPackagingInput,
  EggCollectionItem,
  EggCollectionListQuery,
  EggPackagingUnitItem,
  EggSummary,
  EggSummaryQuery,
  PaginatedResult,
  UpdateEggCollectionInput,
  UpdateEggPackagingInput,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toCollectionQuery(q: Partial<EggCollectionListQuery>): string {
  const params = new URLSearchParams();
  if (q.search) params.set('search', q.search);
  if (q.flockId) params.set('flockId', String(q.flockId));
  if (q.houseId) params.set('houseId', String(q.houseId));
  if (q.from) params.set('from', q.from);
  if (q.to) params.set('to', q.to);
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const s = params.toString();
  return s ? `?${s}` : '';
}

function toSummaryQuery(q: Partial<EggSummaryQuery>): string {
  const params = new URLSearchParams();
  if (q.days) params.set('days', String(q.days));
  if (q.flockId) params.set('flockId', String(q.flockId));
  if (q.houseId) params.set('houseId', String(q.houseId));
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const eggsService = {
  listCollections: (query: Partial<EggCollectionListQuery> = {}) =>
    api<PaginatedResult<EggCollectionItem>>(`/api/eggs/collections${toCollectionQuery(query)}`),
  getCollection: (id: number) =>
    api<{ collection: EggCollectionItem }>(`/api/eggs/collections/${id}`).then((r) => r.collection),
  createCollection: (input: CreateEggCollectionInput) =>
    api<{ collection: EggCollectionItem }>('/api/eggs/collections', { method: 'POST', body: input }).then(
      (r) => r.collection,
    ),
  updateCollection: (id: number, input: UpdateEggCollectionInput) =>
    api<{ collection: EggCollectionItem }>(`/api/eggs/collections/${id}`, { method: 'PATCH', body: input }).then(
      (r) => r.collection,
    ),
  summary: (query: Partial<EggSummaryQuery> = {}) =>
    api<EggSummary>(`/api/eggs/summary${toSummaryQuery(query)}`),
  listPackaging: () => api<{ units: EggPackagingUnitItem[] }>('/api/eggs/packaging').then((r) => r.units),
  createPackaging: (input: CreateEggPackagingInput) =>
    api<{ unit: EggPackagingUnitItem }>('/api/eggs/packaging', { method: 'POST', body: input }).then((r) => r.unit),
  updatePackaging: (id: number, input: UpdateEggPackagingInput) =>
    api<{ unit: EggPackagingUnitItem }>(`/api/eggs/packaging/${id}`, { method: 'PATCH', body: input }).then(
      (r) => r.unit,
    ),
};
