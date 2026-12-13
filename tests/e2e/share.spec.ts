import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { decryptRow, deriveKeys, deriveShareKeys, newShareCode } from '../../src/sync/crypto';
import { boardOf, deleteSyncedCopy, goOffline, goOnline, linkByTyping, newBrowser, openWith, turnOnSync, settled, refocus } from './sync-helpers';
import { savedState } from './helpers';
import {
  badChecksum,
  cleanup,
  codeShown,
  dialog,
  inStep,
  joinTab,
  manage,
  openJoin,
  openTabPopup,
  rpc,
  shareTab,
  sharedIcon,
  tabButton,
  tasksOnTab,
  vaultRows
} from './share-helpers';

// Shared tabs (US-024 to US-028) sync through a real Supabase project: the
// live one when testing production. Every test deletes the vaults it made.
test.describe.configure({ timeout: 120_000 });

async function addTaskTo(page: Page, listTitle: string, text: string) {
  const input = page.locator('.item-todo', { hasText: listTitle }).getByPlaceholder('Add task…');
  await input.fill(text);
  await input.press('Enter');
}

// A second person's board: same shape as boardOf, with their own IDs.
function theirBoard(tabs: Record<string, string[]>) {
  return JSON.parse(JSON.stringify(boardOf(tabs)).replace(/"(tab_t|i_list|e)(\d)/g, '"$1b$2'));
}

// Two browsers sharing the "Work" tab: A shared it, B joined it.
async function twoSharing(page: Page, browser: any) {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const code = await shareTab(page, 'Work');
  const b = await newBrowser(browser);
  await openWith(b.page, theirBoard({ Mine: ['Walk dog'] }));
  await joinTab(b.page, code);
  await inStep(b.page, 'Work');
  return { code, b };
}

test('US-024: sharing a tab warns about giving up control, then shows a 10 word code, link and QR code @smoke', async ({ page }) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const saves: string[] = [];
  page.on('request', r => r.url().includes('/rpc/hp_save') && saves.push(r.url()));

  await openTabPopup(page, 'Work');
  await page.getByRole('button', { name: 'Share this tab…' }).click();
  const warning = page.getByRole('alert');
  await expect(warning).toContainText("You're giving up control of this tab.");
  await expect(warning).toContainText('change its code, or delete it for everyone. There is no owner');
  await expect(dialog(page)).toContainText('Board sync isn\'t needed.');
  // Nothing is uploaded before it's confirmed; Cancel leaves the tab unshared.
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(saves).toHaveLength(0);
  await expect(sharedIcon(page, 'Work')).toHaveCount(0);

  await openTabPopup(page, 'Work');
  await page.getByRole('button', { name: 'Share this tab…' }).click();
  await page.getByRole('button', { name: 'I understand, share it' }).click();
  await expect(page.getByRole('heading', { name: 'Tab shared' })).toBeVisible({ timeout: 15_000 });
  const words = await codeShown(page);
  expect(words).toHaveLength(10);
  for (const w of words) expect(wordlist).toContain(w);
  const code = words.join(' ');

  const link = await dialog(page).getByLabel('Link to the shared tab').inputValue();
  expect(link).toMatch(/#tab=[a-z]+(-[a-z]+){9}$/);
  expect(link.split('#tab=')[1].split('-')).toEqual(words);
  const shot = await page.getByRole('img', { name: 'QR code for the shared tab' }).screenshot();
  const png = PNG.sync.read(shot);
  expect(jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data).toBe(link);

  await page.getByRole('button', { name: 'Done' }).click();
  // The shared icon sits at the right of the tab's name; only Work has one.
  await inStep(page, 'Work');
  await expect(sharedIcon(page, 'Home')).toHaveCount(0);
  const nameBox = await tabButton(page, 'Work').evaluate(el => {
    const r = document.createRange();
    r.selectNodeContents(el.firstChild!);
    return r.getBoundingClientRect().right;
  });
  const iconBox = await sharedIcon(page, 'Work').boundingBox();
  expect(iconBox!.x).toBeGreaterThanOrEqual(nameBox);
  // Without board sync: no board status, and the board code was never made.
  await expect(page.getByRole('status', { name: 'Sync status' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('helperpage.sync.v1'))).toBeNull();

  // "Show code" shows it again.
  await manage(page, 'Work');
  await page.getByRole('button', { name: 'Show code' }).click();
  expect(await codeShown(page)).toEqual(words);
  await cleanup(code);
});

test('US-025: joining checks the words, names the tab and refuses a tab already on the board', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const code = await shareTab(page, 'Work');
  const b = await newBrowser(browser);
  await openWith(b.page, theirBoard({ Mine: ['Walk dog'], Other: [] }));

  await openJoin(b.page);
  const box = dialog(b.page).getByLabel('Shared tab code');
  const next = dialog(b.page).getByRole('button', { name: 'Next' });
  await box.fill('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
  await next.click();
  await expect(dialog(b.page)).toContainText("That's a 12 word board sync code. A shared tab code is 10 words.");
  const words = code.split(' ');
  await box.fill([...words.slice(0, 9), 'notaword'].join(' '));
  await next.click();
  await expect(dialog(b.page)).toContainText('Not a code word: notaword.');
  await box.fill(badChecksum(code, wordlist));
  await next.click();
  await expect(dialog(b.page)).toContainText("Those words don't make a valid code.");
  await box.fill(words.slice(0, 9).join(' '));
  await next.click();
  await expect(dialog(b.page)).toContainText('A shared tab code is 10 words; this has 9.');

  // Upper case and hyphens are fine. The sharer's name is suggested; mine is kept.
  await box.fill(words.join('-').toUpperCase());
  await next.click();
  await expect(dialog(b.page).getByLabel('Tab name')).toHaveValue('Work', { timeout: 15_000 });
  await dialog(b.page).getByLabel('Tab name').fill('Team jobs');
  await dialog(b.page).getByRole('button', { name: 'Add tab' }).click();
  await expect(dialog(b.page)).toHaveCount(0);
  const s = await savedState(b.page);
  expect(s.tabs.map((t: any) => t.title)).toEqual(['Mine', 'Other', 'Team jobs']);
  expect(s.activeTab).toBe(s.tabs[2].id);
  await inStep(b.page, 'Team jobs');
  expect(await tasksOnTab(b.page, 'Team jobs')).toEqual(['Report']);
  await expect(b.page.locator('.todo-row', { hasText: 'Report' })).toBeVisible();

  // Joining the same tab again is refused.
  await openJoin(b.page);
  await dialog(b.page).getByLabel('Shared tab code').fill(code);
  await dialog(b.page).getByRole('button', { name: 'Next' }).click();
  await expect(dialog(b.page)).toContainText('This tab is already on your board, as "Team jobs".');

  // A code nobody has used finds nothing.
  await dialog(b.page).getByLabel('Shared tab code').fill(await newShareCode());
  await dialog(b.page).getByRole('button', { name: 'Next' }).click();
  await expect(dialog(b.page)).toContainText('No shared tab was found for this code.');

  await cleanup(code);
  await b.ctx.close();
});

test('US-025: a share link adds the tab, and the code leaves the address bar', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const code = await shareTab(page, 'Work');
  const b = await newBrowser(browser);
  await openWith(b.page, theirBoard({ Mine: [] }));
  const link = './#tab=' + code.split(' ').join('-');
  // Opened fresh, as from a message or a QR code.
  const p = await b.ctx.newPage();
  await b.page.close();
  await p.goto(link);
  await expect(dialog(p).getByLabel('Shared tab code')).toHaveValue(code);
  expect(p.url()).not.toContain('#tab=');
  expect(p.url()).not.toContain(code.split(' ')[0] + '-');
  await dialog(p).getByRole('button', { name: 'Next' }).click();
  await dialog(p).getByRole('button', { name: 'Add tab' }).click();
  await inStep(p, 'Work');
  expect(await tasksOnTab(p, 'Work')).toEqual(['Report']);
  // Pasted into a page that's already open, only the hash changes.
  await manage(p, 'Work');
  await p.getByRole('button', { name: 'Leave shared tab…' }).click();
  await p.getByRole('button', { name: 'Leave and remove the tab' }).click();
  await p.goto(link);
  await expect(dialog(p).getByLabel('Shared tab code')).toHaveValue(code);
  expect(p.url()).not.toContain('#tab=');
  await cleanup(code);
  await b.ctx.close();
});

test('US-025: "Add a shared tab instead" from a new tab puts the shared tab in its place', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const code = await shareTab(page, 'Work');
  const b = await newBrowser(browser);
  await openWith(b.page, theirBoard({ Mine: [] }));
  await b.page.locator('.burger-btn').click();
  await b.page.getByRole('button', { name: '+ New tab' }).click();
  await b.page.getByRole('button', { name: 'Add a shared tab instead…' }).click();
  await dialog(b.page).getByLabel('Shared tab code').fill(code);
  await dialog(b.page).getByRole('button', { name: 'Next' }).click();
  await dialog(b.page).getByRole('button', { name: 'Add tab' }).click();
  await inStep(b.page, 'Work');
  expect((await savedState(b.page)).tabs.map((t: any) => t.title)).toEqual(['Mine', 'Work']);
  await cleanup(code);
  await b.ctx.close();
});

test('US-026: changes show for the other person within seconds; name and colour stay mine', async ({ page, browser }) => {
  const { code, b } = await twoSharing(page, browser);
  await page.getByRole('button', { name: /^Work/ }).click();
  await b.page.getByRole('button', { name: /^Work/ }).click();

  // No focus events: only the 3 second check on the open tab brings it in.
  await addTaskTo(page, 'Work list', 'Call Sam');
  await expect.poll(() => tasksOnTab(b.page, 'Work'), { timeout: 6000, intervals: [250] }).toEqual(['Call Sam', 'Report']);
  await b.page.locator('.todo-row', { hasText: 'Report' }).getByRole('checkbox').check();
  await expect(page.locator('.todo-row', { hasText: 'Report' }).getByRole('checkbox')).toBeChecked({ timeout: 6000 });

  // B renames and recolours the tab: A's tab is unchanged.
  await openTabPopup(b.page, 'Work');
  await dialog(b.page).getByLabel('Title').fill('Our jobs');
  await b.page.getByRole('button', { name: 'Close' }).click();
  await addTaskTo(b.page, 'Work list', 'After rename');
  await expect.poll(() => tasksOnTab(page, 'Work'), { timeout: 6000 }).toEqual(['After rename', 'Call Sam', 'Report']);
  expect((await savedState(page)).tabs.map((t: any) => t.title)).toEqual(['Home', 'Work']);
  expect((await savedState(b.page)).tabs.map((t: any) => t.title)).toEqual(['Mine', 'Our jobs']);
  // Nothing about tab names or places is in the shared vault: only meta, items and the item order.
  const keys = await deriveShareKeys(code);
  const { rows } = await vaultRows(code);
  const kinds = new Set<string>();
  for (const r of rows) if (r.data) kinds.add(JSON.parse(await decryptRow(keys, r.id, r.data)).k.split(':')[0]);
  expect([...kinds].sort()).toEqual(['item', 'meta', 'order']);

  await cleanup(code);
  await b.ctx.close();
});

test('US-026: moving an item in shares it; moving it out takes it away from everyone else', async ({ page, browser }) => {
  const { code, b } = await twoSharing(page, browser);
  await b.page.getByRole('button', { name: /^Work/ }).click();

  // A moves the Home list into the shared tab.
  await page.getByRole('button', { name: /^Home/ }).click();
  await moveItem(page, 'Home list', 'Work');
  await expect.poll(() => tasksOnTab(b.page, 'Work'), { timeout: 6000 }).toEqual(['Milk', 'Report']);
  // B moves it out to their own tab.
  await moveItem(b.page, 'Home list', 'Mine');
  expect(await tasksOnTab(b.page, 'Mine')).toEqual(['Milk', 'Walk dog']);
  // A looks at the shared tab, so it checks every 3 seconds.
  await page.getByRole('button', { name: /^Work/ }).click();
  await expect.poll(() => tasksOnTab(page, 'Work'), { timeout: 8000 }).toEqual(['Report']);
  expect(await tasksOnTab(page, 'Home')).toEqual([]);

  await cleanup(code);
  await b.ctx.close();
});

async function moveItem(page: Page, title: string, toTab: string) {
  const item = page.locator('.item', { hasText: title });
  const box = await page.locator('.board-wrap').boundingBox();
  await page.mouse.move(box!.x + 4, box!.y + 4);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await item.getByTitle('Edit').click();
  await dialog(page).locator('.move-tab-btn', { hasText: toTab }).click();
  await expect(dialog(page)).toHaveCount(0);
  if (await page.locator('.item.edit').count()) {
    await page.mouse.move(box!.x + 4, box!.y + 4);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
  }
}

test('US-026: the server only holds encrypted data for a shared tab', async ({ page }) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Secret plan'] }));
  const code = await shareTab(page, 'Work');
  const { exists, rows } = await vaultRows(code);
  expect(exists).toBe(true);
  expect(rows.length).toBeGreaterThanOrEqual(3);
  const raw = JSON.stringify(rows);
  for (const plain of ['Secret plan', 'Work', 'todo', 'item:', 'tab_t1', 'meta']) expect(raw).not.toContain(plain);
  for (const r of rows) expect(r.id).toMatch(/^[0-9a-f]{64}$/);
  // With the code's key it decrypts to the tab's contents.
  const keys = await deriveShareKeys(code);
  const all = await Promise.all(rows.filter(r => r.data).map(r => decryptRow(keys, r.id, r.data!)));
  expect(all.join()).toContain('Secret plan');
  // The board code's keys can't open it (different salt).
  const asBoard = await deriveKeys('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
  expect(asBoard.vaultId).not.toBe(keys.vaultId);
  await cleanup(code);
});

test('US-026: offline changes are sent later; different items merge, a deleted item stays deleted', async ({ page, browser }) => {
  await openWith(page, {
    ...boardOf({ Home: ['Milk'], Work: ['Report'] }),
    items: {
      ...boardOf({ Home: ['Milk'], Work: ['Report'] }).items,
      i_extra: { id: 'i_extra', type: 'todo', parentId: 'tab_t1', layouts: { 12: { x: 4, y: 0, w: 4, h: 6 } }, data: { title: 'Extra list', entries: [{ id: 'x1', text: 'Old', done: false }] } }
    },
    childOrder: { tab_t0: ['i_list0'], tab_t1: ['i_list1', 'i_extra'] }
  });
  const code = await shareTab(page, 'Work');
  const b = await newBrowser(browser);
  await openWith(b.page, theirBoard({ Mine: [] }));
  await joinTab(b.page, code);
  await inStep(b.page, 'Work');
  await page.getByRole('button', { name: /^Work/ }).click();

  await goOffline(b.ctx);
  await addTaskTo(b.page, 'Work list', 'Offline task');
  await expect(sharedIcon(b.page, 'Work')).toHaveAccessibleName('Shared tab: offline', { timeout: 15_000 });
  // Meanwhile A deletes the Extra list.
  await deleteItem(page, 'Extra list');
  await inStep(page, 'Work');
  // B edits the deleted list while offline.
  await addTaskTo(b.page, 'Extra list', 'Edit to deleted');

  await goOnline(b.ctx);
  await refocus(b.page);
  await inStep(b.page, 'Work');
  await expect.poll(() => tasksOnTab(page, 'Work'), { timeout: 8000 }).toEqual(['Offline task', 'Report']);
  expect(await tasksOnTab(b.page, 'Work')).toEqual(['Offline task', 'Report']);
  await cleanup(code);
  await b.ctx.close();
});

async function deleteItem(page: Page, title: string) {
  const box = await page.locator('.board-wrap').boundingBox();
  const toggle = async () => {
    await page.mouse.move(box!.x + 4, box!.y + 4);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
  };
  await toggle();
  await page.locator('.item', { hasText: title }).getByTitle('Edit').click();
  page.once('dialog', d => d.accept());
  await dialog(page).getByRole('button', { name: 'Delete' }).click();
  if (await dialog(page).count()) await dialog(page).getByRole('button', { name: /Delete/ }).last().click();
  await expect(page.locator('.item', { hasText: title })).toHaveCount(0);
  await toggle();
}

test('US-026: formulas in a shared tab only see its own sheets; my own sheet wins on my tabs', async ({ page, browser }) => {
  const sheet = (id: string, parentId: string, sheetId: string, cells: Record<string, string>, x: number) => ({
    id,
    type: 'sheet',
    parentId,
    layouts: { 12: { x, y: 0, w: 4, h: 6 } },
    data: { title: id, sheetId, rows: 5, cols: 3, cells }
  });
  await openWith(page, {
    tabs: [
      { id: 'tab_own', title: 'Home' },
      { id: 'tab_sh', title: 'Shared' }
    ],
    items: {
      own_budget: sheet('own_budget', 'tab_own', 'Budget', { A1: '100' }, 0),
      own_calc: sheet('own_calc', 'tab_own', 'OwnCalc', { A1: '=Budget!A1', A2: '=Totals!A1' }, 4),
      sh_budget: sheet('sh_budget', 'tab_sh', 'Totals', { A1: '7' }, 0)
    },
    childOrder: { tab_own: ['own_budget', 'own_calc'], tab_sh: ['sh_budget'] },
    activeTab: 'tab_own',
    darkMode: false,
    editMode: false,
    version: 1
  });
  const code = await shareTab(page, 'Shared');
  // B joins, and already has a sheet called Totals of their own.
  const b = await newBrowser(browser);
  await openWith(b.page, {
    tabs: [{ id: 'tab_b', title: 'Mine' }],
    items: {
      b_tot: sheet('b_tot', 'tab_b', 'Totals', { A1: '900' }, 0),
      b_use: sheet('b_use', 'tab_b', 'Use', { A1: '=Totals!A1' }, 4)
    },
    childOrder: { tab_b: ['b_tot', 'b_use'] },
    activeTab: 'tab_b',
    darkMode: false,
    editMode: false,
    version: 1
  });
  await joinTab(b.page, code);
  await inStep(b.page, 'Shared');

  // In the shared tab a formula pointing at a sheet outside it gets #REF!, for everyone.
  await b.page.getByRole('button', { name: /^Shared/ }).click();
  const shCell = (p: Page, key: string) => p.locator('[data-item-id="sh_budget"] [data-cell="' + key + '"]');
  await shCell(b.page, 'B1').dblclick();
  await b.page.keyboard.type('=Use!A1');
  await b.page.keyboard.press('Enter');
  await shCell(b.page, 'C1').dblclick();
  await b.page.keyboard.type('=Totals!A1*2');
  await b.page.keyboard.press('Enter');
  await expect(shCell(b.page, 'B1')).toHaveText('#REF!');
  await expect(shCell(b.page, 'C1')).toHaveText('14');
  await page.getByRole('button', { name: /^Shared/ }).click();
  await expect(shCell(page, 'B1')).toHaveText('#REF!', { timeout: 8000 });
  await expect(shCell(page, 'C1')).toHaveText('14');

  // On B's own tab, Totals is B's own sheet (900), not the shared one.
  await b.page.getByRole('button', { name: /^Mine/ }).click();
  await expect(b.page.locator('[data-item-id="b_use"] [data-cell="A1"]')).toHaveText('900');
  // On A's own tab, with no clash, the shared Totals is visible; Budget is A's own.
  await page.getByRole('button', { name: /^Home/ }).click();
  await expect(page.locator('[data-item-id="own_calc"] [data-cell="A1"]')).toHaveText('100');
  await expect(page.locator('[data-item-id="own_calc"] [data-cell="A2"]')).toHaveText('7');

  // B's shared sheet popup warns about the clash.
  await b.page.getByRole('button', { name: /^Shared/ }).click();
  const box = await b.page.locator('.board-wrap').boundingBox();
  await b.page.mouse.move(box!.x + 4, box!.y + 4);
  await b.page.mouse.down();
  await b.page.waitForTimeout(700);
  await b.page.mouse.up();
  await b.page.locator('[data-item-id="sh_budget"]').getByTitle('Edit').click();
  await expect(dialog(b.page)).toContainText('One of your own spreadsheets is also called Totals.');

  await cleanup(code);
  await b.ctx.close();
});

test('US-026: each shared tab has its own 5MB limit, apart from the board', async ({ page }) => {
  const big = (id: string, parentId: string) => ({
    id,
    type: 'notes',
    parentId,
    layouts: { 12: { x: 4, y: 0, w: 4, h: 6 } },
    data: { title: id, markdown: 'x'.repeat(1_050_000) }
  });
  const state = boardOf({ Home: ['Milk'], Work: ['Report'] });
  // One item can't be over about 1.5MB, so each tab gets two.
  for (const [id, tab] of [['h1', 'tab_t0'], ['h2', 'tab_t0'], ['w1', 'tab_t1'], ['w2', 'tab_t1']]) {
    state.items[id] = big(id, tab);
    state.childOrder[tab].push(id);
  }
  await openWith(page, state);
  // Together over one vault's limit once encrypted (4.2MB x 1.4); split, each fits.
  const code = await shareTab(page, 'Work');
  await turnOnSync(page);
  await settled(page);
  await inStep(page, 'Work');
  await deleteSyncedCopy(page);
  await cleanup(code);
});

test('US-026: reminders on a shared to-do go off for each person in their own browser', async ({ page, browser }) => {
  test.setTimeout(200_000);
  // A task due at the next whole minute (at least 30 seconds away), reminding at the due time.
  const due = new Date(Date.now() + 30_000);
  due.setSeconds(0, 0);
  due.setMinutes(due.getMinutes() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  const dueText = `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T${pad(due.getHours())}:${pad(due.getMinutes())}`;
  const state = boardOf({ Home: ['Milk'], Work: ['Report'] });
  Object.assign(state.items.i_list1.data.entries[0], { due: dueText, reminders: [{ id: 'r1', before: 0 }] });
  await openWith(page, state);
  const code = await shareTab(page, 'Work');
  const b = await newBrowser(browser);
  await openWith(b.page, theirBoard({ Mine: [] }));
  await joinTab(b.page, code);
  expect((await savedState(b.page)).items.i_list1.data.entries[0].due).toBe(dueText);

  const bell = (p: Page) => p.getByRole('button', { name: /^Reminders/ });
  await expect(bell(page)).toHaveAccessibleName('Reminders, 1', { timeout: 120_000 });
  await expect(bell(b.page)).toHaveAccessibleName('Reminders, 1', { timeout: 30_000 });
  await cleanup(code);
  await b.ctx.close();
});

test('US-027: the board code brings shared tabs to another browser; the board vault holds only the reference', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const code = await shareTab(page, 'Work');
  // A names and colours it their way, then turns on board sync.
  await openTabPopup(page, 'Work');
  await dialog(page).getByLabel('Title').fill('Team');
  await page.getByRole('button', { name: 'Close' }).click();
  const boardCode = await turnOnSync(page);

  const keys = await deriveKeys(boardCode);
  const res = await rpc('hp_pull', { p_vault: keys.vaultId, p_since: 0 });
  const rows = await Promise.all(
    (res.rows as any[]).filter(r => r.data).map(async r => JSON.parse(await decryptRow(keys, r.id, r.data)))
  );
  // Sharing gave the tab a fresh random ID.
  const sid = (await savedState(page)).tabs[1].id;
  expect(sid).toMatch(/^tab_[A-Za-z0-9_-]{12}$/);
  const tabRow = rows.find(r => r.k === 'tab:' + sid);
  expect(JSON.parse(tabRow.j)).toMatchObject({ title: 'Team', share: { code, name: 'Work' } });
  expect(rows.some(r => r.k === 'item:i_list1')).toBe(false);
  expect(rows.some(r => r.k === 'order:' + sid)).toBe(false);
  expect(rows.some(r => r.k === 'item:i_list0')).toBe(true);

  const c = await newBrowser(browser);
  await openWith(c.page, null);
  await linkByTyping(c.page, boardCode);
  await inStep(c.page, 'Team');
  expect(await tasksOnTab(c.page, 'Team')).toEqual(['Report']);
  // And it stays in step.
  await page.getByRole('button', { name: /^Team/ }).click();
  await c.page.getByRole('button', { name: /^Team/ }).click();
  await addTaskTo(page, 'Work list', 'From A');
  await expect.poll(() => tasksOnTab(c.page, 'Team'), { timeout: 6000 }).toEqual(['From A', 'Report']);

  // Changing the board code keeps the shared tab; deleting the board copy leaves its vault alone.
  await page.locator('.burger-btn').click();
  await page.getByRole('button', { name: 'Sync between browsers…' }).click();
  await page.getByRole('button', { name: 'Change code…' }).click();
  await page.getByRole('button', { name: 'Make a new code' }).click();
  const newWords = (await page.getByRole('list', { name: 'Sync code' }).getByRole('listitem').allTextContents()).map(t =>
    t.replace(/^\s*\d+\s*/, '').trim()
  );
  await page.getByRole('button', { name: "I've written them down" }).click();
  for (const l of await dialog(page).locator('label').allTextContents()) {
    const n = Number(/Word (\d+)/.exec(l)![1]);
    await dialog(page).getByLabel(`Word ${n}`, { exact: true }).fill(newWords[n - 1]);
  }
  await dialog(page).getByRole('button', { name: 'Change code' }).click();
  await expect(page.getByRole('heading', { name: 'Code changed' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Done' }).click();
  await inStep(page, 'Team');
  const nk = await deriveKeys(newWords.join(' '));
  const nres = await rpc('hp_pull', { p_vault: nk.vaultId, p_since: 0 });
  const nrows = await Promise.all((nres.rows as any[]).filter(r => r.data).map(async r => JSON.parse(await decryptRow(nk, r.id, r.data))));
  expect(JSON.parse(nrows.find(r => r.k === 'tab:' + sid).j).share.code).toBe(code);

  await deleteSyncedCopy(page);
  expect((await vaultRows(code)).exists).toBe(true);
  await addTaskTo(page, 'Work list', 'Still shared');
  await expect.poll(() => tasksOnTab(c.page, 'Team'), { timeout: 8000 }).toEqual(['From A', 'Report', 'Still shared']);

  await cleanup(code);
  await c.ctx.close();
});

test('US-027: export saves a shared tab as an ordinary tab, without its code', async ({ page }, info) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const code = await shareTab(page, 'Work');
  await page.locator('.burger-btn').click();
  await page.getByRole('button', { name: 'Export JSON…' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: /^Export/ }).click()]);
  const file = info.outputPath('export.json');
  await download.saveAs(file);
  const text = readFileSync(file, 'utf8');
  expect(text).not.toContain(code.split(' ').slice(0, 3).join(' '));
  expect(text).not.toContain('"share"');
  const data = JSON.parse(text);
  expect(data.tabs.map((t: any) => t.title)).toEqual(['Home', 'Work']);
  expect(Object.values(data.items).some((i: any) => i.data.title === 'Work list')).toBe(true);

  // Imported, it's a normal tab: no shared icon.
  await page.locator('input[type=file]').setInputFiles(file);
  await dialog(page).getByRole('button', { name: /^Add/ }).first().click();
  await expect(tabButton(page, 'Work (2)')).toBeVisible();
  await expect(sharedIcon(page, 'Work (2)')).toHaveCount(0);
  await cleanup(code);
});

test('US-028: leaving takes the tab off my board only; a private copy can be kept', async ({ page, browser }) => {
  const { code, b } = await twoSharing(page, browser);
  await manage(b.page, 'Work');
  await b.page.getByRole('button', { name: 'Leave shared tab…' }).click();
  await b.page.getByRole('button', { name: 'Leave and keep a private copy' }).click();
  await expect(sharedIcon(b.page, 'Work')).toHaveCount(0);
  expect(await tasksOnTab(b.page, 'Work')).toEqual(['Report']);
  const copyTab = (await savedState(b.page)).tabs.find((t: any) => t.title === 'Work');
  expect(copyTab.id).not.toBe((await savedState(page)).tabs[1].id);
  expect(copyTab.share).toBeUndefined();

  // A still has it, and A's changes no longer reach B's copy.
  await page.getByRole('button', { name: /^Work/ }).click();
  await addTaskTo(page, 'Work list', 'After leaving');
  await inStep(page, 'Work');
  await b.page.waitForTimeout(4000);
  expect(await tasksOnTab(b.page, 'Work')).toEqual(['Report']);
  expect(await tasksOnTab(page, 'Work')).toEqual(['After leaving', 'Report']);
  // The vault still has A's tab.
  expect((await vaultRows(code)).exists).toBe(true);

  // Joining again works, then the usual tab delete leaves it too.
  await joinTab(b.page, code, 'Work again');
  expect(await tasksOnTab(b.page, 'Work again')).toEqual(['After leaving', 'Report']);
  await openTabPopup(b.page, 'Work again');
  await b.page.getByRole('button', { name: 'Leave shared tab' }).click();
  await b.page.getByRole('button', { name: 'Leave? Everyone else keeps it' }).click();
  await expect(tabButton(b.page, 'Work again')).toHaveCount(0);
  await b.page.waitForTimeout(2000);
  expect(await tasksOnTab(page, 'Work')).toEqual(['After leaving', 'Report']);
  const keys = await deriveShareKeys(code);
  const { rows } = await vaultRows(code);
  const live = await Promise.all(rows.filter(r => r.data).map(async r => JSON.parse(await decryptRow(keys, r.id, r.data!)).k));
  expect(live).toContain('item:i_list1');

  await cleanup(code);
  await b.ctx.close();
});

test('US-028: changing the code cuts off the old one; others are asked for the new code', async ({ page, browser }) => {
  const { code, b } = await twoSharing(page, browser);
  await manage(page, 'Work');
  await page.getByRole('button', { name: 'Change code…' }).click();
  await page.getByRole('button', { name: 'Make a new code' }).click();
  await expect(dialog(page)).toContainText('The tab now uses this new code.', { timeout: 15_000 });
  const fresh = (await codeShown(page)).join(' ');
  expect(fresh).not.toBe(code);
  await page.getByRole('button', { name: 'Done' }).click();
  await inStep(page, 'Work');

  // The old vault is emptied, apart from the "moved" marker.
  const old = await vaultRows(code);
  expect(old.rows.filter(r => r.data).length).toBe(1);

  await b.page.getByRole('button', { name: /^Work/ }).click();
  await refocus(b.page);
  const banner = b.page.locator('.share-ended');
  await expect(banner).toContainText('The code for "Work" was changed', { timeout: 10_000 });
  await expect(sharedIcon(b.page, 'Work')).toHaveAccessibleName('Shared tab: code changed');
  // B's own copy is still there meanwhile.
  expect(await tasksOnTab(b.page, 'Work')).toEqual(['Report']);

  // Someone with only the old code can't join.
  const c = await newBrowser(browser);
  await openWith(c.page, theirBoard({ C: [] }));
  await openJoin(c.page);
  await dialog(c.page).getByLabel('Shared tab code').fill(code);
  await dialog(c.page).getByRole('button', { name: 'Next' }).click();
  await expect(dialog(c.page)).toContainText('This code was changed by someone who shares the tab.');
  await c.ctx.close();

  // B enters the new code and is back in step.
  await banner.getByRole('button', { name: 'Enter the new code' }).click();
  await dialog(b.page).getByLabel('Shared tab code').fill(fresh);
  await dialog(b.page).getByRole('button', { name: 'Next' }).click();
  await dialog(b.page).getByRole('button', { name: 'Use the new code' }).click();
  await inStep(b.page, 'Work');
  await expect(banner).toHaveCount(0);
  await page.getByRole('button', { name: /^Work/ }).click();
  await addTaskTo(page, 'Work list', 'New era');
  await expect.poll(() => tasksOnTab(b.page, 'Work'), { timeout: 6000 }).toEqual(['New era', 'Report']);

  await cleanup(code, fresh);
  await b.ctx.close();
});

test('US-028: delete for everyone removes the shared copy; others keep theirs as an ordinary tab', async ({ page, browser }) => {
  const { code, b } = await twoSharing(page, browser);
  await manage(page, 'Work');
  await page.getByRole('button', { name: 'Delete for everyone…' }).click();
  await expect(dialog(page)).toContainText("It can't be undone.");
  await dialog(page).getByRole('button', { name: 'Delete for everyone' }).click();
  await expect(dialog(page)).toContainText('The shared copy is deleted.', { timeout: 15_000 });
  expect((await vaultRows(code)).exists).toBe(false);
  await page.getByRole('button', { name: 'Keep it as an ordinary tab' }).click();
  await expect(sharedIcon(page, 'Work')).toHaveCount(0);
  expect(await tasksOnTab(page, 'Work')).toEqual(['Report']);

  await b.page.getByRole('button', { name: /^Work/ }).click();
  await refocus(b.page);
  const banner = b.page.locator('.share-ended');
  await expect(banner).toContainText('"Work" was deleted for everyone', { timeout: 10_000 });
  await banner.getByRole('button', { name: 'Keep my copy as an ordinary tab' }).click();
  await expect(sharedIcon(b.page, 'Work')).toHaveCount(0);
  expect(await tasksOnTab(b.page, 'Work')).toEqual(['Report']);
  await b.ctx.close();
});
