import { test, expect, Page } from '@playwright/test';
import { openFreshBoard, toggleEditMode, addItem, itemsOfType, setItemHeight } from './helpers';

async function todoWith(page: Page, tasks: string[]) {
  await openFreshBoard(page);
  await addItem(page, /To-do/);
  await setItemHeight(page, 'todo', 8);
  const input = page.getByPlaceholder('Add task…');
  for (const t of tasks) {
    await input.fill(t);
    await input.press('Enter');
  }
  await expect(page.locator('.todo-row')).toHaveCount(tasks.length);
}

const order = (page: Page) => page.locator('.todo-text').allTextContents();

async function dragGrip(page: Page, fromIdx: number, toIdx: number) {
  const from = await page.locator('.todo-grip').nth(fromIdx).boundingBox();
  const to = await page.locator('.todo-row').nth(toIdx).boundingBox();
  if (!from || !to) throw new Error('rows not visible');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // Aim just below the target row's midpoint so it lands after it when moving down.
  const y = toIdx > fromIdx ? to.y + to.height * 0.75 : to.y + to.height * 0.25;
  await page.mouse.move(from.x + 2, y, { steps: 8 });
  await page.mouse.up();
}

test('US-007: outside edit mode, tasks reorder by dragging the handle and cannot be deleted', async ({ page }) => {
  await todoWith(page, ['one', 'two', 'three']);
  await expect(page.locator('.todo-del')).toHaveCount(0);
  await expect(page.locator('.todo-grip')).toHaveCount(3);

  await dragGrip(page, 0, 2);
  await expect.poll(() => order(page)).toEqual(['two', 'three', 'one']);
  await dragGrip(page, 2, 0);
  await expect.poll(() => order(page)).toEqual(['one', 'two', 'three']);

  const saved = (await itemsOfType(page, 'todo'))[0].data.entries.map((e: any) => e.text);
  expect(saved).toEqual(['one', 'two', 'three']);
});

test('US-007: reordering works with a touch drag', async ({ page }) => {
  await todoWith(page, ['one', 'two', 'three']);
  const from = await page.locator('.todo-grip').nth(0).boundingBox();
  const to = await page.locator('.todo-row').nth(2).boundingBox();
  if (!from || !to) throw new Error('rows not visible');
  const cdp = await page.context().newCDPSession(page);
  const x = from.x + from.width / 2;
  const y0 = from.y + from.height / 2;
  const y1 = to.y + to.height * 0.75;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / 8 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => order(page)).toEqual(['two', 'three', 'one']);
});

test('US-007: in edit mode, × deletes a task in one click without moving the item', async ({ page }) => {
  await todoWith(page, ['one', 'two', 'three']);
  const before = (await itemsOfType(page, 'todo'))[0].layouts;
  await toggleEditMode(page);
  await expect(page.locator('.todo-grip')).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete two' }).click();
  await expect.poll(() => order(page)).toEqual(['one', 'three']);
  const after = (await itemsOfType(page, 'todo'))[0].layouts;
  expect(after).toEqual(before);
});

test('US-007: in edit mode, dragging on the task list moves the whole item', async ({ page }) => {
  await todoWith(page, ['one', 'two']);
  const it = (await itemsOfType(page, 'todo'))[0];
  const sc = Object.keys(it.layouts)[0];
  const startX = it.layouts[sc].x;
  await toggleEditMode(page);
  const row = await page.locator('.todo-row').first().boundingBox();
  if (!row) throw new Error('row not visible');
  const cx = row.x + row.width / 2;
  const cy = row.y + row.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(cx + i * 25, cy, { steps: 2 });
  await page.mouse.up();
  await expect.poll(async () => (await itemsOfType(page, 'todo'))[0].layouts[sc].x).toBeGreaterThan(startX);
  expect(await order(page)).toEqual(['one', 'two']);
});

test('US-007: ticking and adding work outside edit mode @smoke', async ({ page }) => {
  await todoWith(page, ['one']);
  await page.locator('.todo-row input[type=checkbox]').first().check();
  await expect(page.locator('.todo-row').first()).toHaveClass(/done/);
  const saved = (await itemsOfType(page, 'todo'))[0].data.entries;
  expect(saved).toEqual([expect.objectContaining({ text: 'one', done: true })]);
});

test('US-007: a long list scrolls inside the tile, and the last task can still be dragged to the top', async ({ page }) => {
  await openFreshBoard(page);
  await addItem(page, /To-do/);
  const input = page.getByPlaceholder('Add task…');
  const tasks = ['a', 'b', 'c', 'd', 'e', 'f'];
  for (const t of tasks) {
    await input.fill(t);
    await input.press('Enter');
  }
  // The add box never covers a task: the last task scrolls into view and is hit-testable.
  const last = page.locator('.todo-grip').last();
  await last.scrollIntoViewIfNeeded();
  const box = await last.boundingBox();
  const hit = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y) as HTMLElement).className, [box!.x + box!.width / 2, box!.y + box!.height / 2]);
  expect(hit).toBe('todo-grip');

  // Drag it up past the top of the list; the list scrolls as it goes.
  const list = await page.locator('.item-todo-list').boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + 2, list!.y + 4, { steps: 5 });
  for (let i = 0; i < 30; i++) await page.mouse.move(box!.x + 2 + (i % 2), list!.y + 4);
  await page.mouse.up();
  await expect.poll(() => order(page)).toEqual(['f', 'a', 'b', 'c', 'd', 'e']);
});
