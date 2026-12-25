import { test, expect } from '@playwright/test';

test('recorded create note draft', async ({page}) => {
  await page.goto('http://127.0.0.1:4102/');
  await page.getByRole('textbox', {name: 'Title'}).fill('Synthetic draft note');
  await page.getByRole('button', {name: 'Add item'}).click();
  await expect(page.getByRole('listitem').filter({hasText: 'Synthetic draft note'})).toBeVisible();
});
