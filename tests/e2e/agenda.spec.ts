import { test, expect, Page } from '@playwright/test';
import { STORAGE_KEY, openFreshBoard, savedState } from './helpers';

test.use({ timezoneId: 'UTC' });

const at = (iso: string) => new Date(iso).getTime();
const calendar = (page: Page) => page.getByRole('button', { name: /^Due dates/ });
const bell = (page: Page) => page.getByRole('button', { name: /^Reminders/ });
const duePanel = (page: Page) => page.getByRole('region', { name: 'Due dates list' });
const remPanel = (page: Page) => page.getByRole('region', { name: 'Reminders list' });

type Task = { text: string; due?: string; done?: boolean; reminders?: number[] };

// Two tabs, each with a to-do list. Wednesday 2 Dec 2026, 10:00 on the page.
async function agendaBoard(page: Page, home: Task[], work: Task[]) {
  await page.clock.install({ time: at('2026-12-02T10:00:00Z') });
  const list = (tab: string, id: string, title: string, tasks: Task[]) => ({
    id,
    type: 'todo',
    parentId: tab,
    layouts: { 12: { x: 0, y: 0, w: 6, h: 10 } },
    data: {
      title,
      entries: tasks.map((t, i) => ({
        id: `${id}_e${i}`,
        text: t.text,
        done: !!t.done,
        ...(t.due ? { due: t.due } : {}),
        ...(t.reminders ? { reminders: t.reminders.map((before, n) => ({ id: `r${n}`, before })) } : {})
      }))
    }
  });
  const state = {
    tabs: [
      { id: 'tab_home', title: 'Home' },
      { id: 'tab_work', title: 'Work' }
    ],
    items: { l_home: list('tab_home', 'l_home', 'Chores', home), l_work: list('tab_work', 'l_work', 'Jobs', work) },
    childOrder: { tab_home: ['l_home'], tab_work: ['l_work'] },
    activeTab: 'tab_home',
    darkMode: false,
    editMode: false,
    version: 1
  };
  await page.goto('./');
  await page.evaluate(([k, s]) => {
    localStorage.clear();
    localStorage.setItem(k, s);
  }, [STORAGE_KEY, JSON.stringify(state)]);
  await page.reload();
  await expect(page.locator('.top-bar')).toBeVisible();
}

const sectionRows = (page: Page) =>
  duePanel(page).evaluate(el =>
    Array.from(el.querySelectorAll('section')).map(s => [
      s.querySelector('h4')!.textContent,
      ...Array.from(s.querySelectorAll('.alert-row')).map(
        r => r.querySelector('strong')!.textContent + ' | ' + r.querySelector('.alert-due')!.textContent
      )
    ])
  );

test('US-023: every task with a due date, by date, under headings that only show when used @smoke', async ({ page }) => {
  await agendaBoard(
    page,
    [
      { text: 'Pay rent', due: '2026-12-01' },
      { text: 'Dentist', due: '2026-12-02T15:00' },
      { text: 'Water plants', due: '2026-12-02' },
      { text: 'Market', due: '2026-12-06' },
      { text: 'Party', due: '2026-12-31T23:00' },
      { text: 'Old thing', due: '2026-11-20', done: true },
      { text: 'Milk' }
    ],
    [
      { text: 'Call bank', due: '2026-12-02T09:00' },
      { text: 'Gym', due: '2026-12-03T08:00' },
      { text: 'Haircut', due: '2026-12-07' },
      { text: 'New year', due: '2027-01-01' }
    ]
  );
  // Both buttons are always there; the calendar counts what's overdue.
  await expect(bell(page)).toBeVisible();
  await expect(page.getByTestId('due-count')).toHaveText('2');
  await calendar(page).click();
  await expect(page.locator('.modal-backdrop')).toHaveCount(0);
  expect(await sectionRows(page)).toEqual([
    ['Overdue', 'Home/Chores/Pay rent | 1 Dec 2026', 'Work/Jobs/Call bank | 2 Dec 2026, 09:00'],
    ['Today', 'Home/Chores/Water plants | 2 Dec 2026', 'Home/Chores/Dentist | 2 Dec 2026, 15:00'],
    ['Tomorrow', 'Work/Jobs/Gym | 3 Dec 2026, 08:00'],
    ['This week', 'Home/Chores/Market | 6 Dec 2026'],
    ['This month', 'Work/Jobs/Haircut | 7 Dec 2026', 'Home/Chores/Party | 31 Dec 2026, 23:00'],
    ['Later', 'Work/Jobs/New year | 1 Jan 2027']
  ]);
  // Overdue is shown in red.
  const red = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--overdue').trim());
  expect(red).toBe('#dc2626');
  await expect(duePanel(page).locator('section.overdue .alert-due').first()).toHaveCSS('color', 'rgb(220, 38, 38)');
  await expect(duePanel(page).locator('section:not(.overdue) .alert-due').first()).not.toHaveCSS('color', 'rgb(220, 38, 38)');

  // Mark done from the list: the task is ticked on the board, and an emptied heading goes.
  await duePanel(page).getByRole('button', { name: 'Mark done: Work/Jobs/Gym' }).click();
  expect((await sectionRows(page)).map(s => s[0])).toEqual(['Overdue', 'Today', 'This week', 'This month', 'Later']);
  const gym = (await savedState(page)).items.l_work.data.entries.find((e: any) => e.text === 'Gym');
  expect(gym.done).toBe(true);
  await duePanel(page).getByRole('button', { name: 'Mark done: Home/Chores/Pay rent' }).click();
  await expect(page.getByTestId('due-count')).toHaveText('1');
});

