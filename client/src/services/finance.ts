import type {
  CreateFinanceCategoryInput,
  CreateFinanceEntryInput,
  FinanceCategoryRecord,
  FinanceEntryListQuery,
  FinanceEntryRecord,
  FinanceSummaryQuery,
  FinanceSummaryResponse,
  PaginatedResult,
  UpdateFinanceCategoryInput,
  UpdateFinanceEntryInput,
  VoidFinanceEntryInput,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export const financeService = {
  listCategories: () => api<{ categories: FinanceCategoryRecord[] }>('/api/finance/categories').then((r) => r.categories),
  createCategory: (input: CreateFinanceCategoryInput) =>
    api<{ category: FinanceCategoryRecord }>('/api/finance/categories', { method: 'POST', body: input }).then(
      (r) => r.category,
    ),
  updateCategory: (id: number, input: UpdateFinanceCategoryInput) =>
    api<{ category: FinanceCategoryRecord }>(`/api/finance/categories/${id}`, { method: 'PATCH', body: input }).then(
      (r) => r.category,
    ),
  listEntries: (query: Partial<FinanceEntryListQuery> = {}) =>
    api<PaginatedResult<FinanceEntryRecord>>(`/api/finance/entries${toQueryString(query)}`),
  createEntry: (input: CreateFinanceEntryInput) =>
    api<{ entry: FinanceEntryRecord }>('/api/finance/entries', { method: 'POST', body: input }).then((r) => r.entry),
  updateEntry: (id: number, input: UpdateFinanceEntryInput) =>
    api<{ entry: FinanceEntryRecord }>(`/api/finance/entries/${id}`, { method: 'PATCH', body: input }).then(
      (r) => r.entry,
    ),
  voidEntry: (id: number, input: VoidFinanceEntryInput) =>
    api<{ entry: FinanceEntryRecord }>(`/api/finance/entries/${id}/void`, { method: 'POST', body: input }).then(
      (r) => r.entry,
    ),
  getSummary: (query: Partial<FinanceSummaryQuery> = {}) =>
    api<FinanceSummaryResponse>(`/api/finance/summary${toQueryString(query)}`),
};
