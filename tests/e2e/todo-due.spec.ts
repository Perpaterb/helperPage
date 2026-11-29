import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import { toggleEditMode, STORAGE_KEY } from './helpers';
import { boardAt, row, openTask, setDue, addReminder, save, entry } from './todo-due-helpers';

test.use({ timezoneId: 'UTC' });

test('US-012: the edit button sets text and a due date, shown as DD MMM YYYY @smoke', async ({ page }) => {
  await boardAt(page, '2026-06-01T08:00:00Z', ['Pay rent', 'Buy milk']);
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(2);

  await openTask(page, 'Pay rent');
  await page.getByLabel('Task').fill('Pay the rent');
  await setDue(page, 28, 'Jun', 2026, '14:30');
  await save(page);

  await expect(row(page, 'Pay the rent').locator('.todo-due')).toHaveText('28 Jun 2026, 14:30');
  expect((await entry(page, 'Pay the rent')).due).toBe('2026-06-28T14:30');

  // A date with no time.
  await openTask(page, 'Buy milk');
  await setDue(page, 3, 'Jul', 2026);
  await save(page);
  await expect(row(page, 'Buy milk').locator('.todo-due')).toHaveText('3 Jul 2026');
  expect((await entry(page, 'Buy milk')).due).toBe('2026-07-03');

  // Clearing it.
  await openTask(page, 'Buy milk');
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await save(page);
  await expect(row(page, 'Buy milk').locator('.todo-due')).toHaveCount(0);
  expect((await entry(page, 'Buy milk')).due).toBeUndefined();

  // Cancel leaves the task alone.
  await openTask(page, 'Pay the rent');
  await setDue(page, 1, 'Aug', 2026);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(row(page, 'Pay the rent').locator('.todo-due')).toHaveText('28 Jun 2026, 14:30');

  // Edit mode hides the edit buttons (it's for moving the item).
  await toggleEditMode(page);
  await expect(page.getByRole('button', { name: /^Edit Pay/ })).toHaveCount(0);
});

test.describe('in a US English browser', () => {
  test.use({ locale: 'en-US', timezoneId: 'UTC' });

  test('US-012: the date picker is Day, Month by name, Year, never a native US-format control', async ({ page }) => {
    await boardAt(page, '2027-01-10T08:00:00Z', ['Task']);
    await openTask(page, 'Task');
    await page.getByRole('button', { name: 'Set a due date' }).click();

    await expect(page.locator('.modal input[type="date"], .modal input[type="datetime-local"]')).toHaveCount(0);
    // Today, in field order Day, Month, Year.
    const labels = await page.locator('.modal .due-row').first().locator('select').evaluateAll(els =>
      els.map(e => e.getAttribute('aria-label'))
    );
    expect(labels).toEqual(['Day', 'Month', 'Year']);
    await expect(page.getByLabel('Day', { exact: true })).toHaveValue('10');
    await expect(page.getByLabel('Month', { exact: true }).locator('option:checked')).toHaveText('Jan');
    const months = await page.getByLabel('Month', { exact: true }).locator('option').allTextContents();
    expect(months).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);

    // 31 Mar, then February: the day becomes the last day of February.
    await setDue(page, 31, 'Mar', 2027);
    await page.getByLabel('Month', { exact: true }).selectOption({ label: 'Feb' });
    await expect(page.getByLabel('Day', { exact: true })).toHaveValue('28');
    await page.getByLabel('Year', { exact: true }).selectOption('2028');
    await expect(page.getByLabel('Day', { exact: true }).locator('option')).toHaveCount(29);
    await expect(page.locator('.modal .muted', { hasText: /^Due / })).toHaveText('Due 28 Feb 2028');
    await save(page);
    await expect(row(page, 'Task').locator('.todo-due')).toHaveText('28 Feb 2028');
  });
});

const isRed = (page: import('@playwright/test').Page, text: string) =>
  row(page, text).evaluate(el => el.classList.contains('overdue'));

