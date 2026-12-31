import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { create, expect, heading, play, startGame, test } from './helpers.js';

// Compare with the real screen: on a phone, innerWidth grows to fit and would hide the problem.
const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
const accessible = async (page: Page) => {
  await page.waitForTimeout(500); // let colours settle
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
};

test.describe('Layout and accessibility', () => {
  for (const [id, width, height] of [
    ['L1', 320, 568], ['L2', 844, 390], ['L3', 768, 1024], ['L4', 1920, 1080],
  ] as const) {
    test(`${id} fits ${width}x${height} even with the widest names`, async ({ player }) => {
      const { x, o } = await startGame(player, ['WWWWWWWWWWWWWWWW', 'MMMMMMMMMMMMMMMM']);
      for (const page of [x, o]) {
        await page.setViewportSize({ width, height });
        await noSidewaysScroll(page);
      }
      await play(x, o, [0, 3, 1, 4, 2]);
      await noSidewaysScroll(o);
      await x.getByRole('button', { name: 'Leave' }).click();
      await noSidewaysScroll(x);
    });
  }

  test('L5 the board does not move between turns', async ({ player }) => {
    const { x, o } = await startGame(player, ['Asha', 'Benjamin Kumar 1']);
    const top = async () => (await x.locator('.board').boundingBox())!.y;
    const before = await top();
    await play(x, o, [4]);
    await expect(heading(x, /Benjamin/)).toBeVisible();
    expect(await top()).toBe(before);
  });

  test('L6 squares are big enough to tap', async ({ player }) => {
    const { x } = await startGame(player);
    const box = (await x.locator('.board .tile').first().boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  });

  test('L7 passes automatic accessibility checks on every screen', async ({ player }) => {
    const page = await player();
    await page.goto('/');
    await accessible(page);
    await create(page, 'Asha');
    await accessible(page);
    const { x, o } = await startGame(player);
    await accessible(x);
    await play(x, o, [0, 3, 1, 4, 2]);
    await accessible(o);
  });

  test('L8 respects "reduce motion"', async ({ player }) => {
    const { x, o } = await startGame(player);
    await x.emulateMedia({ reducedMotion: 'reduce' });
    await play(x, o, [0]);
    const animation = await x.locator('.tile .mark path').first().evaluate((el) => getComputedStyle(el).animationName);
    expect(animation).toBe('none');
  });
});
