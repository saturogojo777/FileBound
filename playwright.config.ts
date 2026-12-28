import { defineConfig } from '@playwright/test';

/**
 * E2E config for the Phase 4 privacy suite. Serves the production build
 * via `astro preview` (set PLAYWRIGHT_BASE_URL to test a deployed URL
 * instead — the same suite is the Phase 5 pre-launch check).
 */
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120_000,
  workers: 1,
  // GitHub reporter surfaces failures as workflow annotations (CI).
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:4321',
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: 'npm run preview',
        url: 'http://localhost:4321/',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
