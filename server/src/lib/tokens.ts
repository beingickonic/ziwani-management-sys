import { createHmac, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config';

export interface SessionClaims {
  sub: number;
  /** User.tokenVersion at issue time. */
  tv: number;
}

export function signSessionToken(userId: number, tokenVersion: number): string {
  return jwt.sign({ tv: tokenVersion }, config.jwtSecret, {
    algorithm: 'HS256',
    subject: String(userId),
    expiresIn: `${config.sessionHours}h`,
  });
}

export function verifySessionToken(token: string): SessionClaims | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    if (typeof payload === 'string' || typeof payload.sub !== 'string' || typeof payload['tv'] !== 'number') return null;
    const sub = Number(payload.sub);
    if (!Number.isInteger(sub)) return null;
    return { sub, tv: payload['tv'] };
  } catch {
    return null;
  }
}

/** Anti-CSRF token bound to one session token. Stateless: recomputed on every request. */
export function csrfTokenFor(sessionToken: string): string {
  return createHmac('sha256', config.jwtSecret).update(`csrf:${sessionToken}`).digest('base64url');
}

export function csrfTokensMatch(expected: string, provided: string | undefined): boolean {
  if (!provided) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}
