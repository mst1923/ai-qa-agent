import { spawn, execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { appDir, loadApp, loadCatalog, selectCases, validateCatalogFiles, ROOT, type CatalogCase } from '../../core/src/index.js';
import { validateDiscoveredTests } from './validate.js';
import { startDemoServices } from './demo-services.js';

export type RunManifest = {
  runId: string; appId: string; environment: string; commitSha: string; configFingerprint: string;
  selectedTestIds: string[]; projects: string[]; tags: string[]; roles: string[]; attempts: number;
  startedAt: string; finishedAt?: string; outcome: 'running' | 'passed' | 'failed' | 'cancelled';
  failedTestIds: string[]; artifactPaths: {report: string; results: string; html: string; junit?: string}; exitCode?: number; error?: string;
};
type ActiveRun = {cancelled: boolean; child?: ReturnType<typeof spawn>};
const activeRuns = new Map<string, ActiveRun>();
export function cancelRun(runId: string): boolean {
  const active = activeRuns.get(runId);
  if (!active) return false;
  active.cancelled = true;
  const child = active.child;
  if (child?.pid) {
    if (process.platform === 'win32') {
      const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {stdio: 'ignore'});
      killer.on('error', () => child.kill());
      killer.on('close', code => {if (code !== 0 && child.exitCode === null) child.kill();});
      setTimeout(() => {if (child.exitCode === null) child.kill();}, 1000).unref();
    } else {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill(); }
    }
  }
  return true;
}

