import { Router } from 'express';
import { loginSchema, registerSchema, type AuthResponse } from '@ziwani/shared';
import { asyncHandler } from '../lib/asyncHandler';
import { clearSessionCookie, setSessionCookie } from '../lib/cookies';
import { csrfTokenFor } from '../lib/tokens';
import { loginLimiter, registerLimiter } from '../middleware/rateLimit';
import { requireAuth } from '../middleware/auth';
import { audit } from '../services/audit.service';
import { login, registerCustomer, revokeSessions, toAuthUser } from '../services/auth.service';

export const authRouter = Router();

authRouter.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const input = loginSchema.parse(req.body);
    const result = await login(input, req.ip);
    setSessionCookie(res, result.sessionToken);
    const body: AuthResponse = { user: result.user, csrfToken: result.csrfToken };
    res.json(body);
  }),
);

authRouter.post(
  '/register',
  registerLimiter,
  asyncHandler(async (req, res) => {
    // Any "role" or "status" in the body is ignored: the schema does not accept them.
    const input = registerSchema.parse(req.body);
    await registerCustomer(input, req.ip);
    res.status(201).json({ message: 'Registered. An admin will approve your account shortly.' });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const body: AuthResponse = { user: toAuthUser(auth.user), csrfToken: csrfTokenFor(auth.sessionToken) };
    res.json(body);
  }),
);

authRouter.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.auth!.user.id;
    await revokeSessions(userId);
    await audit({ userId, action: 'LOGOUT', entity: 'User', entityId: userId, ipAddress: req.ip });
    clearSessionCookie(res);
    res.status(204).end();
  }),
);
