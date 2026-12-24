import { readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { loadCoveragePlan, ROOT } from '../../core/src/index.js';
import { readManifest } from './run.js';

export type Diagnosis = {runId: string; appId: string; environment: string; findings: {
  testId: string; classification: 'environment' | 'unknown'; confidence: 'low' | 'medium';
  expected: string[]; actual: string; reproduction: string[]; evidence: string[]; disposition: string;
}[]};
// eslint-disable-next-line no-control-regex
const redact = (value: string): string => value.replace(/\x1b\[[0-9;]*m/g, '')
  .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
  .replace(/(password|token|secret|cookie)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
  .slice(0, 2000);
export function classifyFailure(message: string): {classification: 'environment' | 'unknown'; confidence: 'low' | 'medium'} {
  if (/ERR_CONNECTION_REFUSED|ENOTFOUND|ECONNREFUSED|browserType\.launch/.test(message)) return {classification: 'environment', confidence: 'medium'};
  return {classification: 'unknown', confidence: 'low'};
}
export async function diagnoseRun(appId: string, runId: string): Promise<Diagnosis> {
  const manifest = await readManifest(appId, runId);
  if (manifest.outcome === 'running') throw new Error('Run is still active');
  const dir = join(ROOT, '.qa-artifacts', appId, runId);
  const report = JSON.parse(await readFile(join(dir, 'report.json'), 'utf8')) as {suites?: {specs?: {title?: string; tests?: {results?: {error?: {message?: string}; attachments?: {path?: string}[]}[]}[]}[]}[]};
  const plan = await loadCoveragePlan(appId);
  const findings: Diagnosis['findings'] = [];
  for (const suite of report.suites ?? []) for (const spec of suite.specs ?? []) {
    const id = /\[([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)\]/.exec(spec.title ?? '')?.[1];
    if (!id || !manifest.failedTestIds.includes(id)) continue;
    const result = spec.tests?.flatMap(test => test.results ?? []).find(result => result.error);
    const message = redact(result?.error?.message ?? 'No error message saved');
    const row = plan.rows.find(row => row.id === id);
    const evidence = (result?.attachments ?? []).flatMap(attachment => {
      if (!attachment.path) return [];
      const rel = relative(dir, attachment.path);
      return rel.startsWith('..') ? [] : [rel];
    });
    findings.push({testId: id, ...classifyFailure(message), expected: row?.expected ?? ['Review the approved requirement and test assertion'], actual: message, reproduction: row?.steps ?? [`Run test ${id}`], evidence, disposition: 'Review product behavior and requirement evidence before any test repair. No assertion change proposed.'});
  }
  const diagnosis = {runId, appId, environment: manifest.environment, findings};
  await writeFile(join(dir, 'diagnosis.json'), JSON.stringify(diagnosis, null, 2));
  return diagnosis;
}
export async function proposeRepair(appId: string, runId: string, testId: string): Promise<string> {
  const diagnosis = await diagnoseRun(appId, runId);
  const finding = diagnosis.findings.find(item => item.testId === testId);
  if (!finding) throw new Error(`No diagnosed failure for ${testId} in ${runId}`);
  const text = `# Repair review: ${testId}\n\nRun: ${runId}\nClassification: ${finding.classification} (${finding.confidence} confidence)\n\n## Evidence\n\n${finding.evidence.map(item => `- ${item}`).join('\n') || '- No attachments saved'}\n\n## Expected\n\n${finding.expected.map(item => `- ${item}`).join('\n')}\n\n## Observed\n\n${finding.actual}\n\n## Proposed change\n\nNo test-code change is proposed. Verify the approved requirement and reproduce the product behavior first. Preserve the failing run and test intent. If a test defect is confirmed, prepare a separate reviewable diff, then rerun the target and relevant regression.\n`;
  const path = join(ROOT, '.qa-artifacts', appId, runId, `${testId}.repair-review.md`);
  await writeFile(path, text); return path;
}
