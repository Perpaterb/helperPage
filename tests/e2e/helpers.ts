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

// Adds an item through the real UI (edit mode, + slot, Add Item popup), closes
// the edit popup that opens for it, and leaves edit mode.
export async function addItem(page: Page, typeName: RegExp) {
  await toggleEditMode(page);
  await expect(page.locator('.plus-cell').first()).toBeVisible();
  await page.locator('.plus-cell').first().click();
  await page.getByRole('button', { name: typeName }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await toggleEditMode(page);
  await expect(page.locator('.item.edit')).toHaveCount(0);
}

export async function itemsOfType(page: Page, type: string): Promise<any[]> {
  const s = await savedState(page);
  return Object.values(s?.items || {}).filter((i: any) => i.type === type) as any[];
}

// Test setup: make the first item of a type taller than its default size,
// through the same saved state the app reloads from.
export async function setItemHeight(page: Page, type: string, h: number) {
  await page.evaluate(([k, t, hh]) => {
    const s = JSON.parse(localStorage.getItem(k as string)!);
    const it: any = Object.values(s.items).find((i: any) => i.type === t);
    for (const key of Object.keys(it.layouts)) if (it.layouts[key]) it.layouts[key].h = hh;
    localStorage.setItem(k as string, JSON.stringify(s));
  }, [STORAGE_KEY, type, h] as const);
  await page.reload();
  await expect(page.locator('.top-bar')).toBeVisible();
}

// Exports through the menu (US-020) and returns the downloaded file's path and
// name. With `tabs`, only those tabs are ticked; otherwise all of them.
export async function exportTabs(page: Page, tabs?: string[]) {
  await page.locator('.burger-btn').click();
  await page.getByRole('button', { name: 'Export JSON…' }).click();
  const dlg = page.locator('.modal');
  await expect(dlg.getByRole('heading', { name: 'Export tabs' })).toBeVisible();
  if (tabs) {
    await dlg.getByLabel('All tabs').uncheck();
    for (const t of tabs) await dlg.getByRole('list', { name: 'Tabs' }).getByLabel(t, { exact: true }).check();
  }
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg.getByRole('button', { name: 'Export', exact: true }).click()
  ]);
  return { path: (await download.path())!, name: download.suggestedFilename() };
}

// Picks a file through the menu's Import, leaving the import popup open.
export async function pickImportFile(page: Page, path: string) {
  await page.locator('.burger-btn').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: /Import JSON/ }).click()
  ]);
  await chooser.setFiles(path);
}

// Replaces the whole board with an exported file, the way a backup is restored (US-021).
export async function restoreFromFile(page: Page, path: string) {
  await pickImportFile(page, path);
  await page.getByRole('button', { name: 'Restore whole board from backup…' }).click();
  await page.getByRole('button', { name: 'Replace my board' }).click();
  await expect(page.locator('.modal')).toHaveCount(0);
}
