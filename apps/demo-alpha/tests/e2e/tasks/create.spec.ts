import { test, expect } from '@playwright/test';

test('[ALPHA-UI-001] Create a task from the UI @smoke @regression @feature-tasks', async ({page}) => {
  const title = `Alpha task ${crypto.randomUUID()}`;
  await test.step('Open Alpha Tasks', async () => {
    await page.goto('/');
    await expect(page.getByRole('heading', {name: 'Alpha Tasks'})).toBeVisible();
  });
  await test.step('Create and verify the task', async () => {
    await page.getByRole('textbox', {name: 'Title'}).fill(title);
    await page.getByRole('button', {name: 'Add item'}).click();
    await expect(page.getByRole('listitem').filter({hasText: title})).toHaveText(title);
  });
});
