import { describe, expect, it } from 'vitest';
import { appSchema, catalogSchema, loadApp, loadCatalog, selectCases, appDir } from './index.js';

describe('application registry', () => {
  it('loads distinct approved origins for the two demo apps', async () => {
    const alpha = await loadApp('demo-alpha');
    const beta = await loadApp('demo-beta');
    expect(alpha.environments.local?.allowedOrigins).toEqual(['http://127.0.0.1:4101']);
    expect(beta.environments.local?.allowedOrigins).toEqual(['http://127.0.0.1:4102']);
    expect(alpha.environments.local?.allowedOrigins).not.toEqual(beta.environments.local?.allowedOrigins);
  });
  it('rejects path traversal and out-of-scope URLs', () => {
    expect(() => appDir('../demo-beta')).toThrow('Invalid app ID');
    expect(() => appSchema.parse({id: 'demo-alpha', name: 'Unsafe', environments: {local: {baseURL: 'https://other.example', apiBaseURL: 'https://other.example', allowedOrigins: ['https://allowed.example']}}, browsers: ['chromium'], criticalFlows: [], maxDiscoveryPages: 1, maxRunMinutes: 1})).toThrow();
  });
});

describe('catalog', () => {
  it('keeps test IDs and suites app-specific', async () => {
    const alpha = await loadCatalog('demo-alpha');
    const beta = await loadCatalog('demo-beta');
    expect(selectCases(alpha, {suite: 'smoke'}).map(item => item.id)).toEqual(['ALPHA-UI-001']);
    expect(selectCases(beta, {suite: 'smoke'}).map(item => item.id)).toEqual(['BETA-UI-001']);
    expect(() => selectCases(alpha, {test: 'BETA-UI-001'})).toThrow('Unknown test ID');
    expect(selectCases(alpha, {role: 'member'}).map(item => item.id)).toEqual(['ALPHA-AUTH-001']);
  });
  it('rejects unknown suite members', async () => {
    const catalog = await loadCatalog('demo-alpha');
    expect(() => catalogSchema.parse({...catalog, suites: {smoke: ['BETA-UI-001']}})).toThrow();
  });
});
