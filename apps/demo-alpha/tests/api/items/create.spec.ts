import { test, expect } from '@playwright/test';
import { z } from 'zod';

const itemSchema = z.object({id: z.uuid(), title: z.string().min(1)}).strict();
const listSchema = z.object({items: z.array(itemSchema)}).strict();

test('[ALPHA-API-001] Create and read a task via API @api @regression', async ({request}) => {
  const title = `Alpha API ${crypto.randomUUID()}`;
  const created = await request.post('/api/items', {data: {title}});
  expect(created.status()).toBe(201);
  const item = itemSchema.parse(await created.json());
  expect(item.title).toBe(title);
  const listed = await request.get('/api/items');
  expect(listed.ok()).toBe(true);
  const list = listSchema.parse(await listed.json());
  expect(list.items).toContainEqual(item);
  const invalid = await request.post('/api/items', {data: {title: ''}});
  expect(invalid.status()).toBe(400);
  expect(await invalid.json()).toEqual({error: 'Invalid title'});
});
