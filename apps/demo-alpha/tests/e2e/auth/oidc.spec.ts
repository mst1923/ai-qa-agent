import { test, expect } from '@playwright/test';

test.use({trace: 'off', screenshot: 'off'});

test('[ALPHA-AUTH-001] Provision, sign in, deny admin and sign out @auth @regression @critical', async ({page, request}) => {
  const username = `qa-${crypto.randomUUID()}@example.test`;
  const password = `Demo-${crypto.randomUUID()}!`;
  expect((await request.get('/api/me')).status()).toBe(401);
  expect((await request.get('/api/admin')).status()).toBe(401);

  await test.step('Register through the local OIDC provider', async () => {
    await page.goto('/login');
    await expect(page.getByRole('heading', {name: 'Demo identity provider'})).toBeVisible();
    await page.getByRole('textbox', {name: 'Email'}).fill(username);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', {name: 'Register'}).click();
    await expect(page.getByRole('heading', {name: 'Member area'})).toBeVisible();
    const me = await page.context().request.get('/api/me');
    expect(me.status()).toBe(200);
    expect(await me.json()).toMatchObject({username, role: 'member'});
    expect((await page.context().request.get('/api/admin')).status()).toBe(403);
  });

  await test.step('Sign out and reject the old session', async () => {
    await page.getByRole('button', {name: 'Sign out'}).click();
    await expect(page.getByRole('heading', {name: 'Alpha Tasks'})).toBeVisible();
    expect((await page.context().request.get('/api/me')).status()).toBe(401);
  });

  await test.step('Sign in as the existing account', async () => {
    await page.goto('/login');
    await page.getByRole('textbox', {name: 'Email'}).fill(username);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', {name: 'Sign in'}).click();
    await expect(page.getByRole('heading', {name: 'Member area'})).toBeVisible();
  });
});
