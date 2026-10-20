import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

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
    },
  },
  server: {
    port: 4780,
    strictPort: true,
  },
  preview: {
    port: 4780,
    strictPort: true,
  },
});
