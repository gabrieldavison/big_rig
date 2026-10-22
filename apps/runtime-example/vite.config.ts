import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/**
 * The runtime example imports the canonical fixture files with Vite `?raw`
 * imports from the repository `fixtures/` directory instead of copying them into
 * the app. The configured file-system allow root is the workspace root so both
 * the dev server and tests can read those files without a build-copy step.
 */
const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  define: {
    // poly2tri (reachable through core's mesh module) references the CommonJS
    // `global` object in its UMD wrapper. Vite's dev server does not define it
    // in the browser, so mirror the editor's dev-only shim.
    global: 'globalThis',
  },
  resolve: {
    alias: {
      // Resolve the workspace core from source so dev/build never need a core build.
      '@big-rig/core': fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
      '@big-rig/view': fileURLToPath(new URL('../../packages/view/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 4781,
    strictPort: true,
    fs: {
      allow: [workspaceRoot],
    },
  },
  preview: {
    port: 4781,
    strictPort: true,
  },
});
