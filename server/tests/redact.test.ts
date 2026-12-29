import { describe, expect, it } from 'vitest';
import { redactSensitive, summarizeError } from '../src/lib/redact';

describe('redactSensitive & summarizeError', () => {
  it('redacts database URLs, bearer tokens, JWTs, session cookies, and credential pairs', () => {
    const raw =
      'Failed postgresql://admin:myPass123@db.example/app with Bearer abc.def.ghi token=s3cr3t password=topsecret ziwani_session=sess123 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig123';
    const out = redactSensitive(raw);
    expect(out).toContain('[REDACTED_DATABASE_URL]');
    expect(out).toContain('Bearer [REDACTED]');
    expect(out).toContain('token=[REDACTED]');
    expect(out).toContain('password=[REDACTED]');
    expect(out).toContain('ziwani_session=[REDACTED]');
    expect(out).toContain('[REDACTED_JWT]');
    expect(out).not.toContain('myPass123');
    expect(out).not.toContain('s3cr3t');
    expect(out).not.toContain('topsecret');
    expect(out).not.toContain('sess123');
    expect(out).not.toContain('sig123');
  });

  it('redacts full Kenyan mobile phone numbers in local and international formats', () => {
    const raw =
      'Customer phones: 0712345678, 0712 345 678, 0712-345-678, +254712345678, +254 712 345 678, +254-712-345-678, 254112345678, 254 112 345 678, 254-112-345-678, 254 712 345 678, 254-712-345-678';
    const out = redactSensitive(raw);
    expect(out).not.toContain('0712345678');
    expect(out).not.toContain('0712 345 678');
    expect(out).not.toContain('0712-345-678');
    expect(out).not.toContain('+254712345678');
    expect(out).not.toContain('+254 712 345 678');
    expect(out).not.toContain('+254-712-345-678');
    expect(out).not.toContain('254112345678');
    expect(out).not.toContain('254 112 345 678');
    expect(out).not.toContain('254-112-345-678');
    expect(out).not.toContain('254 712 345 678');
    expect(out).not.toContain('254-712-345-678');
    expect(out.match(/\[REDACTED_PHONE\]/g)?.length).toBe(11);
  });

  it('redacts 10-character M-Pesa transaction codes without masking normal identifiers', () => {
    const raw = 'Ref QWE123RTY4 failed for FLK-2026-01 action TREATMENT_ADMINISTERED code P2002';
    const out = redactSensitive(raw);
    expect(out).toContain('[REDACTED_MPESA_CODE]');
    expect(out).not.toContain('QWE123RTY4');
    expect(out).toContain('FLK-2026-01');
    expect(out).toContain('TREATMENT_ADMINISTERED');
    expect(out).toContain('P2002');
  });

  it('summarizes Error instances with redacted message and stack and optional code', () => {
    const err = Object.assign(new Error('Call 0712345678 with QWE123RTY4 failed'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    err.stack = 'PrismaClientKnownRequestError: password=secret\n    at test.ts:1:1';
    const summary = summarizeError(err);
    expect(summary.name).toBe('PrismaClientKnownRequestError');
    expect(summary.code).toBe('P2002');
    expect(summary.message).toBe('Call [REDACTED_PHONE] with [REDACTED_MPESA_CODE] failed');
    expect(summary.stack).toContain('password=[REDACTED]');
    expect(summary.stack).not.toContain('secret');
  });

  it('handles non-Error values safely', () => {
    const summary = summarizeError('Raw token=abc123 failure');
    expect(summary).toEqual({
      name: 'UnknownError',
      message: 'Raw token=[REDACTED] failure',
    });
  });
});
