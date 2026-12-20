import { config as loadDotenv } from 'dotenv';
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

const serverDir = resolve(import.meta.dirname, '..');

/** Verifies dedicated Neon test branch config and deploys migrations ONLY to the test branch. */
export default function setup() {
  loadDotenv({ path: resolve(serverDir, '.env'), quiet: true });

  const testUrl = process.env.TEST_DATABASE_URL?.trim();
  const testDirectUrl = process.env.TEST_DIRECT_URL?.trim();
  const testBranchId = process.env.TEST_NEON_BRANCH_ID?.trim();
  const forbiddenHost = process.env.MAIN_NEON_HOST_FORBIDDEN?.trim();

  if (!testUrl || !testDirectUrl || !testBranchId) {
    throw new Error(
      'Missing TEST_DATABASE_URL, TEST_DIRECT_URL, or TEST_NEON_BRANCH_ID. Refusing to run server tests.',
    );
  }
  if (!testUrl.startsWith('postgres://') && !testUrl.startsWith('postgresql://')) {
    throw new Error('TEST_DATABASE_URL must be PostgreSQL.');
  }
  if (!testDirectUrl.startsWith('postgres://') && !testDirectUrl.startsWith('postgresql://')) {
    throw new Error('TEST_DIRECT_URL must be PostgreSQL.');
  }

  const pooledHost = new URL(testUrl).hostname;
  const directHost = new URL(testDirectUrl).hostname;
  if (!pooledHost.includes('-pooler.') || directHost.includes('-pooler.')) {
    throw new Error('TEST_DATABASE_URL must be pooled (-pooler.) and TEST_DIRECT_URL must be direct.');
  }
  if (forbiddenHost && (pooledHost.includes(forbiddenHost) || directHost.includes(forbiddenHost))) {
    throw new Error('SAFETY STOP: refusing to migrate or test against forbidden production host!');
  }

  execSync('npx prisma migrate deploy', {
    cwd: serverDir,
    stdio: 'pipe',
    env: {
      ...process.env,
      DATABASE_URL: testUrl,
      DIRECT_URL: testDirectUrl,
    },
  });
}
