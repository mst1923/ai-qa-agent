import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {cp, mkdir, realpath, rm} from 'node:fs/promises';
import {join, relative, sep} from 'node:path';
import {ROOT} from '../packages/core/src/registry.js';

const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run this check through npm run verify:fresh');
const base = join(ROOT, '.qa-artifacts', 'fresh-copy');
const stage = join(base, randomUUID());
const directories = ['.agents', '.codex', '.github', 'apps', 'demo', 'docs', 'evals', 'packages', 'specs', 'templates'];
const files = ['.gitignore', 'AGENTS.md', 'AI_QA_Agent_Codex_Master_Prompt.md', 'DECISIONS.md', 'PLAN.md', 'README.md', 'eslint.config.mjs', 'package.json', 'package-lock.json', 'tsconfig.json'];
const checks: {name: string; args: string[]}[] = [
  {name: 'install', args: ['ci', '--offline', '--cache', join(ROOT, '.npm-cache')]},
  {name: 'lint', args: ['run', 'lint']},
  {name: 'typecheck', args: ['run', 'typecheck']},
  {name: 'unit', args: ['run', 'unit']},
  {name: 'alpha catalog', args: ['run', 'qa', '--', 'catalog', 'validate', '--app', 'demo-alpha']},
  {name: 'beta catalog', args: ['run', 'qa', '--', 'catalog', 'validate', '--app', 'demo-beta']},
  {name: 'beta smoke', args: ['run', 'qa', '--', 'run', '--app', 'demo-beta', '--env', 'local', '--suite', 'smoke']},
  {name: 'alpha API', args: ['run', 'qa', '--', 'run', '--app', 'demo-alpha', '--env', 'local', '--suite', 'api', '--project', 'api']}
];
async function run(name: string, args: string[]): Promise<void> {
  const child = spawn(process.execPath, [npmCli!, ...args], {cwd: stage, env: {...process.env, npm_config_cache: join(ROOT, '.npm-cache')}, stdio: ['ignore', 'pipe', 'pipe'], signal: AbortSignal.timeout(180_000)});
  let output = '';
  const capture = (chunk: Buffer) => {output = (output + String(chunk)).slice(-6000);};
  child.stdout.on('data', capture); child.stderr.on('data', capture);
  const code = await new Promise<number>((resolve, reject) => {child.once('error', reject); child.once('exit', value => resolve(value ?? 1));});
  if (code !== 0) throw new Error(`${name} failed (exit ${code})\n${output}`);
  console.log(`${name}: passed`);
}
await mkdir(stage, {recursive: true});
try {
  for (const name of directories) await cp(join(ROOT, name), join(stage, name), {recursive: true});
  for (const name of files) await cp(join(ROOT, name), join(stage, name));
  for (const check of checks) await run(check.name, check.args);
  const actual = await realpath(stage); const parent = await realpath(base); const rel = relative(parent, actual);
  if (!rel || rel.startsWith('..') || rel.includes(sep)) throw new Error('Unsafe fresh-copy cleanup path');
  await rm(actual, {recursive: true, force: false});
  console.log('Fresh-copy verification passed; temporary checkout removed.');
} catch (error) {
  console.error(`Fresh-copy workspace retained for inspection: ${stage}`);
  throw error;
}
