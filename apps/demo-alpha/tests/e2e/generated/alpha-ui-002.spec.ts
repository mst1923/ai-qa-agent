import { test, expect } from '@playwright/test';

test("[ALPHA-UI-002] Create a task from a reviewed structured workflow @regression @feature-tasks", async ({page}) => {
  const scopeOrigin = process.env.QA_SCOPE_ORIGIN;
  if (!scopeOrigin) throw new Error('Registered scope origin is required');
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (!['http:', 'https:'].includes(url.protocol)) return route.continue();
    if (url.origin !== scopeOrigin) return route.abort('blockedbyclient');
    const response = await route.fetch({maxRedirects: 0});
    const location = response.headers()['location'];
    if (location && response.status() >= 300 && response.status() < 400 && new URL(location, url).origin !== scopeOrigin) return route.abort('blockedbyclient');
    return route.fulfill({response});
  });
  await page.goto("/");
  await page.getByRole('textbox', {name: "Title"}).fill("Synthetic workflow item");
  await page.getByRole("button", {name: "Add item"}).click();
  await expect(page.getByRole("listitem").filter({hasText: "Synthetic workflow item"})).toBeVisible();
});
