import type { NotificationItem, NotificationsResponse } from '@ziwani/shared';
import { api } from '../lib/api';

export const notificationsService = {
  list: () => api<NotificationsResponse>('/api/notifications'),
  markRead: (id: number) =>
    api<{ notification: NotificationItem }>(`/api/notifications/${id}/read`, { method: 'PATCH' }).then((r) => r.notification),
  markAllRead: () => api<void>('/api/notifications/read-all', { method: 'POST' }),
};
