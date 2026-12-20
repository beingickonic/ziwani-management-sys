import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./tests/globalSetup.ts'],
    setupFiles: ['./tests/env.ts'],
    include: ['tests/**/*.test.ts'],
    // One shared Neon PostgreSQL test branch: run test files one at a time.
    fileParallelism: false,
    testTimeout: 240000,
    hookTimeout: 60000,
  },
});
