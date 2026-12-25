import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { appDir, catalogSchema, compileWorkflow, coverageSchema, loadCatalog, loadCoveragePlan, loadWorkflow, loadApp, ROOT, validateWorkflowContext, workflowFingerprint } from '../../core/src/index.js';
import { startDemoServices } from './demo-services.js';
import { validateDiscoveredTests } from './validate.js';

type Validation = {fingerprint: string; outcome: 'passed' | 'failed'; validatedAt: string; report: string; runId: string};
const validationRoot = (appId: string, id: string) => join(ROOT, '.qa-artifacts', 'draft-validation', appId, id);
async function acquireAppLock(appId: string): Promise<() => Promise<void>> {
  const root = join(ROOT, '.qa-artifacts', appId); await mkdir(root, {recursive: true});
  const lock = join(root, '.run-lock');
  try { await mkdir(lock); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('Another app run, validation or approval is active', {cause: error}); throw error; }
  return () => rm(lock, {recursive: true, force: true});
}
export async function previewWorkflow(appId: string, id: string): Promise<{fingerprint: string; source: string; target: string}> {
  const draft = await loadWorkflow(appId, id); await validateWorkflowContext(draft);
  return {fingerprint: workflowFingerprint(draft), source: compileWorkflow(draft), target: `apps/${appId}/tests/e2e/generated/${id.toLowerCase()}.spec.ts`};
}
export async function validateWorkflow(appId: string, id: string): Promise<Validation> {
  const draft = await loadWorkflow(appId, id); await validateWorkflowContext(draft);
  if (!['demo-alpha', 'demo-beta', 'demo-gamma'].includes(appId) || draft.environment !== 'local') throw new Error('Automated draft validation currently supports only controlled local demo apps');
  const release = await acquireAppLock(appId);
  try {
  const app = await loadApp(appId); const env = app.environments[draft.environment]!;
  const fingerprint = workflowFingerprint(draft); const runId = randomUUID();
  const root = validationRoot(appId, id); const dir = join(root, runId); await mkdir(dir, {recursive: true});
  await writeFile(join(dir, 'draft.spec.ts'), compileWorkflow(draft));
  const config = `import {defineConfig, devices} from '@playwright/test';\nexport default defineConfig({testDir: import.meta.dirname, testMatch: 'draft.spec.ts', timeout: 15000, use: {baseURL: ${JSON.stringify(env.baseURL)}, trace: 'retain-on-failure', screenshot: 'only-on-failure'}, projects: [{name: 'chromium', use: {...devices['Desktop Chrome'], channel: process.env.QA_BROWSER_CHANNEL === 'chrome' ? 'chrome' : undefined}}]});\n`;
  await writeFile(join(dir, 'playwright.config.ts'), config);
  const stop = await startDemoServices(appId, draft.environment, env.baseURL);
  let exitCode: number;
  try {
    const args = [join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', '--config', join(dir, 'playwright.config.ts'), '--reporter=list,json', '--output', join(dir, 'results'), '--retries=0', '--workers=1', '--global-timeout=30000'];
    const child = spawn(process.execPath, args, {cwd: ROOT, stdio: 'inherit', env: {...process.env, QA_SCOPE_ORIGIN: new URL(env.baseURL).origin, PLAYWRIGHT_JSON_OUTPUT_FILE: join(dir, 'report.json')}});
    exitCode = await new Promise<number>(resolve => {child.once('exit', code => resolve(code ?? 1)); child.once('error', () => resolve(1));});
  } finally {stop();}
  const validation: Validation = {fingerprint, outcome: exitCode === 0 ? 'passed' : 'failed', validatedAt: new Date().toISOString(), report: relative(ROOT, join(dir, 'report.json')), runId};
  await writeFile(join(root, 'latest.json'), JSON.stringify(validation, null, 2));
  return validation;
  } finally { await release(); }
}
export async function approveWorkflow(appId: string, id: string, reviewedFingerprint: string): Promise<{id: string; file: string}> {
  const draft = await loadWorkflow(appId, id); await validateWorkflowContext(draft);
  const fingerprint = workflowFingerprint(draft);
  if (reviewedFingerprint !== fingerprint) throw new Error('Reviewed preview fingerprint does not match the current draft');
  const validation = JSON.parse(await readFile(join(validationRoot(appId, id), 'latest.json'), 'utf8')) as Validation;
  if (validation.outcome !== 'passed' || validation.fingerprint !== fingerprint) throw new Error('Current draft has not passed isolated validation');
  const release = await acquireAppLock(appId);
  const file = `tests/e2e/generated/${id.toLowerCase()}.spec.ts`;
  const target = join(appDir(appId), file);
  const catalogPath = join(appDir(appId), 'catalog', 'catalog.json'); const planPath = join(appDir(appId), 'plans', 'coverage.json');
  let originalCatalog = ''; let originalPlan = ''; let wroteTarget = false;
  let catalogTemp = ''; let planTemp = '';
  try {
    const catalog = await loadCatalog(appId); const plan = await loadCoveragePlan(appId);
    const row = plan.rows.find(item => item.id === id)!;
    originalCatalog = await readFile(catalogPath, 'utf8'); originalPlan = await readFile(planPath, 'utf8');
    const item = {id, file, title: draft.title, feature: row.feature, priority: row.severity, risk: row.risk, requirements: [row.requirement], tags: draft.tags, roles: [row.role], projects: ['chromium']};
    const nextCatalog = catalogSchema.parse({...catalog, cases: [...catalog.cases, item], suites: {...catalog.suites, [draft.suite]: [...catalog.suites[draft.suite]!, id]}});
    const nextPlan = coverageSchema.parse({...plan, rows: plan.rows.map(item => item.id === id ? {...item, status: 'covered'} : item)});
    await mkdir(join(appDir(appId), 'tests', 'e2e', 'generated'), {recursive: true});
    await writeFile(target, compileWorkflow(draft), {flag: 'wx'}); wroteTarget = true;
    catalogTemp = `${catalogPath}.${randomUUID()}.tmp`; planTemp = `${planPath}.${randomUUID()}.tmp`;
    await writeFile(catalogTemp, JSON.stringify(nextCatalog, null, 2)); await writeFile(planTemp, JSON.stringify(nextPlan, null, 2));
    await rename(catalogTemp, catalogPath); await rename(planTemp, planPath);
    await validateDiscoveredTests(appId, draft.environment);
    return {id, file};
  } catch (error) {
    if (originalCatalog) await writeFile(catalogPath, originalCatalog);
    if (originalPlan) await writeFile(planPath, originalPlan);
    if (wroteTarget) await rm(target, {force: true});
    throw error;
  } finally {
    if (catalogTemp) await rm(catalogTemp, {force: true});
    if (planTemp) await rm(planTemp, {force: true});
    await release();
  }
}
