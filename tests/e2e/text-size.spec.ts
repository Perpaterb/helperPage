import { readFileSync } from 'fs';
import { test, expect, Page } from '@playwright/test';
import { openFreshBoard, toggleEditMode, savedState, STORAGE_KEY } from './helpers';
import { addShape, connect, labelEdge, moveNode, typeInShape } from './flow-helpers';

// Each text part, the selector that shows it, and its size before text sizes
// existed (from the stylesheet on main at dc11943). Medium must equal these.
const PARTS = [
  { type: /^🔗\s*Button/, item: 'button', label: 'Text size', part: 'label', sel: '.item-button-text', base: 16 },
  { type: /^☑\s*To-do/, item: 'todo', label: 'Title size', part: 'title', sel: '.item-todo-title', base: 14 },
  { type: /^☑\s*To-do/, item: 'todo', label: 'Task size', part: 'entries', sel: '.todo-text', base: 13 },
  { type: /^📝\s*Notes/, item: 'notes', label: 'Title size', part: 'title', sel: '.item-notes-title', base: 14 },
  { type: /^📁\s*Folder/, item: 'folder', label: 'Title size', part: 'title', sel: '.item-folder-title', base: 13 },
  { type: /^🎨\s*Sketch/, item: 'sketch', label: 'Title size', part: 'title', sel: '.item-sketch-title', base: 12 },
  { type: /^▶\s*Video/, item: 'video', label: 'Title size', part: 'title', sel: '.item-video-title', base: 13 },
  // Spreadsheet sizes are new with US-009; Medium is the size it was built with.
  { type: /^▦\s*Spreadsheet/, item: 'sheet', label: 'Title size', part: 'title', sel: '.item-sheet-title', base: 14 },
  { type: /^▦\s*Spreadsheet/, item: 'sheet', label: 'Cell size', part: 'cells', sel: '.item-sheet-grid td', base: 13 },
  // Flowchart sizes are new with US-010.
  { type: /^⬡\s*Flowchart/, item: 'flow', label: 'Title size', part: 'title', sel: '.item-flow-title', base: 14 },
  { type: /^⬡\s*Flowchart/, item: 'flow', label: 'Shape text size', part: 'shapes', sel: '.flow-shape-text', base: 13 },
  { type: /^⬡\s*Flowchart/, item: 'flow', label: 'Arrow label size', part: 'labels', sel: '.flow-edge-label', base: 12 }
];

const fontPx = (page: Page, sel: string) =>
  page.locator(sel).first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));

// Adds an item through the Add Item popup and leaves its edit popup open.
async function addAndKeepPopup(page: Page, type: RegExp) {
  await toggleEditMode(page);
  await page.locator('.plus-cell').first().click();
  await page.getByRole('button', { name: type }).click();
  await expect(page.locator('.modal')).toBeVisible();
}

async function closeAndLeaveEdit(page: Page) {
  await page.getByRole('button', { name: 'Close' }).click();
  await toggleEditMode(page);
  await expect(page.locator('.item.edit')).toHaveCount(0);
}

const YT = 'https://youtu.be/jNQXAC9IVRw';

