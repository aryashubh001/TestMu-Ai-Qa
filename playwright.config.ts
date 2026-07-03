import { defineConfig, devices } from '@playwright/test';
import 'dotenv/config';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/html', open: 'never' }],
    ['json', { outputFile: 'reports/last-run.json' }],
  ],
  use: {
    baseURL: process.env.UI_BASE_URL ?? 'https://www.saucedemo.com',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testMatch: ['login/**/*.spec.ts', 'dashboard/**/*.spec.ts'],
    },
    {
      name: 'api',
      use: {
        baseURL: process.env.API_BASE_URL ?? 'https://dummyjson.com',
      },
      testMatch: ['api/**/*.spec.ts'],
    },
  ],
});
