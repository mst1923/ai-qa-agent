import { test, expect } from '@playwright/test';

test('[ALPHA-DND-001] Reorder, reject and persist card moves @regression @feature-board', async ({page, request}) => {
  const firstTitle = `First ${crypto.randomUUID()}`;
  const secondTitle = `Second ${crypto.randomUUID()}`;
  const firstResponse = await request.post('/api/cards', {data: {title: firstTitle}});
  const secondResponse = await request.post('/api/cards', {data: {title: secondTitle}});
  expect(firstResponse.status()).toBe(201);
  expect(secondResponse.status()).toBe(201);
  const first = await firstResponse.json() as {id: string};
  const second = await secondResponse.json() as {id: string};
  await page.goto('/board');
  const backlog = page.getByRole('list', {name: 'Backlog'});
  const done = page.getByRole('list', {name: 'Done'});
  const locked = page.getByRole('list', {name: 'Locked'});
  const firstCard = backlog.getByRole('listitem').filter({hasText: firstTitle});
  const secondCard = backlog.getByRole('listitem').filter({hasText: secondTitle});
  await expect(firstCard).toBeVisible();
  await expect(secondCard).toBeVisible();

  await test.step('Reorder by actual pointer drag', async () => {
    await secondCard.dragTo(firstCard);
    await expect(backlog.getByRole('listitem')).toHaveText([new RegExp(secondTitle), new RegExp(firstTitle)]);
    await page.reload();
    await expect(backlog.getByRole('listitem')).toHaveText([new RegExp(secondTitle), new RegExp(firstTitle)]);
    const listed = await request.get('/api/cards');
    expect((await listed.json() as {cards: {id: string}[]}).cards.map(card => card.id)).toEqual([second.id, first.id]);
  });

  await test.step('Reject a locked target', async () => {
    await backlog.getByRole('listitem').filter({hasText: secondTitle}).dragTo(locked);
    await expect(backlog.getByRole('listitem').filter({hasText: secondTitle})).toBeVisible();
    const rejected = await request.post('/api/cards/move', {data: {id: second.id, column: 'Locked'}});
    expect(rejected.status()).toBe(400);
  });

  await test.step('Move across columns and use the keyboard alternative', async () => {
    await backlog.getByRole('listitem').filter({hasText: secondTitle}).dragTo(done);
    await expect(done.getByRole('listitem').filter({hasText: secondTitle})).toBeVisible();
    await page.reload();
    await expect(done.getByRole('listitem').filter({hasText: secondTitle})).toBeVisible();
    const move = backlog.getByRole('listitem').filter({hasText: firstTitle}).getByRole('button', {name: 'Move to Done'});
    await move.focus();
    await page.keyboard.press('Enter');
    await expect(done.getByRole('listitem').filter({hasText: firstTitle})).toBeVisible();
    const listed = await request.get('/api/cards');
    expect((await listed.json() as {cards: {id: string; column: string}[]}).cards).toEqual([
      expect.objectContaining({id: second.id, column: 'Done'}),
      expect.objectContaining({id: first.id, column: 'Done'})
    ]);
  });
});
