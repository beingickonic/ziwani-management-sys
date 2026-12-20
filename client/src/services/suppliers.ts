import type {
  CreateSupplierDeliveryInput,
  CreateSupplierInput,
  CreateSupplierPaymentInput,
  PaginatedResult,
  SupplierDeliveryRecord,
  SupplierDetail,
  SupplierListQuery,
  SupplierPaymentRecord,
  SupplierStatementQuery,
  SupplierStatementResponse,
  SupplierSummary,
  UpdateSupplierDeliveryInput,
  UpdateSupplierInput,
  VoidSupplierRecordInput,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toQuery(q: Partial<SupplierListQuery>): string {
  const params = new URLSearchParams();
  if (q.search) params.set('search', q.search);
  if (q.category) params.set('category', q.category);
  if (q.isActive !== undefined) params.set('isActive', String(q.isActive));
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const str = params.toString();
  return str ? `?${str}` : '';
}

function toStatementQuery(q: SupplierStatementQuery): string {
  const params = new URLSearchParams();
  if (q.from) params.set('from', q.from);
  if (q.to) params.set('to', q.to);
  const str = params.toString();
  return str ? `?${str}` : '';
}

export const suppliersService = {
  list: (query: Partial<SupplierListQuery> = {}) =>
    api<PaginatedResult<SupplierSummary>>(`/api/suppliers${toQuery(query)}`),
  get: (id: number) =>
    api<{ supplier: SupplierDetail }>(`/api/suppliers/${id}`).then((r) => r.supplier),
  create: (input: CreateSupplierInput) =>
    api<{ supplier: SupplierDetail }>('/api/suppliers', {
      method: 'POST',
      body: input,
    }).then((r) => r.supplier),
  update: (id: number, input: UpdateSupplierInput) =>
    api<{ supplier: SupplierDetail }>(`/api/suppliers/${id}`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.supplier),
  deactivate: (id: number) =>
    api<{ supplier: SupplierDetail }>(`/api/suppliers/${id}/deactivate`, {
      method: 'POST',
      body: {},
    }).then((r) => r.supplier),
  reactivate: (id: number) =>
    api<{ supplier: SupplierDetail }>(`/api/suppliers/${id}/reactivate`, {
      method: 'POST',
      body: {},
    }).then((r) => r.supplier),
  listDeliveries: (id: number, includeVoided = true) =>
    api<{ deliveries: SupplierDeliveryRecord[] }>(
      `/api/suppliers/${id}/deliveries?includeVoided=${String(includeVoided)}`,
    ).then((r) => r.deliveries),
  createDelivery: (id: number, input: CreateSupplierDeliveryInput) =>
    api<{ delivery: SupplierDeliveryRecord }>(`/api/suppliers/${id}/deliveries`, {
      method: 'POST',
      body: input,
    }).then((r) => r.delivery),
  updateDelivery: (id: number, deliveryId: number, input: UpdateSupplierDeliveryInput) =>
    api<{ delivery: SupplierDeliveryRecord }>(`/api/suppliers/${id}/deliveries/${deliveryId}`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.delivery),
  voidDelivery: (id: number, deliveryId: number, input: VoidSupplierRecordInput) =>
    api<{ delivery: SupplierDeliveryRecord }>(`/api/suppliers/${id}/deliveries/${deliveryId}/void`, {
      method: 'POST',
      body: input,
    }).then((r) => r.delivery),
  listPayments: (id: number, includeVoided = true) =>
    api<{ payments: SupplierPaymentRecord[] }>(
      `/api/suppliers/${id}/payments?includeVoided=${String(includeVoided)}`,
    ).then((r) => r.payments),
  createPayment: (id: number, input: CreateSupplierPaymentInput) =>
    api<{ payment: SupplierPaymentRecord }>(`/api/suppliers/${id}/payments`, {
      method: 'POST',
      body: input,
    }).then((r) => r.payment),
  voidPayment: (id: number, paymentId: number, input: VoidSupplierRecordInput) =>
    api<{ payment: SupplierPaymentRecord }>(`/api/suppliers/${id}/payments/${paymentId}/void`, {
      method: 'POST',
      body: input,
    }).then((r) => r.payment),
  getStatement: (id: number, query: SupplierStatementQuery) =>
    api<SupplierStatementResponse>(`/api/suppliers/${id}/statement${toStatementQuery(query)}`),
  downloadStatementCsv: async (id: number, query: SupplierStatementQuery, filename: string) => {
    const url = `/api/suppliers/${id}/statement.csv${toStatementQuery(query)}`;
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      let msg = 'Could not export statement CSV.';
      try {
        const body = (await res.json()) as { error?: string };
        if (body.error) msg = body.error;
      } catch {
        // Keep fallback error
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(objUrl);
  },
};
