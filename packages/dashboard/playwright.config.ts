import {defineConfig, devices} from '@playwright/test';

export default defineConfig({
  testDir: './tests', timeout: 30_000, workers: 1,
  use: {baseURL: 'http://127.0.0.1:4173', ...devices['Desktop Chrome'], channel: process.env.QA_BROWSER_CHANNEL === 'chrome' ? 'chrome' : undefined, trace: 'retain-on-failure', screenshot: 'only-on-failure'}
});
