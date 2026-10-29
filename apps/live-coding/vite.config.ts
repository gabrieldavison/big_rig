import { defineConfig } from 'vite';

/** Live-coding app; the editor window renders the sketch output. */
export default defineConfig({
  server: {
    port: 4784,
    strictPort: true,
  },
  preview: {
    port: 4784,
    strictPort: true,
  },
});