test('US-012: a task turns red the moment it is overdue, without a reload, and ticking it clears the red', async ({ page }) => {
  await boardAt(page, '2026-12-01T10:00:00Z', ['Call plumber', 'Bin night']);
  await openTask(page, 'Call plumber');
  await setDue(page, 1, 'Dec', 2026, '10:30');
  await save(page);
  await openTask(page, 'Bin night');
  await setDue(page, 1, 'Dec', 2026);
  await save(page);

  expect(await isRed(page, 'Call plumber')).toBe(false);
  await page.clock.runFor('29:00');
  expect(await isRed(page, 'Call plumber')).toBe(false);
  await page.clock.runFor('02:00');
  await expect.poll(() => isRed(page, 'Call plumber')).toBe(true);
  // It really is drawn red, not just tagged.
  const colour = await row(page, 'Call plumber').locator('.todo-text').evaluate(el => getComputedStyle(el).color);
  expect(colour).toBe('rgb(220, 38, 38)');

  // A date with no time is overdue from the start of the next day.
  await page.clock.runFor('13:28:00'); // 23:59 on 1 Dec
  expect(await isRed(page, 'Bin night')).toBe(false);
  await page.clock.runFor('02:00'); // 00:01 on 2 Dec
  await expect.poll(() => isRed(page, 'Bin night')).toBe(true);

  await row(page, 'Call plumber').getByRole('checkbox').check();
  await expect.poll(() => isRed(page, 'Call plumber')).toBe(false);
  await expect(row(page, 'Call plumber')).toHaveClass(/done/);

  // Still red after a reload, for the one not done.
  await page.reload();
  await expect.poll(() => isRed(page, 'Bin night')).toBe(true);
  expect(await isRed(page, 'Call plumber')).toBe(false);
});

test('US-012: due date and reminder changes are undo steps', async ({ page }) => {
  await boardAt(page, '2026-12-01T10:00:00Z', ['Dentist']);
  await openTask(page, 'Dentist');
  await setDue(page, 5, 'Dec', 2026, '09:00');
  await save(page);
  await openTask(page, 'Dentist');
  await addReminder(page, '1 day before');
  await save(page);
  await openTask(page, 'Dentist');
  await setDue(page, 6, 'Dec', 2026, '09:00');
  await save(page);
  expect(await entry(page, 'Dentist')).toMatchObject({ due: '2026-12-06T09:00' });

  // Ctrl+Z inside the popup belongs to the text box, not the list behind it.
  await openTask(page, 'Dentist');
  await page.getByLabel('Task').press('ControlOrMeta+z');
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(await entry(page, 'Dentist')).toMatchObject({ due: '2026-12-06T09:00' });

  const undo = page.locator('.item-todo').getByRole('button', { name: 'Undo' });
  await undo.click();
  await expect(row(page, 'Dentist').locator('.todo-due')).toContainText('5 Dec 2026, 09:00');
  expect((await entry(page, 'Dentist')).reminders).toHaveLength(1);
  await undo.click();
  await expect.poll(async () => (await entry(page, 'Dentist')).reminders).toBeUndefined();
  await undo.click();
  await expect(row(page, 'Dentist').locator('.todo-due')).toHaveCount(0);
  expect((await entry(page, 'Dentist')).due).toBeUndefined();
});

test('US-012: due dates and reminders survive a reload and an Export then Import', async ({ page }) => {
  await boardAt(page, '2026-12-01T10:00:00Z', ['Renew licence']);
  await openTask(page, 'Renew licence');
  await setDue(page, 20, 'Jan', 2027, '17:45');
  await addReminder(page, '1 week before');
  await addReminder(page, { amount: 3, unit: 'days' });
  await save(page);
  const saved = await entry(page, 'Renew licence');
  expect(saved.due).toBe('2027-01-20T17:45');
  expect(saved.reminders.map((r: any) => r.before)).toEqual([10080, 4320]);

  const check = async () => {
    await expect(row(page, 'Renew licence').locator('.todo-due')).toHaveText('⏰ 20 Jan 2027, 17:45');
    await openTask(page, 'Renew licence');
    await expect(page.locator('.reminder-list li')).toHaveText(['1 week before×', '3 days before×']);
    await page.getByRole('button', { name: 'Cancel' }).click();
  };
  await page.reload();
  await check();

  await page.locator('.burger-btn').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export JSON' }).click()
  ]);
  const file = await download.path();
  const exported = JSON.parse(readFileSync(file!, 'utf8'));
  const todo = (Object.values(exported.items) as any[]).find(i => i.type === 'todo');
  expect(todo.data.entries[0]).toEqual(saved);

  await page.evaluate(k => localStorage.removeItem(k), STORAGE_KEY);
  await page.reload();
  await expect(page.locator('.todo-row')).toHaveCount(0);
  await page.locator('.burger-btn').click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: /Import JSON/ }).click()
  ]);
  await chooser.setFiles(file!);
  await check();
});
