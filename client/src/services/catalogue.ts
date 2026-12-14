import type { CatalogueQuery, CustomerCatalogueItem } from '@ziwani/shared';
import { api } from '../lib/api';

function toCatalogueQuery(q: Partial<CatalogueQuery>): string {
  const params = new URLSearchParams();
  if (q.search) params.set('search', q.search);
  if (q.category) params.set('category', q.category);
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const catalogueService = {
  list: (query: Partial<CatalogueQuery> = {}) =>
    api<{ items: CustomerCatalogueItem[] }>(`/api/catalogue${toCatalogueQuery(query)}`).then((r) => r.items),
  get: (id: number) =>
    api<{ item: CustomerCatalogueItem }>(`/api/catalogue/${id}`).then((r) => r.item),
};
