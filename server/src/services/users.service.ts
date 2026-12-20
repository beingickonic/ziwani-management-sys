import type {
  CreateStaffInput,
  PaginatedResult,
  PendingCustomer,
  Role,
  UpdateUserInput,
  UserListItem,
  UserListQuery,
  UserStatus,
} from '@ziwani/shared';
import type { Prisma, User } from '@prisma/client';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { hashPassword } from '../lib/password';
import { prisma } from '../lib/prisma';
import { audit } from './audit.service';

function toUserListItem(u: User): UserListItem {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    phone: u.phone,
    address: u.address,
    role: u.role as Role,
    status: u.status as UserStatus,
    failedLogins: u.failedLogins,
    lockedUntil: u.lockedUntil ? u.lockedUntil.toISOString() : null,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
  };
}

export async function listUsers(query: UserListQuery): Promise<PaginatedResult<UserListItem>> {
  const where: Prisma.UserWhereInput = {};
  if (query.role) where.role = query.role;
  if (query.status) where.status = query.status;
  if (query.search) {
    where.OR = [
      { fullName: { contains: query.search, mode: 'insensitive' } },
      { email: { contains: query.search, mode: 'insensitive' } },
    ];
  }
  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { items: rows.map(toUserListItem), total, page: query.page, pageSize: query.pageSize };
}

export async function getUserById(id: number): Promise<UserListItem> {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw notFound('User not found.');
  return toUserListItem(user);
}

export async function createStaffUser(input: CreateStaffInput, adminId: number, ip?: string): Promise<UserListItem> {
  const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw conflict('An account with this email already exists.');

  const passwordHash = await hashPassword(input.password);
  const created = await prisma.user.create({
    data: {
      email: input.email,
      fullName: input.fullName,
      phone: input.phone ?? null,
      passwordHash,
      role: input.role,
      status: 'ACTIVE',
    },
  });
  await audit({
    userId: adminId,
    action: 'STAFF_CREATED',
    entity: 'User',
    entityId: created.id,
    detail: `role=${input.role}`,
    ipAddress: ip,
  });
  return toUserListItem(created);
}

export async function updateUser(
  id: number,
  input: UpdateUserInput,
  adminId: number,
  ip?: string,
): Promise<UserListItem> {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw notFound('User not found.');

  if (id === adminId && input.status === 'DISABLED') {
    throw badRequest('You cannot disable your own administrator account.');
  }
  if (id === adminId && input.role && input.role !== 'ADMIN') {
    throw badRequest('You cannot remove your own administrator role.');
  }

  const removingAdmin =
    user.role === 'ADMIN' &&
    user.status === 'ACTIVE' &&
    ((input.role !== undefined && input.role !== 'ADMIN') || input.status === 'DISABLED');
  if (removingAdmin) {
    const otherActiveAdmins = await prisma.user.count({
      where: { role: 'ADMIN', status: 'ACTIVE', id: { not: id } },
    });
    if (otherActiveAdmins === 0) {
      throw badRequest('At least one active administrator account must remain.');
    }
  }

  if (user.status === 'PENDING' && (input.status !== undefined || input.role !== undefined)) {
    throw badRequest('Approve or reject this pending registration first.');
  }

  if (
    user.role === 'DRIVER' &&
    (input.status === 'DISABLED' || (input.role !== undefined && input.role !== 'DRIVER'))
  ) {
    const activeDeliveries = await prisma.delivery.count({
      where: { driverId: id, status: { in: ['ASSIGNED', 'ON_ROUTE'] } },
    });
    if (activeDeliveries > 0) {
      throw conflict(
        `Cannot disable or change role for this driver while they have ${activeDeliveries} active ${
          activeDeliveries === 1 ? 'delivery' : 'deliveries'
        } (assigned or on route). Reassign those deliveries first.`,
      );
    }
  }

  const data: Prisma.UserUpdateInput = {};
  const changes: string[] = [];
  let revoke = false;

  if (input.fullName !== undefined && input.fullName !== user.fullName) {
    data.fullName = input.fullName;
    changes.push('fullName');
  }
  if (input.phone !== undefined && input.phone !== user.phone) {
    data.phone = input.phone;
    changes.push('phone');
  }
  if (input.role && input.role !== user.role) {
    data.role = input.role;
    changes.push(`role:${user.role}->${input.role}`);
    revoke = true;
  }
  if (input.status && input.status !== user.status) {
    data.status = input.status;
    changes.push(`status:${user.status}->${input.status}`);
    if (input.status === 'DISABLED') revoke = true;
    if (input.status === 'ACTIVE') {
      data.failedLogins = 0;
      data.lockedUntil = null;
    }
  }
  if (input.unlock && (user.failedLogins > 0 || user.lockedUntil !== null)) {
    data.failedLogins = 0;
    data.lockedUntil = null;
    changes.push('unlocked');
  }
  if (revoke) data.tokenVersion = { increment: 1 };

  const updated = changes.length > 0 ? await prisma.user.update({ where: { id }, data }) : user;
  if (changes.length > 0) {
    await audit({
      userId: adminId,
      action: 'USER_UPDATED',
      entity: 'User',
      entityId: id,
      detail: changes.join(', '),
      ipAddress: ip,
    });
  }
  return toUserListItem(updated);
}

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
