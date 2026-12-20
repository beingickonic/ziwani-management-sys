import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../lib/httpError';

/** Redacts credentials, tokens, cookies, and database URIs before writing error diagnostics to logs. */
export function redactSensitive(text: string): string {
  return text
    .replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, '[REDACTED_DATABASE_URL]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_JWT]')
    .replace(/ziwani_session=[^;\s]+/gi, 'ziwani_session=[REDACTED]')
    .replace(
      /(password|passwd|secret|token|jwt|cookie|authorization|api[_-]?key|database_url|direct_url)\s*([:=])\s*([^\s,;'"}\]]+)/gi,
      '$1$2[REDACTED]',
    );
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'Not found.' });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid request.' });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, ...err.extra });
    return;
  }
  if (err && typeof err === 'object' && 'type' in err && err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Request body is not valid JSON.' });
    return;
  }

  const name = err instanceof Error ? err.name : 'UnknownError';
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'string'
      ? (err as { code: string }).code
      : undefined;
  const message = err instanceof Error ? err.message : String(err ?? 'unknown error');
  const stack = err instanceof Error ? err.stack : undefined;

  // Never log request bodies, headers, cookies, or environment variable values.
  console.error('Unhandled error:', {
    name,
    ...(code ? { code } : {}),
    message: redactSensitive(message),
    ...(stack ? { stack: redactSensitive(stack) } : {}),
  });
  res.status(500).json({ error: 'Something went wrong. Try again.' });
};
