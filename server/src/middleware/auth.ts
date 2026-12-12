import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { isRole, type Role } from '@ziwani/shared';
import type { User } from '@prisma/client';
import { HttpError, forbidden, unauthorized } from '../lib/httpError';
import { prisma } from '../lib/prisma';
import { SESSION_COOKIE } from '../lib/cookies';
import { csrfTokenFor, csrfTokensMatch, verifySessionToken } from '../lib/tokens';

export interface AuthContext {
  user: User & { role: Role };
  sessionToken: string;
  viaCookie: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function extractToken(req: Request): { token: string; viaCookie: boolean } | null {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return { token: header.slice(7).trim(), viaCookie: false };
  const cookie = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  return cookie ? { token: cookie, viaCookie: true } : null;
}

/**
 * Authenticates the request. Role and status come from the database on every call,
 * never from the token, and the token must carry the user's current tokenVersion.
 * Cookie-authenticated state-changing requests must send a matching X-CSRF-Token.
 */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const found = extractToken(req);
    if (!found) throw unauthorized();
    const claims = verifySessionToken(found.token);
    if (!claims) throw unauthorized('Your session has expired. Sign in again.');

    const user = await prisma.user.findUnique({ where: { id: claims.sub } });
    if (!user || user.tokenVersion !== claims.tv || user.status !== 'ACTIVE' || !isRole(user.role)) {
      throw unauthorized('Your session has expired. Sign in again.');
    }

    if (found.viaCookie && !SAFE_METHODS.has(req.method)) {
      const provided = req.header('x-csrf-token');
      if (!csrfTokensMatch(csrfTokenFor(found.token), provided)) {
        throw new HttpError(403, 'Security check failed. Refresh the page and try again.');
      }
    }

    req.auth = { user: user as User & { role: Role }, sessionToken: found.token, viaCookie: found.viaCookie };
    next();
  } catch (err) {
    next(err);
  }
};

/** Use after requireAuth. Denies by default. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(unauthorized());
    if (!roles.includes(req.auth.user.role)) return next(forbidden());
    next();
  };
}
