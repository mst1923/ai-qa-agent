import {describe, expect, it} from 'vitest';
import {randomBytes, randomUUID} from 'node:crypto';
import {mkdir, readFile, realpath, rm, stat, writeFile} from 'node:fs/promises';
import {join, relative, sep} from 'node:path';
import {ROOT} from '../../core/src/registry.js';
import {isExpired, pruneArtifacts} from './retention.js';

async function removeFixture(appRoot: string, root: string, appId: string): Promise<void> {
  const actual = await realpath(appRoot); const parent = await realpath(root); const rel = relative(parent, actual);
  if (rel !== appId || rel.includes(sep)) throw new Error('Unsafe retention fixture cleanup path');
  await rm(actual, {recursive: true, force: false});
}

describe('artifact retention', () => {
  it('only considers completed runs older than the configured window', () => {
    const now = Date.parse('2026-12-24T00:00:00.000Z');
    expect(isExpired('2026-11-01T00:00:00.000Z', now, 30)).toBe(true);
    expect(isExpired('2026-12-20T00:00:00.000Z', now, 30)).toBe(false);
    expect(isExpired(undefined, now, 30)).toBe(false);
    expect(isExpired('not-a-date', now, 30)).toBe(false);
  });
  it('previews and deletes only expired runs for the selected app', async () => {
    const appId = `retention-${randomBytes(4).toString('hex')}`;
    const root = join(ROOT, '.qa-artifacts'); const appRoot = join(root, appId);
    const oldRun = randomUUID(); const freshRun = randomUUID();
    await mkdir(root, {recursive: true});
    await mkdir(appRoot, {recursive: false});
    try {
      for (const [runId, daysOld] of [[oldRun, 60], [freshRun, 1]] as const) {
        const path = join(appRoot, runId); await mkdir(path);
        await writeFile(join(path, 'manifest.json'), JSON.stringify({appId, runId, outcome: 'passed', finishedAt: new Date(Date.now() - daysOld * 86_400_000).toISOString()}));
        await writeFile(join(path, 'report.json'), 'original evidence');
      }
      const preview = await pruneArtifacts(30, false, appId);
      expect(preview.map(item => item.runId)).toEqual([oldRun]);
      expect(await readFile(join(appRoot, oldRun, 'report.json'), 'utf8')).toBe('original evidence');
      const deleted = await pruneArtifacts(30, true, appId);
      expect(deleted.map(item => item.runId)).toEqual([oldRun]);
      await expect(stat(join(appRoot, oldRun))).rejects.toMatchObject({code: 'ENOENT'});
      expect(await readFile(join(appRoot, freshRun, 'report.json'), 'utf8')).toBe('original evidence');
    } finally {
      await removeFixture(appRoot, root, appId);
    }
  });
});
