import type { Role, UserStatus } from './constants';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  phone: string | null;
  role: Role;
  status: UserStatus;
}

export interface AuthResponse {
  user: AuthUser;
  /** Anti-CSRF token. Send as X-CSRF-Token on state-changing requests. */
  csrfToken: string;
}

export interface PendingCustomer {
  id: number;
  email: string;
  fullName: string;
  phone: string | null;
  address: string | null;
  createdAt: string;
}

export interface UserListItem {
  id: number;
  email: string;
  fullName: string;
  phone: string | null;
  address: string | null;
  role: Role;
  status: UserStatus;
  failedLogins: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuditLogEntry {
  id: number;
  userId: number | null;
  userFullName: string | null;
  userEmail: string | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  detail: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  userId: number;
  type: string;
  title: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  unreadCount: number;
}

export interface AdminDashboardSummary {
  generatedAt: string;
  systemHealth: {
    status: 'ok';
    database: 'connected';
  };
  users: {
    total: number;
    active: number;
    pendingCustomers: number;
    disabled: number;
    lockedOut: number;
    byRole: Record<Role, number>;
  };
  pendingCustomers: PendingCustomer[];
  recentActivity: AuditLogEntry[];
  unreadNotifications: number;
  /** Operational & financial modules not yet built return null rather than fabricated numbers. */
  pendingModules: {
    houses: null;
    flocks: null;
    eggs: null;
    feed: null;
    health: null;
    finance: null;
    orders: null;
    deliveries: null;
  };
}

export interface ApiError {
  error: string;
  /** ISO time when a locked account unlocks. */
  lockedUntil?: string;
}
