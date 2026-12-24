import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { appDir } from './registry.js';
import { catalogSchema, type Catalog, type CatalogCase } from './schemas.js';

export async function loadCatalog(appId: string): Promise<Catalog> {
  return catalogSchema.parse(JSON.parse(await readFile(join(appDir(appId), 'catalog', 'catalog.json'), 'utf8')));
}
export async function validateCatalogFiles(appId: string, catalog: Catalog): Promise<void> {
  for (const item of catalog.cases) {
    const file = join(appDir(appId), item.file);
    if (!(await stat(file)).isFile()) throw new Error(`${item.id}: spec is not a file`);
    const source = await readFile(file, 'utf8');
    if (!source.includes(`[${item.id}]`)) throw new Error(`${item.id}: stable ID missing from spec`);
  }
}
export function selectCases(catalog: Catalog, filters: {suite?: string; tag?: string; test?: string; project?: string; role?: string}): CatalogCase[] {
  if (filters.suite && !Object.hasOwn(catalog.suites, filters.suite)) throw new Error(`Unknown suite ${filters.suite}`);
  if (filters.test && !catalog.cases.some(item => item.id === filters.test)) throw new Error(`Unknown test ID ${filters.test}`);
  const selected = catalog.cases.filter(item =>
    (!filters.suite || catalog.suites[filters.suite]?.includes(item.id)) &&
    (!filters.tag || item.tags.includes(filters.tag)) &&
    (!filters.role || item.roles.includes(filters.role)) &&
    (!filters.test || item.id === filters.test) &&
    (!filters.project || item.projects.includes(filters.project as CatalogCase['projects'][number]))
  );
  if (!selected.length) throw new Error('Selection contains no tests');
  return selected;
}
