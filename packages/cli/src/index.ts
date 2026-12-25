import { chmod, mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { chromium } from '@playwright/test';
import { appDir, convertImportedRecording, createApp, createInitialPlan, importRecording, loadApp, loadCatalog, loadCoveragePlan, saveWorkflow, validateCatalogFiles, ROOT } from '../../core/src/index.js';
import { approveWorkflow, cancelRun, diagnoseRun, discoverApp, previewWorkflow, proposeRepair, pruneArtifacts, readManifest, runTests, validateDiscoveredTests, validateWorkflow } from '../../runner/src/index.js';

function parseArgs(argv: string[]): {positionals: string[]; flags: Record<string, string | boolean>} {
  const positionals: string[] = []; const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith('--')) { positionals.push(arg); continue; }
    const key = arg.slice(2);
    if (!/^[a-z][a-z-]*$/.test(key) || key in flags) throw new Error(`Invalid or duplicate flag ${arg}`);
    if (['headed', 'failed', 'apply', 'yes', 'reviewed', 'save'].includes(key)) flags[key] = true;
    else {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`);
      flags[key] = value;
    }
  }
  return {positionals, flags};
}
function value(flags: Record<string, string | boolean>, key: string): string | undefined {
  const result = flags[key]; return typeof result === 'string' ? result : undefined;
}
function required(flags: Record<string, string | boolean>, key: string): string {
  const result = value(flags, key); if (!result) throw new Error(`--${key} is required`); return result;
}
async function main(): Promise<void> {
  const {positionals, flags} = parseArgs(process.argv.slice(2));
  const [command, subcommand] = positionals;
  const appId = value(flags, 'app');
  if (command === 'app' && subcommand === 'validate') {
    const app = await loadApp(required(flags, 'app'));
    console.log(`Valid app ${app.id}: ${Object.keys(app.environments).join(', ')}`); return;
  }
  if (command === 'app' && subcommand === 'list') {
    const entries = await readdir(join(ROOT, 'apps'), {withFileTypes: true});
    console.log(entries.filter(entry => entry.isDirectory()).map(entry => entry.name).join('\n')); return;
  }
  if (command === 'init') { console.log('Repository initialized. Run npm ci, npx playwright install chromium, then qa app validate --app demo-alpha.'); return; }
  if (command === 'app' && subcommand === 'add') {
    const url = new URL(required(flags, 'url'));
    const config = await createApp({id: required(flags, 'id'), name: required(flags, 'name'), environments: {staging: {baseURL: url.toString(), apiBaseURL: url.toString(), allowedOrigins: [url.origin], identityProviderOrigins: [], allowDestructiveActions: false}}, browsers: ['chromium'], auth: {strategy: 'none', roles: ['guest']}, criticalFlows: [], maxDiscoveryPages: 10, maxRunMinutes: 20});
    console.log(`Created scoped profile ${config.id}; review its requirements and catalog before running tests.`); return;
  }
  if (command === 'catalog' && subcommand === 'validate') {
    const id = required(flags, 'app'); const app = await loadApp(id);
    const catalog = await loadCatalog(id); await validateCatalogFiles(id, catalog); const collected = await validateDiscoveredTests(id, value(flags, 'env') ?? Object.keys(app.environments)[0]!);
    console.log(`Valid catalog ${id}: ${catalog.cases.length} cases, ${collected} collected Playwright specs`); return;
  }
  if (command === 'list' && appId) {
    const catalog = await loadCatalog(appId);
    for (const item of catalog.cases) console.log(`${item.id}\t${item.title}\t${item.projects.join(',')}\t${item.tags.join(',')}`);
    return;
  }
  if (command === 'run') {
    const workersText = value(flags, 'workers');
    const workers = workersText === undefined ? undefined : Number(workersText);
    if (workers !== undefined && (!Number.isInteger(workers) || workers < 1 || workers > 16)) throw new Error('workers must be 1–16');
    const runId = randomUUID(); const onInterrupt = () => {cancelRun(runId);}; process.once('SIGINT', onInterrupt);
    let result;
    try { result = await runTests({appId: required(flags, 'app'), environment: required(flags, 'env'), suite: value(flags, 'suite'), tag: value(flags, 'tag'), test: value(flags, 'test'), project: value(flags, 'project'), role: value(flags, 'role'), headed: flags.headed === true, workers, runId}); }
    finally {process.off('SIGINT', onInterrupt);}
    console.log(JSON.stringify({runId: result.runId, appId: result.appId, outcome: result.outcome, failedTestIds: result.failedTestIds, manifest: `.qa-artifacts/${result.appId}/${result.runId}/manifest.json`}, null, 2));
    if (result.outcome !== 'passed') process.exitCode = result.outcome === 'cancelled' ? 130 : 1;
    return;
  }
  if (command === 'rerun') {
    const id = required(flags, 'app'); const previous = await readManifest(id, required(flags, 'run'));
    const ids = flags.failed === true ? previous.failedTestIds : previous.selectedTestIds;
    if (!ids.length) throw new Error('Saved run contains no matching test IDs');
    const result = await runTests({appId: id, environment: previous.environment, ids, project: value(flags, 'project')});
    console.log(JSON.stringify({runId: result.runId, outcome: result.outcome, sourceRunId: previous.runId, selectedTestIds: result.selectedTestIds}, null, 2));
    if (result.outcome !== 'passed') process.exitCode = 1;
    return;
  }
  if (command === 'report') {
    const manifest = await readManifest(required(flags, 'app'), required(flags, 'run'));
    console.log(JSON.stringify(manifest, null, 2)); return;
  }
  if (command === 'discover') {
    const map = await discoverApp(required(flags, 'app'), required(flags, 'env'));
    console.log(JSON.stringify({appId: map.appId, environment: map.environment, observed: map.observed, scope: map.scope, next: 'Use the interactive qa-agent skill to review evidence and create a risk-weighted coverage plan.'}, null, 2)); return;
  }
  if (command === 'plan') {
    if (subcommand === 'create') {console.log(JSON.stringify(await createInitialPlan(JSON.parse(await readFile(required(flags, 'file'), 'utf8'))), null, 2)); return;}
    const plan = await loadCoveragePlan(required(flags, 'app'));
    console.log(JSON.stringify({appId: plan.appId, strategy: plan.strategy, smokeRationale: plan.smokeRationale, rows: plan.rows.length, covered: plan.rows.filter(row => row.status === 'covered').length, proposed: plan.rows.filter(row => row.status === 'proposed').length, blocked: plan.rows.filter(row => row.status === 'blocked').length}, null, 2)); return;
  }
  if (command === 'diagnose') {
    console.log(JSON.stringify(await diagnoseRun(required(flags, 'app'), required(flags, 'run')), null, 2)); return;
  }
  if (command === 'propose-repair') {
    console.log(await proposeRepair(required(flags, 'app'), required(flags, 'run'), required(flags, 'test'))); return;
  }
  if (command === 'generate') throw new Error('Test generation requires the interactive qa-agent Codex skill; review its draft before catalog promotion. No model is invoked by this CLI command.');
  if (command === 'import') {
    const result = await importRecording(required(flags, 'app'), required(flags, 'env'), required(flags, 'file'));
    console.log(JSON.stringify(result, null, 2)); return;
  }
  if (command === 'record') {
    const id = required(flags, 'app'); const environment = required(flags, 'env');
    const app = await loadApp(id); const env = app.environments[environment];
    if (!env) throw new Error(`Unknown environment ${environment}`);
    const output = join(appDir(id), 'recordings', 'raw', `${randomUUID()}.spec.ts`);
    await import('node:fs/promises').then(fs => fs.mkdir(join(appDir(id), 'recordings', 'raw'), {recursive: true}));
    console.log(`Raw recording (ignored): ${output}\nClose the headed browser to finish. Sanitize locally before importing.`);
    const args = [join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'codegen', '--target=playwright-test', '--output', output];
    if (process.env.QA_BROWSER_CHANNEL === 'chrome') args.push('--channel=chrome');
    args.push(env.baseURL);
    const child = spawn(process.execPath, args, {cwd: ROOT, stdio: 'inherit'});
    const code = await new Promise<number>(resolve => child.on('exit', exit => resolve(exit ?? 1)));
    process.exitCode = code; return;
  }
  if (command === 'auth' && subcommand === 'capture') {
    const id = required(flags, 'app'); const environment = required(flags, 'env'); const role = required(flags, 'role');
    const app = await loadApp(id); const env = app.environments[environment];
    if (!env || !app.auth?.roles.includes(role) || role === 'guest') throw new Error('Unknown environment or authenticated role');
    if (!process.stdin.isTTY) throw new Error('Manual capture requires an interactive terminal');
    const browser = await chromium.launch({headless: false, channel: process.env.QA_BROWSER_CHANNEL === 'chrome' ? 'chrome' : undefined});
    try {
      const context = await browser.newContext();
      const origins = new Set([...env.allowedOrigins, ...env.identityProviderOrigins]);
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (!['http:', 'https:'].includes(url.protocol)) return route.continue();
        if (!origins.has(url.origin)) return route.abort('blockedbyclient');
        const response = await route.fetch({maxRedirects: 0});
        const location = response.headers()['location'];
        if (location && response.status() >= 300 && response.status() < 400 && !origins.has(new URL(location, url).origin)) return route.abort('blockedbyclient');
        return route.fulfill({response});
      });
      const page = await context.newPage(); await page.goto(env.baseURL);
      console.log('Complete the approved login in the headed browser, then press Enter here to save session state.');
      const line = createInterface({input: process.stdin, output: process.stdout});
      try { await Promise.race([new Promise<void>(resolve => line.question('', () => resolve())), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Manual capture timed out')), app.maxRunMinutes * 60_000))]); }
      finally { line.close(); }
      if (new URL(page.url()).origin !== new URL(env.baseURL).origin) throw new Error('Browser is not back on the application origin');
      const stateDir = join(ROOT, '.qa-artifacts', 'auth', id, environment, role);
      await mkdir(stateDir, {recursive: true});
      const state = join(stateDir, 'storageState.json');
      await context.storageState({path: state}); await chmod(state, 0o600);
      console.log(`Sensitive session state saved to ${state}`);
    } finally { await browser.close(); }
    return;
  }
  if (command === 'dashboard') { await import('../../server/src/index.js'); return; }
  if (command === 'workflow' && subcommand === 'save') {
    const draft = await saveWorkflow(JSON.parse(await readFile(required(flags, 'file'), 'utf8')));
    console.log(`Saved typed draft ${draft.appId}/${draft.id}`); return;
  }
  if (command === 'workflow' && subcommand === 'convert') {
    const draft = await convertImportedRecording(required(flags, 'draft'), {appId: required(flags, 'app'), environment: required(flags, 'env'), id: required(flags, 'id'), title: required(flags, 'title'), suite: required(flags, 'suite'), tags: required(flags, 'tags').split(',')});
    if (flags.save === true) await saveWorkflow(draft);
    console.log(JSON.stringify({draft, saved: flags.save === true}, null, 2)); return;
  }
  if (command === 'workflow' && subcommand === 'preview') {
    console.log(JSON.stringify(await previewWorkflow(required(flags, 'app'), required(flags, 'id')), null, 2)); return;
  }
  if (command === 'workflow' && subcommand === 'validate') {
    const result = await validateWorkflow(required(flags, 'app'), required(flags, 'id'));
    console.log(JSON.stringify(result, null, 2)); if (result.outcome !== 'passed') process.exitCode = 1; return;
  }
  if (command === 'workflow' && subcommand === 'approve') {
    if (flags.reviewed !== true) throw new Error('Review the exact preview and pass --reviewed to approve');
    console.log(JSON.stringify(await approveWorkflow(required(flags, 'app'), required(flags, 'id'), required(flags, 'fingerprint')), null, 2)); return;
  }
  if (command === 'artifacts' && subcommand === 'prune') {
    const apply = flags.apply === true;
    if (apply && flags.yes !== true) throw new Error('--apply requires --yes; preview candidates first');
    const days = Number(required(flags, 'days'));
    const candidates = await pruneArtifacts(days, apply, value(flags, 'app'));
    console.log(JSON.stringify({mode: apply ? 'deleted' : 'dry-run', appId: value(flags, 'app') ?? 'all', days, count: candidates.length, candidates}, null, 2));
    return;
  }
  throw new Error('Usage: qa app list|add|validate; catalog validate --app ID; list --app ID; discover|plan --app ID; plan create --file JSON; run --app ID --env ENV [--suite NAME] [--tag @tag] [--role ROLE] [--test ID] [--project api|chromium] [--headed] [--workers N]; rerun --app ID --run UUID [--failed]; report|diagnose --app ID --run UUID; workflow convert --app ID --env ENV --draft FILE --id CASE --title TITLE --suite NAME --tags @tag,@tag [--save] | save --file JSON | preview|validate --app ID --id CASE | approve --app ID --id CASE --fingerprint SHA --reviewed');
}
main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 2; });
