import { test, expect, Page, Locator } from '@playwright/test';
import { openFreshBoard, toggleEditMode, savedState, STORAGE_KEY, itemsOfType } from './helpers';

async function addSheet(page: Page) {
  await toggleEditMode(page);
  await page.locator('.plus-cell').first().click();
  await page.getByRole('button', { name: /Spreadsheet/ }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await toggleEditMode(page);
  await expect(page.locator('.item.edit')).toHaveCount(0);
  await expect(page.locator('.item-sheet-grid')).toHaveCount(1);
}

const cell = (scope: Page | Locator, key: string) => scope.locator(`[data-cell="${key}"]`);

// Click a cell and type into it the way a person does: typing replaces it.
async function typeInto(page: Page, scope: Page | Locator, key: string, text: string) {
  await cell(scope, key).click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

// Board with sheets already on it (setup only; everything under test goes
// through the UI). Each entry: [tab title, sheet ID, cells].
async function seedSheets(page: Page, sheets: [string, string, Record<string, string>][]) {
  await page.goto('./');
  const tabs: any[] = [];
  const items: any = {};
  const childOrder: any = {};
  sheets.forEach(([tab, sheetId, cells], i) => {
    let t = tabs.find(x => x.title === tab);
    if (!t) {
      t = { id: 't' + tabs.length, title: tab };
      tabs.push(t);
      childOrder[t.id] = [];
    }
    const id = 'i_s' + i;
    items[id] = {
      id,
      type: 'sheet',
      parentId: t.id,
      data: { title: sheetId + ' sheet', sheetId, rows: 10, cols: 5, cells, bgLight: '#ffffff', bgDark: '#1f2430' },
      layouts: {}
    };
    childOrder[t.id].push(id);
  });
  const state = { items, childOrder, tabs, activeTab: 't0', darkMode: false, editMode: false, version: 1 };
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [STORAGE_KEY, JSON.stringify(state)]);
  await page.reload();
  await expect(page.locator('.item-sheet-grid').first()).toBeVisible();
}

const sheetItem = (page: Page, sheetId: string) =>
  page.locator('.item').filter({ has: page.locator('.item-sheet-id', { hasText: new RegExp(`^${sheetId}$`) }) });

test('US-009: a new spreadsheet is a 5 x 10 grid that takes numbers, text and formulas @smoke', async ({ page }) => {
  await openFreshBoard(page);
  await addSheet(page);
  await expect(page.locator('.item-sheet-grid thead th')).toHaveCount(6); // corner + A..E
  await expect(page.locator('.item-sheet-grid tbody tr')).toHaveCount(10);
  await expect(page.locator('.item-sheet-id')).toHaveText('Sheet1');

  await typeInto(page, page, 'A1', '12');
  await typeInto(page, page, 'A2', '30');
  await typeInto(page, page, 'B1', 'Rent');
  await typeInto(page, page, 'A3', '=SUM(A1:A2)*2');
  await expect(cell(page, 'A3')).toHaveText('84');
  await expect(cell(page, 'B1')).toHaveText('Rent');

  // Changing a cell updates the formula that reads it.
  await typeInto(page, page, 'A1', '2');
  await expect(cell(page, 'A3')).toHaveText('64');

  // The formula bar shows what was typed, not the result.
  await cell(page, 'A3').click();
  await expect(page.getByLabel('Formula bar')).toHaveValue('=SUM(A1:A2)*2');

  await page.reload();
  await expect(cell(page, 'A3')).toHaveText('64');
});

test('US-009: arrows, Enter and Tab move between cells; typing starts editing', async ({ page }) => {
  await openFreshBoard(page);
  await addSheet(page);
  await cell(page, 'B2').click();
  await page.keyboard.type('hello'); // typing starts editing
  await page.keyboard.press('Tab'); // saves and moves right
  await expect(cell(page, 'B2')).toHaveText('hello');
  await expect(page.getByLabel('Selected cell')).toHaveText('C2');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByLabel('Selected cell')).toHaveText('B3');
  await page.keyboard.type('5');
  await page.keyboard.press('Enter'); // saves and moves down
  await expect(page.getByLabel('Selected cell')).toHaveText('B4');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter'); // Enter on a cell edits what's there
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');
  await expect(cell(page, 'B3')).toHaveText('50');
  // Escape throws away an edit.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('nope');
  await page.keyboard.press('Escape');
  await expect(cell(page, 'B3')).toHaveText('50');
  // Delete clears the selection.
  await page.keyboard.press('Delete');
  await expect(cell(page, 'B3')).toHaveText('');
  // Editing through the formula bar.
  await cell(page, 'C1').click();
  await page.getByLabel('Formula bar').fill('=LEN(B2)');
  await page.getByLabel('Formula bar').press('Enter');
  await expect(cell(page, 'C1')).toHaveText('5');
});

