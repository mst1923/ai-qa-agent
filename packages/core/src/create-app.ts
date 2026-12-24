import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { appDir } from './registry.js';
import { appSchema, type AppConfig } from './schemas.js';

export async function createApp(input: unknown): Promise<AppConfig> {
  const config = appSchema.parse(input);
  const directory = appDir(config.id);
  await mkdir(directory);
  await Promise.all(['catalog', 'requirements', 'discovery', 'plans', 'tests/e2e', 'tests/api', 'recordings/sanitized'].map(path => mkdir(join(directory, path), {recursive: true})));
  await writeFile(join(directory, 'qa.config.json'), JSON.stringify(config, null, 2));
  await writeFile(join(directory, 'catalog', 'catalog.json'), JSON.stringify({cases: [], suites: {}}, null, 2));
  await writeFile(join(directory, 'playwright.config.ts'), `import { externalConfig } from '../../templates/application/playwright-config.js';\nexport default externalConfig('${config.id}');\n`);
  return config;
}
