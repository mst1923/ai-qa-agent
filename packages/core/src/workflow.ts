import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { appDir, loadApp } from './registry.js';
import { loadCoveragePlan } from './plan.js';
import { loadCatalog } from './catalog.js';

const label = z.string().min(1).max(100).refine(value => !/(?:password|secret|token|cookie|authorization|api[_-]?key)/i.test(value), 'Possible secret in workflow');
const stepSchema = z.discriminatedUnion('kind', [
  z.object({kind: z.literal('goto'), path: z.string().regex(/^\/(?!\/)[a-zA-Z0-9/_-]*$/)}).strict(),
  z.object({kind: z.literal('fill'), name: label, value: label}).strict(),
  z.object({kind: z.literal('click'), role: z.enum(['button', 'link']), name: label}).strict(),
  z.object({kind: z.literal('assertVisible'), role: z.enum(['heading', 'listitem', 'status']), name: label}).strict()
]);
export const workflowSchema = z.object({
  appId: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
  environment: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
  id: z.string().regex(/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/),
  title: label,
  suite: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
  tags: z.array(z.string().regex(/^@[a-z0-9-]+$/)).min(1),
  steps: z.array(stepSchema).min(2).max(30)
}).strict().superRefine((draft, ctx) => {
  if (draft.steps[0]?.kind !== 'goto') ctx.addIssue({code: 'custom', message: 'First step must navigate'});
  if (!draft.steps.some(step => step.kind === 'assertVisible')) ctx.addIssue({code: 'custom', message: 'At least one visible assertion is required'});
});
export type WorkflowDraft = z.infer<typeof workflowSchema>;
export const workflowFingerprint = (draft: WorkflowDraft) => createHash('sha256').update(JSON.stringify(draft)).update(compileWorkflow(draft)).digest('hex');
export function compileWorkflow(draft: WorkflowDraft): string {
  const lines = ["import { test, expect } from '@playwright/test';", '', `test(${JSON.stringify(`[${draft.id}] ${draft.title} ${draft.tags.join(' ')}`)}, async ({page}) => {`,
    '  const scopeOrigin = process.env.QA_SCOPE_ORIGIN;',
    "  if (!scopeOrigin) throw new Error('Registered scope origin is required');",
    "  await page.route('**/*', async route => {",
    '    const url = new URL(route.request().url());',
    "    if (!['http:', 'https:'].includes(url.protocol)) return route.continue();",
    "    if (url.origin !== scopeOrigin) return route.abort('blockedbyclient');",
    '    const response = await route.fetch({maxRedirects: 0});',
    "    const location = response.headers()['location'];",
    "    if (location && response.status() >= 300 && response.status() < 400 && new URL(location, url).origin !== scopeOrigin) return route.abort('blockedbyclient');",
    '    return route.fulfill({response});',
    '  });'];
  for (const step of draft.steps) {
    if (step.kind === 'goto') lines.push(`  await page.goto(${JSON.stringify(step.path)});`);
    if (step.kind === 'fill') lines.push(`  await page.getByRole('textbox', {name: ${JSON.stringify(step.name)}}).fill(${JSON.stringify(step.value)});`);
    if (step.kind === 'click') lines.push(`  await page.getByRole(${JSON.stringify(step.role)}, {name: ${JSON.stringify(step.name)}}).click();`);
    if (step.kind === 'assertVisible') {
      const locator = step.role === 'listitem' || step.role === 'status'
        ? `page.getByRole(${JSON.stringify(step.role)}).filter({hasText: ${JSON.stringify(step.name)}})`
        : `page.getByRole(${JSON.stringify(step.role)}, {name: ${JSON.stringify(step.name)}})`;
      lines.push(`  await expect(${locator}).toBeVisible();`);
    }
  }
  lines.push('});', '');
  return lines.join('\n');
}
export async function validateWorkflowContext(draft: WorkflowDraft): Promise<void> {
  const app = await loadApp(draft.appId);
  if (!app.environments[draft.environment]) throw new Error('Unknown workflow environment');
  const catalog = await loadCatalog(draft.appId);
  if (!Object.hasOwn(catalog.suites, draft.suite)) throw new Error('Unknown workflow suite');
  if (catalog.cases.some(item => item.id === draft.id)) throw new Error('Workflow ID is already accepted');
  const plan = await loadCoveragePlan(draft.appId);
  const row = plan.rows.find(item => item.id === draft.id);
  if (!row || row.status !== 'proposed' || row.layer !== 'ui') throw new Error('Workflow must match a proposed UI coverage row');
}
export async function saveWorkflow(input: unknown): Promise<WorkflowDraft> {
  const draft = workflowSchema.parse(input); await validateWorkflowContext(draft);
  const directory = join(appDir(draft.appId), 'recordings', 'drafts', 'workflows'); await mkdir(directory, {recursive: true});
  await writeFile(join(directory, `${draft.id}.json`), JSON.stringify(draft, null, 2));
  return draft;
}
export async function loadWorkflow(appId: string, id: string): Promise<WorkflowDraft> {
  if (!/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/.test(id)) throw new Error('Invalid workflow ID');
  const draft = workflowSchema.parse(JSON.parse(await readFile(join(appDir(appId), 'recordings', 'drafts', 'workflows', `${id}.json`), 'utf8')));
  if (draft.appId !== appId || draft.id !== id) throw new Error('Workflow identity mismatch');
  return draft;
}
