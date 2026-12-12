import { ROLES, type AdminDashboardSummary, type Role } from '@ziwani/shared';
import { prisma } from '../lib/prisma';
import { listAuditLogs } from './audit.service';
import { listPendingCustomers } from './users.service';

export async function getAdminDashboard(adminUserId: number): Promise<AdminDashboardSummary> {
  const now = new Date();
  const [
    _dbOk,
    total,
    active,
    pendingCustomersCount,
    disabled,
    lockedOut,
    roleGroups,
    pendingCustomers,
    recentAudit,
    unreadNotifications,
  ] = await Promise.all([
    prisma.$queryRaw`SELECT 1`,
    prisma.user.count(),
    prisma.user.count({ where: { status: 'ACTIVE' } }),
    prisma.user.count({ where: { role: 'CUSTOMER', status: 'PENDING' } }),
    prisma.user.count({ where: { status: 'DISABLED' } }),
    prisma.user.count({ where: { lockedUntil: { gt: now } } }),
    prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
    listPendingCustomers(),
    listAuditLogs({ page: 1, pageSize: 10 }),
    prisma.notification.count({ where: { userId: adminUserId, readAt: null } }),
  ]);

  const byRole = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
  for (const g of roleGroups) {
    if (g.role in byRole) byRole[g.role as Role] = g._count._all;
  }

  return {
    generatedAt: now.toISOString(),
    systemHealth: { status: 'ok', database: 'connected' },
    users: {
      total,
      active,
      pendingCustomers: pendingCustomersCount,
      disabled,
      lockedOut,
      byRole,
    },
    pendingCustomers,
    recentActivity: recentAudit.items,
    unreadNotifications,
    pendingModules: {
      houses: null,
      flocks: null,
      eggs: null,
      feed: null,
      health: null,
      finance: null,
      orders: null,
      deliveries: null,
    },
  };
}
