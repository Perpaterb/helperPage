import { Page, expect } from '@playwright/test';
import { addItem, itemsOfType, openFreshBoard, setItemHeight } from './helpers';

// Times in these tests are written in UTC and the browser runs in UTC
// (test.use({ timezoneId: 'UTC' })), so '2026-12-01T10:00:00Z' is 10:00 on the page.
export const at = (iso: string) => new Date(iso).getTime();

// A fresh board on a faked clock, with one to-do list holding these tasks.
export async function boardAt(page: Page, iso: string, tasks: string[]) {
  await page.clock.install({ time: at(iso) });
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

export const row = (page: Page, text: string) => page.locator('.todo-row', { hasText: text });
export const popup = (page: Page) => page.locator('.modal');

export async function openTask(page: Page, text: string) {
  await page.getByRole('button', { name: `Edit ${text}` }).click();
  await expect(page.getByRole('heading', { name: 'Edit task' })).toBeVisible();
}

// Sets the due date in the open task popup. month is the short name, e.g. 'Jun'.
export async function setDue(page: Page, d: number, month: string, y: number, time?: string) {
  const set = page.getByRole('button', { name: 'Set a due date' });
  if (await set.isVisible()) await set.click();
  await page.getByLabel('Year', { exact: true }).selectOption(String(y));
  await page.getByLabel('Month', { exact: true }).selectOption({ label: month });
  await page.getByLabel('Day', { exact: true }).selectOption(String(d));
  const timeBox = page.getByLabel('Add a time');
  if (time) {
    await timeBox.check();
    const [h, m] = time.split(':');
    await page.getByLabel('Hour', { exact: true }).selectOption({ label: h });
    await page.getByLabel('Minute', { exact: true }).selectOption({ label: m });
  } else {
    await timeBox.uncheck();
  }
}

// Adds a reminder in the open task popup: a ready-made label such as
// '15 minutes before', or { amount, unit } for a custom one.
export async function addReminder(page: Page, r: string | { amount: number; unit: string }) {
  const sel = page.getByLabel('New reminder');
  if (typeof r === 'string') {
    await sel.selectOption({ label: r });
  } else {
    await sel.selectOption({ label: 'Custom…' });
    await page.getByLabel('Custom amount').fill(String(r.amount));
    await page.getByLabel('Custom unit').selectOption(r.unit);
  }
  await page.getByRole('button', { name: 'Add reminder' }).click();
}

export async function save(page: Page) {
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Edit task' })).toHaveCount(0);
}

export async function entry(page: Page, text: string) {
  const todo = (await itemsOfType(page, 'todo'))[0];
  return todo.data.entries.find((e: any) => e.text === text);
}
