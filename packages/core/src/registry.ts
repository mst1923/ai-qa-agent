import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { appSchema, type AppConfig } from './schemas.js';

export const ROOT = resolve(import.meta.dirname, '../../..');
export function appDir(appId: string): string {
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(appId)) throw new Error('Invalid app ID');
  return join(ROOT, 'apps', appId);
}
export async function loadApp(appId: string): Promise<AppConfig> {
  const raw = JSON.parse(await readFile(join(appDir(appId), 'qa.config.json'), 'utf8'));
  const app = appSchema.parse(raw);
  if (app.id !== appId) throw new Error(`App folder ${appId} does not match config ID ${app.id}`);
  return app;
}