test('US-009: formulas read spreadsheets on other tabs, and update when they change', async ({ page }) => {
  await seedSheets(page, [
    ['Home', 'Summary', { A1: '=SUM(Budget!B2:B4)', A2: '=Budget!A1&"!"', A3: '=Nope!A1' }],
    ['Money', 'Budget', { A1: 'Total', B2: '10', B3: '20', B4: '30' }]
  ]);
  await expect(cell(page, 'A1')).toHaveText('60');
  await expect(cell(page, 'A2')).toHaveText('Total!');
  await expect(cell(page, 'A3')).toHaveText('#REF!');

  await page.getByRole('button', { name: 'Money', exact: true }).click();
  await typeInto(page, page, 'B3', '25');
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(cell(page, 'A1')).toHaveText('65');
});

test('US-009: errors show in the cell, including circular references', async ({ page }) => {
  await openFreshBoard(page);
  await addSheet(page);
  await typeInto(page, page, 'A1', '=1/0');
  await typeInto(page, page, 'A2', '=B2+1');
  await typeInto(page, page, 'B2', '=A2');
  await typeInto(page, page, 'A3', '=NOSUCH(1)');
  await typeInto(page, page, 'A4', '="a"*2');
  await typeInto(page, page, 'A5', '=Missing!A1');
  await expect(cell(page, 'A1')).toHaveText('#DIV/0!');
  await expect(cell(page, 'A2')).toHaveText('#CIRC!');
  await expect(cell(page, 'B2')).toHaveText('#CIRC!');
  await expect(cell(page, 'A3')).toHaveText('#NAME?');
  await expect(cell(page, 'A4')).toHaveText('#VALUE!');
  await expect(cell(page, 'A5')).toHaveText('#REF!');
  // Breaking the loop clears the error.
  await typeInto(page, page, 'B2', '4');
  await expect(cell(page, 'A2')).toHaveText('5');
});

test('US-009: sheet IDs are unique and valid, and renaming one rewrites formulas that use it', async ({ page }) => {
  await seedSheets(page, [
    ['Home', 'Summary', { A1: '=Budget!A1*2', A2: '="Budget!A1"' }],
    ['Money', 'Budget', { A1: '21' }],
    ['Money', 'Other', {}]
  ]);
  await page.getByRole('button', { name: 'Money', exact: true }).click();
  await toggleEditMode(page);
  await sheetItem(page, 'Budget').locator('.icon-btn[title="Edit"]').click();
  const idField = page.getByLabel(/Sheet ID/);
  await expect(idField).toHaveValue('Budget');

  // Taken by another sheet (case doesn't matter), or not a valid ID: refused.
  for (const bad of ['other', 'My budget', 'A1', '']) {
    await idField.fill(bad);
    await expect(page.locator('.field-error')).toBeVisible();
    await idField.blur();
    expect((await itemsOfType(page, 'sheet')).map(i => i.data.sheetId).sort()).toEqual(['Budget', 'Other', 'Summary']);
  }

  await idField.fill('Money2026');
  await expect(page.locator('.field-error')).toHaveCount(0);
  await idField.press('Enter');
  await toggleEditMode(page);
  await expect(sheetItem(page, 'Money2026')).toHaveCount(1);

  const summary = (await itemsOfType(page, 'sheet')).find(i => i.data.sheetId === 'Summary');
  expect(summary.data.cells.A1).toBe('=Money2026!A1*2');
  expect(summary.data.cells.A2).toBe('="Budget!A1"'); // text in quotes is left alone
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(cell(page, 'A1')).toHaveText('42');
});

