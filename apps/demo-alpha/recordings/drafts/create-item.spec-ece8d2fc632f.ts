import { test, expect } from '@playwright/test';

test('recorded create item draft', async ({page}) => {
  await page.goto('http://127.0.0.1:4101/');
  await page.getByRole('textbox', {name: 'Title'}).fill('Synthetic draft item');
  await page.getByRole('button', {name: 'Add item'}).click();
  await expect(page.getByRole('listitem', {name: 'Synthetic draft item'})).toBeVisible();
});
