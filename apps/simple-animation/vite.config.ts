import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/**
 * Minimal animation example.
 *
 * It imports the canonical fixture files directly from the repository and
 * resolves `@big-rig/core` from source, so the example runs without a separate
 * core build. The workspace allow-root is needed for the `fixtures/` imports.
 */
const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  define: {
    // poly2tri (reachable through core's mesh module) references the CommonJS
    // `global` object in its UMD wrapper.
    global: 'globalThis',
  },
  resolve: {
    alias: {
      '@big-rig/core': fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
      '@big-rig/view': fileURLToPath(new URL('../../packages/view/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 4783,
    strictPort: true,
    fs: {
      allow: [workspaceRoot],
    },
  },
  preview: {
    port: 4783,
    strictPort: true,
  },
});
