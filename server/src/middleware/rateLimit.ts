import { rateLimit } from 'express-rate-limit';
import { config } from '../config';

const message = { error: 'Too many requests. Wait a few minutes and try again.' };

export const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: config.loginRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message,
});

export const registerLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: config.registerRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message,
});
