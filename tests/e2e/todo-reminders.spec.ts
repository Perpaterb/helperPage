import { test, expect, Page, BrowserContext } from '@playwright/test';
import { addItem, openFreshBoard, setItemHeight } from './helpers';
import { at, boardAt, row, openTask, setDue, addReminder, save, entry } from './todo-due-helpers';

test.use({ timezoneId: 'UTC' });

// The bell in the top bar and its drop-down (US-022).
const bell = (page: Page) => page.getByRole('button', { name: /^Reminders/ });
const panel = (page: Page) => page.getByRole('region', { name: 'Reminders list' });
const labels = (page: Page) => panel(page).locator('.alert-row strong');
const count = (page: Page) => page.getByTestId('reminder-count');

// One task due at `time` on 1 Dec 2026 with these reminders.
async function taskWithReminders(page: Page, text: string, time: string | undefined, reminders: string[]) {
  await openTask(page, text);
  await setDue(page, 1, 'Dec', 2026, time);
  for (const r of reminders) await addReminder(page, r);
  await save(page);
}

test('US-013: add ready-made and custom reminders, remove one, and no duplicates', async ({ page }) => {
  await boardAt(page, '2026-11-01T08:00:00Z', ['Exam']);
  await openTask(page, 'Exam');

  // No due date yet: the section explains and is disabled.
  await expect(page.getByText('Set a due date to add reminders.')).toBeVisible();
  await expect(page.getByLabel('New reminder')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Add reminder' })).toBeDisabled();
  await expect(page.getByText('Reminders only go off while HelperPage is open in a browser tab.')).toBeVisible();

  await setDue(page, 1, 'Dec', 2026, '09:00');
  const options = await page.getByLabel('New reminder').locator('option').allTextContents();
  expect(options).toEqual([
    'At the due time',
    '5 minutes before',
    '15 minutes before',
    '30 minutes before',
    '1 hour before',
    '1 day before',
    '1 week before',
    'Custom…'
  ]);
  for (const o of options.slice(0, -1)) await addReminder(page, o);
  await addReminder(page, { amount: 90, unit: 'minutes' });
  await addReminder(page, { amount: 2, unit: 'weeks' });
  await addReminder(page, { amount: 3, unit: 'hours' });

  // Duplicates and nonsense are refused.
  await addReminder(page, '1 day before');
  await expect(page.locator('.field-error')).toHaveText('"1 day before" is already set.');
  await addReminder(page, { amount: 24, unit: 'hours' });
  await expect(page.locator('.field-error')).toHaveText('"1 day before" is already set.');
  await addReminder(page, { amount: 0, unit: 'days' });
  await expect(page.locator('.field-error')).toHaveText('Enter a whole number from 1 to 9999.');

  await page.getByRole('button', { name: 'Remove reminder 5 minutes before' }).click();
  // Listed from earliest to latest.
  const expected = [
    '2 weeks before',
    '1 week before',
    '1 day before',
    '3 hours before',
    '90 minutes before',
    '1 hour before',
    '30 minutes before',
    '15 minutes before',
    'At the due time'
  ];
  await expect(page.locator('.reminder-list li span')).toHaveText(expected);
  await save(page);
  expect((await entry(page, 'Exam')).reminders.map((r: any) => r.before)).toEqual([
    20160, 10080, 1440, 180, 90, 60, 30, 15, 0
  ]);
  await expect(row(page, 'Exam').locator('.todo-due')).toHaveText('⏰ 1 Dec 2026, 09:00');
});

test('US-022: a reminder that goes off opens the bell drop-down, once, with Mark done and Dismiss @smoke', async ({ page }) => {
  await boardAt(page, '2026-12-01T10:00:00Z', ['Pick up kids']);
  await taskWithReminders(page, 'Pick up kids', '12:00', ['1 hour before', 'At the due time']);
  // The bell is always there, even before anything goes off.
  await expect(bell(page)).toBeVisible();
  await expect(count(page)).toHaveCount(0);

  await page.clock.runFor('58:00'); // 10:58
  await expect(panel(page)).toHaveCount(0);
  await page.clock.runFor('03:00'); // 11:01
  await expect(panel(page)).toBeVisible();
  await expect(page.locator('.modal-backdrop')).toHaveCount(0);
  await expect(labels(page)).toHaveText(['1st reminder for Home/To-do/Pick up kids']);
  await expect(panel(page)).toContainText('Went off 1 Dec 2026, 11:00');
  await expect(panel(page)).toContainText('Due 1 Dec 2026, 12:00');
  await expect(panel(page).locator('.reminder-missed')).toHaveCount(0);
  await expect(count(page)).toHaveText('1');
  await panel(page).getByRole('button', { name: 'Dismiss: 1st reminder for Home/To-do/Pick up kids' }).click();
  await expect(panel(page).locator('.alert-row')).toHaveCount(0);
  await expect(panel(page)).toContainText('No reminders');
  await expect(count(page)).toHaveCount(0);

  // It doesn't come back after a reload.
  await page.reload();
  await expect(page.locator('.todo-row')).toHaveCount(1);
  await page.clock.runFor('10:00');
  await expect(panel(page)).toHaveCount(0);
  await bell(page).click();
  await expect(panel(page)).toContainText('No reminders');
  await bell(page).click();
  await expect(panel(page)).toHaveCount(0);

  // The second one, at the due time. Mark done ticks the task.
  await page.clock.runFor('50:00'); // 12:01
  await expect(labels(page)).toHaveText(['2nd reminder for Home/To-do/Pick up kids']);
  await panel(page).getByRole('button', { name: 'Mark done: 2nd reminder for Home/To-do/Pick up kids' }).click();
  await expect(panel(page).locator('.alert-row')).toHaveCount(0);
  await expect(row(page, 'Pick up kids')).toHaveClass(/done/);
  expect((await entry(page, 'Pick up kids')).done).toBe(true);
  // ...and the list's Undo reverses it.
  await page.locator('.item-todo').getByRole('button', { name: 'Undo' }).click();
  await expect(row(page, 'Pick up kids')).not.toHaveClass(/done/);
});

test('US-022: every reminder that went off is listed, oldest first and numbered per task; done tasks stay quiet; the list survives a reload', async ({ page }) => {
  await boardAt(page, '2026-12-01T08:00:00Z', ['Gym', 'Lunch', 'Already done']);
  await taskWithReminders(page, 'Gym', '09:00', ['30 minutes before', '15 minutes before']);
  await taskWithReminders(page, 'Lunch', '09:00', ['15 minutes before']);
  await taskWithReminders(page, 'Already done', '09:00', ['15 minutes before']);
  await row(page, 'Already done').getByRole('checkbox').check();

  await page.clock.runFor('46:00'); // 08:46
  await expect(labels(page)).toHaveText([
    '1st reminder for Home/To-do/Gym',
    '2nd reminder for Home/To-do/Gym',
    'Reminder for Home/To-do/Lunch'
  ]);
  await expect(count(page)).toHaveText('3');
  await panel(page).getByRole('button', { name: 'Dismiss: 1st reminder for Home/To-do/Gym' }).click();
  await expect(labels(page)).toHaveText(['2nd reminder for Home/To-do/Gym', 'Reminder for Home/To-do/Lunch']);

  // Closing the drop-down keeps what's in it.
  await panel(page).getByTitle('Close').click();
  await expect(panel(page)).toHaveCount(0);
  await expect(count(page)).toHaveText('2');
  await page.reload();
  await expect(count(page)).toHaveText('2');
  await bell(page).click();
  await expect(labels(page)).toHaveText(['2nd reminder for Home/To-do/Gym', 'Reminder for Home/To-do/Lunch']);
  // Ticking the task on the board takes its reminders off the list.
  await row(page, 'Gym').getByRole('checkbox').check();
  await bell(page).click();
  await expect(labels(page)).toHaveText(['Reminder for Home/To-do/Lunch']);
});

test('US-022: a reminder going off never takes the cursor; a click elsewhere closes the drop-down and still does its job', async ({ page }) => {
  await boardAt(page, '2026-12-01T10:00:00Z', ['Call mum', 'Buy bread']);
  await taskWithReminders(page, 'Call mum', '10:30', ['15 minutes before']);

  const input = page.getByPlaceholder('Add task…');
  await input.click();
  await input.pressSequentially('Half way');
  await page.clock.runFor('16:00'); // 10:16
  await expect(panel(page)).toBeVisible();
  // Still typing into the same box.
  await expect(input).toBeFocused();
  await page.keyboard.type(' through');
  await expect(input).toHaveValue('Half way through');

  // Ticking a task closes the drop-down and ticks the task.
  await row(page, 'Buy bread').getByRole('checkbox').click();
  await expect(panel(page)).toHaveCount(0);
  await expect(row(page, 'Buy bread')).toHaveClass(/done/);
  await expect(count(page)).toHaveText('1');
});

test('US-013: reminders that came due while the page was closed show as missed on the next open', async ({ page }) => {
  await boardAt(page, '2026-12-01T10:00:00Z', ['Water plants']);
  // No time, so reminders count back from 09:00 on the due day.
  await openTask(page, 'Water plants');
  await setDue(page, 2, 'Dec', 2026);
  await addReminder(page, 'At the due time');
  await expect(page.getByText('No time is set, so reminders count back from 09:00 on the due day.')).toBeVisible();
  await save(page);

  await page.goto('about:blank');
  await page.clock.setSystemTime(at('2026-12-02T15:00:00Z'));
  await page.goto('./');
  await expect(panel(page)).toBeVisible();
  await expect(labels(page)).toHaveText(['Reminder for Home/To-do/Water plants']);
  await expect(panel(page).locator('.reminder-missed')).toHaveText('Missed');
  await expect(panel(page)).toContainText('Went off 2 Dec 2026, 09:00');
  await expect(panel(page)).toContainText('Due 2 Dec 2026');
});

test('US-013: the 09:00 rule and a moved due date: reminders go off again for the new date', async ({ page }) => {
  await boardAt(page, '2026-12-01T07:00:00Z', ['Report']);
  await taskWithReminders(page, 'Report', undefined, ['1 hour before']);

  await page.clock.runFor('59:00'); // 07:59
  await expect(panel(page)).toHaveCount(0);
  await page.clock.runFor('02:00'); // 08:01, an hour before 09:00
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('button', { name: 'Dismiss: Reminder for Home/To-do/Report' }).click();
  await panel(page).getByTitle('Close').click();

  await openTask(page, 'Report');
  await setDue(page, 2, 'Dec', 2026, '08:30');
  await save(page);
  await page.clock.runFor('23:00:00'); // 07:01 on 2 Dec
  await expect(panel(page)).toHaveCount(0);
  await page.clock.runFor('30:00'); // 07:31
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toContainText('Due 2 Dec 2026, 08:30');
});

// The operating system's notification can't be seen from a test, so the
// browser's Notification API is replaced with a recorder, and page visibility
// is controlled from the test.
async function fakeNotifications(target: Page | BrowserContext) {
  await target.addInitScript(() => {
    const w = window as any;
    w.__shown = [];
    w.__hidden = false;
    let perm: NotificationPermission = 'default';
    class FakeNotification {
      onclick: any = null;
      constructor(title: string, opts: any) {
        w.__shown.push({ title, body: opts?.body });
      }
      close() {}
      static get permission() {
        return perm;
      }
      static async requestPermission() {
        perm = 'granted';
        return perm;
      }
    }
    w.Notification = FakeNotification;
    Object.defineProperty(document, 'visibilityState', { get: () => (w.__hidden ? 'hidden' : 'visible') });
  });
}

const hide = (page: Page) =>
  page.evaluate(() => {
    (window as any).__hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
  });

test('US-013: with two browser tabs open, each reminder goes off in only one of them; both bells list it', async ({ context }) => {
  await fakeNotifications(context);
  await context.clock.install({ time: at('2026-12-01T10:00:00Z') });
  const a = await context.newPage();
  await openFreshBoard(a);
  await addItem(a, /To-do/);
  await setItemHeight(a, 'todo', 8);
  for (const t of ['One', 'Two']) {
    await a.getByPlaceholder('Add task…').fill(t);
    await a.getByPlaceholder('Add task…').press('Enter');
  }
  await openTask(a, 'One');
  await a.getByRole('button', { name: 'Allow system notifications' }).click();
  await a.getByRole('button', { name: 'Cancel' }).click();
  await taskWithReminders(a, 'One', '10:30', ['15 minutes before']);
  await taskWithReminders(a, 'Two', '10:30', ['5 minutes before']);

  const b = await context.newPage();
  await b.goto('./');
  await expect(b.locator('.todo-row')).toHaveCount(2);
  await b.evaluate(() => (window as any).Notification.requestPermission());
  await hide(a);
  await hide(b);

  await context.clock.runFor('40:00');
  const sent = async () => {
    const out: string[] = [];
    for (const p of [a, b]) out.push(...(await p.evaluate(() => (window as any).__shown.map((n: any) => n.title))));
    return out.sort();
  };
  await expect.poll(sent).toEqual(['Reminder: One', 'Reminder: Two']);
  // Give the other tab a further minute of checks: still only one of each.
  await context.clock.runFor('01:00');
  expect(await sent()).toEqual(['Reminder: One', 'Reminder: Two']);
  // Both tabs list both, and a dismissal in one shows in the other.
  for (const p of [a, b]) await expect(count(p)).toHaveText('2');
  if (!(await panel(a).isVisible())) await bell(a).click();
  await panel(a).getByRole('button', { name: 'Dismiss: Reminder for Home/To-do/One' }).click();
  await expect(count(b)).toHaveText('1');
});

test('US-013: once allowed, a reminder also sends a system notification when the tab is not in view', async ({ page }) => {
  await fakeNotifications(page);
  await boardAt(page, '2026-12-01T10:00:00Z', ['Meeting', 'Standup']);
  await openTask(page, 'Meeting');
  await page.getByRole('button', { name: 'Allow system notifications' }).click();
  await expect(page.getByText('System notifications are on.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await taskWithReminders(page, 'Meeting', '11:00', ['30 minutes before']);
  await taskWithReminders(page, 'Standup', '12:00', ['30 minutes before']);

  // In view: the drop-down only.
  await page.clock.runFor('31:00'); // 10:31
  await expect(panel(page)).toContainText('Meeting');
  expect(await page.evaluate(() => (window as any).__shown)).toEqual([]);
  await panel(page).getByRole('button', { name: 'Dismiss: Reminder for Home/To-do/Meeting' }).click();

  // Not in view: the drop-down waits for you and a system notification goes out.
  await hide(page);
  await page.clock.runFor('01:00:00'); // 11:31
  await expect.poll(() => page.evaluate(() => (window as any).__shown)).toEqual([
    { title: 'Reminder: Standup', body: 'Due 1 Dec 2026, 12:00. Home/To-do/Standup' }
  ]);
  await expect(panel(page)).toContainText('Standup');
});
