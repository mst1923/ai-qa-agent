import {mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ROOT} from '../../core/src/registry.js';
import {readManifest} from './run.js';

const demoApps = ['demo-alpha', 'demo-beta'] as const;
const runIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const caseIdPattern = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/;
const outcomePattern = /^(passed|failed|cancelled|running)$/;
type TestSummary = {id: string; project: 'api' | 'chromium' | 'unknown'; status: 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted' | 'unknown'; durationMs: number};
type Report = {suites?: {specs?: {title?: string; tests?: {projectName?: string; results?: {status?: string; duration?: number}[]}[]}[]; suites?: Report['suites']}[]};

const safeDuration = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
export function summarizeReport(input: unknown): TestSummary[] {
  if (!input || typeof input !== 'object') return [];
  const report = input as Report;
  const summaries: TestSummary[] = [];
  function visit(suites: NonNullable<Report['suites']>): void {
    for (const suite of suites) {
      for (const spec of suite.specs ?? []) {
        const id = /\[([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)\]/.exec(spec.title ?? '')?.[1];
        if (!id || !caseIdPattern.test(id)) continue;
        for (const test of spec.tests ?? []) for (const result of test.results ?? []) {
          const status = ['passed', 'failed', 'timedOut', 'skipped', 'interrupted'].includes(result.status ?? '') ? result.status as TestSummary['status'] : 'unknown';
          summaries.push({id, project: test.projectName === 'api' || test.projectName === 'chromium' ? test.projectName : 'unknown', status, durationMs: safeDuration(result.duration)});
        }
      }
      if (suite.suites) visit(suite.suites);
    }
  }
  visit(report.suites ?? []);
  return summaries;
}
const safeCount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
const safeExit = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 255 ? value : null;
const safeTime = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ? value : null;
export function summarizeDashboardReport(input: unknown) {
  const stats = input && typeof input === 'object' && 'stats' in input ? (input as {stats?: Record<string, unknown>}).stats : undefined;
  return {expected: safeCount(stats?.expected), unexpected: safeCount(stats?.unexpected), flaky: safeCount(stats?.flaky), skipped: safeCount(stats?.skipped)};
}
export async function exportCiEvidence(): Promise<{runs: number; dashboard: boolean; path: string}> {
  const output = join(ROOT, '.qa-artifacts', 'ci-export');
  await rm(output, {recursive: true, force: true});
  await mkdir(output, {recursive: true});
  let runs = 0;
  for (const appId of demoApps) {
    const appRuns = join(ROOT, '.qa-artifacts', appId);
    let entries; try {entries = await readdir(appRuns, {withFileTypes: true});} catch {continue;}
    for (const entry of entries) {
      if (!entry.isDirectory() || !runIdPattern.test(entry.name)) continue;
      let manifest; try {manifest = await readManifest(appId, entry.name);} catch {continue;}
      if (!outcomePattern.test(manifest.outcome)) continue;
      let tests: TestSummary[] = []; let reportAvailable = false;
      try {tests = summarizeReport(JSON.parse(await readFile(join(appRuns, entry.name, 'report.json'), 'utf8'))); reportAvailable = true;} catch { /* early failure may have no report */ }
      const summary = {
        runId: manifest.runId, appId, environment: manifest.environment === 'local' ? 'local' : 'other',
        selectedTestIds: manifest.selectedTestIds.filter(id => caseIdPattern.test(id)),
        outcome: manifest.outcome, failedTestIds: manifest.failedTestIds.filter(id => caseIdPattern.test(id)),
        startedAt: safeTime(manifest.startedAt), finishedAt: safeTime(manifest.finishedAt), exitCode: safeExit(manifest.exitCode),
        reportAvailable, tests
      };
      const dir = join(output, appId); await mkdir(dir, {recursive: true});
      await writeFile(join(dir, `${entry.name}.json`), JSON.stringify(summary, null, 2));
      runs++;
    }
  }
  let dashboard = false;
  try {
    const report = JSON.parse(await readFile(join(ROOT, '.qa-artifacts', 'dashboard', 'report.json'), 'utf8')) as unknown;
    await writeFile(join(output, 'dashboard.json'), JSON.stringify(summarizeDashboardReport(report), null, 2)); dashboard = true;
  } catch { /* dashboard report is optional, such as on Windows smoke CI */ }
  return {runs, dashboard, path: output};
}
