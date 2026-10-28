import { defineConfig, devices } from '@playwright/test';

// Must match apps/editor/vite.config.ts (and follow the same env override).
const EDITOR_PORT = process.env['BIG_RIG_EDITOR_PORT'] ?? '24780';
const EDITOR_URL = `http://localhost:${EDITOR_PORT}`;
// Bridge used by apps/editor/test/bridge.spec.ts; port 24781 avoids the editor.
const BRIDGE_TEST_PORT = process.env['BIG_RIG_BRIDGE_TEST_PORT'] ?? '24781';
const BRIDGE_TEST_URL = `http://127.0.0.1:${BRIDGE_TEST_PORT}`;

export default defineConfig({
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
  },
  projects: [
    {
      // Task-01 smoke suite plus the task-07…21 editor/workflow suites.
      name: 'editor',
      testDir: './apps/editor',
      testMatch: ['e2e/**/*.spec.ts', 'test/**/*.spec.ts'],
      use: { ...devices['Desktop Chrome'], baseURL: EDITOR_URL },
    },
  ],
  webServer: [
    {
      command: 'npm run dev:editor',
      url: EDITOR_URL,
      reuseExistingServer: !process.env['CI'],
      timeout: 120_000,
    },
    {
      command: `node scripts/bridge.mjs --host 127.0.0.1 --port ${BRIDGE_TEST_PORT}`,
      url: `${BRIDGE_TEST_URL}/health`,
      reuseExistingServer: !process.env['CI'],
      timeout: 60_000,
    },
  ],
});
