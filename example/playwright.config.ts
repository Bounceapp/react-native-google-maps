import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.WEB_PORT ?? 8082);

export default defineConfig({
  testDir: './e2e/web',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://localhost:${port}`,
    ...devices['Pixel 7'],
    trace: 'retain-on-failure',
  },
  // Reuses a running `expo start` (or starts one) so the bundle has the .env keys.
  webServer: {
    command: `pnpm exec expo start --web --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
