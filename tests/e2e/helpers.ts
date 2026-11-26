import { Page, expect } from '@playwright/test';

export const STORAGE_KEY = 'helperpage.state.v1';

export async function openFreshBoard(page: Page) {
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.top-bar')).toBeVisible();
}

export async function seedTabs(page: Page, titles: string[]) {
  await page.goto('./');
  const tabs = titles.map((title, i) => ({ id: 't' + i, title }));
  const state = {
    items: {},
    childOrder: Object.fromEntries(tabs.map(t => [t.id, []])),
    tabs,
    activeTab: 't0',
    darkMode: false,
    editMode: false,
    version: 1
  };
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [STORAGE_KEY, JSON.stringify(state)]);
  await page.reload();
  await expect(page.locator('.top-bar')).toBeVisible();
}

// Long-press the blank margin of the board, which is how a person toggles edit mode.
export async function toggleEditMode(page: Page) {
  const box = await page.locator('.board-wrap').boundingBox();
  if (!box) throw new Error('board-wrap not visible');
  await page.mouse.move(box.x + 4, box.y + 4);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

export async function savedState(page: Page): Promise<any> {
  return page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), STORAGE_KEY);
}
