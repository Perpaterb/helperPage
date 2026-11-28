import { test, expect, Page } from '@playwright/test';
import { openFreshBoard, seedTabs, toggleEditMode, addItem, itemsOfType, setItemHeight } from './helpers';

const order = (page: Page) => page.locator('.todo-text').allTextContents();
const undoBtn = (page: Page) => page.getByRole('button', { name: 'Undo' });

async function addTasks(page: Page, tasks: string[]) {
  const input = page.getByPlaceholder('Add task…');
  for (const t of tasks) {
    await input.fill(t);
    await input.press('Enter');
  }
}

test('US-011: to-do undo reverses tick, delete, reorder and add, one step at a time', async ({ page }) => {
  await openFreshBoard(page);
  await addItem(page, /To-do/);
  await setItemHeight(page, 'todo', 8);
  await expect(undoBtn(page)).toBeDisabled();
  await addTasks(page, ['one', 'two', 'three']);

  // Tick
  await page.locator('.todo-row input[type=checkbox]').first().check();
  // Reorder: drag "three" to the top
  const from = await page.locator('.todo-grip').nth(2).boundingBox();
  const to = await page.locator('.todo-row').nth(0).boundingBox();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(from!.x + 2, to!.y + 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => order(page)).toEqual(['three', 'one', 'two']);
  // Delete in edit mode
  await toggleEditMode(page);
  await page.getByRole('button', { name: 'Delete two' }).click();
  await toggleEditMode(page);
  await expect.poll(() => order(page)).toEqual(['three', 'one']);

  // Undo outside edit mode, newest first
  await undoBtn(page).click();
  await expect.poll(() => order(page)).toEqual(['three', 'one', 'two']);
  await undoBtn(page).click();
  await expect.poll(() => order(page)).toEqual(['one', 'two', 'three']);
  await expect(page.locator('.todo-row').first()).toHaveClass(/done/);
  await undoBtn(page).click();
  await expect(page.locator('.todo-row').first()).not.toHaveClass(/done/);
  await undoBtn(page).click();
  await expect.poll(() => order(page)).toEqual(['one', 'two']);
  await undoBtn(page).click();
  await undoBtn(page).click();
  await expect.poll(() => order(page)).toEqual([]);
  await expect(undoBtn(page)).toBeDisabled();
  expect((await itemsOfType(page, 'todo'))[0].data.entries).toEqual([]);
});

test('US-011: Ctrl+Z undoes in a focused to-do list, but not while typing a new task', async ({ page }) => {
  await openFreshBoard(page);
  await addItem(page, /To-do/);
  await addTasks(page, ['one', 'two']);
  const input = page.getByPlaceholder('Add task…');
  await input.fill('half typed');
  await input.press('Control+z');
  await expect.poll(() => order(page)).toEqual(['one', 'two']);

  await input.fill('');
  await page.locator('.todo-row input[type=checkbox]').first().focus();
  await page.keyboard.press('Control+z');
  await expect.poll(() => order(page)).toEqual(['one']);
});

test('US-011: to-do undo goes back at least 50 steps', async ({ page }) => {
  await openFreshBoard(page);
  await addItem(page, /To-do/);
  const tasks = Array.from({ length: 55 }, (_, i) => 't' + i);
  await addTasks(page, tasks);
  for (let i = 0; i < 50; i++) await undoBtn(page).click();
  await expect(page.locator('.todo-row')).toHaveCount(5);
});

test('US-011: undo history survives switching board tabs and starts fresh after a reload', async ({ page }) => {
  await seedTabs(page, ['Home', 'Other']);
  await addItem(page, /To-do/);
  await addTasks(page, ['one', 'two']);
  await page.locator('.all-tabs .tab-btn', { hasText: 'Other' }).click();
  await expect(page.locator('.todo-row')).toHaveCount(0);
  await page.locator('.all-tabs .tab-btn', { hasText: 'Home' }).click();
  await undoBtn(page).click();
  await expect.poll(() => order(page)).toEqual(['one']);
  await expect(undoBtn(page)).toBeEnabled();

  // A reload starts a fresh history.
  await page.reload();
  await expect.poll(() => order(page)).toEqual(['one']);
  await expect(undoBtn(page)).toBeDisabled();
});

async function notesMarkdown(page: Page) {
  return (await itemsOfType(page, 'notes'))[0].data.markdown as string;
}

test('US-011: notes undo removes a burst of typing in the raw Markdown view', async ({ page }) => {
  await openFreshBoard(page);
  await addItem(page, /Notes/);
  const original = await notesMarkdown(page);
  await page.getByRole('button', { name: 'Code' }).click();
  const area = page.locator('textarea.notes-editor');
  await area.click();
  await area.press('Control+End');
  await area.pressSequentially(' first burst', { delay: 20 });
  await page.waitForTimeout(1200);
  await area.pressSequentially(' second burst', { delay: 20 });
  await expect.poll(() => notesMarkdown(page)).toBe(original + ' first burst second burst');

  await undoBtn(page).click();
  await expect.poll(() => notesMarkdown(page)).toBe(original + ' first burst');
  await undoBtn(page).click();
  await expect.poll(() => notesMarkdown(page)).toBe(original);
  await expect(undoBtn(page)).toBeDisabled();
});

test('US-011: notes undo works in the live preview editor', async ({ page }) => {
  await openFreshBoard(page);
  await addItem(page, /Notes/);
  const original = await notesMarkdown(page);
  const editor = page.locator('.crepe-editor .ProseMirror');
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' added words', { delay: 20 });
  await expect.poll(() => notesMarkdown(page)).toContain('added words');
  await page.waitForTimeout(1000);
  await undoBtn(page).click();
  await expect.poll(() => notesMarkdown(page)).toBe(original);
  await expect(editor).not.toContainText('added words');
});

test('US-011: Ctrl+Z while typing in notes undoes the typing, in both views', async ({ page }) => {
  await openFreshBoard(page);
  await addItem(page, /Notes/);
  const original = await notesMarkdown(page);

  const editor = page.locator('.crepe-editor .ProseMirror');
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' preview words', { delay: 20 });
  await expect.poll(() => notesMarkdown(page)).toContain('preview words');
  await page.keyboard.press('Control+z');
  await expect.poll(() => notesMarkdown(page)).not.toContain('preview words');

  await page.getByRole('button', { name: 'Code' }).click();
  const area = page.locator('textarea.notes-editor');
  await area.click();
  await area.press('Control+End');
  await area.pressSequentially(' raw words', { delay: 20 });
  await expect.poll(() => notesMarkdown(page)).toContain('raw words');
  await area.press('Control+z');
  await expect.poll(() => notesMarkdown(page)).not.toContain('raw words');
  expect((await notesMarkdown(page)).trim()).toBe(original.trim());
});

test('US-011: a change made straight after an undo is its own undo step', async ({ page }) => {
  await openFreshBoard(page);
  await addItem(page, /To-do/);
  await addTasks(page, ['one', 'two']);
  await undoBtn(page).click(); // removes "two"
  // Immediately tick "one" and add "three", faster than a person would.
  await page.locator('.todo-row input[type=checkbox]').first().check();
  await addTasks(page, ['three']);
  await undoBtn(page).click();
  await expect.poll(() => order(page)).toEqual(['one']);
  await expect(page.locator('.todo-row').first()).toHaveClass(/done/);
  await undoBtn(page).click();
  await expect(page.locator('.todo-row').first()).not.toHaveClass(/done/);
});
