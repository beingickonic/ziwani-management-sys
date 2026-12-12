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

export interface ApiError {
  error: string;
  /** ISO time when a locked account unlocks. */
  lockedUntil?: string;
}
