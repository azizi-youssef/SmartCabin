import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests: a real browser against the PRODUCTION build and the LOCAL Supabase stack,
 * with its development seed (supabase/seed.sql). Nothing here talks to a hosted project.
 *
 *   pnpm stack:start    local Supabase (Docker)
 *   pnpm build          the build under test (the global setup refuses an older one)
 *   pnpm test:e2e       this suite; starts `next start` on port 3101 unless one already answers
 *
 * One worker: the machine is short of memory, and the specs share the seeded accounts and queues.
 */
const port = Number(process.env['E2E_PORT'] ?? 3101);
const external = process.env['E2E_BASE_URL'];
const baseURL = external ?? `http://127.0.0.1:${port}`;
// By default the suite uses the Chromium that Playwright downloads for its own version
// (`pnpm exec playwright install chromium`). E2E_BROWSER_CHANNEL=chrome or msedge uses the Chrome or
// Edge already installed on the machine instead: nothing to download, but the browser version is not pinned.
const channel = process.env['E2E_BROWSER_CHANNEL'] || undefined;

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  outputDir: './test-results',
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env['CI'] ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL,
    // A missing element fails in 15 s, not after the whole test budget.
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    locale: 'fr-FR',
    timezoneId: 'Africa/Casablanca',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 800 }, ...(channel ? { channel } : {}) },
    },
  ],
  webServer: external
    ? undefined
    : {
        command: `pnpm exec next start --port ${port}`,
        url: `${baseURL}/fr/sign-in`,
        reuseExistingServer: true,
        timeout: 120_000,
        stdout: 'ignore',
        stderr: 'pipe',
      },
});
