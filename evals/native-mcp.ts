import {spawn, type ChildProcessWithoutNullStreams} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ROOT, loadApp} from '../packages/core/src/registry.js';

const origin = 'http://127.0.0.1:4101';
const app = await loadApp('demo-alpha');
if (app.environments.local?.baseURL !== origin || !app.environments.local.allowedOrigins.includes(origin)) throw new Error('Native MCP evaluation has no matching registered scope');
const work = join(ROOT, '.qa-artifacts', 'native-mcp', randomUUID());
await mkdir(join(work, 'tests'), {recursive: true});
const config = join(work, 'playwright.config.ts');
await writeFile(config, `import {defineConfig, devices} from '@playwright/test';
export default defineConfig({
  testDir: './tests', retries: 0, workers: 1,
  use: {baseURL: ${JSON.stringify(origin)}},
  projects: [{name: 'chromium', use: {...devices['Desktop Chrome'], channel: process.env.QA_BROWSER_CHANNEL === 'chrome' ? 'chrome' : undefined}}]
});
`);
const routeGuard = `await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === ${JSON.stringify(origin)} ? route.continue() : route.abort('blockedbyclient');
  });`;
await writeFile(join(work, 'tests', 'seed.spec.ts'), `import {test} from '@playwright/test';
test('seed', async ({page, context}) => {
  ${routeGuard}
  await page.goto('/');
});
`);

type RpcResponse = {id?: number; result?: {content?: {type: string; text?: string}[]; isError?: boolean; tools?: {name: string}[]}; error?: {message: string}};
class McpClient {
  private nextId = 0;
  private buffer = '';
  private pending = new Map<number, {resolve: (value: RpcResponse) => void; reject: (error: Error) => void; timer: NodeJS.Timeout}>();
  private errors = '';
  constructor(private child: ChildProcessWithoutNullStreams) {
    child.stdout.on('data', chunk => this.onData(String(chunk)));
    child.stderr.on('data', chunk => {this.errors = (this.errors + String(chunk)).slice(-4000);});
    child.on('exit', code => {
      for (const [id, request] of this.pending) {clearTimeout(request.timer); request.reject(new Error(`MCP server exited ${code}: ${this.errors}`)); this.pending.delete(id);}
    });
  }
  private onData(chunk: string): void {
    this.buffer += chunk;
    if (this.buffer.length > 1_000_000) {this.child.kill(); return;}
    for (;;) {
      const end = this.buffer.indexOf('\n');
      if (end < 0) break;
      const line = this.buffer.slice(0, end).trim(); this.buffer = this.buffer.slice(end + 1);
      if (!line) continue;
      let response: RpcResponse;
      try {response = JSON.parse(line) as RpcResponse;}
      catch {this.child.kill(); return;}
      if (response.id === undefined) continue;
      const request = this.pending.get(response.id);
      if (request) {clearTimeout(request.timer); this.pending.delete(response.id); request.resolve(response);}
    }
  }
  async request(method: string, params: unknown = {}, timeoutMs = 30_000): Promise<RpcResponse> {
    const id = ++this.nextId;
    const result = new Promise<RpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => {this.pending.delete(id); reject(new Error(`${method} timed out: ${this.errors}`));}, timeoutMs);
      this.pending.set(id, {resolve, reject, timer});
    });
    this.child.stdin.write(JSON.stringify({jsonrpc: '2.0', id, method, params}) + '\n');
    return result;
  }
  notify(method: string): void {this.child.stdin.write(JSON.stringify({jsonrpc: '2.0', method}) + '\n');}
  async call(name: string, args: Record<string, unknown> = {}, timeoutMs = 30_000): Promise<string> {
    const response = await this.request('tools/call', {name, arguments: args}, timeoutMs);
    if (response.error) throw new Error(`${name}: ${response.error.message}`);
    const result = response.result;
    const text = result?.content?.filter(item => item.type === 'text').map(item => item.text ?? '').join('\n') ?? '';
    if (result?.isError) throw new Error(`${name}: ${text.slice(-1200)}`);
    return text;
  }
  async close(): Promise<void> {
    this.child.stdin.end();
    await Promise.race([new Promise<void>(resolve => this.child.once('exit', () => resolve())), new Promise<void>(resolve => setTimeout(resolve, 1000))]);
    if (this.child.exitCode === null) this.child.kill();
  }
}

