import { card, cell, create, cuttable, expect, fakeServer, heading, join, play, startGame, test } from './helpers.js';

test.describe('Connection', () => {
  test('C1 a refresh keeps your seat and the board', async ({ player }) => {
    const { x, o } = await startGame(player);
    await play(x, o, [4]);
    await o.reload();
    await expect(heading(o, 'Your turn')).toBeVisible();
    await expect(cell(o, 4)).toHaveAccessibleName(/X$/);
    await expect(card(o, 1)).toContainText('You');
  });

  test('C2 a short cut is invisible, and a move made during it still arrives', async ({ player }) => {
    const [x, o] = [await player(), await player()];
    const line = await cuttable(x);
    await join(o, await create(x, 'Asha'), 'Ben');
    await expect(heading(x, 'Your turn')).toBeVisible();
    await line.cut();
    await cell(x, 4).click();
    await expect(cell(o, 4)).toHaveAccessibleName(/X$/);
    await expect(x.getByText('Reconnecting')).toHaveCount(0);
    await expect(card(o, 0)).not.toContainText('Offline');
  });

  test('C3 a long cut is explained, blocks play, then recovers', async ({ player }) => {
    const [x, o] = [await player(), await player()];
    const line = await cuttable(x);
    await join(o, await create(x, 'Asha'), 'Ben');
    await expect(heading(x, 'Your turn')).toBeVisible();
    line.setDown(true);
    await line.cut();
    await expect(x.getByText('Connection lost. Reconnecting…')).toBeVisible();
    await expect(cell(x, 0)).toHaveAttribute('aria-disabled', 'true');
    line.setDown(false);
    await expect(x.getByText('Reconnecting')).toHaveCount(0, { timeout: 12_000 });
    await play(x, o, [0]);
  });

  test('C4 shows when the opponent leaves and when they return', async ({ player }) => {
    const { x, o, link } = await startGame(player);
    await o.getByRole('button', { name: 'Leave' }).click();
    await expect(x.getByText('Ben is offline')).toBeVisible({ timeout: 12_000 });
    await o.goto(link);
    await expect(x.getByText('Ben is offline')).toHaveCount(0);
  });

  test('C5 pauses after 15 quiet minutes and resumes', async ({ player }) => {
    const x = await player();
    await x.clock.install();
    await create(x, 'Asha');
    await x.clock.fastForward('16:00');
    await expect(x.getByText('Paused, because nothing happened')).toBeVisible();
    await x.getByRole('button', { name: 'Reconnect' }).click();
    await expect(x.getByRole('button', { name: 'Copy link' })).toBeVisible();
  });

  test('C6 says so when the server cannot be reached at the start', async ({ player }) => {
    const page = await player();
    await page.routeWebSocket('**/api/ws', (ws) => void ws.close());
    await page.goto('/');
    await page.getByLabel('Your name').fill('Asha');
    await page.getByRole('button', { name: 'Create game' }).click();
    await expect(page.getByText('Can’t reach the game server')).toBeVisible({ timeout: 10_000 });
  });

  for (const [id, code, title] of [
    ['C7', 'not_configured', 'The database isn’t connected yet'],
    ['C8', 'too_many_requests', 'Too many tries'],
  ] as const) {
    test(`${id} explains "${code}"`, async ({ player }) => {
      const page = await player();
      await fakeServer(page, { type: 'error', code });
      await page.goto('/');
      await page.getByLabel('Your name').fill('Asha');
      await page.getByRole('button', { name: 'Create game' }).click();
      await expect(heading(page, title)).toBeVisible();
    });
  }
});
