import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { HttpError } from '../src/lib/httpError';
import { prisma } from '../src/lib/prisma';
import { errorHandler } from '../src/middleware/errorHandler';
import {
  isRetryableFeedLockError,
  runWithLockRetry as runFeedLockRetry,
} from '../src/services/feed.service';
import {
  isRetryableLockError as isRetryableMedLockError,
  runWithLockRetry as runMedLockRetry,
} from '../src/services/medication.service';

const require = createRequire(import.meta.url);
const apiApp = require('../../api/index.js') as Express;
const repoRoot = resolve(import.meta.dirname, '..', '..');

describe('Phase 7A-1 — Serverless entry and retry predicates', () => {
  it('serves /api/health without DB, /api/health/db with SELECT 1 (200/503), and returns JSON 404 for unknown /api routes via api/index.js', async () => {
    const querySpy = vi.spyOn(prisma, '$queryRaw');
    const health = await request(apiApp).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.headers['content-type']).toContain('application/json');
    expect(health.body).toEqual({ ok: true });
    expect(querySpy).not.toHaveBeenCalled();
    querySpy.mockRestore();

    const dbHealth = await request(apiApp).get('/api/health/db');
    expect(dbHealth.status).toBe(200);
    expect(dbHealth.headers['content-type']).toContain('application/json');
    expect(dbHealth.body).toEqual({ ok: true });

    const errorLogSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failSpy = vi
      .spyOn(prisma, '$queryRaw')
      .mockRejectedValueOnce(new Error('postgresql://user:supersecret@ep-test/neondb connection refused'));
    const dbDown = await request(createApp()).get('/api/health/db');
    failSpy.mockRestore();
    errorLogSpy.mockRestore();
    expect(dbDown.status).toBe(503);
    expect(dbDown.headers['content-type']).toContain('application/json');
    expect(dbDown.body).toEqual({ ok: false });

    const missing = await request(apiApp).get('/api/definitely-missing-endpoint');
    expect(missing.status).toBe(404);
    expect(missing.headers['content-type']).toContain('application/json');
    expect(typeof missing.body.error).toBe('string');
  });

  it('matches vercel.json functions patterns to existing supported files in api/', () => {
    const vercelConfig = JSON.parse(readFileSync(resolve(repoRoot, 'vercel.json'), 'utf8')) as {
      functions?: Record<string, unknown>;
    };
    const patterns = Object.keys(vercelConfig.functions ?? {});
    expect(patterns.length).toBeGreaterThan(0);
    for (const pattern of patterns) {
      expect(pattern.startsWith('api/')).toBe(true);
      expect(pattern).not.toMatch(/\.cjs$/);
      expect(existsSync(resolve(repoRoot, pattern))).toBe(true);
    }
  });

  it('rewrites /api/* requests to the /api serverless function in vercel.json', () => {
    const vercelConfig = JSON.parse(readFileSync(resolve(repoRoot, 'vercel.json'), 'utf8')) as {
      rewrites?: Array<{ source: string; destination: string }>;
    };
    const apiRewrite = (vercelConfig.rewrites ?? []).find((r) => /^\/api(\/|$|\()/.test(r.source));
    expect(apiRewrite).toBeDefined();
    expect(apiRewrite?.destination).toBe('/api');
  });

  it('configures baseline HTTP security headers and report-only CSP in vercel.json', () => {
    const vercelConfig = JSON.parse(readFileSync(resolve(repoRoot, 'vercel.json'), 'utf8')) as {
      headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const globalRule = (vercelConfig.headers ?? []).find((h) => h.source === '/(.*)');
    expect(globalRule).toBeDefined();
    const map = new Map((globalRule?.headers ?? []).map((h) => [h.key, h.value]));

    expect(map.get('Strict-Transport-Security')).toContain('max-age=');
    expect(map.get('X-Content-Type-Options')).toBe('nosniff');
    expect(map.get('X-Frame-Options')).toBe('DENY');
    expect(map.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(map.get('Permissions-Policy')).toContain('camera=()');
    const csp = map.get('Content-Security-Policy-Report-Only');
    expect(csp).toBeDefined();
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain('https://fonts.googleapis.com');
    expect(csp).toContain('https://fonts.gstatic.com');
  });

  it('logs error name, Prisma code, redacted message, and redacted stack while returning a generic 500 response', () => {
    const errorLogSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fakeErr = Object.assign(
      new Error(
        'Query failed for postgresql://admin:myPass123@host/db with Bearer abc.def.ghi token=s3cr3t ziwani_session=xyz123',
      ),
      {
        name: 'PrismaClientKnownRequestError',
        code: 'P1001',
      },
    );
    fakeErr.stack = `${fakeErr.name}: ${fakeErr.message}\n    at prisma.test (server.ts:1:1)\n    password=topsecret eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature123`;

    let statusCode = 0;
    let jsonBody: unknown;
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(body: unknown) {
        jsonBody = body;
        return this;
      },
    };

    errorHandler(fakeErr, {} as never, res as never, () => {});
    const calls = errorLogSpy.mock.calls;
    errorLogSpy.mockRestore();

    expect(statusCode).toBe(500);
    expect(jsonBody).toEqual({ error: 'Something went wrong. Try again.' });
    expect(calls).toHaveLength(1);
    const logged = calls[0]?.[1] as { name: string; code?: string; message: string; stack?: string };
    expect(logged.name).toBe('PrismaClientKnownRequestError');
    expect(logged.code).toBe('P1001');
    expect(logged.message).toContain('[REDACTED_DATABASE_URL]');
    expect(logged.message).toContain('Bearer [REDACTED]');
    expect(logged.message).toContain('token=[REDACTED]');
    expect(logged.message).toContain('ziwani_session=[REDACTED]');
    expect(logged.message).not.toContain('myPass123');
    expect(logged.message).not.toContain('s3cr3t');
    expect(logged.message).not.toContain('xyz123');
    expect(logged.stack).toContain('password=[REDACTED]');
    expect(logged.stack).toContain('[REDACTED_JWT]');
    expect(logged.stack).not.toContain('topsecret');
    expect(logged.stack).not.toContain('signature123');
  });

  it('recognizes Prisma P2034, PostgreSQL 40P01/40001, and SQLite lock errors in medication retry predicate', () => {
    expect(isRetryableMedLockError({ code: 'P2034' })).toBe(true);
    expect(isRetryableMedLockError({ code: '40P01' })).toBe(true);
    expect(isRetryableMedLockError({ meta: { code: '40P01' } })).toBe(true);
    expect(isRetryableMedLockError(new Error('deadlock detected'))).toBe(true);
    expect(isRetryableMedLockError({ code: '40001' })).toBe(true);
    expect(isRetryableMedLockError({ meta: { code: '40001' } })).toBe(true);
    expect(isRetryableMedLockError(new Error('could not serialize access due to concurrent update'))).toBe(true);
    expect(isRetryableMedLockError(new Error('SQLITE_BUSY: database is locked'))).toBe(true);

    expect(isRetryableMedLockError({ code: 'P2002' })).toBe(false);
    expect(isRetryableMedLockError(new HttpError(400, 'Bad input'))).toBe(false);
    expect(isRetryableMedLockError(new HttpError(403, 'Forbidden'))).toBe(false);
    expect(isRetryableMedLockError(new Error('Ordinary error'))).toBe(false);
  });

  it('recognizes Prisma P2034, PostgreSQL 40P01/40001, and SQLite lock errors in feed retry predicate', () => {
    expect(isRetryableFeedLockError({ code: 'P2034' })).toBe(true);
    expect(isRetryableFeedLockError({ code: '40P01' })).toBe(true);
    expect(isRetryableFeedLockError({ meta: { code: '40P01' } })).toBe(true);
    expect(isRetryableFeedLockError(new Error('deadlock detected'))).toBe(true);
    expect(isRetryableFeedLockError({ code: '40001' })).toBe(true);
    expect(isRetryableFeedLockError({ meta: { code: '40001' } })).toBe(true);
    expect(isRetryableFeedLockError(new Error('could not serialize access due to concurrent update'))).toBe(true);
    expect(isRetryableFeedLockError(new Error('SQLITE_BUSY: database is locked'))).toBe(true);

    expect(isRetryableFeedLockError({ code: 'P2002' })).toBe(false);
    expect(isRetryableFeedLockError(new HttpError(400, 'Bad input'))).toBe(false);
    expect(isRetryableFeedLockError(new HttpError(403, 'Forbidden'))).toBe(false);
    expect(isRetryableFeedLockError(new Error('Ordinary error'))).toBe(false);
  });

  it('retries transient PostgreSQL errors in medication runWithLockRetry, exhausts after 5 attempts, and never retries AppError', async () => {
    let medAttempts = 0;
    const recovered = await runMedLockRetry(
      async () => {
        medAttempts += 1;
        if (medAttempts === 1) throw Object.assign(new Error('tx failed'), { code: '40P01' });
        if (medAttempts === 2) throw Object.assign(new Error('tx failed'), { meta: { code: '40001' } });
        return 'ok';
      },
      { baseDelayMs: 0 },
    );
    expect(recovered).toBe('ok');
    expect(medAttempts).toBe(3);

    let exhaustedAttempts = 0;
    const persistent = Object.assign(new Error('deadlock detected'), { code: '40P01' });
    await expect(
      runMedLockRetry(
        async () => {
          exhaustedAttempts += 1;
          throw persistent;
        },
        { baseDelayMs: 0 },
      ),
    ).rejects.toBe(persistent);
    expect(exhaustedAttempts).toBe(5);

    let businessAttempts = 0;
    const businessErr = new HttpError(409, 'Insufficient stock');
    await expect(
      runMedLockRetry(
        async () => {
          businessAttempts += 1;
          throw businessErr;
        },
        { baseDelayMs: 0 },
      ),
    ).rejects.toBe(businessErr);
    expect(businessAttempts).toBe(1);
  });

  it('retries transient PostgreSQL errors in feed runWithLockRetry, exhausts after 4 attempts, and never retries AppError', async () => {
    let feedAttempts = 0;
    const recovered = await runFeedLockRetry(
      async () => {
        feedAttempts += 1;
        if (feedAttempts === 1) throw Object.assign(new Error('tx failed'), { code: '40001' });
        if (feedAttempts === 2) throw Object.assign(new Error('tx failed'), { cause: { code: '40P01' } });
        return 'ok';
      },
      { baseDelayMs: 0 },
    );
    expect(recovered).toBe('ok');
    expect(feedAttempts).toBe(3);

    let exhaustedAttempts = 0;
    const persistent = Object.assign(new Error('could not serialize access'), { code: '40001' });
    await expect(
      runFeedLockRetry(
        async () => {
          exhaustedAttempts += 1;
          throw persistent;
        },
        { baseDelayMs: 0 },
      ),
    ).rejects.toBe(persistent);
    expect(exhaustedAttempts).toBe(4);

    let businessAttempts = 0;
    const businessErr = new HttpError(400, 'Invalid feed quantity');
    await expect(
      runFeedLockRetry(
        async () => {
          businessAttempts += 1;
          throw businessErr;
        },
        { baseDelayMs: 0 },
      ),
    ).rejects.toBe(businessErr);
    expect(businessAttempts).toBe(1);
  });
});
