import {describe, expect, it} from 'vitest';
import {startDemoServices} from './demo-services.js';

describe('controlled fixture scope', () => {
  it('rejects a registered demo ID mapped to another origin before starting a service', async () => {
    await expect(startDemoServices('demo-gamma', 'local', 'https://outside.example')).rejects.toThrow('does not match');
    await expect(startDemoServices('demo-beta', 'local', 'http://127.0.0.1:4103')).rejects.toThrow('does not match');
  });
});
