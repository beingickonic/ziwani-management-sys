import type { PendingCustomer } from '@ziwani/shared';
import { badRequest, notFound } from '../lib/httpError';
import { hashPassword } from '../lib/password';
import { prisma } from '../lib/prisma';
import { audit } from './audit.service';

export async function listPendingCustomers(): Promise<PendingCustomer[]> {
  const rows = await prisma.user.findMany({
    where: { role: 'CUSTOMER', status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    select: { id: true, email: true, fullName: true, phone: true, address: true, createdAt: true },
  });
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

async function loadPendingCustomer(id: number) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user || user.role !== 'CUSTOMER') throw notFound('Customer not found.');
  if (user.status !== 'PENDING') throw badRequest('This customer is not waiting for approval.');
  return user;
}

export async function approveCustomer(id: number, adminId: number, ip?: string): Promise<void> {
  const user = await loadPendingCustomer(id);
  await prisma.user.update({
    where: { id: user.id },
    data: { status: 'ACTIVE', reviewedById: adminId, reviewedAt: new Date(), rejectionReason: null },
  });
  await audit({ userId: adminId, action: 'CUSTOMER_APPROVED', entity: 'User', entityId: id, ipAddress: ip });
}

export async function rejectCustomer(id: number, adminId: number, reason: string | undefined, ip?: string): Promise<void> {
  const user = await loadPendingCustomer(id);
  await prisma.user.update({
    where: { id: user.id },
    data: { status: 'REJECTED', reviewedById: adminId, reviewedAt: new Date(), rejectionReason: reason ?? null },
  });
  await audit({ userId: adminId, action: 'CUSTOMER_REJECTED', entity: 'User', entityId: id, ipAddress: ip });
}

/** Admin password reset: sets a new password, clears lockout, revokes all existing sessions. */
export async function adminResetPassword(id: number, newPassword: string, adminId: number, ip?: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw notFound('User not found.');
  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({
    where: { id },
    data: { passwordHash, failedLogins: 0, lockedUntil: null, tokenVersion: { increment: 1 } },
  });
  await audit({ userId: adminId, action: 'PASSWORD_RESET', entity: 'User', entityId: id, ipAddress: ip });
}
