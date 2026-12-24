import { describe, expect, it } from 'vitest';
import { inspectRecording } from './recording.js';

const origins = ['http://127.0.0.1:4101'];
describe('recording inspection', () => {
  it('accepts a scoped action and counts assertions', () => {
    expect(inspectRecording("await page.goto('http://127.0.0.1:4101/'); await expect(page.getByRole('heading')).toBeVisible();", origins)).toEqual({actions: ['page.goto'], assertionCount: 1});
  });
  it('rejects possible secrets and off-scope URLs', () => {
    expect(() => inspectRecording("await page.getByLabel('Password').fill('secret');", origins)).toThrow('possible secrets');
    expect(() => inspectRecording("await page.goto('https://outside.example/');", origins)).toThrow('outside approved origins');
  });
  it('rejects syntax errors and recordings without actions', () => {
    expect(() => inspectRecording('await page.goto(', origins)).toThrow('syntax errors');
    expect(() => inspectRecording('const x = 1;', origins)).toThrow('no recognized');
  });
});
