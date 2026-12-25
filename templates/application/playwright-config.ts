import {defineConfig, devices} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {appDir} from '../../packages/core/src/registry.js';
import {appSchema} from '../../packages/core/src/schemas.js';

export function externalConfig(appId: string) {
  const app = appSchema.parse(JSON.parse(readFileSync(join(appDir(appId), 'qa.config.json'), 'utf8')));
  const environment = process.env.QA_ENV ?? Object.keys(app.environments)[0]!;
  const env = app.environments[environment];
  if (!env) throw new Error(`Unknown environment ${environment}`);
  return defineConfig({
    testDir: join(appDir(appId), 'tests'), timeout: 30_000, retries: 0,
    use: {trace: 'retain-on-failure', screenshot: 'only-on-failure'},
    projects: [
      ...app.browsers.map(browser => ({name: browser, testMatch: '**/e2e/**/*.spec.ts', use: {...devices['Desktop Chrome'], browserName: browser, baseURL: env.baseURL, channel: browser === 'chromium' && process.env.QA_BROWSER_CHANNEL === 'chrome' ? 'chrome' : undefined}})),
      {name: 'api', testMatch: '**/api/**/*.spec.ts', use: {baseURL: env.apiBaseURL}}
    ]
  });
}
