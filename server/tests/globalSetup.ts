import { execSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const serverDir = resolve(import.meta.dirname, '..');
const TEST_URL = 'file:./test.db';

/** Creates a fresh SQLite file (prisma/test.db) from the real migrations. Never touches dev.db. */
export default function setup() {
  for (const suffix of ['', '-journal']) {
    const file = resolve(serverDir, 'prisma', `test.db${suffix}`);
    if (existsSync(file)) rmSync(file);
  }
  execSync('npx prisma migrate deploy', {
    cwd: serverDir,
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: TEST_URL },
  });
}
