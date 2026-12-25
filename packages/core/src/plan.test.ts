import {describe, expect, it} from 'vitest';
import {createInitialPlan, loadCoveragePlan} from './plan.js';

describe('initial app planning gate', () => {
  it('refuses to replace an app that already has accepted cases', async () => {
    const saved = await loadCoveragePlan('demo-alpha');
    const row = {...saved.rows[0]!, status: 'proposed' as const, provenance: 'requirements/approved.md'};
    await expect(createInitialPlan({appId: 'demo-alpha', requirementId: row.requirement, requirementText: 'A visitor can create and see a task in the Items list.', plan: {...saved, rows: [row]}})).rejects.toThrow('empty catalog');
  });
  it('rejects a row that cites another requirement', async () => {
    await expect(createInitialPlan({appId: 'demo-alpha', requirementId: 'ALPHA-REQ-9', requirementText: 'A visitor can create and see a task in the Items list.', plan: {appId: 'demo-alpha', strategy: 'Check the visitor flow', smokeRationale: 'Critical UI path', rows: [{id: 'ALPHA-UI-999', feature: 'tasks', requirement: 'ALPHA-REQ-1', role: 'guest', risk: 'Lost task', severity: 'high', layer: 'ui', scenario: 'Create a task', preconditions: [], steps: ['Submit task'], expected: ['The task is visible'], data: 'Synthetic title', status: 'proposed', provenance: 'requirements/approved.md'}]}})).rejects.toThrow('approved requirement');
  });
});
