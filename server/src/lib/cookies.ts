import type { CookieOptions, Response } from 'express';
import { config } from '../config';

export const SESSION_COOKIE = 'ziwani_session';

function options(): CookieOptions {
  return {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'lax',
    path: '/',
  };
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, { ...options(), maxAge: config.sessionHours * 3600 * 1000 });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, options());
}
