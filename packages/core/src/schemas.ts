import { z } from 'zod';

const id = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const testId = z.string().regex(/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/);
const origin = z.url().transform(value => {
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error('Expected a credential-free HTTP(S) origin');
  }
  return parsed.origin;
});

export const environmentSchema = z.object({
  baseURL: z.url(),
  apiBaseURL: z.url(),
  allowedOrigins: z.array(origin).min(1),
  identityProviderOrigins: z.array(origin).default([]),
  allowDestructiveActions: z.boolean().default(false)
}).strict().superRefine((env, ctx) => {
  for (const [field, url] of [['baseURL', env.baseURL], ['apiBaseURL', env.apiBaseURL]] as const) {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || !env.allowedOrigins.includes(parsed.origin)) {
      ctx.addIssue({code: 'custom', path: [field], message: 'URL must be HTTP(S), credential-free and in allowedOrigins'});
    }
  }
});

export const appSchema = z.object({
  id,
  name: z.string().min(1).max(100),
  environments: z.record(id, environmentSchema),
  browsers: z.array(z.enum(['chromium', 'firefox', 'webkit'])).min(1),
  auth: z.object({strategy: z.enum(['none', 'oidc', 'manual']), roles: z.array(z.string().regex(/^[a-z][a-z0-9-]*$/))}).strict().optional(),
  criticalFlows: z.array(z.string().min(1)),
  maxDiscoveryPages: z.number().int().min(1).max(100),
  maxRunMinutes: z.number().int().min(1).max(120)
}).strict();

export const catalogCaseSchema = z.object({
  id: testId,
  file: z.string().regex(/^tests\/(?:e2e|api)\/[a-zA-Z0-9/_-]+\.spec\.ts$/),
  title: z.string().min(1),
  feature: z.string().min(1),
  priority: z.enum(['critical', 'high', 'medium', 'low']),
  risk: z.string().min(1),
  requirements: z.array(z.string()),
  tags: z.array(z.string().regex(/^@[a-z0-9-]+$/)),
  roles: z.array(z.string().min(1)),
  projects: z.array(z.enum(['chromium', 'firefox', 'webkit', 'api'])).min(1)
}).strict();

export const catalogSchema = z.object({
  cases: z.array(catalogCaseSchema),
  suites: z.record(id, z.array(testId))
}).strict().superRefine((catalog, ctx) => {
  const ids = new Set<string>();
  const files = new Set<string>();
  for (const item of catalog.cases) {
    if (ids.has(item.id)) ctx.addIssue({code: 'custom', message: `Duplicate ID ${item.id}`});
    if (files.has(item.file)) ctx.addIssue({code: 'custom', message: `Duplicate canonical spec ${item.file}`});
    ids.add(item.id); files.add(item.file);
  }
  for (const [suite, members] of Object.entries(catalog.suites)) {
    for (const member of members) if (!ids.has(member)) ctx.addIssue({code: 'custom', message: `Suite ${suite} references unknown ${member}`});
  }
});

export type AppConfig = z.infer<typeof appSchema>;
export type Catalog = z.infer<typeof catalogSchema>;
export type CatalogCase = Catalog['cases'][number];
