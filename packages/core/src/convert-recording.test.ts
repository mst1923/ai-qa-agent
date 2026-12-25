import {describe, expect, it} from 'vitest';
import {readFile, rm, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {convertImportedRecording, convertRecordingSource} from './convert-recording.js';
import {ROOT} from './registry.js';

const alpha = {appId: 'demo-alpha', environment: 'local', id: 'ALPHA-UI-003', title: 'Create a recorded task', suite: 'regression', tags: ['@regression', '@feature-tasks']};
const beta = {appId: 'demo-beta', environment: 'local', id: 'BETA-UI-002', title: 'Create a recorded note', suite: 'regression', tags: ['@regression', '@feature-notes']};

describe('recording to typed workflow', () => {
  it('converts the saved alpha codegen fixture without executing it', async () => {
    const source = await readFile(join(ROOT, 'apps/demo-alpha/recordings/sanitized/create-item.spec.ts'), 'utf8');
    expect(convertRecordingSource(source, 'http://127.0.0.1:4101', alpha).steps).toEqual([
      {kind: 'goto', path: '/'},
      {kind: 'fill', name: 'Title', value: 'Synthetic draft item'},
      {kind: 'click', role: 'button', name: 'Add item'},
      {kind: 'assertVisible', role: 'listitem', name: 'Synthetic draft item'}
    ]);
  });
  it('converts a different note flow with a filtered text assertion', () => {
    const source = "import {test, expect} from '@playwright/test'; test('note', async ({page}) => { await page.goto('/'); await page.getByLabel('Title').fill('Synthetic note'); await page.getByRole('button', {name: 'Add item'}).click(); await expect(page.getByRole('listitem').filter({hasText: 'Synthetic note'})).toBeVisible(); });";
    expect(convertRecordingSource(source, 'http://127.0.0.1:4102', beta).steps.at(-1)).toEqual({kind: 'assertVisible', role: 'listitem', name: 'Synthetic note'});
  });
  it('fails closed on unrepresented code, dynamic values, off-scope URLs and secrets', () => {
    const wrap = (step: string) => `import {test, expect} from '@playwright/test'; test('unsafe', async ({page}) => { await page.goto('/'); ${step} await expect(page.getByRole('heading', {name: 'Beta Notes'})).toBeVisible(); });`;
    for (const step of ["await page.evaluate(() => fetch('https://outside.example'));", "const value = 'dynamic'; await page.getByRole('textbox', {name: 'Title'}).fill(value);", "await page.getByRole('button', {name: 'Add item'}).click({force: true});", "await page.goto('http://127.0.0.1:4101/');", "await page.getByRole('textbox', {name: 'Password'}).fill('credential');"]) {
      expect(() => convertRecordingSource(wrap(step), 'http://127.0.0.1:4102', beta)).toThrow();
    }
  });
  it('uses only integrity checked imported drafts in the selected app', async () => {
    const imported = join(ROOT, 'apps/demo-alpha/recordings/drafts/create-item.spec-ece8d2fc632f.ts');
    expect((await convertImportedRecording(imported, alpha)).steps).toHaveLength(4);
    await expect(convertImportedRecording(join(ROOT, 'apps/demo-alpha/recordings/sanitized/create-item.spec.ts'), alpha)).rejects.toThrow('Select an imported draft');
    await expect(convertImportedRecording(imported, beta)).rejects.toThrow('Select an imported draft');
  });
  it('accepts a clean checkout that changed only line endings', async () => {
    const root = join(ROOT, 'apps/demo-alpha/recordings/drafts');
    const source = (await readFile(join(root, 'create-item.spec-ece8d2fc632f.ts'), 'utf8')).replace(/\r?\n/g, '\r\n');
    const name = `portable-${randomUUID()}-ece8d2fc632f`;
    const draft = join(root, `${name}.ts`); const review = join(root, `${name}.review.json`);
    try {
      await writeFile(draft, source, {flag: 'wx'});
      await writeFile(review, JSON.stringify({status: 'untrusted-draft', fingerprint: 'ece8d2fc632f'}), {flag: 'wx'});
      expect((await convertImportedRecording(draft, alpha)).steps).toHaveLength(4);
    } finally {await rm(draft, {force: true}); await rm(review, {force: true});}
  });
});
