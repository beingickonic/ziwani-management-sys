import type { AuthResponse, AuthUser, ChangePasswordInput, LoginInput, RegisterInput, UpdateProfileInput } from '@ziwani/shared';
import { api } from '../lib/api';

export const authService = {
  login: (input: LoginInput) =>
    api<AuthResponse>('/api/auth/login', { method: 'POST', body: input, skipUnauthorizedHandler: true }),
  register: (input: RegisterInput) =>
    api<{ message: string }>('/api/auth/register', { method: 'POST', body: input, skipUnauthorizedHandler: true }),
  me: () => api<AuthResponse>('/api/auth/me', { skipUnauthorizedHandler: true }),
  logout: () => api<void>('/api/auth/logout', { method: 'POST', skipUnauthorizedHandler: true }),
  updateProfile: (input: UpdateProfileInput) =>
    api<{ user: AuthUser }>('/api/auth/profile', { method: 'PATCH', body: input }),
  changePassword: (input: ChangePasswordInput) =>
    api<AuthResponse>('/api/auth/change-password', { method: 'POST', body: input }),
};
