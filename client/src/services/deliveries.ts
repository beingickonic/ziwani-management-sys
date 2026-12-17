import type {
  ActiveDriverOption,
  AssignDeliveryInput,
  DeliveryListQuery,
  DispatchDeliveryItem,
  FailDeliveryInput,
  HandToCarrierInput,
  MarkCollectedInput,
  MarkDeliveredInput,
  PaginatedResult,
  StartDeliveryInput,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toQuery(q: Partial<DeliveryListQuery>): string {
  const params = new URLSearchParams();
  if (q.tab) params.set('tab', q.tab);
  if (q.status) params.set('status', q.status);
  if (q.deliveryMode) params.set('deliveryMode', q.deliveryMode);
  if (q.zoneId) params.set('zoneId', String(q.zoneId));
  if (q.driverId) params.set('driverId', String(q.driverId));
  if (q.date) params.set('date', q.date);
  if (q.stale !== undefined) params.set('stale', String(q.stale));
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  const str = params.toString();
  return str ? `?${str}` : '';
}

export const deliveriesService = {
  list: (query: Partial<DeliveryListQuery> = {}) =>
    api<PaginatedResult<DispatchDeliveryItem>>(`/api/deliveries${toQuery(query)}`),
  listDrivers: () =>
    api<{ drivers: ActiveDriverOption[] }>('/api/deliveries/drivers').then((r) => r.drivers),
  assign: (id: number, input: AssignDeliveryInput) =>
    api<{ delivery: DispatchDeliveryItem }>(`/api/deliveries/${id}/assign`, {
      method: 'POST',
      body: input,
    }).then((r) => r.delivery),
  start: (id: number, input: StartDeliveryInput = {}) =>
    api<{ delivery: DispatchDeliveryItem }>(`/api/deliveries/${id}/start`, {
      method: 'POST',
      body: input,
    }).then((r) => r.delivery),
  deliver: (id: number, input: MarkDeliveredInput = {}) =>
    api<{ delivery: DispatchDeliveryItem }>(`/api/deliveries/${id}/deliver`, {
      method: 'POST',
      body: input,
    }).then((r) => r.delivery),
  fail: (id: number, input: FailDeliveryInput) =>
    api<{ delivery: DispatchDeliveryItem }>(`/api/deliveries/${id}/fail`, {
      method: 'POST',
      body: input,
    }).then((r) => r.delivery),
  handToCarrier: (id: number, input: HandToCarrierInput) =>
    api<{ delivery: DispatchDeliveryItem }>(`/api/deliveries/${id}/hand-to-carrier`, {
      method: 'POST',
      body: input,
    }).then((r) => r.delivery),
  collect: (id: number, input: MarkCollectedInput = {}) =>
    api<{ delivery: DispatchDeliveryItem }>(`/api/deliveries/${id}/collect`, {
      method: 'POST',
      body: input,
    }).then((r) => r.delivery),
};
