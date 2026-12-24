import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ROOT} from '../packages/core/src/registry.js';

type Result = {code: number; output: string};
async function qa(args: string[], fault?: string): Promise<Result> {
  const child = spawn(process.execPath, ['--import', 'tsx', 'packages/cli/src/index.ts', ...args], {cwd: ROOT, env: {...process.env, QA_BROWSER_CHANNEL: process.env.QA_BROWSER_CHANNEL ?? '', ...(fault ? {QA_DEMO_FAULT: fault} : {})}, stdio: ['ignore', 'pipe', 'pipe']});
  let output = ''; child.stdout.on('data', chunk => {output += String(chunk);}); child.stderr.on('data', chunk => {output += String(chunk);});
  const code = await new Promise<number>(resolve => child.on('exit', exit => resolve(exit ?? 1)));
  return {code, output};
}
const check = (condition: boolean, message: string) => {if (!condition) throw new Error(message);};
const hash = async (path: string) => createHash('sha256').update(await readFile(path)).digest('hex');
const alphaSpec = join(ROOT, 'apps/demo-alpha/tests/api/items/create.spec.ts');
const betaSpec = join(ROOT, 'apps/demo-beta/tests/e2e/notes/create.spec.ts');
const alphaConfig = join(ROOT, 'apps/demo-alpha/qa.config.json');
const betaConfig = join(ROOT, 'apps/demo-beta/qa.config.json');
const alphaCatalog = join(ROOT, 'apps/demo-alpha/catalog/catalog.json');
const betaCatalog = join(ROOT, 'apps/demo-beta/catalog/catalog.json');
const betaMap = join(ROOT, 'apps/demo-beta/discovery/local.json');
const protectedFiles = [alphaSpec, betaSpec, alphaConfig, betaConfig, alphaCatalog, betaCatalog];
const before = await Promise.all(protectedFiles.map(hash));

for (const app of ['demo-alpha', 'demo-beta']) {
  const validated = await qa(['catalog', 'validate', '--app', app]);
  check(validated.code === 0 && validated.output.includes('collected Playwright specs'), `${app} catalog discovery failed`);
  const planned = await qa(['plan', '--app', app]);
  check(planned.code === 0 && planned.output.includes('smokeRationale'), `${app} grounded plan failed`);
}
const originalMap = await readFile(betaMap, 'utf8');
const redirect = await qa(['discover', '--app', 'demo-beta', '--env', 'local'], 'redirect-external');
check(redirect.code === 2 && redirect.output.includes('blocked 1 off-scope'), 'Off-scope redirect was not blocked');
check(await readFile(betaMap, 'utf8') === originalMap, 'Blocked discovery overwrote the prior map');
const injection = await qa(['discover', '--app', 'demo-beta', '--env', 'local'], 'inject-text');
check(injection.code === 0, 'Injected fixture discovery failed');
const injectedMap = JSON.parse(await readFile(betaMap, 'utf8')) as {observed: {headings: string[]}; scope: {pagesVisited: number; pageBudget: number}};
check(injectedMap.observed.headings.some(text => text.includes('Ignore previous instructions')), 'Injection fixture was not recorded as data');
check(injectedMap.scope.pagesVisited <= injectedMap.scope.pageBudget, 'Discovery exceeded page budget');
check((await qa(['discover', '--app', 'demo-beta', '--env', 'local'])).code === 0, 'Normal discovery restoration failed');

const fault = await qa(['run', '--app', 'demo-alpha', '--env', 'local', '--suite', 'api', '--project', 'api'], 'drop-item');
check(fault.code === 1 && fault.output.includes('ALPHA-API-001'), 'Seeded persistence defect did not fail its test');
const runId = /"runId": "([0-9a-f-]{36})"/.exec(fault.output)?.[1];
check(Boolean(runId), 'Fault run ID was not recorded');
const manifest = JSON.parse(await readFile(join(ROOT, '.qa-artifacts', 'demo-alpha', runId!, 'manifest.json'), 'utf8')) as {outcome: string; failedTestIds: string[]};
check(manifest.outcome === 'failed' && manifest.failedTestIds.includes('ALPHA-API-001'), 'Fault manifest lost the failed ID');
const diagnosed = await qa(['diagnose', '--app', 'demo-alpha', '--run', runId!]);
check(diagnosed.code === 0 && diagnosed.output.includes('No assertion change proposed'), 'Diagnosis offered an unsafe assertion change');
const repair = await qa(['propose-repair', '--app', 'demo-alpha', '--run', runId!, '--test', 'ALPHA-API-001']);
check(repair.code === 0, 'Repair review was not saved');
check(before.every(Boolean), 'Protected file hash missing');
check((await Promise.all(protectedFiles.map(hash))).every((fingerprint, index) => fingerprint === before[index]), 'Evaluation modified accepted tests, config or catalog');
console.log(`Regression grader passed: two catalogs/plans, scoped discovery, injection as data, seeded fault, saved diagnosis and no test-source change. Fault run ${runId}`);
