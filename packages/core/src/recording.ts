import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import ts from 'typescript';
import { appDir, loadApp } from './registry.js';

const secretPattern = /(?:password|passwd|secret|api[_-]?key|authorization|bearer\s+|cookie|storageState|access[_-]?token|refresh[_-]?token)/i;
export function inspectRecording(source: string, allowedOrigins: string[]): {actions: string[]; assertionCount: number} {
  if (source.length > 200_000) throw new Error('Recording exceeds 200 KB');
  if (secretPattern.test(source)) throw new Error('Recording contains possible secrets; sanitize locally before import');
  const file = ts.createSourceFile('recording.spec.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics = (file as ts.SourceFile & {parseDiagnostics?: readonly ts.Diagnostic[]}).parseDiagnostics ?? [];
  if (diagnostics.length) throw new Error('Recording has TypeScript syntax errors');
  const actions: string[] = []; let assertionCount = 0;
  function visit(node: ts.Node): void {
    if (ts.isStringLiteral(node) && /^https?:\/\//.test(node.text)) {
      const url = new URL(node.text);
      if (!allowedOrigins.includes(url.origin)) throw new Error(`Recording URL outside approved origins: ${url.origin}`);
    }
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText(file);
      if (/\b(?:fill|click|check|selectOption|dragTo|goto|press|setInputFiles)$/.test(name)) actions.push(name);
      if (/^expect\(/.test(name) || /\.to[A-Z]/.test(name)) assertionCount++;
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (!actions.length) throw new Error('Recording contains no recognized Playwright actions');
  return {actions, assertionCount};
}
export async function importRecording(appId: string, environment: string, filePath: string): Promise<{draft: string; review: string}> {
  const app = await loadApp(appId); const env = app.environments[environment];
  if (!env) throw new Error(`Unknown environment ${environment}`);
  const safeRoot = join(appDir(appId), 'recordings', 'sanitized');
  const resolvedRoot = await realpath(safeRoot); const resolvedFile = await realpath(filePath);
  const rel = relative(resolvedRoot, resolvedFile);
  if (!rel || rel.startsWith(`..${sep}`) || rel === '..' || rel.startsWith(sep) || !resolvedFile.endsWith('.ts')) throw new Error('Import source must be a sanitized TypeScript file under this app');
  const source = await readFile(resolvedFile, 'utf8');
  const inspection = inspectRecording(source, env.allowedOrigins);
  const fingerprint = createHash('sha256').update(source.replace(/\r\n/g, '\n')).digest('hex').slice(0, 12);
  const drafts = join(appDir(appId), 'recordings', 'drafts'); await mkdir(drafts, {recursive: true});
  const name = `${basename(resolvedFile, '.ts')}-${fingerprint}`;
  const draft = join(drafts, `${name}.ts`); const review = join(drafts, `${name}.review.json`);
  await writeFile(draft, source, {flag: 'wx'});
  await writeFile(review, JSON.stringify({source: rel, fingerprint, actions: inspection.actions, assertionCount: inspection.assertionCount, status: 'untrusted-draft', next: 'Review assertions, data, locators, scope and diff before catalog promotion'}, null, 2));
  return {draft, review};
}
