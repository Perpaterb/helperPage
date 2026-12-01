import { test, expect, Page } from '@playwright/test';
import { seedTabs } from './helpers';

// Not tied to a user story: guards the top bar layout fix.
const names = (n: number) => Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 'Longer page name ' + i : 'Tab ' + i));

async function measure(page: Page) {
  return page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    return {
      tabs: document.querySelectorAll('.all-tabs .tab-btn').length,
      search: r('.search'),
      alerts: r('.topbar-alerts'),
      burger: r('.burger-btn'),
      scrollW: document.documentElement.scrollWidth
    };
  });
}

test.use({ viewport: { width: 1400, height: 600 } });

test('top bar: with few tabs, search keeps its full width and every tab shows @smoke', async ({ page }) => {
  await seedTabs(page, names(3));
  const m = await measure(page);
  expect(m.tabs).toBe(3);
  expect(Math.round(m.search.width)).toBe(420);
});

test('top bar: search slides right, then shrinks, before tabs hide', async ({ page }) => {
  await seedTabs(page, names(8));
  let m = await measure(page);
  expect(m.tabs).toBe(8);
  // Pushed up against the due dates and reminders buttons: only the two 8px
  // bar gaps either side of the (now zero-width) spacer remain.
  expect(Math.round(m.alerts.left - m.search.right)).toBe(16);

  await seedTabs(page, names(20));
  m = await measure(page);
  expect(m.tabs).toBeLessThan(20);
  expect(m.tabs).toBeGreaterThan(3);
  expect(m.search.width).toBeGreaterThanOrEqual(160);
  expect(Math.round(m.burger.width)).toBe(40);
  expect(m.scrollW).toBe(1400);
});

test('top bar: tabs still show after adding a tab and closing its Edit tab popup', async ({ page }) => {
  for (const close of ['×', 'Escape', 'Enter']) {
    await seedTabs(page, ['Home', 'Work']);
    await page.locator('.burger-btn').click();
    await page.getByRole('button', { name: '+ New tab' }).click();
    const popup = page.locator('.modal');
    await expect(popup).toBeVisible();
    // The tabs stay shown while the popup is open, and follow the new title.
    await popup.getByLabel('Title').fill('Shop');
    await expect(page.locator('.all-tabs .tab-btn')).toHaveText(['Home', 'Work', 'Shop']);
    if (close === '×') await popup.getByTitle('Close').click();
    else await popup.getByLabel('Title').press(close);
    await expect(popup).toHaveCount(0);
    await expect(page.locator('.all-tabs .tab-btn')).toHaveText(['Home', 'Work', 'Shop']);
    await expect(page.locator('.all-tabs .tab-btn.active')).toHaveText('Shop');
  }
});

test('top bar: on a phone the due dates and reminders buttons still leave room for a tab, with no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await seedTabs(page, ['Home', 'Work']);
  await expect(page.getByRole('button', { name: /^Due dates/ })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: /^Reminders/ })).toBeInViewport({ ratio: 1 });
  const m = await measure(page);
  expect(m.tabs).toBeGreaterThanOrEqual(1);
  expect(m.scrollW).toBe(390);
});
