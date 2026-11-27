import { defineConfig, devices } from '@playwright/test';

const API_PORT = 4100;
const WEB_PORT = 5174;
const webOrigin = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: webOrigin,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'en-IN',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // API on an in-memory MongoDB replica set with the demo data seeded.
      command: 'npm run e2e:api -w @krishilink/api',
      url: `http://localhost:${API_PORT}/api/v1/health`,
      timeout: 300_000,
      reuseExistingServer: false,
      env: { E2E_API_PORT: String(API_PORT), E2E_WEB_ORIGIN: webOrigin },
    },
    {
      command: `npm run dev -w @krishilink/web -- --port ${WEB_PORT} --strictPort`,
      url: webOrigin,
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        VITE_API_BASE_URL: `http://localhost:${API_PORT}/api/v1`,
        VITE_DEMO_MODE: 'true',
      },
    },
  ],
});
