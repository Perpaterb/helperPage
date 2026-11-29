import { test, expect, Page } from '@playwright/test';
import { toggleEditMode } from './helpers';
import { freshSheet, cell, typeInto, rawCells, shownText } from './sheet-helpers';

// Select from one cell to another, then drag the fill handle to a cell.
async function fillDrag(page: Page, from: string, to: string, target: string) {
  await cell(page, from).click();
  if (to !== from) await cell(page, to).click({ modifiers: ['Shift'] });
  const h = page.getByLabel('Fill handle');
  const hb = (await h.boundingBox())!;
  const tb = (await cell(page, target).boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 8 });
  await expect(page.locator('td.fill').first()).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('td.fill')).toHaveCount(0);
}

const column = async (page: Page, col: string, rows: number[]) =>
  Promise.all(rows.map(r => shownText(page, col + r).textContent()));

test('US-015: dragging the fill handle continues numbers, names, dates and numbered text @smoke', async ({ page }) => {
  await freshSheet(page);
  await typeInto(page, 'A1', '1');
  await typeInto(page, 'A2', '2');
  await typeInto(page, 'B1', 'Mon');
  await typeInto(page, 'C1', 'Item 1');
  await typeInto(page, 'D1', '30 Dec 2026');
  await typeInto(page, 'E1', '7');

  await fillDrag(page, 'A1', 'A2', 'A5');
  expect(await column(page, 'A', [1, 2, 3, 4, 5])).toEqual(['1', '2', '3', '4', '5']);
  // The filled area is left selected.
  await expect(page.locator('td.sel')).toHaveCount(5);

  await fillDrag(page, 'B1', 'B1', 'B4');
  expect(await column(page, 'B', [1, 2, 3, 4])).toEqual(['Mon', 'Tue', 'Wed', 'Thu']);
  await fillDrag(page, 'C1', 'C1', 'C3');
  expect(await column(page, 'C', [2, 3])).toEqual(['Item 2', 'Item 3']);
  await fillDrag(page, 'D1', 'D1', 'D3');
  expect(await column(page, 'D', [2, 3])).toEqual(['31 Dec 2026', '1 Jan 2027']);
  // A single number is copied.
  await fillDrag(page, 'E1', 'E1', 'E3');
  expect(await column(page, 'E', [2, 3])).toEqual(['7', '7']);
});

test('US-015: formulas fill with shifted references; $ stays fixed; across and upwards too', async ({ page }) => {
  await freshSheet(page);
  for (const [k, v] of [['A1', '2'], ['A2', '3'], ['A3', '4'], ['A4', '5']]) await typeInto(page, k, v);
  await typeInto(page, 'B1', '=A1*10');
  await typeInto(page, 'C1', '=SUM($A$1:A1)');

  await fillDrag(page, 'B1', 'C1', 'C4');
  const raw = await rawCells(page);
  expect([raw.B2, raw.B3, raw.B4]).toEqual(['=A2*10', '=A3*10', '=A4*10']);
  expect([raw.C2, raw.C3, raw.C4]).toEqual(['=SUM($A$1:A2)', '=SUM($A$1:A3)', '=SUM($A$1:A4)']);
  expect(await column(page, 'B', [2, 3, 4])).toEqual(['30', '40', '50']);
  expect(await column(page, 'C', [2, 3, 4])).toEqual(['5', '9', '14']);

  // To the right.
  await typeInto(page, 'A6', '=A1+1');
  await fillDrag(page, 'A6', 'A6', 'C6');
  expect([(await rawCells(page)).B6, (await rawCells(page)).C6]).toEqual(['=B1+1', '=C1+1']);

  // Upwards, past the top: #REF!.
  await typeInto(page, 'E2', '=D1');
  await fillDrag(page, 'E2', 'E2', 'E1');
  expect((await rawCells(page)).E1).toBe('=#REF!');
  await expect(shownText(page, 'E1')).toHaveText('#REF!');
  // Copy and paste still give values (US-009 unchanged).
});

test('US-015: a fill is one undo step, repeats non-sequences, and stops at the sheet edge', async ({ page }) => {
  await freshSheet(page);
  await typeInto(page, 'A1', 'a');
  await typeInto(page, 'A2', 'b');
  await fillDrag(page, 'A1', 'A2', 'A10');
  expect(await column(page, 'A', [3, 4, 5, 10])).toEqual(['a', 'b', 'a', 'b']);
  // A10 is the last row; nothing was added past it.
  expect((await rawCells(page)).A11).toBeUndefined();
  await page.locator('.item-sheet').getByRole('button', { name: 'Undo' }).click();
  expect(Object.keys(await rawCells(page)).sort()).toEqual(['A1', 'A2']);

  // Dragging back inside the selection fills nothing.
  await cell(page, 'A1').click();
  const h = (await page.getByLabel('Fill handle').boundingBox())!;
  await page.mouse.move(h.x + 3, h.y + 3);
  await page.mouse.down();
  const a1 = (await cell(page, 'A1').boundingBox())!;
  await page.mouse.move(a1.x + 10, a1.y + 10, { steps: 4 });
  await page.mouse.up();
  expect(Object.keys(await rawCells(page)).sort()).toEqual(['A1', 'A2']);

  // No handle while typing or in edit mode.
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Fill handle')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Fill handle')).toHaveCount(1);
  await toggleEditMode(page);
  await expect(page.getByLabel('Fill handle')).toHaveCount(0);
});

test('US-015: dragging near the edge scrolls the grid so the fill can go further', async ({ page }) => {
  await freshSheet(page);
  // A taller sheet than the tile shows.
  for (let i = 0; i < 15; i++) await page.getByRole('button', { name: 'Add row' }).click();
  await typeInto(page, 'A1', '1');
  await typeInto(page, 'A2', '2');
  await cell(page, 'A1').click();
  await cell(page, 'A2').click({ modifiers: ['Shift'] });
  const grid = page.locator('.item-sheet-grid');
  const gb = (await grid.boundingBox())!;
  // The bottom of the visible cells (above any horizontal scrollbar).
  const inner = await grid.evaluate(el => el.clientTop + el.clientHeight);
  const h = (await page.getByLabel('Fill handle').boundingBox())!;
  await page.mouse.move(h.x + 3, h.y + 3);
  await page.mouse.down();
  // Hold near the bottom edge, moving a little each step so it keeps scrolling.
  const ax = (await cell(page, 'A1').boundingBox())!;
  const x = ax.x + ax.width / 2; // over column A, not the row numbers
  for (let i = 0; i < 60; i++) await page.mouse.move(x + (i % 2), gb.y + inner - 6);
  await page.mouse.up();
  expect(await grid.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  const raw = await rawCells(page);
  expect(raw.A25).toBe('25');
});

test('US-015: the fill handle works by touch', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true });
  const page = await context.newPage();
  await freshSheet(page);
  await typeInto(page, 'A1', 'Jan');
  await cell(page, 'A1').click();
  const h = (await page.getByLabel('Fill handle').boundingBox())!;
  const t = (await cell(page, 'A3').boundingBox())!;
  const cdp = await context.newCDPSession(page);
  const pt = (x: number, y: number) => [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(h.x + 3, h.y + 3) });
  for (let i = 1; i <= 8; i++) {
    const y = h.y + 3 + ((t.y + t.height / 2 - h.y - 3) * i) / 8;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(h.x + 3, y) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(shownText(page, 'A3')).toHaveText('Mar');
  await expect(shownText(page, 'A2')).toHaveText('Feb');
  await context.close();
});
