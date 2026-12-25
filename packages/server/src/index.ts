import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { appDir, catalogSchema, convertImportedRecording, createApp, createInitialPlan, importRecording, loadApp, loadCatalog, loadCoveragePlan, loadWorkflow, saveWorkflow, selectCases, ROOT } from '../../core/src/index.js';
import { approveWorkflow, cancelRun, diagnoseRun, discoverApp, previewWorkflow, readManifest, runTests, validateWorkflow } from '../../runner/src/index.js';

const port = 4173; const localOrigin = `http://127.0.0.1:${port}`;
const csrf = randomBytes(32).toString('base64url');
let activeRecorder: ChildProcess | null = null;
const dist = resolve(ROOT, 'packages/dashboard/dist');
const json = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff'}); res.end(JSON.stringify(body)); };
const required = (url: URL, name: string) => { const value = url.searchParams.get(name); if (!value) throw new Error(`Missing ${name}`); return value; };
async function body(req: IncomingMessage): Promise<unknown> {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new Error('Expected application/json');
  let text = ''; for await (const chunk of req) { text += chunk; if (text.length > 100_000) throw new Error('Request too large'); }
  return JSON.parse(text) as unknown;
}
const runInput = z.object({appId: z.string(), environment: z.string(), suite: z.string().optional(), tag: z.string().optional(), test: z.string().optional(), project: z.string().optional(), role: z.string().optional()}).strict();
const rerunInput = z.object({appId: z.string(), runId: z.string(), failed: z.boolean()}).strict();
const suiteInput = z.object({appId: z.string(), suite: z.string(), ids: z.array(z.string())}).strict();
const importInput = z.object({appId: z.string(), environment: z.string(), file: z.string()}).strict();
async function history(appId: string): Promise<unknown[]> {
  await loadApp(appId);
  let entries: string[]; try { entries = await readdir(join(ROOT, '.qa-artifacts', appId)); } catch { return []; }
  const manifests = await Promise.all(entries.filter(name => /^[0-9a-f-]{36}$/.test(name)).map(async name => { try { return await readManifest(appId, name); } catch { return null; } }));
  return manifests.filter(item => item !== null).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
async function staticFile(res: ServerResponse, pathname: string): Promise<void> {
  const path = resolve(dist, `.${pathname === '/' ? '/index.html' : pathname}`);
  const rel = relative(dist, path);
  if (rel.startsWith('..') || rel.startsWith(sep)) { json(res, 404, {error: 'not_found'}); return; }
  try {
    const data = await readFile(path);
    const type = ({'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml'} as Record<string, string>)[extname(path)] ?? 'application/octet-stream';
    res.writeHead(200, {'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store'}); res.end(data);
  } catch { json(res, 404, {error: 'not_found'}); }
}
createServer(async (req, res) => {
  const host = req.headers.host;
  if (host !== `127.0.0.1:${port}` || (req.headers.origin && req.headers.origin !== localOrigin) || req.headers['sec-fetch-site'] === 'cross-site') { json(res, 403, {error: 'forbidden_origin'}); return; }
  const url = new URL(req.url ?? '/', localOrigin);
  if (req.method === 'POST' && req.headers['x-qa-csrf'] !== csrf) { json(res, 403, {error: 'invalid_csrf'}); return; }
  try {
    if (url.pathname === '/api/bootstrap' && req.method === 'GET') {
      const entries = await readdir(join(ROOT, 'apps'), {withFileTypes: true});
      const apps = (await Promise.all(entries.filter(entry => entry.isDirectory()).map(async entry => { try { const app = await loadApp(entry.name); return {id: app.id, name: app.name, environments: Object.keys(app.environments)}; } catch { return null; } }))).filter(item => item !== null);
      return json(res, 200, {csrf, apps});
    }
    if (url.pathname === '/api/app' && req.method === 'GET') return json(res, 200, await loadApp(required(url, 'app')));
    if (url.pathname === '/api/catalog' && req.method === 'GET') return json(res, 200, await loadCatalog(required(url, 'app')));
    if (url.pathname === '/api/plan' && req.method === 'GET') return json(res, 200, await loadCoveragePlan(required(url, 'app')));
    if (url.pathname === '/api/workflow' && req.method === 'GET') return json(res, 200, await loadWorkflow(required(url, 'app'), required(url, 'id')));
    if (url.pathname === '/api/workflow/preview' && req.method === 'GET') return json(res, 200, await previewWorkflow(required(url, 'app'), required(url, 'id')));
    if (url.pathname === '/api/history' && req.method === 'GET') return json(res, 200, await history(required(url, 'app')));
    if (url.pathname === '/api/manifest' && req.method === 'GET') return json(res, 200, await readManifest(required(url, 'app'), required(url, 'run')));
    if (url.pathname === '/api/diagnosis' && req.method === 'GET') return json(res, 200, await diagnoseRun(required(url, 'app'), required(url, 'run')));
    if (url.pathname === '/api/discovery' && req.method === 'GET') {
      const appId = required(url, 'app'); const environment = required(url, 'env'); await loadApp(appId);
      return json(res, 200, JSON.parse(await readFile(join(appDir(appId), 'discovery', `${environment}.json`), 'utf8')));
    }
    if (url.pathname === '/api/artifact' && req.method === 'GET') {
      const appId = required(url, 'app'); const runId = required(url, 'run'); await readManifest(appId, runId);
      const root = await realpath(join(ROOT, '.qa-artifacts', appId, runId));
      const path = await realpath(join(root, required(url, 'path'))); const rel = relative(root, path);
      if (!rel || rel.startsWith('..') || rel.startsWith(sep) || !(await stat(path)).isFile()) return json(res, 404, {error: 'not_found'});
      const data = await readFile(path); const type = ({'.png': 'image/png', '.md': 'text/markdown', '.json': 'application/json', '.zip': 'application/zip'} as Record<string, string>)[extname(path)] ?? 'application/octet-stream';
      res.writeHead(200, {'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff'}); res.end(data); return;
    }
    if (url.pathname === '/api/app' && req.method === 'POST') {
      const config = await createApp(await body(req));
      return json(res, 201, {id: config.id});
    }
    if (url.pathname === '/api/plan' && req.method === 'POST') return json(res, 201, await createInitialPlan(await body(req)));
    if (url.pathname === '/api/suite' && req.method === 'POST') {
      const input = suiteInput.parse(await body(req)); await loadApp(input.appId);
      const catalog = await loadCatalog(input.appId); const previous = catalog.suites[input.suite];
      if (!previous || new Set(input.ids).size !== input.ids.length || input.ids.length !== previous.length || input.ids.some(id => !previous.includes(id))) throw new Error('Suite reorder must preserve membership');
      const updated = catalogSchema.parse({...catalog, suites: {...catalog.suites, [input.suite]: input.ids}});
      const path = join(appDir(input.appId), 'catalog', 'catalog.json'); const temp = `${path}.tmp`;
      await writeFile(temp, JSON.stringify(updated, null, 2)); await rename(temp, path);
      return json(res, 200, updated.suites[input.suite]);
    }
    if (url.pathname === '/api/run' && req.method === 'POST') {
      const input = runInput.parse(await body(req)); const app = await loadApp(input.appId);
      if (!app.environments[input.environment]) throw new Error('Unknown environment');
      selectCases(await loadCatalog(input.appId), input);
      const runId = randomUUID();
      void runTests({...input, runId}).catch(error => console.error(`Run ${runId} failed before manifest:`, error));
      return json(res, 202, {runId, status: 'running'});
    }
    if (url.pathname === '/api/cancel' && req.method === 'POST') {
      const input = z.object({runId: z.string()}).strict().parse(await body(req));
      const cancelled = cancelRun(input.runId);
      return json(res, cancelled ? 200 : 404, {cancelled});
    }
    if (url.pathname === '/api/rerun' && req.method === 'POST') {
      const input = rerunInput.parse(await body(req)); const previous = await readManifest(input.appId, input.runId);
      const ids = input.failed ? previous.failedTestIds : previous.selectedTestIds;
      if (!ids.length) throw new Error('Saved run has no matching test IDs');
      return json(res, 200, await runTests({appId: input.appId, environment: previous.environment, ids}));
    }
    if (url.pathname === '/api/discover' && req.method === 'POST') { const input = z.object({appId: z.string(), environment: z.string()}).strict().parse(await body(req)); return json(res, 200, await discoverApp(input.appId, input.environment)); }
    if (url.pathname === '/api/import' && req.method === 'POST') { const input = importInput.parse(await body(req)); return json(res, 200, await importRecording(input.appId, input.environment, input.file)); }
    if (url.pathname === '/api/workflow/convert' && req.method === 'POST') {
      const input = z.object({appId: z.string(), environment: z.string(), draft: z.string(), id: z.string(), title: z.string(), suite: z.string(), tags: z.array(z.string())}).strict().parse(await body(req));
      const {draft, ...metadata} = input;
      return json(res, 200, await convertImportedRecording(draft, metadata));
    }
    if (url.pathname === '/api/workflow' && req.method === 'POST') return json(res, 200, await saveWorkflow(await body(req)));
    if (url.pathname === '/api/workflow/validate' && req.method === 'POST') {
      const input = z.object({appId: z.string(), id: z.string()}).strict().parse(await body(req));
      return json(res, 200, await validateWorkflow(input.appId, input.id));
    }
    if (url.pathname === '/api/workflow/approve' && req.method === 'POST') {
      const input = z.object({appId: z.string(), id: z.string(), fingerprint: z.string(), approved: z.literal(true)}).strict().parse(await body(req));
      return json(res, 200, await approveWorkflow(input.appId, input.id, input.fingerprint));
    }
    if (url.pathname === '/api/record' && req.method === 'POST') {
      const input = z.object({appId: z.string(), environment: z.string()}).strict().parse(await body(req));
      const app = await loadApp(input.appId); const env = app.environments[input.environment];
      if (!env) throw new Error('Unknown environment');
      if (activeRecorder) throw new Error('A headed recorder is already active');
      const rawDir = join(appDir(app.id), 'recordings', 'raw'); await mkdir(rawDir, {recursive: true});
      const output = join(rawDir, `${randomUUID()}.spec.ts`);
      const args = [join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'codegen', '--target=playwright-test', '--output', output];
      if (process.env.QA_BROWSER_CHANNEL === 'chrome') args.push('--channel=chrome');
      args.push(env.baseURL);
      activeRecorder = spawn(process.execPath, args, {cwd: ROOT, stdio: 'ignore'});
      activeRecorder.on('exit', () => {activeRecorder = null;});
      return json(res, 202, {output, status: 'headed-recorder-starting', notice: 'Stay within approved origins. Sanitize raw code before import.'});
    }
    if (url.pathname.startsWith('/api/')) return json(res, 404, {error: 'not_found'});
    if (req.method === 'GET') return staticFile(res, url.pathname);
    return json(res, 405, {error: 'method_not_allowed'});
  } catch (error) { return json(res, error instanceof z.ZodError ? 400 : 400, {error: error instanceof Error ? error.message : String(error)}); }
}).listen(port, '127.0.0.1', () => console.log(`Dashboard listening on ${localOrigin}`));
