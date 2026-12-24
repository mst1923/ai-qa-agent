import {describe, expect, it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {compileWorkflow, workflowFingerprint, workflowSchema} from './workflow.js';
import {ROOT} from './registry.js';

const draft = {appId: 'demo-beta', environment: 'local', id: 'BETA-UI-002', title: 'Create a synthetic note', suite: 'regression', tags: ['@regression'], steps: [
  {kind: 'goto', path: '/'},
  {kind: 'fill', name: 'Title', value: 'A note with "quotes" and ${process.env.HOME}'},
  {kind: 'click', role: 'button', name: 'Add item'},
  {kind: 'assertVisible', role: 'listitem', name: 'A note with "quotes" and ${process.env.HOME}'}
]};

describe('structured workflow compiler', () => {
  it('escapes user data and binds validation to the generated source', () => {
    const parsed = workflowSchema.parse(draft);
    const source = compileWorkflow(parsed);
    expect(source).toContain('fill("A note with \\"quotes\\" and ${process.env.HOME}")');
    expect(source).toContain('filter({hasText: "A note with \\"quotes\\" and ${process.env.HOME}"})');
    expect(workflowFingerprint(parsed)).not.toBe(workflowFingerprint({...parsed, steps: [...parsed.steps.slice(0, -1), {kind: 'assertVisible', role: 'heading', name: 'Items'}]}));
  });
  it('rejects arbitrary actions, off-root navigation and secret-like values', () => {
    expect(() => workflowSchema.parse({...draft, steps: [{kind: 'eval', code: 'process.exit()'}, ...draft.steps]})).toThrow();
    expect(() => workflowSchema.parse({...draft, steps: [{kind: 'goto', path: 'https://other.example'}, ...draft.steps.slice(1)]})).toThrow();
    expect(() => workflowSchema.parse({...draft, steps: [draft.steps[0], {kind: 'fill', name: 'Title', value: 'password=guess'}, ...draft.steps.slice(2)]})).toThrow();
  });
  it('keeps the approved alpha spec aligned with its reviewed draft', async () => {
    const saved = workflowSchema.parse(JSON.parse(await readFile(join(ROOT, 'apps/demo-alpha/recordings/drafts/workflows/ALPHA-UI-002.json'), 'utf8')));
    const accepted = await readFile(join(ROOT, 'apps/demo-alpha/tests/e2e/generated/alpha-ui-002.spec.ts'), 'utf8');
    expect(accepted.replace(/\r\n/g, '\n')).toBe(compileWorkflow(saved));
  });
});
