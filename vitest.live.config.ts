import { defineConfig } from 'vitest/config';

// Tests that call the real map and forecast services. Not part of `npm test`.
export default defineConfig({
  test: { include: ['live/**/*.live.ts'], environment: 'node', testTimeout: 30_000, retry: 1 },
});
