import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    setupFiles: ['tests/setup/env.js'],
    pool: 'forks', // argon2 is a native module; separate processes are safest
    testTimeout: 30_000,
    hookTimeout: 180_000, // first run downloads the MongoDB binary for mongodb-memory-server
  },
});
