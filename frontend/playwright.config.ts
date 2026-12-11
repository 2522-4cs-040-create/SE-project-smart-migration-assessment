import { defineConfig } from '@playwright/test';

/**
 * End-to-end UI test. Requires the API and the Vite dev server to be running
 * against a freshly seeded DISPOSABLE database (see README → Testing).
 * Uses the locally installed Chrome (no browser download needed).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    channel: process.env.E2E_CHANNEL ?? 'chrome',
    headless: true,
    screenshot: 'only-on-failure',
  },
});
