import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Deliberately uncommon port so local dev servers and other apps rarely collide.
// Override per checkout with BIG_RIG_EDITOR_PORT (e.g. when running two worktrees).
const EDITOR_PORT = Number(process.env['BIG_RIG_EDITOR_PORT'] ?? '24780');
if (!Number.isInteger(EDITOR_PORT) || EDITOR_PORT < 1 || EDITOR_PORT > 65_535) {
  throw new RangeError(
    `BIG_RIG_EDITOR_PORT must be an integer between 1 and 65535, received "${String(
      process.env['BIG_RIG_EDITOR_PORT'],
    )}".`,
  );
}

export default defineConfig({
  plugins: [react()],
  define: {
    // poly2tri (core mesh triangulator) references the CommonJS `global` object
    // in its UMD wrapper. Vite's dev server does not define it in the browser.
    global: 'globalThis',
  },
  resolve: {
    alias: {
      // Resolve the workspace core from source so dev/test never need a core build.
      '@big-rig/core': fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
      '@big-rig/view': fileURLToPath(new URL('../../packages/view/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: EDITOR_PORT,
    strictPort: true,
  },
  preview: {
    port: EDITOR_PORT,
    strictPort: true,
  },
});
