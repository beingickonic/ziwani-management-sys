import type { ApiError as ApiErrorBody } from '@ziwani/shared';

/**
 * Single place that talks to the server. Browser sessions use an httpOnly cookie that
 * JavaScript cannot read, so nothing secret is stored in localStorage or sessionStorage.
 * The anti-CSRF token is kept in memory only and re-fetched from /api/auth/me on page load.
 * A future Capacitor build sets VITE_API_URL and uses its own secure-storage token flow.
 */
const BASE_URL: string = import.meta.env.VITE_API_URL ?? '';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly lockedUntil?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let csrfToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

/** Called when a request that needed a session gets 401. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Do not trigger the global sign-out on 401 (used by login and the session check). */
  skipUnauthorizedHandler?: boolean;
}

const DEFAULT_ERROR_MESSAGE = 'Something went wrong. Try again.';
const SERVER_ERROR_MESSAGE = 'Something went wrong on our side. Try again in a moment.';

/**
 * Safely extracts a user-facing error message from an API error payload.
 * Never stringifies objects or exposes internal details on HTTP 5xx responses.
 */
export function extractApiErrorMessage(data: unknown, status: number): string {
  if (status >= 500) return SERVER_ERROR_MESSAGE;
  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    const errorField = (data as Record<string, unknown>).error;
    if (typeof errorField === 'string') {
      const trimmed = errorField.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return DEFAULT_ERROR_MESSAGE;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken;

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: options.body === undefined ? null : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }

  if (response.status === 204) return undefined as T;

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const lockedUntil =
      data !== null && typeof data === 'object' && !Array.isArray(data)
        ? (() => {
            const raw = (data as Partial<ApiErrorBody>).lockedUntil;
            return typeof raw === 'string' ? raw : undefined;
          })()
        : undefined;
    if (response.status === 401 && !options.skipUnauthorizedHandler) unauthorizedHandler?.();
    throw new ApiError(response.status, extractApiErrorMessage(data, response.status), lockedUntil);
  }
  return data as T;
}
