import {
  MAX_FAILED_LOGINS,
  TIMEZONE,
  isRole,
  type AuthUser,
  type ChangePasswordInput,
  type LoginInput,
  type RegisterInput,
  type UpdateProfileInput,
} from '@ziwani/shared';
import type { User } from '@prisma/client';
import { config } from '../config';
import { HttpError, conflict, unauthorized } from '../lib/httpError';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../lib/password';
import { prisma } from '../lib/prisma';
import { csrfTokenFor, signSessionToken } from '../lib/tokens';
import { audit } from './audit.service';

export function toAuthUser(user: User): AuthUser {
  if (!isRole(user.role)) throw new Error(`User ${user.id} has an unknown role`);
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    address: user.address,
    role: user.role,
    status: user.status as AuthUser['status'],
    createdAt: user.createdAt.toISOString(),
  };
}

function formatUnlockTime(date: Date): string {
  return new Intl.DateTimeFormat('en-KE', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function lockedError(until: Date): HttpError {
  return new HttpError(423, `Too many failed attempts. This account is locked. Try again after ${formatUnlockTime(until)}.`, {
    lockedUntil: until.toISOString(),
  });
}

export interface LoginResult {
  user: AuthUser;
  sessionToken: string;
  csrfToken: string;
}

export async function login(input: LoginInput, ip: string | undefined): Promise<LoginResult> {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  const genericFailure = unauthorized('Wrong email or password.');

  if (!user) {
    await burnPasswordCheck(input.password);
    await prisma.loginAttempt.create({ data: { email: input.email, success: false, ipAddress: ip ?? null } });
    throw genericFailure;
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    await prisma.loginAttempt.create({ data: { email: user.email, userId: user.id, success: false, ipAddress: ip ?? null } });
    throw lockedError(user.lockedUntil);
  }

  // A lock that has expired starts a fresh count.
  const priorFailures = user.lockedUntil ? 0 : user.failedLogins;

  const passwordOk = await verifyPassword(input.password, user.passwordHash);
  if (!passwordOk) {
    const failures = priorFailures + 1;
    const lock = failures >= MAX_FAILED_LOGINS;
    const lockedUntil = lock ? new Date(now.getTime() + config.loginLockMinutes * 60_000) : null;
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { failedLogins: failures, lockedUntil } }),
      prisma.loginAttempt.create({ data: { email: user.email, userId: user.id, success: false, ipAddress: ip ?? null } }),
    ]);
    await audit({ userId: user.id, action: lock ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED', entity: 'User', entityId: user.id, ipAddress: ip });
    if (lockedUntil) throw lockedError(lockedUntil);
    throw genericFailure;
  }

  // Correct password: report account state with distinct messages.
  if (user.status === 'PENDING') {
    await audit({ userId: user.id, action: 'LOGIN_BLOCKED_PENDING', entity: 'User', entityId: user.id, ipAddress: ip });
    throw new HttpError(403, 'Your account is waiting for approval by an administrator.');
  }
  if (user.status === 'REJECTED') {
    await audit({ userId: user.id, action: 'LOGIN_BLOCKED_REJECTED', entity: 'User', entityId: user.id, ipAddress: ip });
    throw new HttpError(403, 'This registration was not approved. Contact the farm office.');
  }
  if (user.status !== 'ACTIVE') {
    await audit({ userId: user.id, action: 'LOGIN_BLOCKED_DISABLED', entity: 'User', entityId: user.id, ipAddress: ip });
    throw new HttpError(403, 'This account has been disabled. Contact the farm office.');
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { failedLogins: 0, lockedUntil: null, lastLoginAt: now },
  });
  await prisma.loginAttempt.create({ data: { email: user.email, userId: user.id, success: true, ipAddress: ip ?? null } });
  await audit({ userId: user.id, action: 'LOGIN_SUCCESS', entity: 'User', entityId: user.id, ipAddress: ip });

  const sessionToken = signSessionToken(updated.id, updated.tokenVersion);
  return { user: toAuthUser(updated), sessionToken, csrfToken: csrfTokenFor(sessionToken) };
}

/** Public registration. Always creates a CUSTOMER in PENDING status. Role is never taken from the client. */
export async function registerCustomer(input: RegisterInput, ip: string | undefined): Promise<void> {
  const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw conflict('An account with this email already exists.');

  const passwordHash = await hashPassword(input.password);
  const user = await prisma.user.create({
    data: {
      email: input.email,
      fullName: input.fullName,
      phone: input.phone,
      address: input.address ?? null,
      passwordHash,
      role: 'CUSTOMER',
      status: 'PENDING',
    },
  });
  await audit({ userId: user.id, action: 'CUSTOMER_REGISTERED', entity: 'User', entityId: user.id, ipAddress: ip });

  const admins = await prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
  if (admins.length > 0) {
    await prisma.notification.createMany({
      data: admins.map((a) => ({
        userId: a.id,
        type: 'CUSTOMER_PENDING',
        title: 'New customer registration',
        body: `${input.fullName} is waiting for approval.`,
      })),
    });
  }
}

/** Invalidates every session for the user (tokens carry the old version). */
export async function revokeSessions(userId: number): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
}

export async function updateOwnProfile(
  userId: number,
  input: UpdateProfileInput,
  ip: string | undefined,
): Promise<AuthUser> {
  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      fullName: input.fullName,
      phone: input.phone ?? null,
      address: input.address ?? null,
    },
  });
  await audit({
    userId,
    action: 'PROFILE_UPDATED',
    entity: 'User',
    entityId: userId,
    ipAddress: ip,
  });
  return toAuthUser(updated);
}

export async function changeOwnPassword(
  userId: number,
  input: ChangePasswordInput,
  ip: string | undefined,
): Promise<LoginResult> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw unauthorized('Your session has expired. Sign in again.');

  const ok = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!ok) {
    await audit({
      userId,
      action: 'PASSWORD_CHANGE_FAILED',
      entity: 'User',
      entityId: userId,
      ipAddress: ip,
    });
    throw unauthorized('Current password is incorrect.');
  }

  const passwordHash = await hashPassword(input.newPassword);
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { passwordHash, tokenVersion: { increment: 1 } },
  });
  await audit({
    userId,
    action: 'PASSWORD_CHANGED',
    entity: 'User',
    entityId: userId,
    ipAddress: ip,
  });

  const sessionToken = signSessionToken(updated.id, updated.tokenVersion);
  return { user: toAuthUser(updated), sessionToken, csrfToken: csrfTokenFor(sessionToken) };
}
