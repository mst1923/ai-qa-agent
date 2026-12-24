import {describe, expect, it} from 'vitest';
import {summarizeDashboardReport, summarizeReport} from './evidence.js';

describe('restricted CI evidence', () => {
  it('exports only test IDs, status, project and duration from a report', () => {
    const report = {suites: [{specs: [{title: '[ALPHA-API-001] password=hunter2', tests: [{projectName: 'api', results: [{status: 'failed', duration: 123, error: {message: 'Authorization: Bearer private-token'}, attachments: [{body: 'cookie=private'}]}]}]}]}], errors: ['secret=private']};
    const output = summarizeReport(report);
    expect(output).toEqual([{id: 'ALPHA-API-001', project: 'api', status: 'failed', durationMs: 123}]);
    expect(JSON.stringify(output)).not.toMatch(/hunter2|private|Bearer|cookie|secret/);
  });
  it('exports dashboard counts without titles, errors or attachments', () => {
    const output = summarizeDashboardReport({stats: {expected: 2, unexpected: 1, flaky: 0, skipped: 0}, errors: ['token=private']});
    expect(output).toEqual({expected: 2, unexpected: 1, flaky: 0, skipped: 0});
  });
});
