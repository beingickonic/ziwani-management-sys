import type {
  CreateDeliveryZoneInput,
  CreateOrderInput,
  DeliveryZoneItem,
  OrderDetail,
  OrderListQuery,
  OrderSummary,
  PaginatedResult,
  RecordInPersonPaymentInput,
  RejectOrderPaymentInput,
  ReportMpesaPaymentInput,
  UpdateDeliveryZoneInput,
  UpdateOrderStatusInput,
  VerifyOrderPaymentInput,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toOrdersQuery(q: Partial<OrderListQuery>): string {
  const params = new URLSearchParams();
  if (q.status) params.set('status', q.status);
  if (q.paymentStatus) params.set('paymentStatus', q.paymentStatus);
  if (q.fulfilmentMethod) params.set('fulfilmentMethod', q.fulfilmentMethod);
  if (q.paymentReported !== undefined) params.set('paymentReported', String(q.paymentReported));
  if (q.search) params.set('search', q.search);
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const ordersService = {
  listDeliveryZones: () =>
    api<{ zones: DeliveryZoneItem[] }>('/api/delivery-zones').then((r) => r.zones),
  createDeliveryZone: (input: CreateDeliveryZoneInput) =>
    api<{ zone: DeliveryZoneItem }>('/api/delivery-zones', {
      method: 'POST',
      body: input,
    }).then((r) => r.zone),
  updateDeliveryZone: (id: number, input: UpdateDeliveryZoneInput) =>
    api<{ zone: DeliveryZoneItem }>(`/api/delivery-zones/${id}`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.zone),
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
  confirmDelivery: (id: number) =>
    api<{ order: OrderDetail }>(`/api/orders/mine/${id}/confirm-delivery`, {
      method: 'POST',
      body: {},
    }).then((r) => r.order),
  // Internal (ADMIN, MANAGER, DISPATCHER)
  listInternal: (query: Partial<OrderListQuery> = {}) =>
    api<PaginatedResult<OrderSummary>>(`/api/orders${toOrdersQuery(query)}`),
  getInternal: (id: number) =>
    api<{ order: OrderDetail }>(`/api/orders/${id}`).then((r) => r.order),
  transitionStatus: (id: number, input: UpdateOrderStatusInput) =>
    api<{ order: OrderDetail }>(`/api/orders/${id}/status`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.order),
  verifyPayment: (id: number, paymentId: number, input: VerifyOrderPaymentInput = {}) =>
    api<{ order: OrderDetail; deduplicated: boolean }>(`/api/orders/${id}/payments/${paymentId}/verify`, {
      method: 'POST',
      body: input,
    }),
  rejectPayment: (id: number, paymentId: number, input: RejectOrderPaymentInput) =>
    api<{ order: OrderDetail }>(`/api/orders/${id}/payments/${paymentId}/reject`, {
      method: 'POST',
      body: input,
    }).then((r) => r.order),
  recordInPersonPayment: (id: number, input: RecordInPersonPaymentInput) =>
    api<{ order: OrderDetail; deduplicated: boolean }>(`/api/orders/${id}/payments`, {
      method: 'POST',
      body: input,
    }),
};
