import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, extractApiErrorMessage, setCsrfToken, setUnauthorizedHandler } from './api';

afterEach(() => {
  vi.restoreAllMocks();
  setCsrfToken(null);
  setUnauthorizedHandler(null);
});

describe('extractApiErrorMessage', () => {
  it('returns trimmed string error messages for 4xx responses', () => {
    expect(extractApiErrorMessage({ error: 'An account with this email already exists.' }, 409)).toBe(
      'An account with this email already exists.',
    );
    expect(extractApiErrorMessage({ error: '  Wrong email or password.  ' }, 401)).toBe(
      'Wrong email or password.',
    );
  });

  it('never stringifies object-shaped error fields into [object Object]', () => {
    const vercelError = {
      error: {
        code: 'FUNCTION_INVOCATION_FAILED',
        message: 'A server error has occurred',
      },
    };
    const msg400 = extractApiErrorMessage(vercelError, 400);
    expect(msg400).toBe('Something went wrong. Try again.');
    expect(msg400).not.toContain('[object Object]');

    const msg500 = extractApiErrorMessage(vercelError, 500);
    expect(msg500).toBe('Something went wrong on our side. Try again in a moment.');
    expect(msg500).not.toContain('[object Object]');
  });

  it('returns a generic server error message for all HTTP 5xx responses without leaking details', () => {
    expect(extractApiErrorMessage({ error: 'PrismaClientInitializationError: postgres://secret' }, 500)).toBe(
      'Something went wrong on our side. Try again in a moment.',
    );
    expect(extractApiErrorMessage({ error: 'SELECT * FROM "User" failed' }, 502)).toBe(
      'Something went wrong on our side. Try again in a moment.',
    );
    expect(extractApiErrorMessage({ error: 'Database unavailable' }, 503)).toBe(
      'Something went wrong on our side. Try again in a moment.',
    );
  });

  it('falls back cleanly for missing, empty, null, array, or unexpected payloads', () => {
    expect(extractApiErrorMessage(null, 400)).toBe('Something went wrong. Try again.');
    expect(extractApiErrorMessage(undefined, 400)).toBe('Something went wrong. Try again.');
    expect(extractApiErrorMessage({}, 400)).toBe('Something went wrong. Try again.');
    expect(extractApiErrorMessage({ error: '' }, 400)).toBe('Something went wrong. Try again.');
    expect(extractApiErrorMessage({ error: '   ' }, 400)).toBe('Something went wrong. Try again.');
    expect(extractApiErrorMessage({ error: null }, 400)).toBe('Something went wrong. Try again.');
    expect(extractApiErrorMessage({ error: ['bad'] }, 400)).toBe('Something went wrong. Try again.');
    expect(extractApiErrorMessage('plain string', 400)).toBe('Something went wrong. Try again.');
    expect(extractApiErrorMessage([{ error: 'nested' }], 400)).toBe('Something went wrong. Try again.');
    expect(extractApiErrorMessage(12345, 400)).toBe('Something went wrong. Try again.');
  });
});

describe('api()', () => {
  it('throws ApiError with safe message when Vercel returns an object-shaped 500 error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { code: 'FUNCTION_INVOCATION_FAILED', message: 'Internal crash detail' },
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(
      api('/api/auth/register', { method: 'POST', body: { email: 'a@example.com' } }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      message: 'Something went wrong on our side. Try again in a moment.',
    });
  });

  it('handles non-JSON error responses safely', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<html>Bad Gateway</html>', { status: 502 }),
    );

    await expect(api('/api/auth/register', { method: 'POST' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      message: 'Something went wrong on our side. Try again in a moment.',
    });
  });

  it('preserves 401 unauthorized handler, lockedUntil on 423, CSRF header, and JSON success', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    setCsrfToken('csrf-token-123');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Session expired.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Account locked.', lockedUntil: '2026-12-22T20:00:00.000Z' }), {
          status: 423,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(api('/api/protected', { method: 'POST', body: {} })).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[1]?.headers).toMatchObject({ 'X-CSRF-Token': 'csrf-token-123' });

    await expect(api('/api/auth/login', { method: 'POST', body: {}, skipUnauthorizedHandler: true })).rejects.toMatchObject({
      status: 423,
      message: 'Account locked.',
      lockedUntil: '2026-12-22T20:00:00.000Z',
    });

    await expect(api('/api/health')).resolves.toEqual({ ok: true });
    await expect(api('/api/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });
});
