import { config as loadDotenv } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

// Load local server/.env only outside Vercel/production; existing process.env values always win.
if (!process.env.VERCEL && process.env.NODE_ENV !== 'production') {
  const envPath = [resolve(process.cwd(), 'server/.env'), resolve(process.cwd(), '.env')].find((p) =>
    existsSync(p),
  );
  if (envPath) {
    loadDotenv({ path: envPath, quiet: true });
  }
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:5173'),
  SESSION_HOURS: z.coerce.number().positive().default(8),
  LOGIN_LOCK_MINUTES: z.coerce.number().positive().default(15),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  REGISTER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
});

function load() {
  if (!process.env.JWT_SECRET) {
    throw new Error(
      'JWT_SECRET is missing. Copy server/.env.example to server/.env and set JWT_SECRET to a random string of at least 32 characters.',
    );
  }
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid server configuration: ${issues}`);
  }
  const env = parsed.data;
  return {
    nodeEnv: env.NODE_ENV,
    isProduction: env.NODE_ENV === 'production',
    jwtSecret: env.JWT_SECRET,
    databaseUrl: env.DATABASE_URL,
    port: env.PORT,
    clientOrigin: env.CLIENT_ORIGIN.replace(/\/+$/, ''),
    sessionHours: env.SESSION_HOURS,
    loginLockMinutes: env.LOGIN_LOCK_MINUTES,
    loginRateLimitMax: env.LOGIN_RATE_LIMIT_MAX,
    registerRateLimitMax: env.REGISTER_RATE_LIMIT_MAX,
    trustProxy: env.TRUST_PROXY === 'true',
  } as const;
}

export const config = load();
