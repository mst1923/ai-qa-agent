import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';
import { appDir } from '../packages/core/src/registry.js';

export function demoConfig(appId: 'demo-alpha' | 'demo-beta', port: number) {
  const baseURL = `http://127.0.0.1:${port}`;
  return defineConfig({
    testDir: join(appDir(appId), 'tests'),
    timeout: 15_000,
    expect: {timeout: 5_000},
    fullyParallel: false,
    retries: 0,
    workers: 1,
    use: {baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure'},
    projects: [
      {name: 'chromium', testMatch: '**/e2e/**/*.spec.ts', use: {...devices['Desktop Chrome'], channel: process.env.QA_BROWSER_CHANNEL === 'chrome' ? 'chrome' : undefined}},
      {name: 'api', testMatch: '**/api/**/*.spec.ts'}
    ]
  });
}
