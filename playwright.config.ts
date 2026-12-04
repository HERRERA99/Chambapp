import { defineConfig, devices } from '@playwright/test';

// End-to-end tests against Chambapp local built from this checkout (tools/e2e/stack.mjs).
// Start it with `npm run e2e:up`; `npm run e2e` runs the tests; `npm run e2e:down` removes it.
const port = Number(process.env.CHAMBAPP_E2E_PORT ?? 47890);

export default defineConfig({
  testDir: 'e2e',
  // The tests share one local database, so they run one after another.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
