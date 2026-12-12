import type { NotificationItem, NotificationsResponse } from '@ziwani/shared';
import { notFound } from '../lib/httpError';
import { prisma } from '../lib/prisma';

function toItem(n: {
  id: number;
  userId: number;
  type: string;
  title: string;
  body: string | null;
  readAt: Date | null;
  createdAt: Date;
}): NotificationItem {
  return {
    id: n.id,
    userId: n.userId,
    type: n.type,
    title: n.title,
    body: n.body,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}

export async function listNotifications(userId: number): Promise<NotificationsResponse> {
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 30,
    }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);
  return { items: rows.map(toItem), unreadCount };
}

export async function markNotificationRead(id: number, userId: number): Promise<NotificationItem> {
  const existing = await prisma.notification.findFirst({ where: { id, userId } });
  if (!existing) throw notFound('Notification not found.');
  if (existing.readAt) return toItem(existing);
  const updated = await prisma.notification.update({
    where: { id },
    data: { readAt: new Date() },
  });
  return toItem(updated);
}

export async function markAllNotificationsRead(userId: number): Promise<void> {
  await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
}
