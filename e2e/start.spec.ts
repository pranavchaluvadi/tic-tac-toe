import { create, expect, heading, startGame, test } from './helpers.js';

test.describe('Start page', () => {
  test('S1 shows the title, name field and both ways to play', async ({ player }) => {
    const page = await player();
    await page.goto('/');
    await expect(heading(page, 'Tic tac toe')).toBeVisible();
    await expect(page.getByLabel('Your name')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create game' })).toBeVisible();
    await expect(page.getByLabel('Got a room code?')).toBeVisible();
  });

  test('S2 asks for a name when it is empty or only spaces', async ({ player }) => {
    const page = await player();
    await page.goto('/');
    for (const name of ['', '    ']) {
      await page.getByLabel('Your name').fill(name);
      await page.getByRole('button', { name: 'Create game' }).click();
      await expect(page.getByRole('alert')).toContainText('Type a name');
      await expect(page.getByLabel('Your name')).toBeFocused();
    }
    await page.getByLabel('Your name').fill('A');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('S3 does not accept more letters than the game will show', async ({ player }) => {
    const page = await player();
    await page.goto('/');
    await page.getByLabel('Your name').pressSequentially('ABCDEFGHIJKLMNOPQRST');
    await expect(page.getByLabel('Your name')).toHaveValue('ABCDEFGHIJKLMNOP');
  });

  test('S4 keeps joined emoji and Indian-script names intact', async ({ player }) => {
    const page = await player();
    for (const name of ['👨‍👩‍👧 Rao', 'शर्‍मा']) {
      await create(page, name);
      await expect(page.locator('.player .name').first()).toHaveText(name);
    }
  });

  test('S5 shows HTML in a name as plain text', async ({ player }) => {
    const page = await player();
    await create(page, '<b>hi</b>');
    await expect(page.locator('.player .name').first()).toHaveText('<b>hi</b>');
  });

  test('S6 Enter creates a game, and the name is remembered', async ({ player }) => {
    const page = await player();
    await page.goto('/');
    await page.getByLabel('Your name').fill('Asha');
    await page.keyboard.press('Enter');
    await expect(heading(page, 'Invite a friend')).toBeVisible();
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(page.getByLabel('Your name')).toHaveValue('Asha');
  });

  test('S7 explains a badly formed room code', async ({ player }) => {
    const page = await player();
    await page.goto('/');
    await page.getByLabel('Your name').fill('Ben');
    await page.getByLabel('Got a room code?').fill('AB1');
    await page.getByRole('button', { name: 'Join game' }).click();
    await expect(page.getByRole('alert')).toContainText('6 letters and numbers');
  });

  for (const [id, what, change] of [
    ['S8', 'a lower-case code', (link: string) => link.slice(-6).toLowerCase()],
    ['S9', 'a code pasted with spaces', (link: string) => `  ${link.slice(-6)} `],
    ['S10', 'the whole link pasted as the code', (link: string) => link],
  ] as const) {
    test(`${id} joins with ${what}`, async ({ player }) => {
      const [x, o] = [await player(), await player()];
      const link = await create(x, 'Asha');
      await o.goto('/');
      await o.getByLabel('Your name').fill('Ben');
      // A real paste, because fill() ignores the field's length limit.
      await o.evaluate((text) => navigator.clipboard.writeText(text), change(link));
      await o.getByLabel('Got a room code?').focus();
      await o.keyboard.press('ControlOrMeta+V');
      await o.getByRole('button', { name: 'Join game' }).click();
      await expect(heading(x, 'Your turn')).toBeVisible();
      await expect(o).toHaveURL(link);
    });
  }

  test('S11 an unknown room says so and leads back', async ({ player }) => {
    const page = await player();
    await page.goto('/room/ZZZZZZ');
    await page.getByLabel('Your name').fill('Ben');
    await page.getByRole('button', { name: 'Join game' }).click();
    await expect(heading(page, 'This room doesn’t exist')).toBeVisible();
    await page.getByRole('button', { name: 'Go to the start page' }).click();
    await expect(page.getByRole('button', { name: 'Create game' })).toBeVisible();
  });
});

test.describe('Inviting', () => {
  test('I1 copies a link that a friend can join with', async ({ player }) => {
    const x = await player();
    const link = await create(x, 'Asha');
    await x.getByRole('button', { name: 'Copy link' }).click();
    await expect(x.getByRole('button', { name: 'Link copied' })).toBeVisible();
    expect(await x.evaluate(() => navigator.clipboard.readText())).toBe(link);
    const o = await player();
    await o.goto(link);
    await expect(heading(o, 'Your friend is waiting')).toBeVisible();
    await expect(o.getByLabel('Your name')).toBeFocused();
  });

  test('I2 squares do nothing until the friend arrives', async ({ player }) => {
    const x = await player();
    await create(x, 'Asha');
    for (const square of await x.locator('.board .tile').all()) {
      await expect(square).toHaveAttribute('aria-disabled', 'true');
    }
    await x.locator('.board .tile').first().click({ force: true });
    await expect(x.locator('.board .mark')).toHaveCount(0);
  });

  test('I3 a returning friend with a saved name joins without a form', async ({ player }) => {
    const { o, link } = await startGame(player);
    await o.goto('/');
    await o.goto(link);
    await expect(o.locator('.board')).toBeVisible();
  });

  test('I4 leaving and the back button work', async ({ player }) => {
    const { x, link } = await startGame(player);
    await expect(x).toHaveTitle(/Your turn/);
    await x.getByRole('button', { name: 'Leave' }).click();
    await expect(x).toHaveURL('/');
    await expect(x).not.toHaveTitle(/Your turn/);
    await x.goBack();
    await expect(x).toHaveURL(link);
    await expect(heading(x, 'Your turn')).toBeVisible();
  });
});
