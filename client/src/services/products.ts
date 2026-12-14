import type {
  AdjustProductStockInput,
  AllocateProductStockInput,
  CreateProductInput,
  PaginatedResult,
  ProductAllocationMovementItem,
  ProductItem,
  ProductListQuery,
  ProductMovementListQuery,
  ProductReconciliationReport,
  ProductStockSummary,
  ReverseProductMovementInput,
  UpdateProductInput,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toProductListQuery(q: Partial<ProductListQuery>): string {
  const params = new URLSearchParams();
  if (q.search) params.set('search', q.search);
  if (q.category) params.set('category', q.category);
  if (q.isActive !== undefined) params.set('isActive', String(q.isActive));
  if (q.isCustomerVisible !== undefined) params.set('isCustomerVisible', String(q.isCustomerVisible));
  const s = params.toString();
  return s ? `?${s}` : '';
}

function toMovementQuery(q: Partial<ProductMovementListQuery>): string {
  const params = new URLSearchParams();
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const productsService = {
  list: (query: Partial<ProductListQuery> = {}) =>
    api<{ products: ProductItem[] }>(`/api/products${toProductListQuery(query)}`).then((r) => r.products),
  summary: () => api<ProductStockSummary>('/api/products/summary'),
  get: (id: number) => api<{ product: ProductItem }>(`/api/products/${id}`).then((r) => r.product),
  create: (input: CreateProductInput) =>
    api<{ product: ProductItem }>('/api/products', { method: 'POST', body: input }).then((r) => r.product),
  update: (id: number, input: Partial<UpdateProductInput>) =>
    api<{ product: ProductItem }>(`/api/products/${id}`, { method: 'PATCH', body: input }).then((r) => r.product),
  listMovements: (productId: number, query: Partial<ProductMovementListQuery> = {}) =>
    api<PaginatedResult<ProductAllocationMovementItem>>(
      `/api/products/${productId}/movements${toMovementQuery(query)}`,
    ),
  allocate: (productId: number, input: AllocateProductStockInput) =>
    api<{ movement: ProductAllocationMovementItem; deduplicated: boolean }>(
      `/api/products/${productId}/allocations`,
      { method: 'POST', body: input },
    ),
  adjust: (productId: number, input: AdjustProductStockInput) =>
    api<{ movement: ProductAllocationMovementItem; deduplicated: boolean }>(
      `/api/products/${productId}/adjustments`,
      { method: 'POST', body: input },
    ),
  reverseMovement: (movementId: number, input: ReverseProductMovementInput) =>
    api<{ movement: ProductAllocationMovementItem; deduplicated: boolean }>(
      `/api/products/movements/${movementId}/reverse`,
      { method: 'POST', body: input },
    ),
  reconcile: () => api<ProductReconciliationReport>('/api/products/reconcile', { method: 'POST', body: {} }),
};
