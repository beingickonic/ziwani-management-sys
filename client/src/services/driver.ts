import type { DriverDeliveryItem, FailDeliveryInput } from '@ziwani/shared';
import { api } from '../lib/api';

export const driverService = {
  listDeliveries: () =>
    api<{ deliveries: DriverDeliveryItem[] }>('/api/driver/deliveries').then((r) => r.deliveries),
  startDelivery: (id: number) =>
    api<{ delivery: unknown }>(`/api/deliveries/${id}/start`, {
      method: 'POST',
      body: {},
    }),
  markDelivered: (id: number) =>
    api<{ delivery: unknown }>(`/api/deliveries/${id}/deliver`, {
      method: 'POST',
      body: {},
    }),
  failDelivery: (id: number, input: FailDeliveryInput) =>
    api<{ delivery: unknown }>(`/api/deliveries/${id}/fail`, {
      method: 'POST',
      body: input,
    }),
};
