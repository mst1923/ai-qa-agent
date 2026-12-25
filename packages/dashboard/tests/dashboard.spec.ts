import {test, expect} from '@playwright/test';
import {readFile, writeFile, rm, stat} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {join, relative, resolve, sep} from 'node:path';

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
    await expect(page.getByRole('status').filter({hasText: 'Running selected tests complete: passed'})).toBeVisible({timeout: 20_000});
    await expect(page.getByText('Failed IDs: None')).toBeVisible();
  } finally {
    await writeFile(catalogPath, originalCatalog); await writeFile(planPath, originalPlan);
    await rm(specPath, {force: true}); await writeFile(draftPath, originalDraft);
  }
});

test('onboard a local app, plan, approve, run, inspect failure and rerun its saved ID', async ({page, request}) => {
  test.setTimeout(150_000);
  const root = resolve(import.meta.dirname, '../../..');
  const app = join(root, 'apps', 'demo-gamma');
  const artifacts = [app, join(root, '.qa-artifacts', 'demo-gamma'), join(root, '.qa-artifacts', 'draft-validation', 'demo-gamma')];
  for (const path of artifacts) {const rel = relative(root, path); if (!rel || rel.startsWith('..') || rel.startsWith(sep)) throw new Error('Cleanup target left the test workspace');}
  let created = false;
  try {
    await expect(stat(app)).rejects.toMatchObject({code: 'ENOENT'});
    await page.goto('/');
    await page.getByRole('textbox', {name: 'App ID'}).fill('demo-gamma');
    await page.getByRole('textbox', {name: 'Name', exact: true}).fill('Gamma Journal');
    await page.getByRole('textbox', {name: 'Approved base URL'}).fill('http://127.0.0.1:4103');
    await page.getByRole('checkbox', {name: 'I am authorized to test this application'}).check();
    created = true;
    await page.getByRole('button', {name: 'Add application'}).click();
    await expect(page.getByRole('combobox', {name: 'Application'})).toHaveValue('demo-gamma');

    await page.getByRole('button', {name: 'Coverage', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Initial coverage plan'})).toBeVisible();
    await page.getByRole('textbox', {name: 'Requirement ID'}).fill('GAMMA-REQ-1');
    await page.getByRole('textbox', {name: 'Approved requirement'}).fill('A visitor can create a journal entry by title and see that title in the Items list.');
    await page.getByRole('textbox', {name: 'Case ID'}).fill('GAMMA-UI-001');
    await page.getByRole('textbox', {name: 'Feature'}).fill('journal entries');
    await page.getByRole('textbox', {name: 'Scenario'}).fill('Create a journal entry');
    await page.getByRole('textbox', {name: 'Risk'}).fill('Entry is lost after submission');
    await page.getByRole('textbox', {name: 'Expected result'}).fill('The submitted title is visible in the Items list');
    await page.getByRole('textbox', {name: 'Strategy'}).fill('Cover the critical visitor entry flow in the UI.');
    await page.getByRole('textbox', {name: 'Smoke rationale'}).fill('The entry flow is the smallest useful visible check.');
    await page.getByRole('button', {name: 'Save initial plan'}).click();
    await expect(page.getByRole('cell', {name: 'GAMMA-UI-001'})).toBeVisible();

    await page.getByRole('button', {name: 'Workflow'}).click();
    await expect(page.getByRole('combobox', {name: 'Coverage ID'})).toHaveValue('GAMMA-UI-001');
    await page.getByRole('textbox', {name: 'Test title'}).fill('Create a journal entry');
    await page.getByRole('textbox', {name: 'Tags, separated by spaces'}).fill('@regression @feature-journal');
    await page.getByRole('button', {name: 'Save draft'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Saving draft complete'})).toBeVisible();
    await page.getByRole('button', {name: 'Preview TypeScript'}).click();
    await expect(page.locator('.workflow-preview pre')).toContainText('GAMMA-UI-001');
    await page.getByRole('button', {name: 'Validate draft'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Validation: passed'})).toBeVisible();
    await page.getByRole('checkbox', {name: 'I reviewed this exact TypeScript preview'}).check();
    await page.getByRole('button', {name: 'Approve to catalog'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Approving workflow complete'})).toBeVisible();

    await page.getByRole('button', {name: 'Suites'}).click();
    await page.getByRole('combobox', {name: 'Suite'}).selectOption('regression');
    await expect(page.locator('.suite-list')).toContainText('GAMMA-UI-001');
    await page.getByRole('button', {name: 'Runs'}).click();
    await page.getByRole('combobox', {name: 'Test ID'}).selectOption('GAMMA-UI-001');
    await page.getByRole('combobox', {name: 'Suite'}).selectOption('regression');
    await page.getByRole('combobox', {name: 'Project'}).selectOption('chromium');
    await page.getByRole('button', {name: 'Run suite'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Running selected tests complete: passed'})).toBeVisible();
    const reportLink = page.getByRole('link', {name: 'JSON report'});
    await expect(reportLink).toBeVisible();
    expect((await request.get((await reportLink.getAttribute('href'))!)).status()).toBe(200);

    const child = spawn(process.execPath, ['--import', 'tsx', 'packages/cli/src/index.ts', 'run', '--app', 'demo-gamma', '--env', 'local', '--test', 'GAMMA-UI-001', '--project', 'chromium'], {cwd: root, env: {...process.env, QA_DEMO_FAULT: 'drop-item'}, stdio: ['ignore', 'pipe', 'pipe']});
    let output = ''; child.stdout.on('data', chunk => {output += String(chunk);}); child.stderr.on('data', chunk => {output += String(chunk);});
    const code = await new Promise<number>(resolve => child.once('exit', value => resolve(value ?? 1)));
    expect(code, output).toBe(1);
    const failedId = /"runId": "([0-9a-f-]{36})"/.exec(output)?.[1]; expect(failedId).toBeTruthy();
    await page.getByRole('button', {name: 'Refresh'}).click();
    await page.locator('.run-list button').filter({hasText: failedId!.slice(0, 8)}).click();
    await expect(page.getByText('Failed IDs: GAMMA-UI-001')).toBeVisible();
    await expect(page.getByText('The submitted title is visible in the Items list')).toBeVisible();
    await page.getByRole('button', {name: 'Rerun failed'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Rerunning saved failed IDs complete'})).toBeVisible();
    await expect(page.getByText('Failed IDs: None')).toBeVisible();
    expect((await request.get(`/api/manifest?app=demo-gamma&run=${failedId}`)).status()).toBe(200);
  } finally {
    if (created) for (const path of artifacts) await rm(path, {recursive: true, force: true});
  }
});
