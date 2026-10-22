import { defineConfig, devices } from '@playwright/test';

// Must match apps/editor/vite.config.ts (and follow the same env override).
const EDITOR_PORT = process.env['BIG_RIG_EDITOR_PORT'] ?? '24780';
const EDITOR_URL = `http://localhost:${EDITOR_PORT}`;
const RUNTIME_URL = 'http://localhost:4781';
const ANIMATION_URL = 'http://localhost:4782';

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
    {
      // Task-22 portable runtime example; the app has no editor dependency.
      name: 'runtime-example',
      testDir: './apps/runtime-example',
      testMatch: ['test/**/*.spec.ts'],
      use: { ...devices['Desktop Chrome'], baseURL: RUNTIME_URL },
    },
    {
      // Animation demo: view-layer contract suite (task 09).
      name: 'animation-demo',
      testDir: './apps/animation-demo',
      testMatch: ['test/**/*.spec.ts'],
      use: { ...devices['Desktop Chrome'], baseURL: ANIMATION_URL },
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
      command: 'npm run dev:runtime',
      url: RUNTIME_URL,
      reuseExistingServer: !process.env['CI'],
      timeout: 120_000,
    },
    {
      command: 'npm run dev:animation',
      url: ANIMATION_URL,
      reuseExistingServer: !process.env['CI'],
      timeout: 120_000,
    },
  ],
});
