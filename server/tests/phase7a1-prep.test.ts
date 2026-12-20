import request from 'supertest';
import { describe, expect, it } from 'vitest';
import apiApp from '../../api/index';
import { HttpError } from '../src/lib/httpError';
import {
  isRetryableFeedLockError,
  runWithLockRetry as runFeedLockRetry,
} from '../src/services/feed.service';
import {
  isRetryableLockError as isRetryableMedLockError,
  runWithLockRetry as runMedLockRetry,
} from '../src/services/medication.service';

describe('Phase 7A-1 — Serverless entry and retry predicates', () => {
  it('serves /api/health as JSON and returns JSON 404 for unknown /api routes via api/index.ts', async () => {
    const health = await request(apiApp).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.headers['content-type']).toContain('application/json');
    expect(health.body).toHaveProperty('status', 'ok');

    const missing = await request(apiApp).get('/api/definitely-missing-endpoint');
    expect(missing.status).toBe(404);
    expect(missing.headers['content-type']).toContain('application/json');
    expect(typeof missing.body.error).toBe('string');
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
