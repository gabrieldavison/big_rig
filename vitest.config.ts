import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const coreEntry = fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url));
const viewEntry = fileURLToPath(new URL('./packages/view/src/index.ts', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@big-rig/core': coreEntry,
      '@big-rig/view': viewEntry,
    },
  },
  test: {
    environment: 'node',
    include: [
      'packages/*/test/**/*.test.ts',
      'apps/*/test/**/*.test.{ts,tsx}',
      'scripts/test/**/*.test.mjs',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'],
  },
});
