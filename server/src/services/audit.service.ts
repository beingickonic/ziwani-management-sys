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
