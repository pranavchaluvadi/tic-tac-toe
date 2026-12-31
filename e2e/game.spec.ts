import { card, cell, expect, heading, join, play, score, startGame, test } from './helpers.js';

test.describe('Playing', () => {
  test('G1 shows whose turn it is in words, tab title and colour', async ({ player }) => {
    const { x, o } = await startGame(player);
    await expect(heading(o, 'Asha’s turn')).toBeVisible();
    await expect(x).toHaveTitle(/Your turn/);
    await expect(o).not.toHaveTitle(/Your turn/);
    for (const page of [x, o]) await expect(page.locator('.page')).toHaveAttribute('data-field', 'x');
    await play(x, o, [4]);
    await expect(heading(o, 'Your turn')).toBeVisible();
    for (const page of [x, o]) await expect(page.locator('.page')).toHaveAttribute('data-field', 'o');
  });

  test('G2 ignores clicks out of turn and on taken squares', async ({ player }) => {
    const { x, o } = await startGame(player);
    await cell(o, 0).click({ force: true });
    await play(x, o, [4]);
    await cell(o, 4).click({ force: true });
    await cell(x, 0).click({ force: true });
    await o.waitForTimeout(400);
    await expect(heading(o, 'Your turn')).toBeVisible();
    for (const page of [x, o]) await expect(page.locator('.tile[data-mark]')).toHaveCount(1);
  });

  test('G3 lets you move at once after a fast reply', async ({ player }) => {
    const { x, o } = await startGame(player);
    await cell(x, 0).click();
    await expect(cell(o, 0)).toHaveAccessibleName(/X$/);
    await cell(o, 4).click();
    await expect(cell(x, 4)).toHaveAccessibleName(/O$/);
    await expect(heading(x, 'Your turn')).toBeVisible({ timeout: 1000 });
    await expect(cell(x, 1)).toHaveAttribute('aria-disabled', 'false', { timeout: 500 });
  });

  test('G4 a fast double click places one mark', async ({ player }) => {
    const { x, o } = await startGame(player);
    await x.evaluate(() => {
      const tiles = document.querySelectorAll<HTMLElement>('.board .tile');
      tiles[0]!.click();
      tiles[1]!.click();
    });
    await expect(heading(o, 'Your turn')).toBeVisible();
    await o.waitForTimeout(300);
    for (const page of [x, o]) await expect(page.locator('.tile[data-mark]')).toHaveCount(1);
  });

  test('G5 X wins: line, headline and score for both', async ({ player }) => {
    const { x, o } = await startGame(player);
    await play(x, o, [0, 3, 1, 4, 2]);
    await expect(heading(x, 'You win!')).toBeVisible();
    await expect(heading(o, 'Asha wins')).toBeVisible();
    for (const page of [x, o]) {
      await expect(page.locator('.tile.won')).toHaveCount(3);
      await expect(score(page, 0)).toHaveText('1');
      await expect(cell(page, 8)).toHaveAttribute('aria-disabled', 'true');
    }
  });

  test('G6 O wins on a diagonal', async ({ player }) => {
    const { x, o } = await startGame(player);
    await play(x, o, [0, 2, 1, 4, 8, 6]);
    await expect(heading(o, 'You win!')).toBeVisible();
    await expect(heading(x, 'Ben wins')).toBeVisible();
    await expect(score(x, 1)).toHaveText('1');
  });

  test('G7 a draw is counted and gives nobody a point', async ({ player }) => {
    const { x, o } = await startGame(player);
    await play(x, o, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
    for (const page of [x, o]) {
      await expect(heading(page, 'It’s a draw')).toBeVisible();
      await expect(page.getByText('1 draw')).toBeVisible();
      await expect(page.locator('.tile.won')).toHaveCount(0);
    }
  });

  test('G8 a ninth-square win is a win, not a draw', async ({ player }) => {
    const { x, o } = await startGame(player);
    await play(x, o, [0, 1, 2, 3, 4, 5, 7, 6, 8]);
    await expect(heading(x, 'You win!')).toBeVisible();
    await expect(x.locator('.tile.won')).toHaveCount(3);
  });

  test('G9 play again clears the board, swaps the starter and keeps the score', async ({ player }) => {
    const { x, o } = await startGame(player);
    await play(x, o, [0, 3, 1, 4, 2]);
    // Both press it at the same moment.
    await Promise.all([x, o].map((p) => p.getByRole('button', { name: 'Play again' }).evaluate((b: HTMLElement) => b.click())));
    await expect(heading(o, 'Your turn')).toBeVisible();
    await expect(x.locator('.tile[data-mark]')).toHaveCount(0);
    await expect(score(x, 0)).toHaveText('1');
    await play(o, x, [4]);
    await expect(cell(x, 4)).toHaveAccessibleName(/O$/);
  });

  test('G10 the whole game works from the keyboard', async ({ player }) => {
    const { x, o } = await startGame(player);
    await cell(x, 0).focus();
    await x.keyboard.press('Enter');
    await expect(heading(o, 'Your turn')).toBeVisible();
    await cell(o, 4).focus();
    await o.keyboard.press('Space');
    await expect(heading(x, 'Your turn')).toBeVisible();
  });
});

test.describe('Watching', () => {
  test('W1 a third person watches live and cannot play', async ({ player }) => {
    const { x, o, link } = await startGame(player);
    const w = await player();
    await join(w, link, 'Chen');
    await expect(w.getByText('you’re watching')).toBeVisible();
    await expect(x.getByText('1 watching')).toBeVisible();
    await play(x, o, [4]);
    await expect(cell(w, 4)).toHaveAccessibleName(/X$/);
    await cell(w, 0).click({ force: true });
    await w.waitForTimeout(300);
    await expect(x.locator('.tile[data-mark]')).toHaveCount(1);
  });

  test('W2 a watcher can take a seat that was left, starting from zero', async ({ player }) => {
    const { x, o, link } = await startGame(player);
    const w = await player();
    await join(w, link, 'Chen');
    await play(x, o, [0, 2, 1, 4, 8, 6]);
    await expect(score(w, 1)).toHaveText('1');
    await o.getByRole('button', { name: 'Leave' }).click();
    await expect(card(x, 1)).toContainText('Offline', { timeout: 12_000 });
    await w.getByRole('button', { name: 'Take Ben’s seat' }).click();
    await expect(card(x, 1)).toContainText('Chen');
    await expect(card(w, 1)).toContainText('You');
    await expect(score(x, 1)).toHaveText('0');
  });
});
