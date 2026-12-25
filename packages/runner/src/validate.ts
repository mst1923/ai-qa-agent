import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { appDir, loadCatalog, ROOT } from '../../core/src/index.js';

type ListedReport = {suites?: {specs?: {title: string; file: string; tags: string[]; tests: {projectName: string}[]}[]}[]};
export async function validateDiscoveredTests(appId: string, environment: string): Promise<number> {
  const catalog = await loadCatalog(appId);
  const env: NodeJS.ProcessEnv = {...process.env, QA_APP_ID: appId, QA_ENV: environment};
  delete env.PLAYWRIGHT_JSON_OUTPUT_FILE;
  const child = spawn(process.execPath, [join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', '--config', join(appDir(appId), 'playwright.config.ts'), '--list', '--reporter=json'], {cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe']});
  let stdout = ''; let stderr = '';
  child.stdout.on('data', chunk => {stdout += String(chunk);}); child.stderr.on('data', chunk => {stderr += String(chunk);});
  const code = await new Promise<number>(resolve => child.on('exit', exit => resolve(exit ?? 1)));
  if (code !== 0) throw new Error(`Playwright test discovery failed: ${stderr.trim().slice(0, 1000)}`);
  const report = JSON.parse(stdout) as ListedReport;
  const discovered = (report.suites ?? []).flatMap(suite => suite.specs ?? []);
  const seen = new Set<string>();
  for (const spec of discovered) {
    const id = /\[([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)\]/.exec(spec.title)?.[1];
    if (!id) throw new Error(`Discovered test lacks stable ID: ${spec.file}`);
    const item = catalog.cases.find(entry => entry.id === id);
    if (!item) throw new Error(`Discovered test ${id} is not in the catalog`);
    if (item.file.replace(/^tests\//, '') !== spec.file || !spec.title.startsWith(`[${id}] ${item.title}`)) throw new Error(`Catalog mapping mismatch for ${id}`);
    for (const project of spec.tests.map(test => test.projectName)) {
      if (!item.projects.includes(project as typeof item.projects[number])) throw new Error(`${id} has unregistered project ${project}`);
      if (seen.has(`${id}|${project}`)) throw new Error(`Duplicate collected test ${id} in ${project}`);
      seen.add(`${id}|${project}`);
    }
    for (const tag of item.tags) if (!spec.tags.includes(tag.slice(1))) throw new Error(`${id} is missing tag ${tag}`);
  }
  for (const item of catalog.cases) for (const project of item.projects) if (!seen.has(`${item.id}|${project}`)) throw new Error(`Catalog test ${item.id} was not collected for ${project}`);
  return discovered.length;
}
