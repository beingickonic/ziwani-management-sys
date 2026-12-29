/**
 * Shared log redaction helper.
 * Masks credentials, database URIs, JWTs, session cookies, full Kenyan phone numbers,
 * and M-Pesa transaction codes before diagnostic text is written to runtime logs.
 */
export function redactSensitive(text: string): string {
  return text
    .replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, '[REDACTED_DATABASE_URL]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_JWT]')
    .replace(/ziwani_session=[^;\s]+/gi, 'ziwani_session=[REDACTED]')
    .replace(
      /(password|passwd|secret|token|jwt|cookie|authorization|api[_-]?key|database_url|direct_url)\s*([:=])\s*([^\s,;'"}\]]+)/gi,
      '$1$2[REDACTED]',
    )
    .replace(/(?<![\dA-Za-z])(?:\+?254[\s-]?|0)[71]\d(?:[\s-]?\d){7}(?!\d)/g, '[REDACTED_PHONE]')
    .replace(/(?<![A-Za-z0-9_-])[A-Z0-9]{10}(?![A-Za-z0-9_-])/g, (match) => {
      const letters = (match.match(/[A-Z]/g) || []).length;
      const digits = (match.match(/\d/g) || []).length;
      return letters >= 3 && digits >= 2 ? '[REDACTED_MPESA_CODE]' : match;
    });
}

export interface RedactedErrorSummary {
  name: string;
  code?: string;
  message: string;
  stack?: string;
}

/** Extracts only redacted error metadata so raw error objects never reach runtime logs. */
export function summarizeError(err: unknown): RedactedErrorSummary {
  const name = err instanceof Error ? err.name : 'UnknownError';
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'string'
      ? (err as { code: string }).code
      : undefined;
  const message = err instanceof Error ? err.message : String(err ?? 'unknown error');
  const stack = err instanceof Error ? err.stack : undefined;

  return {
    name,
    ...(code ? { code } : {}),
    message: redactSensitive(message),
    ...(stack ? { stack: redactSensitive(stack) } : {}),
  };
}
