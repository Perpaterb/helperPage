import { test, expect, Page } from '@playwright/test';
import { toggleEditMode } from './helpers';
import { freshSheet, cell, typeInto, rawCells, shownText } from './sheet-helpers';

const editor = (page: Page) => page.locator('.sheet-cell-input');
const suggestions = (page: Page) => page.getByRole('listbox', { name: 'Function suggestions' });
const hint = (page: Page) => page.getByRole('note', { name: 'Formula hint' });

test('US-014: typing a function name suggests functions; Enter, Tab or a click inserts one @smoke', async ({ page }) => {
  await freshSheet(page);
  await typeInto(page, 'A1', '2');
  await typeInto(page, 'A2', '5');
  await typeInto(page, 'A3', '8');

  await cell(page, 'B1').click();
  await page.keyboard.type('=su');
  await expect(suggestions(page).getByRole('option')).toHaveText([/^SUM\s*Adds/, /^SUMIF\s*Adds the cells/]);
  await expect(suggestions(page).getByRole('option', { selected: true })).toContainText('SUM');
  await page.keyboard.press('ArrowDown');
  await expect(suggestions(page).getByRole('option', { selected: true })).toContainText('SUMIF');
  // Enter inserts while the list is open; it doesn't finish the cell.
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue('=SUMIF(');
  await expect(suggestions(page)).toHaveCount(0);

  // The hint follows the argument being typed.
  await expect(hint(page)).toContainText('SUMIF(range, criteria, [sum_range])');
  await expect(hint(page).locator('b')).toHaveText('range');
  await page.keyboard.type('A1:A3, ');
  await expect(hint(page).locator('b')).toHaveText('criteria');
  await page.keyboard.type('">3")');
  await page.keyboard.press('Enter');
  expect((await rawCells(page)).B1).toBe('=SUMIF(A1:A3, ">3")');
  await expect(shownText(page, 'B1')).toHaveText('13');

  // Tab inserts too, and nested functions get their own hint.
  await cell(page, 'B2').click();
  await page.keyboard.type('=rou');
  await page.keyboard.press('Tab');
  await expect(editor(page)).toHaveValue('=ROUND(');
  await page.keyboard.type('sq');
  await suggestions(page).getByRole('option', { name: /SQRT/ }).click();
  await expect(editor(page)).toHaveValue('=ROUND(SQRT(');
  await expect(hint(page).locator('.sheet-hint-syntax')).toHaveText('SQRT(number)');
  await page.keyboard.type('2), ');
  await expect(hint(page).locator('.sheet-hint-syntax')).toHaveText('ROUND(number, digits)');
  await expect(hint(page).locator('b')).toHaveText('digits');
  await page.keyboard.type('3)');
  await page.keyboard.press('Enter');
  await expect(shownText(page, 'B2')).toHaveText('1.414');

  // Escape closes the list; a second Escape cancels the edit.
  await cell(page, 'B3').click();
  await page.keyboard.type('=ma');
  await expect(suggestions(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(suggestions(page)).toHaveCount(0);
  await expect(editor(page)).toHaveValue('=ma');
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  expect((await rawCells(page)).B3).toBeUndefined();
});

test('US-014: the formula bar gets suggestions and hints too', async ({ page }) => {
  await freshSheet(page);
  await cell(page, 'C1').click();
  const bar = page.getByLabel('Formula bar');
  await bar.click();
  await page.keyboard.type('=up');
  await expect(suggestions(page).getByRole('option')).toHaveText([/^UPPER/]);
  await page.keyboard.press('Enter');
  await expect(bar).toHaveValue('=UPPER(');
  await expect(hint(page)).toContainText('UPPER(text)');
  await page.keyboard.type('"abc")');
  await page.keyboard.press('Enter');
  await expect(shownText(page, 'C1')).toHaveText('ABC');
});

test('US-014: while typing a formula, clicking or dragging over cells inserts their reference', async ({ page }) => {
  await freshSheet(page);
  await typeInto(page, 'A1', '2');
  await typeInto(page, 'A2', '3');
  await typeInto(page, 'A3', '4');

  await cell(page, 'B1').click();
  await page.keyboard.type('=SUM(');
  await cell(page, 'A1').click();
  await expect(editor(page)).toHaveValue('=SUM(A1');
  await expect(editor(page)).toBeFocused();
  await expect(cell(page, 'A1')).toHaveClass(/point/);

  // Drag for a range.
  const a1 = (await cell(page, 'A1').boundingBox())!;
  const a3 = (await cell(page, 'A3').boundingBox())!;
  await page.mouse.move(a1.x + a1.width / 2, a1.y + a1.height / 2);
  await page.mouse.down();
  await page.mouse.move(a3.x + a3.width / 2, a3.y + a3.height / 2, { steps: 6 });
  await page.mouse.up();
  // The second press replaced the reference placed by the first.
  await expect(editor(page)).toHaveValue('=SUM(A1:A3');
  for (const k of ['A1', 'A2', 'A3']) await expect(cell(page, k)).toHaveClass(/point/);

  // Clicking again straight away replaces it.
  await cell(page, 'A2').click();
  await expect(editor(page)).toHaveValue('=SUM(A2');
  await page.keyboard.type(', ');
  await cell(page, 'A3').click();
  await expect(editor(page)).toHaveValue('=SUM(A2, A3');
  await page.keyboard.type(')');
  await page.keyboard.press('Enter');
  await expect(shownText(page, 'B1')).toHaveText('7');
  await expect(page.locator('td.point')).toHaveCount(0);

  // Where no reference can go, clicking another cell finishes the edit as before.
  await cell(page, 'B2').click();
  await page.keyboard.type('=A1');
  await cell(page, 'C3').click();
  await expect(editor(page)).toHaveCount(0);
  await expect(shownText(page, 'B2')).toHaveText('2');
  await expect(page.getByLabel('Selected cell')).toHaveText('C3');

  // From the formula bar.
  await cell(page, 'B3').click();
  const bar = page.getByLabel('Formula bar');
  await bar.click();
  await page.keyboard.type('=A1*');
  await cell(page, 'A3').click();
  await expect(bar).toHaveValue('=A1*A3');
  await expect(bar).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(shownText(page, 'B3')).toHaveText('8');
});

test('US-014: the fx button lists every function, searchable, and inserts one', async ({ page }) => {
  await freshSheet(page);
  await typeInto(page, 'A1', '16');

  await cell(page, 'C1').click();
  await page.getByRole('button', { name: 'Insert function' }).click();
  const dlg = page.getByRole('dialog', { name: 'Functions' });
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('li button')).toHaveCount(37);
  await expect(dlg.getByRole('button', { name: 'ROUND', exact: true })).toContainText(
    'ROUND(number, digits)A number rounded to a number of decimal places.=ROUND(3.14159, 2) gives 3.14'
  );
  await page.getByLabel('Search functions').fill('round');
  await expect(dlg.locator('li button')).toHaveText([/^ROUND\(/, /^ROUNDDOWN\(/, /^ROUNDUP\(/]);
  // A search on the description finds it too.
  await page.getByLabel('Search functions').fill('square root');
  await expect(dlg.locator('li button')).toHaveText([/^SQRT\(/]);
  await page.getByLabel('Search functions').fill('nothing like this');
  await expect(dlg).toContainText('No function matches.');

  // Not typing: the selected cell starts a formula with it.
  await page.getByLabel('Search functions').fill('round');
  await dlg.getByRole('button', { name: 'ROUND', exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(editor(page)).toHaveValue('=ROUND(');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('3.14159, 2)');
  await page.keyboard.press('Enter');
  expect((await rawCells(page)).C1).toBe('=ROUND(3.14159, 2)');
  await expect(shownText(page, 'C1')).toHaveText('3.14');

  // While typing: it goes in at the caret, and the edit carries on.
  await cell(page, 'C2').click();
  await page.keyboard.type('=1+');
  await page.getByRole('button', { name: 'Insert function' }).click();
  await page.getByLabel('Search functions').fill('sqrt');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue('=1+SQRT(');
  await cell(page, 'A1').click(); // and clicking a cell still places a reference
  await page.keyboard.type(')');
  await page.keyboard.press('Enter');
  await expect(shownText(page, 'C2')).toHaveText('5');

  // The function goes in at the caret, even mid-formula, and nothing is saved
  // while the list is open.
  await cell(page, 'C3').click();
  await page.keyboard.type('=(A1)*4');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft'); // caret after "="
  await page.getByRole('button', { name: 'Insert function' }).click();
  await page.getByLabel('Search functions').fill('sqrt');
  expect((await rawCells(page)).C3).toBeUndefined();
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue('=SQRT((A1)*4');
  await page.keyboard.press('End');
  await page.keyboard.type(')');
  await page.keyboard.press('Enter');
  await expect(shownText(page, 'C3')).toHaveText('8');

  // Changing a function's name keeps its bracket.
  await cell(page, 'C2').dblclick();
  await expect(editor(page)).toHaveValue('=1+SQRT(A1)');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft'); // caret after "SQ"
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('AB');
  await suggestions(page).getByRole('option', { name: /ABS/ }).click();
  await expect(editor(page)).toHaveValue('=1+ABS(A1)');
  await page.keyboard.press('Escape');

  // Escape closes the list without changing anything.
  await cell(page, 'C4').click();
  await page.getByRole('button', { name: 'Insert function' }).click();
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  expect((await rawCells(page)).C4).toBeUndefined();

  // Edit mode hides it (the grid is covered for moving the item).
  await toggleEditMode(page);
  await expect(page.getByRole('button', { name: 'Insert function' })).toBeHidden();
});
