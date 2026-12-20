import type { AuditLogEntry, AuditLogQuery, PaginatedResult } from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';

export interface AuditEvent {
  userId?: number | null;
  action: string;
  entity?: string;
  entityId?: string | number;
  detail?: string;
  ipAddress?: string | undefined;
}

/** Never pass passwords, tokens or secrets in `detail`. */
export async function audit(event: AuditEvent): Promise<void> {
  await prisma.auditLog.create({
    data: {
      userId: event.userId ?? null,
      action: event.action,
      entity: event.entity ?? null,
      entityId: event.entityId === undefined ? null : String(event.entityId),
      detail: event.detail ?? null,
      ipAddress: event.ipAddress ?? null,
    },
  });
}

export async function listAuditLogs(query: AuditLogQuery): Promise<PaginatedResult<AuditLogEntry>> {
  const where: Prisma.AuditLogWhereInput = {};
  if (query.action) where.action = { contains: query.action, mode: 'insensitive' };
  if (query.entity) where.entity = { contains: query.entity, mode: 'insensitive' };
  if (query.userId) where.userId = query.userId;
  if (query.from || query.to) {
    where.createdAt = {};
    if (query.from) where.createdAt.gte = new Date(`${query.from}T00:00:00.000Z`);
    if (query.to) where.createdAt.lte = new Date(`${query.to}T23:59:59.999Z`);
  }

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { user: { select: { fullName: true, email: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      userFullName: r.user?.fullName ?? null,
      userEmail: r.user?.email ?? null,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      detail: r.detail,
      ipAddress: r.ipAddress,
      createdAt: r.createdAt.toISOString(),
    })),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}
