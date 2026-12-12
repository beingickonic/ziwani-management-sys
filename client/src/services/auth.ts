import type { AuthResponse, LoginInput, RegisterInput } from '@ziwani/shared';
import { api } from '../lib/api';

export const authService = {
  login: (input: LoginInput) =>
    api<AuthResponse>('/api/auth/login', { method: 'POST', body: input, skipUnauthorizedHandler: true }),
  register: (input: RegisterInput) =>
    api<{ message: string }>('/api/auth/register', { method: 'POST', body: input, skipUnauthorizedHandler: true }),
  me: () => api<AuthResponse>('/api/auth/me', { skipUnauthorizedHandler: true }),
  logout: () => api<void>('/api/auth/logout', { method: 'POST', skipUnauthorizedHandler: true }),
};
