import { test, expect } from '@playwright/test';
import { z } from 'zod';

const itemSchema = z.object({id: z.uuid(), title: z.string().min(1)}).strict();
const listSchema = z.object({items: z.array(itemSchema)}).strict();

test('[BETA-API-001] Create and read a note via API @api @regression', async ({request}) => {
  const title = `Beta API ${crypto.randomUUID()}`;
  const created = await request.post('/api/items', {data: {title}});
  expect(created.status()).toBe(201);
  const item = itemSchema.parse(await created.json());
  expect(item.title).toBe(title);
  const listed = await request.get('/api/items');
  expect(listed.ok()).toBe(true);
  expect(listSchema.parse(await listed.json()).items).toContainEqual(item);
});
