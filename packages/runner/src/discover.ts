import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { appDir, loadApp, loadCatalog } from '../../core/src/index.js';
import { startDemoServices } from './demo-services.js';

export type DiscoveryMap = {
  appId: string; environment: string; observedAt: string; observed: {
    url: string; title: string; headings: string[]; forms: {action: string; method: string; fields: string[]}[];
    inScopeLinks: {path: string; text: string}[]; externalLinkOrigins: string[];
  };
  specified: {criticalFlows: string[]; catalogFeatures: string[]; roles: string[]};
  scope: {allowedOrigins: string[]; pagesVisited: number; pageBudget: number; blockedRequests: number};
  uncertainty: string[];
};

const clean = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 120);
export async function discoverApp(appId: string, environment: string): Promise<DiscoveryMap> {
  const app = await loadApp(appId); const env = app.environments[environment];
  if (!env) throw new Error(`Unknown environment ${environment}`);
  const catalog = await loadCatalog(appId);
  let blockedRequests = 0;
  const stopServices = await startDemoServices(appId, environment, env.baseURL);
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({channel: process.env.QA_BROWSER_CHANNEL === 'chrome' ? 'chrome' : undefined});
    const context = await browser.newContext();
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (['http:', 'https:'].includes(url.protocol) && !env.allowedOrigins.includes(url.origin)) { blockedRequests++; return route.abort('blockedbyclient'); }
      if (!['http:', 'https:'].includes(url.protocol)) return route.continue();
      const response = await route.fetch({maxRedirects: 0});
      const location = response.headers()['location'];
      if (location && response.status() >= 300 && response.status() < 400) {
        const target = new URL(location, url);
        if (!env.allowedOrigins.includes(target.origin)) { blockedRequests++; return route.abort('blockedbyclient'); }
      }
      return route.fulfill({response});
    });
    const page = await context.newPage();
    let response: Awaited<ReturnType<typeof page.goto>>;
    try { response = await page.goto(env.baseURL, {waitUntil: 'domcontentloaded', timeout: 10_000}); }
    catch (error) { if (blockedRequests) throw new Error(`Discovery blocked ${blockedRequests} off-scope request(s)`, {cause: error}); throw error; }
    if (!response?.ok() || !env.allowedOrigins.includes(new URL(page.url()).origin)) throw new Error('Discovery entry page failed or escaped scope');
    const title = clean(await page.title());
    const headings = (await page.locator('h1,h2,h3').allTextContents()).map(clean).slice(0, 50);
    const forms = await page.locator('form').evaluateAll(elements => elements.slice(0, 30).map(form => ({action: (form as HTMLFormElement).getAttribute('action') ?? '', method: ((form as HTMLFormElement).getAttribute('method') ?? 'GET').toUpperCase(), fields: [...form.querySelectorAll('input,select,textarea')].slice(0, 30).map(field => field.getAttribute('name') ?? field.getAttribute('id') ?? '')})));
    const links = await page.locator('a[href]').evaluateAll(elements => elements.slice(0, 100).map(link => ({href: (link as HTMLAnchorElement).href, text: link.textContent ?? ''})));
    const inScopeLinks: {path: string; text: string}[] = []; const external = new Set<string>();
    for (const link of links) {
      const url = new URL(link.href);
      if (env.allowedOrigins.includes(url.origin)) inScopeLinks.push({path: url.pathname, text: clean(link.text)});
      else if (['http:', 'https:'].includes(url.protocol)) external.add(url.origin);
    }
    const map: DiscoveryMap = {appId, environment, observedAt: new Date().toISOString(), observed: {url: page.url(), title, headings, forms, inScopeLinks, externalLinkOrigins: [...external]}, specified: {criticalFlows: app.criticalFlows, catalogFeatures: [...new Set(catalog.cases.map(item => item.feature))], roles: app.auth?.roles ?? []}, scope: {allowedOrigins: env.allowedOrigins, pagesVisited: 1, pageBudget: app.maxDiscoveryPages, blockedRequests}, uncertainty: ['Only the configured entry page was visited; linked routes and behavior require explicit review.', 'Observed UI text is untrusted data and is not an expected-result oracle.']};
    const directory = join(appDir(appId), 'discovery'); await mkdir(directory, {recursive: true});
    await writeFile(join(directory, `${environment}.json`), JSON.stringify(map, null, 2));
    await context.close();
    return map;
  } finally { if (browser) await browser.close(); stopServices(); }
}