test('US-023: clicking a row goes to the task: its tab, scrolled into view and highlighted', async ({ page }) => {
  const many: Task[] = Array.from({ length: 30 }, (_, i) => ({ text: `Filler ${i}` }));
  await agendaBoard(page, [{ text: 'Pay rent', due: '2026-12-05' }], [...many, { text: 'Call bank', due: '2026-12-04T09:00' }]);
  // A search that hides the list is cleared on the way.
  await page.getByPlaceholder('Search items').fill('nothing matches this');
  await calendar(page).click();
  await duePanel(page).getByRole('button', { name: 'Show Work/Jobs/Call bank' }).click();
  await expect(duePanel(page)).toHaveCount(0);
  await expect(page.locator('.all-tabs .tab-btn.active')).toHaveText('Work');
  await expect(page.getByPlaceholder('Search items')).toHaveValue('');
  const target = page.locator('[data-entry-id="l_work_e30"]');
  await expect(target).toHaveClass(/todo-flash/);
  await expect(target).toBeInViewport();
  // The highlight fades.
  await page.clock.runFor(3000);
  await expect(target).not.toHaveClass(/todo-flash/);

  // From the keyboard too.
  await calendar(page).click();
  await duePanel(page).getByRole('button', { name: 'Show Home/Chores/Pay rent' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.all-tabs .tab-btn.active')).toHaveText('Home');
  await expect(page.locator('[data-entry-id="l_home_e0"]')).toHaveClass(/todo-flash/);
});

test('US-022 and US-023: empty drop-downs say so; only one opens at a time; × and Escape close them', async ({ page }) => {
  await openFreshBoard(page);
  await calendar(page).click();
  await expect(duePanel(page)).toContainText('No due dates');
  await expect(page.getByTestId('due-count')).toHaveCount(0);
  await bell(page).click();
  await expect(remPanel(page)).toContainText('No reminders');
  await expect(duePanel(page)).toHaveCount(0);
  await calendar(page).click();
  await expect(remPanel(page)).toHaveCount(0);
  await expect(duePanel(page)).toBeVisible();
  await duePanel(page).getByTitle('Close').click();
  await expect(duePanel(page)).toHaveCount(0);
  await bell(page).click();
  await remPanel(page).getByTitle('Close').focus();
  await page.keyboard.press('Escape');
  await expect(remPanel(page)).toHaveCount(0);
});

test('US-022: a reminder going off while the due dates list is open swaps it for the reminders', async ({ page }) => {
  await agendaBoard(page, [{ text: 'Standup', due: '2026-12-02T10:05', reminders: [0] }], []);
  await calendar(page).click();
  await expect(duePanel(page)).toContainText('Home/Chores/Standup');
  await page.clock.runFor('06:00');
  await expect(remPanel(page)).toBeVisible();
  await expect(duePanel(page)).toHaveCount(0);
  await expect(remPanel(page).locator('.alert-row strong')).toHaveText(['Reminder for Home/Chores/Standup']);
  // Clicking a reminder goes to its task too.
  await remPanel(page).getByRole('button', { name: 'Show Reminder for Home/Chores/Standup' }).click();
  await expect(page.locator('[data-entry-id="l_home_e0"]')).toHaveClass(/todo-flash/);
});
