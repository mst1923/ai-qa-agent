import {createHash} from 'node:crypto';
import {readFile, realpath} from 'node:fs/promises';
import {basename, join, relative, sep} from 'node:path';
import ts from 'typescript';
import {appDir, loadApp} from './registry.js';
import {inspectRecording} from './recording.js';
import {type WorkflowDraft, validateWorkflowContext, workflowSchema} from './workflow.js';

type Step = WorkflowDraft['steps'][number];
type Metadata = Omit<WorkflowDraft, 'steps'>;

function literal(node: ts.Node | undefined): string {
  if (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) return node.text;
  throw new Error('Conversion requires literal strings; review dynamic data manually');
}
function call(node: ts.Node): ts.CallExpression {
  if (ts.isCallExpression(node)) return node;
  throw new Error('Unsupported recording expression');
}
function method(node: ts.CallExpression, name: string): ts.CallExpression {
  if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name) return node;
  throw new Error(`Unsupported recording action; expected ${name}`);
}
function roleLocator(node: ts.Node): {role: string; name: string} {
  const expression = call(node);
  method(expression, 'getByRole');
  if (!ts.isPropertyAccessExpression(expression.expression) || !ts.isIdentifier(expression.expression.expression) || expression.expression.expression.text !== 'page') throw new Error('Only page role locators are supported');
  if (expression.arguments.length !== 2 || !ts.isObjectLiteralExpression(expression.arguments[1]!)) throw new Error('Role locator needs an exact name');
  const properties = expression.arguments[1].properties;
  if (properties.length !== 1 || !ts.isPropertyAssignment(properties[0]!) || properties[0].name.getText() !== 'name') throw new Error('Role locator needs only a literal name');
  return {role: literal(expression.arguments[0]), name: literal(properties[0].initializer)};
}
function locator(node: ts.Node): {role: string; name: string} {
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'filter') {
    const base = call(node.expression.expression);
    method(base, 'getByRole');
    if (!ts.isPropertyAccessExpression(base.expression) || !ts.isIdentifier(base.expression.expression) || base.expression.expression.text !== 'page' || base.arguments.length !== 1) throw new Error('Unsupported filtered locator');
    if (node.arguments.length !== 1 || !ts.isObjectLiteralExpression(node.arguments[0]!) || node.arguments[0].properties.length !== 1) throw new Error('Filtered locator needs exact text');
    const property = node.arguments[0].properties[0]!;
    if (!ts.isPropertyAssignment(property) || property.name.getText() !== 'hasText') throw new Error('Filtered locator needs hasText');
    return {role: literal(base.arguments[0]), name: literal(property.initializer)};
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'getByLabel') {
    if (!ts.isIdentifier(node.expression.expression) || node.expression.expression.text !== 'page' || node.arguments.length !== 1) throw new Error('Unsupported label locator');
    return {role: 'textbox', name: literal(node.arguments[0])};
  }
  return roleLocator(node);
}
function convertStep(statement: ts.Statement, origin: string): Step {
  if (!ts.isExpressionStatement(statement) || !ts.isAwaitExpression(statement.expression)) throw new Error('Only awaited Playwright steps are supported');
  const expression = call(statement.expression.expression);
  if (!ts.isPropertyAccessExpression(expression.expression)) throw new Error('Unsupported Playwright call');
  const action = expression.expression.name.text;
  if (action === 'goto') {
    if (!ts.isIdentifier(expression.expression.expression) || expression.expression.expression.text !== 'page' || expression.arguments.length !== 1) throw new Error('Unsupported navigation');
    const target = literal(expression.arguments[0]);
    const path = /^https?:\/\//.test(target) ? (() => { const url = new URL(target); if (url.origin !== origin || url.username || url.password || url.search || url.hash) throw new Error('Navigation leaves the registered origin or contains credentials or query data'); return url.pathname; })() : target;
    return {kind: 'goto', path};
  }
  if (action === 'fill' || action === 'click') {
    const found = locator(expression.expression.expression);
    if (action === 'fill' && found.role === 'textbox' && expression.arguments.length === 1) return {kind: 'fill', name: found.name, value: literal(expression.arguments[0])};
    if (action === 'click' && (found.role === 'button' || found.role === 'link') && expression.arguments.length === 0) return {kind: 'click', role: found.role, name: found.name};
    throw new Error(`Unsupported ${action} locator or arguments`);
  }
  if (action === 'toBeVisible' && expression.arguments.length === 0) {
    const expectation = call(expression.expression.expression);
    if (!ts.isIdentifier(expectation.expression) || expectation.expression.text !== 'expect' || expectation.arguments.length !== 1) throw new Error('Unsupported assertion');
    const found = locator(expectation.arguments[0]!);
    if (found.role === 'heading' || found.role === 'listitem' || found.role === 'status') return {kind: 'assertVisible', role: found.role, name: found.name};
  }
  throw new Error(`Unsupported action or assertion: ${action}`);
}
export function convertRecordingSource(source: string, origin: string, metadata: Metadata): WorkflowDraft {
  inspectRecording(source, [origin]);
  const file = ts.createSourceFile('recording.spec.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (file.statements.length !== 2) throw new Error('Recording must contain one import and one test');
  const [importStatement, testStatement] = file.statements;
  if (!ts.isImportDeclaration(importStatement!) || literal(importStatement.moduleSpecifier) !== '@playwright/test' || importStatement.importClause?.isTypeOnly || importStatement.importClause?.name || importStatement.importClause?.namedBindings?.getText(file).replace(/\s/g, '') !== '{test,expect}') throw new Error('Only the Playwright test/expect import is supported');
  if (!ts.isExpressionStatement(testStatement!) || !ts.isCallExpression(testStatement.expression) || !ts.isIdentifier(testStatement.expression.expression) || testStatement.expression.expression.text !== 'test' || testStatement.expression.arguments.length !== 2) throw new Error('Recording must contain one Playwright test');
  literal(testStatement.expression.arguments[0]);
  const body = testStatement.expression.arguments[1];
  if (!body || !ts.isArrowFunction(body) || body.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword) !== true || body.parameters.length !== 1 || !ts.isObjectBindingPattern(body.parameters[0]!.name) || body.parameters[0]!.name.elements.length !== 1 || body.parameters[0]!.name.elements[0]!.name.getText(file) !== 'page' || body.parameters[0]!.name.elements[0]!.initializer || body.parameters[0]!.name.elements[0]!.propertyName || body.parameters[0]!.name.elements[0]!.dotDotDotToken || !ts.isBlock(body.body)) throw new Error('Test must use async ({page}) with a block');
  const steps = body.body.statements.map((statement, index) => {
    try { return convertStep(statement, origin); }
    catch (error) { throw new Error(`Step ${index + 1}, line ${file.getLineAndCharacterOfPosition(statement.getStart(file)).line + 1}: ${error instanceof Error ? error.message : String(error)}`, {cause: error}); }
  });
  return workflowSchema.parse({...metadata, steps});
}
export async function convertImportedRecording(draftPath: string, metadata: Metadata): Promise<WorkflowDraft> {
  const app = await loadApp(metadata.appId); const env = app.environments[metadata.environment];
  if (!env) throw new Error('Unknown recording environment');
  const root = await realpath(join(appDir(metadata.appId), 'recordings', 'drafts'));
  const path = await realpath(draftPath); const rel = relative(root, path);
  if (!rel || rel.startsWith(`..${sep}`) || rel === '..' || rel.startsWith(sep) || rel.includes(sep) || !/^[-a-zA-Z0-9.]+\.ts$/.test(basename(path))) throw new Error('Select an imported draft from this app');
  const source = await readFile(path, 'utf8');
  const fingerprint = createHash('sha256').update(source.replace(/\r\n/g, '\n')).digest('hex').slice(0, 12);
  const review = JSON.parse(await readFile(join(root, `${basename(path, '.ts')}.review.json`), 'utf8')) as {fingerprint?: unknown; status?: unknown};
  if (review.status !== 'untrusted-draft' || review.fingerprint !== fingerprint || !basename(path, '.ts').endsWith(`-${fingerprint}`)) throw new Error('Imported draft integrity check failed');
  const result = convertRecordingSource(source, new URL(env.baseURL).origin, metadata);
  await validateWorkflowContext(result);
  return result;
}
