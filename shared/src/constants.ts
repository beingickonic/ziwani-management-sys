export const ROLES = ['ADMIN', 'MANAGER', 'WORKER', 'DISPATCHER', 'DRIVER', 'CUSTOMER'] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES = ['ADMIN', 'MANAGER', 'WORKER'] as const satisfies readonly Role[];

/** Account status. REJECTED is a terminal customer-approval outcome. */
export const USER_STATUSES = ['PENDING', 'ACTIVE', 'DISABLED', 'REJECTED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Where each role lands after signing in. */
export const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/today',
  MANAGER: '/today',
  WORKER: '/today',
  DISPATCHER: '/orders',
  DRIVER: '/driver',
  CUSTOMER: '/home',
};

export const CURRENCY_CODE = 'KES';
export const CURRENCY_LABEL = 'KSh';
export const TIMEZONE = 'Africa/Nairobi';

/** Money is stored as integer minor units (cents of a shilling). */
export const MINOR_UNITS_PER_SHILLING = 100;

/** Eggs are always stored as individual pieces. Packaging is a display conversion. */
export const EGG_BASE_UNIT = 'piece';

export const PASSWORD_MIN_LENGTH = 8;
export const MAX_FAILED_LOGINS = 5;

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function isStaffRole(role: Role): boolean {
  return (STAFF_ROLES as readonly string[]).includes(role);
}