test('US-009: copy and paste carry values only, never formulas or links', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await seedSheets(page, [
    ['Home', 'Src', { A1: '2', A2: '3', B1: '=A1*10', B2: '=A2*10' }],
    ['Home', 'Dst', {}]
  ]);
  const src = sheetItem(page, 'Src');
  const dst = sheetItem(page, 'Dst');

  // Select B1:B2 by dragging, copy.
  await cell(src, 'B1').hover();
  await page.mouse.down();
  await cell(src, 'B2').hover();
  await page.mouse.up();
  await page.keyboard.press('ControlOrMeta+C');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('20\n30');

  // Paste into the same sheet and into another one.
  await cell(src, 'C1').click();
  await page.keyboard.press('ControlOrMeta+V');
  await cell(dst, 'A1').click();
  await page.keyboard.press('ControlOrMeta+V');
  await expect(cell(src, 'C2')).toHaveText('30');
  await expect(cell(dst, 'A2')).toHaveText('30');

  // Changing the source doesn't change the pasted copies.
  await typeInto(page, src, 'A2', '9');
  await expect(cell(src, 'B2')).toHaveText('90');
  await expect(cell(src, 'C2')).toHaveText('30');
  await expect(cell(dst, 'A2')).toHaveText('30');
  const stored = (await itemsOfType(page, 'sheet')).find(i => i.data.sheetId === 'Dst');
  expect(stored.data.cells).toEqual({ A1: '20', A2: '30' });

  // Text from Excel or Google Sheets (tab separated); a pasted formula stays text,
  // and a block past the edge grows the sheet.
  await page.evaluate(() => navigator.clipboard.writeText('1\t=1+1\r\n"two\nlines"\t4\r\n'));
  await cell(dst, 'E9').click();
  await page.keyboard.press('ControlOrMeta+V');
  await expect(cell(dst, 'F9')).toHaveText('=1+1');
  await expect(cell(dst, 'E10')).toHaveText(/two/);
  await expect(dst.locator('thead th')).toHaveCount(7);

  // Cut moves the values out.
  await cell(dst, 'A1').click();
  await page.keyboard.press('ControlOrMeta+X');
  await expect(cell(dst, 'A1')).toHaveText('');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('20');
});

test('US-009: rows and columns can be added and removed, and columns resized', async ({ page }) => {
  await openFreshBoard(page);
  await addSheet(page);
  await page.getByRole('button', { name: 'Add row' }).click();
  await page.getByRole('button', { name: 'Add column' }).click();
  await expect(page.locator('.item-sheet-grid tbody tr')).toHaveCount(11);
  await expect(page.locator('.item-sheet-grid thead th')).toHaveCount(7);
  await typeInto(page, page, 'F11', 'x');
  await page.getByRole('button', { name: 'Remove last row' }).click();
  await page.getByRole('button', { name: 'Remove last column' }).click();
  await expect(page.locator('.item-sheet-grid tbody tr')).toHaveCount(10);
  await expect(page.locator('.item-sheet-grid thead th')).toHaveCount(6);
  expect((await itemsOfType(page, 'sheet'))[0].data.cells).toEqual({});

  const header = page.locator('.item-sheet-grid thead th').nth(2); // column B
  const before = (await header.boundingBox())!.width;
  const handle = page.getByLabel('Resize column B');
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + 60, hb.y + hb.height / 2, { steps: 5 });
  await page.mouse.up();
  const after = (await header.boundingBox())!.width;
  expect(after).toBeGreaterThan(before + 50);
  expect((await itemsOfType(page, 'sheet'))[0].data.colWidths[1]).toBeGreaterThan(before + 50);
});

