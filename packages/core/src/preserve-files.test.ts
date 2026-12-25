import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, it} from 'vitest';
import {withPreservedFiles} from '../../../evals/preserve-files.js';

it('restores existing bytes and removes newly created drafts after an evaluation failure', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'qa-agent-preserve-'));
  const existing = join(directory, 'existing.json');
  const created = join(directory, 'created.json');
  const original = Buffer.from('{"draft":true}\r\n');
  try {
    await writeFile(existing, original);
    expect(await withPreservedFiles([existing], async () => {
      await writeFile(existing, '{"draft":false}');
      return 'passed';
    })).toBe('passed');
    expect(await readFile(existing)).toEqual(original);
    await expect(withPreservedFiles([existing, created], async () => {
      await writeFile(existing, '{"draft":false}');
      await writeFile(created, '{"new":true}');
      throw new Error('injected evaluation failure');
    })).rejects.toThrow('injected evaluation failure');
    expect(await readFile(existing)).toEqual(original);
    await expect(stat(created)).rejects.toMatchObject({code: 'ENOENT'});
  } finally {await rm(directory, {recursive: true, force: true});}
});
