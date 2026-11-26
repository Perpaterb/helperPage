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
      toggle: r('.theme-toggle'),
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
  // Pushed up against the theme toggle: only the two 8px bar gaps either
  // side of the (now zero-width) spacer remain.
  expect(Math.round(m.toggle.left - m.search.right)).toBe(16);

  await seedTabs(page, names(20));
  m = await measure(page);
  expect(m.tabs).toBeLessThan(20);
  expect(m.tabs).toBeGreaterThan(3);
  expect(m.search.width).toBeGreaterThanOrEqual(160);
  expect(Math.round(m.burger.width)).toBe(40);
  expect(m.scrollW).toBe(1400);
});
