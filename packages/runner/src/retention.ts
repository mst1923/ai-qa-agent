import { lstat, readdir, realpath, rm } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { ROOT } from '../../core/src/registry.js';
import { readManifest } from './run.js';

export type PruneCandidate = {appId: string; runId: string; finishedAt: string; path: string};
export function isExpired(finishedAt: string | undefined, now: number, days: number): boolean {
  if (!finishedAt) return false;
  const timestamp = Date.parse(finishedAt);
  return Number.isFinite(timestamp) && timestamp < now - days * 86_400_000;
}
export async function pruneArtifacts(days: number, apply: boolean, onlyAppId?: string): Promise<PruneCandidate[]> {
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error('Retention days must be 1–3650');
  if (onlyAppId && !/^[a-z][a-z0-9-]{1,39}$/.test(onlyAppId)) throw new Error('Invalid app ID for retention');
  const artifacts = join(ROOT, '.qa-artifacts');
  let appEntries: Dirent[];
  try { appEntries = await readdir(artifacts, {withFileTypes: true}); } catch { return []; }
  const root = await realpath(artifacts);
  const candidates: PruneCandidate[] = [];
  for (const appEntry of appEntries) {
    if (!appEntry.isDirectory() || !/^[a-z][a-z0-9-]{1,39}$/.test(appEntry.name) || appEntry.name === 'auth' || (onlyAppId && appEntry.name !== onlyAppId)) continue;
    const appId = appEntry.name;
    for (const runEntry of await readdir(join(root, appId), {withFileTypes: true})) {
      const runId = runEntry.name;
      if (!runEntry.isDirectory() || !/^[0-9a-f-]{36}$/.test(runId)) continue;
      let manifest; try {manifest = await readManifest(appId, runId);} catch {continue;}
      if (manifest.outcome === 'running' || !isExpired(manifest.finishedAt, Date.now(), days)) continue;
      const path = await realpath(join(root, appId, runId));
      const rel = relative(root, path);
      if (!rel || rel.startsWith('..') || rel.startsWith(sep) || !(await lstat(path)).isDirectory()) throw new Error('Unsafe artifact path');
      candidates.push({appId, runId, finishedAt: manifest.finishedAt!, path});
    }
  }
  if (apply) for (const candidate of candidates) await rm(candidate.path, {recursive: true, force: false});
  return candidates;
}
