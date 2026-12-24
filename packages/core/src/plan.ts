import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { appDir } from './registry.js';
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
