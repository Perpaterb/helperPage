import { Browser, BrowserContext, Page, expect } from '@playwright/test';
import { STORAGE_KEY, savedState } from './helpers';

// Each browser in a sync test is its own context, so they share nothing
// except the synced copy on the server.
export async function newBrowser(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  return { ctx, page };
}

const layout = (y: number) => ({ 12: { x: 0, y, w: 4, h: 6 } });

// A board with one tab per entry: { 'Home': ['Milk'] } gives a Home tab with a
// to-do list "Home list" holding the task Milk.
export function boardOf(tabs: Record<string, string[]>) {
  const state: any = { items: {}, childOrder: {}, tabs: [], darkMode: false, editMode: false, version: 1 };
  Object.entries(tabs).forEach(([title, tasks], i) => {
    const tab = `tab_t${i}`;
    state.tabs.push({ id: tab, title });
    const id = `i_list${i}`;
    state.items[id] = {
      id,
      type: 'todo',
      parentId: tab,
      layouts: layout(0),
      data: { title: `${title} list`, entries: tasks.map((text, n) => ({ id: `e${i}_${n}`, text, done: false })) }
    };
    state.childOrder[tab] = [id];
  });
  state.activeTab = state.tabs[0].id;
  return state;
}

export async function openWith(page: Page, state: object | null) {
  await page.goto('./');
  await page.evaluate(
    ([k, s]) => {
      localStorage.clear();
      if (s) localStorage.setItem(k, s);
    },
    [STORAGE_KEY, state ? JSON.stringify(state) : null] as const
  );
  await page.reload();
  await expect(page.locator('.top-bar')).toBeVisible();
}

export const pill = (page: Page) => page.getByRole('status', { name: 'Sync status' });
export const syncDialog = (page: Page) => page.locator('.modal');

export async function openSync(page: Page) {
  await page.locator('.burger-btn').click();
  await page.getByRole('button', { name: 'Sync between browsers…' }).click();
  await expect(syncDialog(page)).toBeVisible();
}

export async function wordsShown(page: Page): Promise<string[]> {
  const items = await page.getByRole('list', { name: 'Sync code' }).getByRole('listitem').allTextContents();
  return items.map(t => t.replace(/^\s*\d+\s*/, '').trim());
}

// Types back the three words the check step asks for.
export async function typeBack(page: Page, words: string[]) {
  const labels = await syncDialog(page).locator('label').allTextContents();
  for (const l of labels) {
    const n = Number(/Word (\d+)/.exec(l)![1]);
    await syncDialog(page).getByLabel(`Word ${n}`, { exact: true }).fill(words[n - 1]);
  }
}

// Turns sync on through the real popup; returns the code.
export async function turnOnSync(page: Page): Promise<string> {
  await openSync(page);
  await page.getByRole('button', { name: 'Turn on sync' }).click();
  await page.getByRole('button', { name: 'I understand' }).click();
  const words = await wordsShown(page);
  expect(words).toHaveLength(12);
  await page.getByRole('button', { name: "I've written them down" }).click();
  await typeBack(page, words);
  await syncDialog(page).getByRole('button', { name: 'Turn on sync' }).click();
  await expect(page.getByRole('heading', { name: 'Sync is on' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(pill(page)).toHaveText(/Saved/);
  return words.join(' ');
}

// Links a browser by typing the code. `choice` answers the "already has a board" question.
export async function linkByTyping(page: Page, code: string, choice?: 'replace' | 'add') {
  await openSync(page);
  await page.getByRole('button', { name: 'I have a sync code' }).click();
  await syncDialog(page).getByLabel('Sync code').fill(code);
  await syncDialog(page).getByRole('button', { name: 'Link' }).click();
  if (choice) {
    await expect(page.getByRole('heading', { name: 'This browser already has a board' })).toBeVisible();
    await page
      .getByRole('button', { name: choice === 'replace' ? 'Replace it with the synced board' : "Add this browser's tabs to the synced board" })
      .click();
  }
  await expect(syncDialog(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(pill(page)).toHaveText(/Saved/, { timeout: 15_000 });
}

// What the engine listens for when the tab comes back into view.
export async function refocus(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

// Waits for this browser to have sent everything.
export async function settled(page: Page) {
  await expect(pill(page)).toHaveText(/Saved/, { timeout: 15_000 });
}

export async function deleteSyncedCopy(page: Page) {
  await openSync(page);
  await page.getByRole('button', { name: 'Delete synced copy…' }).click();
  await syncDialog(page).getByRole('button', { name: 'Delete synced copy' }).click();
  await expect(syncDialog(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(pill(page)).toHaveCount(0);
}

export async function tabTitles(page: Page): Promise<string[]> {
  return ((await savedState(page)).tabs as any[]).map(t => t.title);
}

export async function tasksOf(page: Page): Promise<string[]> {
  const s = await savedState(page);
  return (Object.values(s.items) as any[])
    .filter(i => i.type === 'todo')
    .flatMap(i => i.data.entries.map((e: any) => e.text))
    .sort();
}

// Cuts this browser off from the sync server (the page itself still works).
export async function goOffline(ctx: BrowserContext) {
  await ctx.route('**/rest/v1/**', route => route.abort('internetdisconnected'));
}
export async function goOnline(ctx: BrowserContext) {
  await ctx.unroute('**/rest/v1/**');
}

// After a change in a linked browser, "Saving…" shows first, so a later
// wait for "Saved" can't be satisfied by the status from before the change.
async function changeMade(page: Page) {
  if (await pill(page).count()) await expect(pill(page)).toHaveText(/Saving…/);
}

export async function addTask(page: Page, listIndex: number, text: string) {
  const input = page.locator('.item-todo').nth(listIndex).getByPlaceholder('Add task…');
  await input.fill(text);
  await input.press('Enter');
  await changeMade(page);
}

export async function renameTask(page: Page, from: string, to: string) {
  await page.getByRole('button', { name: `Edit ${from}` }).click();
  await page.locator('.modal').getByLabel('Task', { exact: true }).fill(to);
  await page.locator('.modal').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.modal')).toHaveCount(0);
  await changeMade(page);
}