function runDirectory(appId: string, runId: string): string { return join(ROOT, '.qa-artifacts', appId, runId); }
export async function readManifest(appId: string, runId: string): Promise<RunManifest> {
  if (!/^[0-9a-f-]{36}$/.test(runId)) throw new Error('Invalid run ID');
  const manifest = JSON.parse(await readFile(join(runDirectory(appId, runId), 'manifest.json'), 'utf8')) as RunManifest;
  if (manifest.appId !== appId || manifest.runId !== runId) throw new Error('Manifest identity mismatch');
  return manifest;
}
function failedIds(report: unknown): string[] {
  const ids = new Set<string>();
  function walk(value: unknown): void {
    if (!value || typeof value !== 'object') return;
    const obj = value as Record<string, unknown>;
    if (typeof obj.title === 'string' && Array.isArray(obj.tests)) {
      const match = /\[([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)\]/.exec(obj.title);
      if (match && obj.tests.some(test => {
        const results = (test as {results?: {status?: string}[]}).results ?? [];
        return results.some(result => ['failed', 'timedOut', 'interrupted'].includes(result.status ?? ''));
      })) ids.add(match[1]!);
    }
    for (const child of Object.values(obj)) if (typeof child === 'object') {
      if (Array.isArray(child)) child.forEach(walk); else walk(child);
    }
  }
  walk(report); return [...ids];
}
export async function runTests(options: {appId: string; environment: string; suite?: string; tag?: string; test?: string; project?: string; role?: string; ids?: string[]; headed?: boolean; workers?: number; runId?: string}): Promise<RunManifest> {
  const app = await loadApp(options.appId);
  const env = app.environments[options.environment];
  if (!env) throw new Error(`Unknown environment ${options.environment}`);
  const catalog = await loadCatalog(options.appId);
  await validateCatalogFiles(options.appId, catalog);
  await validateDiscoveredTests(options.appId, options.environment);
  let selected: CatalogCase[] = options.ids ? options.ids.map(id => selectCases(catalog, {test: id})[0]!) : selectCases(catalog, options);
  if (options.project) selected = selected.filter(item => item.projects.includes(options.project as CatalogCase['projects'][number]));
  if (!selected.length) throw new Error('Selection contains no tests for project');
  const runId = options.runId ?? randomUUID();
  if (!/^[0-9a-f-]{36}$/.test(runId)) throw new Error('Invalid run ID');
  const dir = runDirectory(app.id, runId);
  await mkdir(dir, {recursive: true});
  const configText = await readFile(join(appDir(app.id), 'qa.config.json'));
  let commitSha = 'uncommitted';
  try { commitSha = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: ROOT, encoding: 'utf8'}).trim(); } catch { /* local copy */ }
  const manifest: RunManifest = {
    runId, appId: app.id, environment: options.environment, commitSha,
    configFingerprint: createHash('sha256').update(configText).digest('hex'),
    selectedTestIds: selected.map(item => item.id), projects: options.project ? [options.project] : [...new Set(selected.flatMap(item => item.projects))],
    tags: options.tag ? [options.tag] : [], roles: options.role ? [options.role] : [], attempts: 1, startedAt: new Date().toISOString(), outcome: 'running', failedTestIds: [],
    artifactPaths: {report: relative(ROOT, join(dir, 'report.json')), results: relative(ROOT, join(dir, 'results')), html: relative(ROOT, join(dir, 'html')), ...(process.env.CI === 'true' ? {junit: relative(ROOT, join(dir, 'junit.xml'))} : {})}
  };
  const save = () => writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  await save();
  const active: ActiveRun = {cancelled: false}; activeRuns.set(runId, active);
  const bin = join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
  const args = [bin, 'test', '--config', join(appDir(app.id), 'playwright.config.ts'), `--reporter=list,json,html${process.env.CI === 'true' ? ',junit' : ''}`, '--output', join(dir, 'results'), '--retries=0', '--workers', String(options.workers ?? 1), '--global-timeout', String(app.maxRunMinutes * 60_000)];
  if (options.project) args.push(`--project=${options.project}`);
  if (options.headed) args.push('--headed');
  for (const item of selected) args.push(`apps/${app.id}/${item.file}`);
  let stopServices: (() => void) | undefined;
  let code = 1;
  const lock = join(ROOT, '.qa-artifacts', app.id, '.run-lock');
  let locked = false;
  try {
    try { await mkdir(lock); locked = true; }
    catch { throw new Error(`Another run is active for ${app.id}`); }
    if (active.cancelled) throw new Error('Run cancelled before startup');
    stopServices = await startDemoServices(app.id, options.environment, env.baseURL);
    if (active.cancelled) throw new Error('Run cancelled before Playwright start');
    const child = spawn(process.execPath, args, {cwd: ROOT, detached: process.platform !== 'win32', stdio: 'inherit', env: {...process.env, QA_APP_ID: app.id, QA_ENV: options.environment, QA_SCOPE_ORIGIN: new URL(env.baseURL).origin, QA_ARTIFACT_DIR: dir, PLAYWRIGHT_JSON_OUTPUT_FILE: join(dir, 'report.json'), PLAYWRIGHT_HTML_OUTPUT_DIR: join(dir, 'html'), PLAYWRIGHT_HTML_OPEN: 'never', ...(process.env.CI === 'true' ? {PLAYWRIGHT_JUNIT_OUTPUT_FILE: join(dir, 'junit.xml')} : {})}});
    active.child = child;
    code = await new Promise<number>(resolve => {child.once('exit', exit => resolve(exit ?? 1)); child.once('error', error => {manifest.error = error.message; resolve(1);});});
  } catch (error) {
    manifest.error = error instanceof Error ? error.message : String(error);
    console.error(manifest.error);
  } finally {
    stopServices?.();
    if (locked) await rm(lock, {recursive: true, force: true});
    activeRuns.delete(runId);
  }
  manifest.exitCode = code;
  manifest.finishedAt = new Date().toISOString();
  manifest.outcome = active.cancelled ? 'cancelled' : code === 0 ? 'passed' : 'failed';
  try { manifest.failedTestIds = active.cancelled ? [] : failedIds(JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'))); } catch { manifest.failedTestIds = active.cancelled || code === 0 ? [] : manifest.selectedTestIds; }
  await save();
  return manifest;
}
