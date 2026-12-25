import {test, expect} from '@playwright/test';
import {readFile, writeFile, rm} from 'node:fs/promises';
import {resolve} from 'node:path';

test('navigate coverage, persist suite order and run API from the dashboard', async ({page}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', {name: 'Overview'})).toBeVisible();
  await expect(page.getByRole('combobox', {name: 'Application'})).toHaveValue('demo-alpha');
  await page.getByRole('button', {name: 'Coverage', exact: true}).click();
  await expect(page.getByRole('cell', {name: 'ALPHA-AUTH-001'})).toBeVisible();

  await page.getByRole('button', {name: 'Suites'}).click();
  await page.getByRole('combobox', {name: 'Suite'}).selectOption('regression');
  await expect(page.locator('.suite-list li code').first()).toHaveText('ALPHA-UI-001');
  await page.getByRole('button', {name: 'Move ALPHA-UI-001 down'}).click();
  await page.getByRole('button', {name: 'Save order'}).click();
  await expect(page.getByRole('status')).toContainText('Saving suite order complete');
  await page.reload();
  await page.getByRole('button', {name: 'Suites'}).click();
  await page.getByRole('combobox', {name: 'Suite'}).selectOption('regression');
  await expect(page.locator('.suite-list li code').first()).toHaveText('ALPHA-API-001');
  await page.getByRole('button', {name: 'Move ALPHA-UI-001 up'}).click();
  await page.getByRole('button', {name: 'Save order'}).click();
  await expect(page.getByRole('status')).toContainText('Saving suite order complete');

  await page.locator('.suite-list li').filter({hasText: 'ALPHA-API-001'}).dragTo(page.locator('.suite-list li').filter({hasText: 'ALPHA-UI-001'}));
  await expect(page.locator('.suite-list li code').first()).toHaveText('ALPHA-API-001');
  await page.getByRole('button', {name: 'Save order'}).click();
  await expect(page.getByRole('status')).toContainText('Saving suite order complete');
  await page.getByRole('button', {name: 'Move ALPHA-UI-001 up'}).click();
  await page.getByRole('button', {name: 'Save order'}).click();
  await expect(page.getByRole('status')).toContainText('Saving suite order complete');

  await page.getByRole('button', {name: 'Runs'}).click();
  await page.getByRole('combobox', {name: 'Suite'}).selectOption('api');
  await page.getByRole('combobox', {name: 'Project'}).selectOption('api');
  await page.getByRole('button', {name: 'Run suite'}).click();
  await expect(page.getByRole('status')).toContainText('Running selected tests complete');
  await expect(page.getByText('Failed IDs: None')).toBeVisible();
});

test('reject cross-origin and missing-CSRF command requests', async ({request}) => {
  const blockedOrigin = await request.post('/api/run', {headers: {'origin': 'https://evil.example', 'content-type': 'application/json'}, data: {appId: 'demo-alpha', environment: 'local', suite: 'api'}});
  expect(blockedOrigin.status()).toBe(403);
  const blockedCsrf = await request.post('/api/run', {data: {appId: 'demo-alpha', environment: 'local', suite: 'api'}});
  expect(blockedCsrf.status()).toBe(403);
});

test('review a structured workflow, approve it and run the accepted test', async ({page}) => {
  test.setTimeout(120_000);
  const app = resolve(import.meta.dirname, '../../../apps/demo-beta');
  const catalogPath = resolve(app, 'catalog/catalog.json'); const planPath = resolve(app, 'plans/coverage.json');
  const specPath = resolve(app, 'tests/e2e/generated/beta-ui-002.spec.ts');
  const draftPath = resolve(app, 'recordings/drafts/workflows/BETA-UI-002.json');
  const importedPath = resolve(app, 'recordings/drafts/create-note.spec-1e3f62de8763.ts');
  const originalCatalog = await readFile(catalogPath); const originalPlan = await readFile(planPath); const originalDraft = await readFile(draftPath);
  try {
    await page.goto('/');
    await page.getByRole('combobox', {name: 'Application'}).selectOption('demo-beta');
    await page.getByRole('button', {name: 'Workflow'}).click();
    await expect(page.getByRole('combobox', {name: 'Coverage ID'})).toHaveValue('BETA-UI-002');
    await page.getByRole('textbox', {name: 'Test title'}).fill('Create a note from a reviewed structured workflow');
    await page.getByRole('textbox', {name: 'Tags, separated by spaces'}).fill('@regression @feature-notes');
    await page.getByRole('textbox', {name: 'Imported recording draft path'}).fill(importedPath);
    await page.getByRole('button', {name: 'Convert imported recording to steps'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Converting recording complete'})).toBeVisible();
    await expect(page.getByRole('textbox', {name: 'Value'})).toHaveValue('Synthetic draft note');
    await page.getByRole('button', {name: 'Move step 4 up'}).click();
    await page.getByRole('button', {name: 'Move step 3 down'}).click();
    await page.getByRole('button', {name: 'Save draft'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Saving draft complete'})).toBeVisible();
    await page.getByRole('button', {name: 'Preview TypeScript'}).click();
    await expect(page.locator('.workflow-preview pre')).toContainText('Synthetic draft note');
    await page.getByRole('button', {name: 'Validate draft'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Validation: passed'})).toBeVisible();
    await page.getByRole('checkbox', {name: 'I reviewed this exact TypeScript preview'}).check();
    await page.getByRole('button', {name: 'Approve to catalog'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Approving workflow complete'})).toBeVisible();
    await page.getByRole('button', {name: 'Runs'}).click();
    await page.getByRole('combobox', {name: 'Test ID'}).selectOption('BETA-UI-002');
    await page.getByRole('combobox', {name: 'Suite'}).selectOption('regression');
    await page.getByRole('combobox', {name: 'Project'}).selectOption('chromium');
    await page.getByRole('button', {name: 'Run suite'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Running selected tests complete: passed'})).toBeVisible();
    await expect(page.getByText('Failed IDs: None')).toBeVisible();
  } finally {
    await writeFile(catalogPath, originalCatalog); await writeFile(planPath, originalPlan);
    await rm(specPath, {force: true}); await writeFile(draftPath, originalDraft);
  }
});