for (const p of PARTS) {
  test(`US-008: ${p.item} ${p.part} can be Small, Medium or Large`, async ({ page }) => {
    await openFreshBoard(page);
    await addAndKeepPopup(page, p.type);
    if (p.item === 'video') await page.getByLabel('YouTube link').fill(YT);
    const group = page.getByRole('group', { name: p.label });
    await expect(group.getByRole('button', { name: 'Medium' })).toHaveAttribute('aria-pressed', 'true');
    await closeAndLeaveEdit(page);
    if (p.item === 'todo') {
      await page.getByPlaceholder('Add task…').fill('Milk');
      await page.getByPlaceholder('Add task…').press('Enter');
    }
    if (p.item === 'flow') {
      const a = await addShape(page, 'rectangle');
      await moveNode(page, a, -100, 0);
      await typeInShape(page, a, 'One');
      const b = await addShape(page, 'rectangle');
      await moveNode(page, b, 100, 0);
      await connect(page, a, b);
      await labelEdge(page, 0, 'yes');
    }

    // Medium is today's size, and nothing is stored for it.
    expect(await fontPx(page, p.sel)).toBeCloseTo(p.base, 1);
    const id = (Object.values((await savedState(page)).items) as any[]).find(i => i.type === p.item).id;
    expect((await savedState(page)).items[id].data.textSizes).toBeUndefined();

    for (const [size, scale] of [['Small', 0.85], ['Large', 1.25], ['Medium', 1]] as const) {
      await toggleEditMode(page);
      await page.locator(`[data-item-id="${id}"] .icon-btn[title="Edit"]`).click();
      await page.getByRole('group', { name: p.label }).getByRole('button', { name: size }).click();
      await expect(
        page.getByRole('group', { name: p.label }).getByRole('button', { name: size })
      ).toHaveAttribute('aria-pressed', 'true');
      await closeAndLeaveEdit(page);
      expect(await fontPx(page, p.sel)).toBeCloseTo(p.base * scale, 1);
    }
  });
}

test('US-008: changing one part leaves the other parts of the item alone', async ({ page }) => {
  await openFreshBoard(page);
  await addAndKeepPopup(page, /^☑\s*To-do/);
  await closeAndLeaveEdit(page);
  await page.getByPlaceholder('Add task…').fill('Milk');
  await page.getByPlaceholder('Add task…').press('Enter');
  const addBox = await fontPx(page, '.todo-add input');
  const id = (Object.values((await savedState(page)).items) as any[])[0].id;

  await toggleEditMode(page);
  await page.locator(`[data-item-id="${id}"] .icon-btn[title="Edit"]`).click();
  await page.getByRole('group', { name: 'Task size' }).getByRole('button', { name: 'Large' }).click();
  await closeAndLeaveEdit(page);

  expect(await fontPx(page, '.todo-text')).toBeCloseTo(13 * 1.25, 1);
  expect(await fontPx(page, '.item-todo-title')).toBeCloseTo(14, 1);
  // The add box isn't a task and keeps its size.
  expect(await fontPx(page, '.todo-add input')).toBeCloseTo(addBox, 2);
});

test('US-008: sizes survive a reload and an Export then Import @smoke', async ({ page }) => {
  await openFreshBoard(page);
  await addAndKeepPopup(page, /^☑\s*To-do/);
  await page.getByRole('group', { name: 'Title size' }).getByRole('button', { name: 'Small' }).click();
  await page.getByRole('group', { name: 'Task size' }).getByRole('button', { name: 'Large' }).click();
  await closeAndLeaveEdit(page);
  await page.getByPlaceholder('Add task…').fill('Milk');
  await page.getByPlaceholder('Add task…').press('Enter');

  await page.reload();
  expect(await fontPx(page, '.item-todo-title')).toBeCloseTo(14 * 0.85, 1);
  expect(await fontPx(page, '.todo-text')).toBeCloseTo(13 * 1.25, 1);

  // Export through the menu, wipe the board, import the file back.
  await page.locator('.burger-btn').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export JSON' }).click()
  ]);
  const file = await download.path();
  const exported = JSON.parse(readFileSync(file, 'utf8'));
  const todo = (Object.values(exported.items) as any[]).find(i => i.type === 'todo');
  expect(todo.data.textSizes).toEqual({ title: 's', entries: 'l' });

  await page.evaluate(k => localStorage.removeItem(k), STORAGE_KEY);
  await page.reload();
  await expect(page.locator('.item-todo')).toHaveCount(0);

  await page.locator('.burger-btn').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: /Import JSON/ }).click()
  ]);
  await chooser.setFiles(file!);
  await expect(page.locator('.item-todo')).toHaveCount(1);
  expect(await fontPx(page, '.item-todo-title')).toBeCloseTo(14 * 0.85, 1);
  expect(await fontPx(page, '.todo-text')).toBeCloseTo(13 * 1.25, 1);
});
