import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ROOT} from '../packages/core/src/registry.js';

const origin = 'http://127.0.0.1:4173';
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const bootstrap = await (await fetch(`${origin}/api/bootstrap`)).json() as {csrf: string};
const headers = {'content-type': 'application/json', 'x-qa-csrf': bootstrap.csrf};
const startedResponse = await fetch(`${origin}/api/run`, {method: 'POST', headers, body: JSON.stringify({appId: 'demo-alpha', environment: 'local', suite: 'api', project: 'api'})});
if (startedResponse.status !== 202) throw new Error(`Start failed: ${startedResponse.status}`);
const started = await startedResponse.json() as {runId: string};
let running = false;
for (let i = 0; i < 30; i++) {
  const response = await fetch(`${origin}/api/manifest?app=demo-alpha&run=${started.runId}`);
  if (response.ok && (await response.json() as {outcome: string}).outcome === 'running') {running = true; break;}
  await sleep(200);
}
if (!running) throw new Error('Run never entered running state');
await sleep(1000);
const cancelled = await fetch(`${origin}/api/cancel`, {method: 'POST', headers, body: JSON.stringify({runId: started.runId})});
if (cancelled.status !== 200) throw new Error(`Cancel failed: ${cancelled.status}`);
let finalOutcome = '';
for (let i = 0; i < 50; i++) {
  const response = await fetch(`${origin}/api/manifest?app=demo-alpha&run=${started.runId}`);
  if (response.ok) {finalOutcome = (await response.json() as {outcome: string}).outcome; if (finalOutcome !== 'running') break;}
  await sleep(200);
}
if (finalOutcome !== 'cancelled') throw new Error(`Expected cancelled manifest, got ${finalOutcome}`);
const saved = JSON.parse(await readFile(join(ROOT, '.qa-artifacts', 'demo-alpha', started.runId, 'manifest.json'), 'utf8')) as {outcome: string};
if (saved.outcome !== 'cancelled') throw new Error('Cancelled manifest was not persisted');
console.log(`Cancellation verified for run ${started.runId}`);
