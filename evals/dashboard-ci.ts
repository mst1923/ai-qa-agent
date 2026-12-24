import {spawn, type ChildProcess} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {ROOT} from '../packages/core/src/registry.js';

const origin = 'http://127.0.0.1:4173';
const reportDir = join(ROOT, '.qa-artifacts', 'dashboard');
const server = spawn(process.execPath, ['--import', 'tsx', 'packages/server/src/index.ts'], {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']});
let serverOutput = '';
const capture = (chunk: Buffer) => {serverOutput = (serverOutput + String(chunk)).slice(-3000);};
server.stdout.on('data', capture); server.stderr.on('data', capture);
server.on('error', error => {serverOutput += error.message;});

async function waitReady(): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Dashboard exited before ready: ${serverOutput}`);
    if (serverOutput.includes('Dashboard listening')) {
      try {const response = await fetch(`${origin}/api/bootstrap`, {signal: AbortSignal.timeout(1000)}); if (response.ok) return;} catch { /* startup */ }
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Dashboard did not become ready: ${serverOutput}`);
}
async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || !child.pid) return;
  child.kill();
  await Promise.race([new Promise<void>(resolve => child.once('close', () => resolve())), new Promise<void>(resolve => setTimeout(resolve, 3000))]);
}
try {
  await mkdir(reportDir, {recursive: true});
  await waitReady();
  const args = [join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', '--config', join(ROOT, 'packages/dashboard/playwright.config.ts'), '--reporter=list,json'];
  const tests = spawn(process.execPath, args, {cwd: ROOT, stdio: 'inherit', env: {...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: join(reportDir, 'report.json')}, signal: AbortSignal.timeout(240_000)});
  const code = await new Promise<number>((resolve, reject) => {tests.once('error', reject); tests.once('exit', value => resolve(value ?? 1));});
  if (code !== 0) throw new Error(`Dashboard browser tests failed (exit ${code})`);
  console.log('Dashboard browser tests passed.');
} finally {
  await stop(server);
}
