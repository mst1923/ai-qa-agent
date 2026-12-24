import { spawn, type ChildProcess } from 'node:child_process';
import { ROOT } from '../../core/src/registry.js';

async function waitHealth(child: ChildProcess, url: string, field: string, expected: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`${field} service exited during startup`);
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(1000)});
      if (response.ok && (await response.json() as Record<string, unknown>)[field] === expected) return;
    } catch { /* local service may still be starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`${field} service did not become ready`);
}
export async function startDemoServices(appId: string, environment: string, baseURL: string): Promise<() => void> {
  if (!['demo-alpha', 'demo-beta'].includes(appId) || environment !== 'local') return () => {};
  let idp: ChildProcess | undefined; let server: ChildProcess | undefined;
  try {
    if (appId === 'demo-alpha') {
      idp = spawn(process.execPath, ['--import', 'tsx', 'demo/idp.ts'], {cwd: ROOT, stdio: 'ignore'});
      await waitHealth(idp, 'http://127.0.0.1:4201/health', 'issuer', 'http://127.0.0.1:4201');
    }
    server = spawn(process.execPath, ['--import', 'tsx', 'demo/server.ts', '--app', appId], {cwd: ROOT, stdio: 'ignore'});
    await waitHealth(server, new URL('/health', baseURL).toString(), 'app', appId);
    return () => {server?.kill(); idp?.kill();};
  } catch (error) {server?.kill(); idp?.kill(); throw error;}
}
