import { Page, Locator, expect } from '@playwright/test';
import { openFreshBoard, toggleEditMode, itemsOfType } from './helpers';

// A fresh board with one spreadsheet, added through the Add Item popup.
export async function freshSheet(page: Page) {
  await openFreshBoard(page);
  await toggleEditMode(page);
  await page.locator('.plus-cell').first().click();
  await page.getByRole('button', { name: /Spreadsheet/ }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await toggleEditMode(page);
  await expect(page.locator('.item.edit')).toHaveCount(0);
  await expect(page.locator('.item-sheet-grid')).toHaveCount(1);
}

export const cell = (scope: Page | Locator, key: string) => scope.locator(`[data-cell="${key}"]`);

// Click a cell and type into it the way a person does: typing replaces it.
export async function typeInto(page: Page, key: string, text: string) {
  await cell(page, key).click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

export async function rawCells(page: Page): Promise<Record<string, string>> {
  return (await itemsOfType(page, 'sheet'))[0].data.cells;
}

export const shownText = (page: Page, key: string) => cell(page, key).locator('.sheet-cell-text');
