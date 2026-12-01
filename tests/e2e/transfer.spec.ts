import { test, expect, Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { STORAGE_KEY, exportTabs, pickImportFile, savedState } from './helpers';

test.use({ timezoneId: 'UTC' });

const NOW = new Date('2026-11-30T10:00:00Z').getTime();
const layout = { 12: { x: 0, y: 0, w: 4, h: 6 } };

// Home: a to-do "Jobs". Recipes: a folder holding a note. Dark mode on.
function boardState() {
  return {
    tabs: [
      { id: 'tab_home', title: 'Home' },
      { id: 'tab_rec', title: 'Recipes' }
    ],
    items: {
      todo1: {
        id: 'todo1',
        type: 'todo',
        parentId: 'tab_home',
        layouts: layout,
        data: { title: 'Jobs', entries: [{ id: 'e1', text: 'Milk', done: false }] }
      },
      fold1: { id: 'fold1', type: 'folder', parentId: 'tab_rec', layouts: layout, data: { title: 'Cakes' } },
      note1: { id: 'note1', type: 'notes', parentId: 'fold1', layouts: layout, data: { title: 'Sponge', markdown: 'Eggs' } }
    },
    childOrder: { tab_home: ['todo1'], tab_rec: ['fold1'], fold1: ['note1'] },
    activeTab: 'tab_home',
    darkMode: true,
    editMode: false,
    version: 1
  };
}

async function openBoard(page: Page, state: object) {
  await page.clock.install({ time: NOW });
  await page.goto('./');
  await page.evaluate(([k, s]) => {
    localStorage.clear();
    localStorage.setItem(k, s);
  }, [STORAGE_KEY, JSON.stringify(state)] as const);
  await page.reload();
  await expect(page.locator('.top-bar')).toBeVisible();
}

const tabTitles = async (page: Page) => ((await savedState(page)).tabs as any[]).map(t => t.title);
const importDialog = (page: Page) => page.locator('.modal', { has: page.getByRole('heading', { name: 'Import tabs' }) });

test('US-020: export the chosen tabs, with everything on them and no per-browser settings @smoke', async ({ page }) => {
  await openBoard(page, boardState());

  const one = await exportTabs(page, ['Recipes']);
  expect(one.name).toBe('helperpage-Recipes-30 Nov 2026.json');
  const file = JSON.parse(readFileSync(one.path, 'utf8'));
  expect(file.tabs.map((t: any) => t.title)).toEqual(['Recipes']);
  expect(Object.values(file.items).map((i: any) => i.data.title).sort()).toEqual(['Cakes', 'Sponge']);
  for (const k of ['darkMode', 'editMode', 'activeTab']) expect(file).not.toHaveProperty(k);

  // All tabs is the start, and nothing ticked can't be exported.
  await page.locator('.burger-btn').click();
  await page.getByRole('button', { name: 'Export JSON…' }).click();
  const dlg = page.locator('.modal');
  for (const t of ['Home', 'Recipes']) await expect(dlg.getByLabel(t, { exact: true })).toBeChecked();
  await dlg.getByLabel('All tabs').uncheck();
  await expect(dlg.getByRole('button', { name: 'Export', exact: true })).toBeDisabled();
  await dlg.getByRole('button', { name: 'Cancel' }).click();

  const all = await exportTabs(page);
  expect(all.name).toBe('helperpage-30 Nov 2026.json');
  expect(JSON.parse(readFileSync(all.path, 'utf8')).tabs.map((t: any) => t.title)).toEqual(['Home', 'Recipes']);
});

test('US-021: import adds the chosen tabs after mine, renaming clashes, and can be undone', async ({ page }, info) => {
  await openBoard(page, boardState());
  const { path } = await exportTabs(page);

  await pickImportFile(page, path);
  const dlg = importDialog(page);
  await expect(dlg.getByRole('list', { name: 'Tabs' }).getByRole('checkbox')).toHaveCount(2);
  await expect(dlg.getByRole('button', { name: 'Add 2 tabs' })).toBeVisible();
  await dlg.getByRole('list', { name: 'Tabs' }).getByLabel('Home', { exact: true }).uncheck();
  await dlg.getByRole('button', { name: 'Add 1 tab' }).click();
  await expect(dlg).toHaveCount(0);
  expect(await tabTitles(page)).toEqual(['Home', 'Recipes', 'Recipes (2)']);
  await expect(page.getByRole('status')).toContainText('Added tab: Recipes (2)');
  // The new tab is shown, with its folder.
  await expect(page.locator('.item.type-folder')).toContainText('Cakes');

  // The same file again adds another copy; nothing already there changes.
  const before = await savedState(page);
  await pickImportFile(page, path);
  await importDialog(page).getByRole('button', { name: 'Add 2 tabs' }).click();
  await expect(page.getByRole('status')).toContainText('Added 2 tabs: Home (2), Recipes (3)');
  const after = await savedState(page);
  expect(after.tabs.map((t: any) => t.title)).toEqual(['Home', 'Recipes', 'Recipes (2)', 'Home (2)', 'Recipes (3)']);
  for (const [id, it] of Object.entries(before.items)) expect(after.items[id]).toEqual(it);
  expect(Object.keys(after.items)).toHaveLength(Object.keys(before.items).length + 3);
  expect(after.darkMode).toBe(true);

  // Undo import takes off exactly what that import added.
  await page.getByRole('status').getByRole('button', { name: 'Undo import' }).click();
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(await savedState(page)).toMatchObject({ tabs: before.tabs, items: before.items });

  // A file that isn't an export is refused with a message, and the board is left alone.
  const junk = info.outputPath('junk.json');
  writeFileSync(junk, '{"hello": 1}');
  await pickImportFile(page, junk);
  await expect(page.locator('.modal')).toContainText("This file isn't a HelperPage export.");
  await page.getByRole('button', { name: 'OK' }).click();
  expect(await tabTitles(page)).toEqual(['Home', 'Recipes', 'Recipes (2)']);
});

test('US-021: restore replaces the whole board, only after a confirmation', async ({ page }) => {
  await openBoard(page, boardState());
  const { path } = await exportTabs(page, ['Recipes']);

  await pickImportFile(page, path);
  await page.getByRole('button', { name: 'Restore whole board from backup…' }).click();
  await expect(page.locator('.modal')).toContainText('This replaces all 2 tabs on this board with the 1 tab in the file.');
  await page.getByRole('button', { name: 'Back' }).click();
  await importDialog(page).getByRole('button', { name: 'Cancel' }).click();
  expect(await tabTitles(page)).toEqual(['Home', 'Recipes']);

  await pickImportFile(page, path);
  await page.getByRole('button', { name: 'Restore whole board from backup…' }).click();
  await page.getByRole('button', { name: 'Replace my board' }).click();
  await expect(page.locator('.modal')).toHaveCount(0);
  const s = await savedState(page);
  expect(s.tabs.map((t: any) => t.title)).toEqual(['Recipes']);
  expect(Object.values(s.items).map((i: any) => i.data.title).sort()).toEqual(['Cakes', 'Sponge']);
  expect(s.darkMode).toBe(true); // this browser's setting, not the file's
  await expect(page.locator('.item.type-folder')).toContainText('Cakes');
});

test('US-021: imported due dates and reminders come across; ones already past do not pop up as missed', async ({ page }, info) => {
  await openBoard(page, boardState());
  const shared = {
    version: 1,
    tabs: [{ id: 'tab_x', title: 'Shared' }],
    childOrder: { tab_x: ['t1'] },
    items: {
      t1: {
        id: 't1',
        type: 'todo',
        parentId: 'tab_x',
        layouts: layout,
        data: {
          title: 'Party',
          entries: [
            // Due yesterday: its reminder is long past.
            { id: 'a', text: 'Book hall', done: false, due: '2026-11-29T09:00', reminders: [{ id: 'r1', before: 60 }] },
            // Due later today: its reminder is still to come, at 10:30.
            { id: 'b', text: 'Buy cake', done: false, due: '2026-11-30T11:00', reminders: [{ id: 'r2', before: 30 }] }
          ]
        }
      }
    }
  };
  const path = info.outputPath('shared.json');
  writeFileSync(path, JSON.stringify(shared));
  await pickImportFile(page, path);
  await importDialog(page).getByRole('button', { name: 'Add 1 tab' }).click();
  await expect(page.getByRole('status')).toContainText('Added tab: Shared');

  const todo = (Object.values((await savedState(page)).items) as any[]).find(i => i.data.title === 'Party');
  expect(todo.data.entries.map((e: any) => [e.due, e.reminders.map((r: any) => r.before)])).toEqual([
    ['2026-11-29T09:00', [60]],
    ['2026-11-30T11:00', [30]]
  ]);
  await expect(page.locator('.todo-row', { hasText: 'Book hall' })).toHaveClass(/overdue/);

  // The reminders drop-down (US-022): nothing goes off for the past one.
  const reminders = page.getByRole('region', { name: 'Reminders list' });
  await page.clock.runFor(60_000);
  await expect(reminders).toHaveCount(0);
  await expect(page.getByTestId('reminder-count')).toHaveCount(0);
  await page.clock.runFor(31 * 60_000);
  await expect(reminders.locator('.alert-row')).toHaveCount(1);
  await expect(reminders).toContainText('Buy cake');
  await expect(reminders.locator('.reminder-missed')).toHaveCount(0);
});