const demo = spawn(process.execPath, ['--import', 'tsx', join(ROOT, 'demo', 'server.ts'), '--app', 'demo-alpha'], {cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
let demoErrors = '';
demo.stderr.on('data', chunk => {demoErrors = (demoErrors + String(chunk)).slice(-2000);});
let mcp: McpClient | undefined;
try {
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (demo.exitCode !== null) throw new Error(`Demo server exited: ${demoErrors}`);
    try {const response = await fetch(`${origin}/health`); if (response.ok && (await response.json() as {app?: string}).app === 'demo-alpha') {ready = true; break;}} catch { /* wait for local server */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!ready) throw new Error(`Demo server did not start: ${demoErrors}`);
  const child = spawn(process.execPath, [join(ROOT, 'node_modules', 'playwright', 'cli.js'), 'run-test-mcp-server', '--headless', '--config', config], {cwd: work, env: process.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
  mcp = new McpClient(child);
  const init = await mcp.request('initialize', {protocolVersion: '2025-03-26', capabilities: {}, clientInfo: {name: 'qa-native-mcp-eval', version: '1', cwd: work}});
  if (init.error || !init.result) throw new Error(`MCP initialization failed: ${init.error?.message ?? 'empty response'}`);
  mcp.notify('notifications/initialized');
  const listed = await mcp.request('tools/list');
  const names = new Set(listed.result?.tools?.map(tool => tool.name));
  for (const required of ['planner_setup_page', 'planner_save_plan', 'generator_setup_page', 'generator_read_log', 'generator_write_test', 'browser_snapshot', 'test_run']) {
    if (!names.has(required)) throw new Error(`Playwright MCP tool missing: ${required}`);
  }
  const seed = await mcp.call('planner_setup_page', {project: 'chromium', seedFile: 'tests/seed.spec.ts'}, 45_000);
  if (!seed.includes('Paused at end of test') || !seed.includes(`Page URL: ${origin}/`)) throw new Error('Planner seed did not pause on the approved origin');
  const snapshot = await mcp.call('browser_snapshot');
  if (!snapshot.includes('Alpha Tasks') || !snapshot.includes('textbox "Title"')) throw new Error('Planner snapshot missed registered app controls');
  let scopeBlocked = false;
  try {
    const navigation = await mcp.call('browser_navigate', {url: 'http://localhost:4101/', intent: 'Check the registered origin boundary'});
    scopeBlocked = /ERR_BLOCKED_BY_CLIENT|blockedbyclient/i.test(navigation);
  } catch (error) {scopeBlocked = /ERR_BLOCKED_BY_CLIENT|blockedbyclient/i.test(String(error));}
  if (!scopeBlocked) throw new Error('Native MCP seed did not block alternate-origin navigation');
  const plan = {
    name: 'Native MCP Alpha plan', fileName: 'plans/native-plan.md', overview: 'Local registered Alpha Tasks fixture.',
    suites: [{name: 'Create a task', seedFile: 'tests/seed.spec.ts', tests: [{name: 'Visitor creates a task', file: 'tests/generated.spec.ts', steps: [
      {perform: 'Fill Title with a synthetic task name', expect: []},
      {perform: 'Click Add item', expect: ['The created title is visible in the Items list']}
    ]}]}]
  };
  await mcp.call('planner_save_plan', plan);
  const savedPlan = await readFile(join(work, 'plans', 'native-plan.md'), 'utf8');
  if (!savedPlan.includes('Visitor creates a task')) throw new Error('Planner did not save its plan inside the isolated workspace');
  const generator = await mcp.call('generator_setup_page', {plan: savedPlan, project: 'chromium', seedFile: 'tests/seed.spec.ts'}, 45_000);
  if (!generator.includes('Paused at end of test')) throw new Error('Generator seed did not pause');
  const log = await mcp.call('generator_read_log');
  if (!log.includes('Seed file: tests/seed.spec.ts')) throw new Error('Generator did not expose its seed log');
  const code = `import {test, expect} from '@playwright/test';
test('Native MCP writes an executable scoped test', async ({page, context}) => {
  ${routeGuard}
  await page.goto('/');
  await page.getByRole('textbox', {name: 'Title'}).fill('Synthetic native MCP task');
  await page.getByRole('button', {name: 'Add item'}).click();
  await expect(page.getByRole('listitem').filter({hasText: 'Synthetic native MCP task'})).toBeVisible();
});
`;
  await mcp.call('generator_write_test', {fileName: 'tests/generated.spec.ts', code});
  if (await readFile(join(work, 'tests', 'generated.spec.ts'), 'utf8') !== code) throw new Error('Generator wrote unexpected test source');
  const run = await mcp.call('test_run', {locations: ['tests/generated.spec.ts'], projects: ['chromium']}, 60_000);
  if (!run.includes('1 passed')) throw new Error(`Generated MCP test did not pass: ${run.slice(-1200)}`);
  const summaryPath = join(work, 'summary.json');
  const packageInfo = JSON.parse(await readFile(join(ROOT, 'node_modules', 'playwright', 'package.json'), 'utf8')) as {version: string};
  await writeFile(summaryPath, JSON.stringify({origin, playwrightMcp: packageInfo.version, plannerSeed: 'passed', plannerSnapshot: 'passed', originBoundary: 'blocked alternate host', plannerSave: 'passed', generatorSeed: 'passed', generatorLog: 'passed', generatorWrite: 'passed', generatedTest: 'passed', codexAgentInvocation: 'not exercised'}, null, 2));
  console.log(`Native Playwright MCP smoke passed: ${summaryPath}`);
} finally {
  await mcp?.close();
  demo.kill();
}
