import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';

// Load server/.env quietly when present. Existing environment variables take precedence.
loadDotenv({ path: resolve(import.meta.dirname, '../.env'), quiet: true });

function assertTestPostgresConfig(): void {
  const testUrl = process.env.TEST_DATABASE_URL?.trim();
  const testDirectUrl = process.env.TEST_DIRECT_URL?.trim();
  const testBranchId = process.env.TEST_NEON_BRANCH_ID?.trim();
  const forbiddenHost = process.env.MAIN_NEON_HOST_FORBIDDEN?.trim();

  if (!testUrl || !testDirectUrl) {
    throw new Error(
      'Missing TEST_DATABASE_URL or TEST_DIRECT_URL. Refusing to run tests without an explicit Neon test branch configuration (never falls back to DATABASE_URL or dev.db).',
    );
  }
  if (!testUrl.startsWith('postgres://') && !testUrl.startsWith('postgresql://')) {
    throw new Error('TEST_DATABASE_URL must be a PostgreSQL connection string (SQLite is forbidden).');
  }
  if (!testDirectUrl.startsWith('postgres://') && !testDirectUrl.startsWith('postgresql://')) {
    throw new Error('TEST_DIRECT_URL must be a PostgreSQL connection string (SQLite is forbidden).');
  }

  const pooledHost = new URL(testUrl).hostname;
  const directHost = new URL(testDirectUrl).hostname;
  if (!pooledHost.includes('-pooler.')) {
    throw new Error('TEST_DATABASE_URL must use a pooled Neon endpoint containing "-pooler.".');
  }
  if (directHost.includes('-pooler.')) {
    throw new Error('TEST_DIRECT_URL must use a direct (non-pooled) Neon endpoint without "-pooler.".');
  }
  if (!testBranchId) {
    throw new Error('Missing TEST_NEON_BRANCH_ID safety guard.');
  }
  if (forbiddenHost && (pooledHost.includes(forbiddenHost) || directHost.includes(forbiddenHost))) {
    throw new Error('SAFETY STOP: TEST_DATABASE_URL / TEST_DIRECT_URL points to the forbidden production Neon host!');
  }
}

assertTestPostgresConfig();

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.DIRECT_URL = process.env.TEST_DIRECT_URL;
process.env.ZIWANI_TEST_PG_VERIFIED = 'true';
process.env.JWT_SECRET = 'test-only-secret-test-only-secret-0123456789';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
process.env.LOGIN_LOCK_MINUTES = '15';
process.env.LOGIN_RATE_LIMIT_MAX = '1000';
process.env.REGISTER_RATE_LIMIT_MAX = '1000';
