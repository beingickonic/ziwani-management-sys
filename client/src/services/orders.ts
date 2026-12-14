import type {
  CreateOrderInput,
  DeliveryZoneItem,
  OrderDetail,
  OrderListQuery,
  OrderSummary,
  PaginatedResult,
  ReportMpesaPaymentInput,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toOrdersQuery(q: Partial<OrderListQuery>): string {
  const params = new URLSearchParams();
  if (q.status) params.set('status', q.status);
  if (q.paymentStatus) params.set('paymentStatus', q.paymentStatus);
  if (q.fulfilmentMethod) params.set('fulfilmentMethod', q.fulfilmentMethod);
  if (q.search) params.set('search', q.search);
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const ordersService = {
  listDeliveryZones: () =>
    api<{ zones: DeliveryZoneItem[] }>('/api/delivery-zones').then((r) => r.zones),
  checkout: (input: CreateOrderInput) =>
    api<{ order: OrderDetail; deduplicated: boolean }>('/api/orders', {
      method: 'POST',
      body: input,
    }),
  listMine: (query: Partial<OrderListQuery> = {}) =>
    api<PaginatedResult<OrderSummary>>(`/api/orders/mine${toOrdersQuery(query)}`),
  getMine: (id: number) =>
    api<{ order: OrderDetail }>(`/api/orders/mine/${id}`).then((r) => r.order),
  cancelMine: (id: number, reason: string) =>
    api<{ order: OrderDetail }>(`/api/orders/mine/${id}/cancel`, {
      method: 'POST',
      body: { reason },
    }).then((r) => r.order),
  reportPayment: (id: number, input: ReportMpesaPaymentInput) =>
    api<{ order: OrderDetail; deduplicated: boolean }>(`/api/orders/mine/${id}/report-payment`, {
      method: 'POST',
      body: input,
    }),
};
