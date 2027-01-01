import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright e2e config.
 *
 * Two tiers (see docs/TESTING.md):
 *  - landing/auth-page/responsive specs need only the built frontend.
 *  - workspace specs need the API + Firebase Auth emulator + PostgreSQL,
 *    seeded by tests/e2e/global-setup.ts; CI (.github/workflows/ci.yml,
 *    e2e job) provides all three. Locally, run
 *    `npm run test:e2e:staging` equivalents per TESTING.md.
 * PLAYWRIGHT_SKIP_WEBSERVER=1 when a preview server is already running.
 */
const configDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(configDir, '..', '..');
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:4173';
const skipWebServer = process.env.PLAYWRIGHT_SKIP_WEBSERVER === '1';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 5'] } },
  ],
  ...(skipWebServer
    ? {}
    : {
        webServer: {
          command:
            'npm run build:shared && npm run build:web && npm run preview --workspace=@vozavira/web -- --port 4173 --host 127.0.0.1',
          cwd: repoRoot,
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 300_000,
        },
      }),
});
