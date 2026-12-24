import { test, expect } from '@playwright/test';

test('[BETA-UI-001] Create a note from the UI @smoke @regression @feature-notes', async ({page}) => {
  const title = `Beta note ${crypto.randomUUID()}`;
  await page.goto('/');
  await expect(page.getByRole('heading', {name: 'Beta Notes'})).toBeVisible();
  await page.getByRole('textbox', {name: 'Title'}).fill(title);
  await page.getByRole('button', {name: 'Add item'}).click();
  await expect(page.getByRole('listitem').filter({hasText: title})).toHaveText(title);
});