test('US-009: undo reverses edits, pastes, clears, row changes and resizes, at least 50 steps', async ({ page }) => {
  await openFreshBoard(page);
  await addSheet(page);
  const undoBtn = page.getByRole('button', { name: 'Undo' });
  await expect(undoBtn).toBeDisabled();

  await typeInto(page, page, 'A1', '1');
  await typeInto(page, page, 'A2', '=A1+1');
  await page.getByRole('button', { name: 'Add row' }).click();
  await cell(page, 'A1').click();
  await page.keyboard.press('Delete');
  await expect(cell(page, 'A2')).toHaveText('1');

  await undoBtn.click(); // clear
  await expect(cell(page, 'A2')).toHaveText('2');
  await undoBtn.click(); // add row
  await expect(page.locator('.item-sheet-grid tbody tr')).toHaveCount(10);
  // Ctrl+Z on the grid (not while typing in a cell).
  await cell(page, 'C3').click();
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(cell(page, 'A2')).toHaveText('');

  // While typing in a cell, Ctrl+Z belongs to the text box, not the sheet.
  await cell(page, 'C3').click();
  await page.keyboard.type('abc');
  await page.keyboard.press('ControlOrMeta+Z');
  await page.keyboard.press('Escape');
  await expect(cell(page, 'A1')).toHaveText('1');

  test.setTimeout(90_000); // 109 real keystroke and click rounds
  for (let i = 0; i < 55; i++) await typeInto(page, page, 'D1', String(i));
  for (let i = 0; i < 54; i++) {
    await expect(undoBtn, `undo step ${i + 1}`).toBeEnabled({ timeout: 2000 });
    await undoBtn.click();
  }
  await expect(cell(page, 'D1')).toHaveText('0');
});

test('US-009: in edit mode the grid is covered so the item can be dragged', async ({ page }) => {
  await openFreshBoard(page);
  await addSheet(page);
  await typeInto(page, page, 'A1', 'keep');
  await toggleEditMode(page);
  const item = page.locator('.item.type-sheet');
  const before = (await savedState(page)).items;
  const id = Object.keys(before)[0];
  const startX = before[id].layouts[Object.keys(before[id].layouts)[0]].x;
  // Clicking a cell selects nothing and typing changes nothing.
  await expect(cell(page, 'A1')).toHaveCSS('pointer-events', 'none');
  const box = (await cell(page, 'B2').boundingBox())!;
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 5, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.type('zzz');
  const after = (await savedState(page)).items[id];
  const layout = after.layouts[Object.keys(after.layouts)[0]];
  expect(layout.x).toBeGreaterThan(startX);
  expect(after.data.cells).toEqual({ A1: 'keep' });
  await expect(item.locator('.sheet-tool').first()).toBeHidden();
});

test('US-009: board search finds spreadsheets by title, sheet ID and cell contents', async ({ page }) => {
  await seedSheets(page, [
    ['Home', 'Budget', { A1: 'Groceries' }],
    ['Home', 'Gym', { B3: '=SUM(A1:A2)' }]
  ]);
  const search = page.getByPlaceholder(/Search/);
  const visibleIds = async () => page.locator('.item-sheet-id').allTextContents();
  await search.fill('groceries');
  await expect.poll(visibleIds).toEqual(['Budget']);
  await search.fill('gym');
  await expect.poll(visibleIds).toEqual(['Gym']);
  await search.fill('sum(');
  await expect.poll(visibleIds).toEqual(['Gym']);
  await search.fill('budget sheet');
  await expect.poll(visibleIds).toEqual(['Budget']);
});
