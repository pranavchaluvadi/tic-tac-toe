import { test as base, expect, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import type { ServerMessage } from '../shared/protocol.js';

export { expect };

/** `player()` opens the site as a new person: separate browser storage, so a separate seat. */
export const test = base.extend<{ player: () => Promise<Page>; problems: string[] }>({
  problems: [async ({}, use) => {
    const problems: string[] = [];
    await use(problems);
    expect(problems, 'errors in the browser').toEqual([]);
  }, { auto: true }],
  player: async ({ browser, contextOptions, problems }, use) => {
    const contexts: Awaited<ReturnType<Browser['newContext']>>[] = [];
    await use(async () => {
      const context = await browser.newContext({
        ...contextOptions,
        permissions: ['clipboard-read', 'clipboard-write'],
      });
      contexts.push(context);
      const page = await context.newPage();
      page.on('pageerror', (error) => problems.push(error.message));
      return page;
    });
    await Promise.all(contexts.map((c) => c.close()));
  },
});

export const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });
export const cell = (page: Page, index: number) => page.locator('.board .tile').nth(index);
export const card = (page: Page, seat: 0 | 1) => page.locator('.player').nth(seat);
export const score = (page: Page, seat: 0 | 1) => card(page, seat).locator('.score');

export async function create(page: Page, name: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Create game' }).click();
  await expect(heading(page, 'Invite a friend')).toBeVisible();
  return page.url();
}

export async function join(page: Page, link: string, name: string) {
  await page.goto(link);
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Join game' }).click();
  await expect(page.locator('.board')).toBeVisible();
}

export async function startGame(player: () => Promise<Page>, names = ['Asha', 'Ben']) {
  const x = await player();
  const o = await player();
  const link = await create(x, names[0]!);
  await join(o, link, names[1]!);
  await expect(heading(x, 'Your turn')).toBeVisible();
  return { x, o, link };
}

/** Play squares in turn. `first` starts. Waits until both players see each mark. */
export async function play(first: Page, second: Page, cells: number[]) {
  for (const [i, index] of cells.entries()) {
    const [mover, watcher] = i % 2 ? [second, first] : [first, second];
    await expect(heading(mover, 'Your turn')).toBeVisible();
    await cell(mover, index).click();
    await expect(cell(watcher, index)).toHaveAccessibleName(/[XO]$/);
  }
}

/** Pretend to be the server, for situations that are hard to cause for real. */
export async function fakeServer(page: Page, answer: ServerMessage | null) {
  await page.routeWebSocket('**/api/ws', (ws) => {
    ws.onMessage(() => {
      if (answer) ws.send(JSON.stringify(answer));
    });
  });
}

/** Pass everything through to the real server, but let a test cut the line. */
export async function cuttable(page: Page) {
  let current: WebSocketRoute | null = null;
  let down = false;
  await page.routeWebSocket('**/api/ws', (ws) => {
    if (down) return void ws.close();
    current = ws;
    ws.connectToServer();
  });
  return {
    cut: async () => current?.close(),
    setDown: (value: boolean) => (down = value),
  };
}
