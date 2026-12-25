import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { appDir, loadApp } from './registry.js';
import { loadCatalog } from './catalog.js';

const rowSchema = z.object({
  id: z.string().regex(/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/),
  feature: z.string().min(1), requirement: z.string().min(1), role: z.string().min(1),
  risk: z.string().min(1), severity: z.enum(['critical', 'high', 'medium', 'low']),
  layer: z.enum(['ui', 'api', 'mixed', 'auth']), scenario: z.string().min(1),
  preconditions: z.array(z.string()), steps: z.array(z.string()).min(1), expected: z.array(z.string()).min(1),
  data: z.string(), status: z.enum(['covered', 'proposed', 'blocked']), provenance: z.string().min(1)
}).strict();
export const coverageSchema = z.object({
  appId: z.string(), strategy: z.string().min(1), smokeRationale: z.string().min(1),
  rows: z.array(rowSchema).min(1)
}).strict().superRefine((plan, ctx) => {
  const ids = new Set<string>();
  for (const row of plan.rows) { if (ids.has(row.id)) ctx.addIssue({code: 'custom', message: `Duplicate row ${row.id}`}); ids.add(row.id); }
});
export type CoveragePlan = z.infer<typeof coverageSchema>;
export const initialPlanSchema = z.object({
  appId: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
  requirementId: z.string().regex(/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/),
  requirementText: z.string().min(10).max(4000),
  plan: coverageSchema
}).strict();
export async function createInitialPlan(input: unknown): Promise<CoveragePlan> {
  const {appId, requirementId, requirementText, plan} = initialPlanSchema.parse(input);
  const app = await loadApp(appId); const catalog = await loadCatalog(appId);
  if (plan.appId !== appId || plan.rows.length !== 1) throw new Error('Initial plan requires one proposed row for this app');
  const row = plan.rows[0]!;
  if (row.requirement !== requirementId || row.status !== 'proposed' || row.provenance !== 'requirements/approved.md' || !(app.auth?.roles ?? ['guest']).includes(row.role)) throw new Error('Initial plan row must cite its approved requirement and registered role');
  if (catalog.cases.length || Object.keys(catalog.suites).length) throw new Error('Initial plan requires an empty catalog for this app');
  const root = appDir(appId); const planPath = join(root, 'plans', 'coverage.json'); const requirementPath = join(root, 'requirements', 'approved.md');
  const lock = join(root, '.initial-plan-lock'); await mkdir(lock);
  let requirementWritten = false; let planWritten = false;
  const catalogPath = join(root, 'catalog', 'catalog.json'); const temp = `${catalogPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(requirementPath, `# ${requirementId}\n\n${requirementText.trim()}\n`, {flag: 'wx'}); requirementWritten = true;
    await writeFile(planPath, JSON.stringify(plan, null, 2), {flag: 'wx'}); planWritten = true;
    await writeFile(temp, JSON.stringify({cases: [], suites: {smoke: [], regression: []}}, null, 2));
    await rename(temp, catalogPath);
    return plan;
  } catch (error) {
    if (planWritten) await rm(planPath, {force: true});
    if (requirementWritten) await rm(requirementPath, {force: true});
    throw error;
  } finally {await rm(temp, {force: true}); await rm(lock, {recursive: true, force: true});}
}
export async function loadCoveragePlan(appId: string): Promise<CoveragePlan> {
  const plan = coverageSchema.parse(JSON.parse(await readFile(join(appDir(appId), 'plans', 'coverage.json'), 'utf8')));
  if (plan.appId !== appId) throw new Error('Coverage plan app ID mismatch');
  const catalog = await loadCatalog(appId); const ids = new Set(catalog.cases.map(item => item.id));
  for (const row of plan.rows) {
    if (row.status === 'covered' && !ids.has(row.id)) throw new Error(`Covered row ${row.id} has no accepted test`);
    if (row.status !== 'covered' && ids.has(row.id)) throw new Error(`Accepted test ${row.id} is marked ${row.status}`);
  }
  return plan;
}
