import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { Client } from 'pg';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { validateMnemonic } from '@scure/bip39';
import { deriveKeys } from '../../src/sync/crypto';
import {
  addTask,
  boardOf,
  deleteSyncedCopy,
  goOffline,
  goOnline,
  linkByTyping,
  newBrowser,
  openSync,
  openWith,
  pill,
  refocus,
  renameTask,
  settled,
  syncDialog,
  tabTitles,
  tasksOf,
  turnOnSync,
  typeBack,
  wordsShown
} from './sync-helpers';
import { savedState } from './helpers';

// Sync tests talk to a real server: the local test stack under scripts/test.sh,
// or the live Supabase project when BASE_URL points at the deployed site.
test.describe.configure({ timeout: 90_000 });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const today = () => {
  const d = new Date();
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

test('US-016: turning on sync warns about the code, shows 12 words and checks three of them @smoke', async ({ page }) => {
  await openWith(page, boardOf({ Home: ['Milk'] }));
  await openSync(page);
  for (const line of [
    "There's no account, email or password: a 12 word sync code is the only key.",
    'End-to-end encrypted.',
    "The server holds scrambled data it can't read, and neither can we.",
    'Without them, nobody (including us) can get anything back.',
    'your only backup is the last JSON file you exported.',
    'Nothing is overwritten without asking.'
  ])
    await expect(syncDialog(page)).toContainText(line);
  await page.getByRole('button', { name: 'Turn on sync' }).click();

  const warning = page.getByRole('alert');
  await expect(warning).toContainText('If you lose it, nobody can get the synced copy back');
  await expect(warning).toContainText('Your only backup is then the last JSON file you exported.');
  await expect(syncDialog(page)).toContainText('Last export from this browser: never');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export now' }).click()]);
  expect(download.suggestedFilename()).toBe(`helperpage-${today()}.json`);
  await expect(syncDialog(page)).toContainText(`Last export from this browser: ${today()}`);

  await page.getByRole('button', { name: 'I understand' }).click();
  const words = await wordsShown(page);
  expect(words).toHaveLength(12);
  for (const w of words) expect(wordlist).toContain(w);
  expect(validateMnemonic(words.join(' '), wordlist)).toBe(true);
  await page.getByRole('button', { name: "I've written them down" }).click();

  // A wrong word is caught, and nothing is synced yet.
  const asked = (await syncDialog(page).locator('label').allTextContents()).map(l => Number(/Word (\d+)/.exec(l)![1]));
  expect(asked).toHaveLength(3);
  await typeBack(page, words);
  const wrong = words[asked[1] - 1] === 'abandon' ? 'ability' : 'abandon';
  await syncDialog(page).getByLabel(`Word ${asked[1]}`, { exact: true }).fill(wrong);
  await syncDialog(page).getByRole('button', { name: 'Turn on sync' }).click();
  await expect(syncDialog(page)).toContainText(`Word ${asked[1]} doesn't match.`);
  await expect(pill(page)).toHaveCount(0);

  await syncDialog(page).getByLabel(`Word ${asked[1]}`, { exact: true }).fill(words[asked[1] - 1].toUpperCase() + ' ');
  await syncDialog(page).getByRole('button', { name: 'Turn on sync' }).click();
  await expect(page.getByRole('heading', { name: 'Sync is on' })).toBeVisible({ timeout: 15_000 });
  expect(await wordsShown(page)).toEqual(words);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(pill(page)).toHaveText(/Saved/);

  await deleteSyncedCopy(page);
});

test('US-016: a mistyped code is caught before anything is looked up', async ({ page }) => {
  await openWith(page, null);
  await openSync(page);
  await page.getByRole('button', { name: 'I have a sync code' }).click();
  const box = syncDialog(page).getByLabel('Sync code');
  const link = syncDialog(page).getByRole('button', { name: 'Link' });

  const good = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
  expect(validateMnemonic(good, wordlist)).toBe(true);
  await box.fill(good.split(' ').slice(0, 11).join(' '));
  await link.click();
  await expect(syncDialog(page)).toContainText('A sync code is 12 words; this has 11.');
  await box.fill(good.replace('winner', 'winnr'));
  await link.click();
  await expect(syncDialog(page)).toContainText('Not a sync code word: winnr.');
  // Real words in the wrong place fail the checksum.
  const swapped = good.split(' ');
  [swapped[0], swapped[11]] = [swapped[11], swapped[0]];
  expect(validateMnemonic(swapped.join(' '), wordlist)).toBe(false);
  await box.fill(swapped.join(' '));
  await link.click();
  await expect(syncDialog(page)).toContainText("Those words don't make a valid code.");
  // A valid code nobody has used.
  await box.fill(good);
  await link.click();
  await expect(syncDialog(page)).toContainText('No synced board was found for this code.');
  await expect(pill(page)).toHaveCount(0);
});

test('US-016: a site built without Supabase settings has no sync option @local', async ({ page }) => {
  await page.goto('http://localhost:4174/');
  await page.locator('.burger-btn').click();
  await expect(page.getByRole('button', { name: 'Export JSON…' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync between browsers…' })).toHaveCount(0);
});

test('US-017: another browser links by typing the code, and stays linked after a reload', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const code = await turnOnSync(page);

  const b = await newBrowser(browser);
  await openWith(b.page, null);
  await linkByTyping(b.page, code);
  expect(await tabTitles(b.page)).toEqual(['Home', 'Work']);
  expect(await tasksOf(b.page)).toEqual(['Milk', 'Report']);

  await b.page.reload();
  await expect(pill(b.page)).toHaveText(/Saved/);
  await addTask(page, 0, 'Bread');
  await settled(page);
  await refocus(b.page);
  await expect.poll(() => tasksOf(b.page)).toEqual(['Bread', 'Milk', 'Report']);

  // Show my code asks first.
  await openSync(b.page);
  await b.page.getByRole('button', { name: 'Show my code' }).click();
  await expect(syncDialog(b.page)).toContainText('Anyone who sees the code can open and change the synced board.');
  await expect(b.page.getByRole('list', { name: 'Sync code' })).toHaveCount(0);
  await b.page.getByRole('button', { name: 'Show the code' }).click();
  expect((await wordsShown(b.page)).join(' ')).toBe(code);
  await b.page.locator('.modal .icon-btn').click();
  await expect(syncDialog(b.page)).toHaveCount(0);

  await deleteSyncedCopy(page);
  await b.ctx.close();
});

test('US-017: the link and QR code link a browser, and the code leaves the address bar', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'] }));
  const code = await turnOnSync(page);
  await openSync(page);
  await page.getByRole('button', { name: 'Show my code' }).click();
  await page.getByRole('button', { name: 'Show the code' }).click();
  const link = await page.getByLabel('Link for another browser').inputValue();
  expect(link).toMatch(/#sync=[a-z]+(-[a-z]+){11}$/);
  expect(link.split('#sync=')[1].replace(/-/g, ' ')).toBe(code);

  // The QR code holds the same link.
  const shot = PNG.sync.read(await page.getByRole('img', { name: 'QR code for linking a browser' }).screenshot());
  const qr = jsQR(new Uint8ClampedArray(shot.data), shot.width, shot.height);
  expect(qr?.data).toBe(link);
  await page.locator('.modal .icon-btn').click();

  const b = await newBrowser(browser);
  await b.page.goto(link);
  await expect(b.page.getByRole('heading', { name: 'Link this browser' })).toBeVisible();
  expect(b.page.url()).not.toContain('#sync');
  await expect(syncDialog(b.page).getByLabel('Sync code')).toHaveValue(code);
  await syncDialog(b.page).getByRole('button', { name: 'Link' }).click();
  await expect(pill(b.page)).toHaveText(/Saved/, { timeout: 15_000 });
  expect(await tasksOf(b.page)).toEqual(['Milk']);

  await deleteSyncedCopy(page);
  await b.ctx.close();
});

test('US-017: a browser with its own board chooses: cancel, add its tabs, or replace them', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'] }));
  const code = await turnOnSync(page);

  const b = await newBrowser(browser);
  await openWith(b.page, boardOf({ Mine: ['Gym'] }));
  await openSync(b.page);
  await b.page.getByRole('button', { name: 'I have a sync code' }).click();
  await syncDialog(b.page).getByLabel('Sync code').fill(code);
  await syncDialog(b.page).getByRole('button', { name: 'Link' }).click();
  await expect(b.page.getByRole('heading', { name: 'This browser already has a board' })).toBeVisible();
  await b.page.getByRole('button', { name: 'Cancel' }).click();
  expect(await tabTitles(b.page)).toEqual(['Mine']);
  await expect(pill(b.page)).toHaveCount(0);

  await linkByTyping(b.page, code, 'add');
  expect(await tabTitles(b.page)).toEqual(['Home', 'Mine']);
  await settled(b.page);
  await refocus(page);
  await expect.poll(() => tabTitles(page)).toEqual(['Home', 'Mine']);
  expect(await tasksOf(page)).toEqual(['Gym', 'Milk']);

  const c = await newBrowser(browser);
  await openWith(c.page, boardOf({ Other: ['Swim'] }));
  await linkByTyping(c.page, code, 'replace');
  expect(await tabTitles(c.page)).toEqual(['Home', 'Mine']);
  expect(await tasksOf(c.page)).toEqual(['Gym', 'Milk']);

  await deleteSyncedCopy(page);
  await b.ctx.close();
  await c.ctx.close();
});

test('US-017: stop syncing keeps this browser’s board and stops changes arriving', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'] }));
  const code = await turnOnSync(page);
  const b = await newBrowser(browser);
  await openWith(b.page, null);
  await linkByTyping(b.page, code);

  await openSync(b.page);
  await b.page.getByRole('button', { name: 'Stop syncing in this browser…' }).click();
  await b.page.getByRole('button', { name: 'Stop syncing here' }).click();
  await expect(pill(b.page)).toHaveCount(0);
  await b.page.reload();
  await expect(pill(b.page)).toHaveCount(0);
  expect(await tasksOf(b.page)).toEqual(['Milk']);

  await addTask(page, 0, 'Bread');
  await settled(page);
  await refocus(b.page);
  await b.page.waitForTimeout(1500);
  expect(await tasksOf(b.page)).toEqual(['Milk']);

  await deleteSyncedCopy(page);
  await b.ctx.close();
});

test('US-018: changes save within seconds, show Saving… then Saved, and reach other browsers on focus and every 30 seconds', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'] }));
  const code = await turnOnSync(page);
  const b = await newBrowser(browser);
  await openWith(b.page, null);
  await linkByTyping(b.page, code);

  const t0 = Date.now();
  await addTask(page, 0, 'Bread'); // waits for "Saving…" too
  await settled(page);
  expect(Date.now() - t0).toBeLessThan(6000);
  await refocus(b.page);
  await expect.poll(() => tasksOf(b.page)).toEqual(['Bread', 'Milk']);

  // Without focus: the 30 second check, on a faked clock in browser C.
  const c = await newBrowser(browser);
  await c.page.clock.install();
  await openWith(c.page, null);
  await linkByTyping(c.page, code);
  await addTask(page, 0, 'Eggs');
  await settled(page);
  await c.page.waitForTimeout(1000);
  expect(await tasksOf(c.page)).toEqual(['Bread', 'Milk']);
  await c.page.clock.runFor(30_000);
  await expect.poll(() => tasksOf(c.page)).toEqual(['Bread', 'Eggs', 'Milk']);

  await deleteSyncedCopy(page);
  await b.ctx.close();
  await c.ctx.close();
});

test('US-018: offline, changes are kept, survive a reload, and are sent when the server is back', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'] }));
  const code = await turnOnSync(page);
  const b = await newBrowser(browser);
  await openWith(b.page, null);
  await linkByTyping(b.page, code);

  await goOffline(page.context());
  await addTask(page, 0, 'Offline task');
  await expect(pill(page)).toHaveText(/Offline/, { timeout: 15_000 });
  await page.reload();
  await expect(pill(page)).toHaveText(/Offline/, { timeout: 15_000 });
  expect(await tasksOf(page)).toEqual(['Milk', 'Offline task']);
  await refocus(b.page);
  await b.page.waitForTimeout(1500);
  expect(await tasksOf(b.page)).toEqual(['Milk']);

  await goOnline(page.context());
  await expect(pill(page)).toHaveText(/Saved/, { timeout: 20_000 });
  await refocus(b.page);
  await expect.poll(() => tasksOf(b.page)).toEqual(['Milk', 'Offline task']);

  await deleteSyncedCopy(page);
  await b.ctx.close();
});

test('US-018: the same item changed in two browsers: the later save wins; different items both keep their change', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const code = await turnOnSync(page);
  const b = await newBrowser(browser);
  await openWith(b.page, null);
  await linkByTyping(b.page, code);

  // B goes offline and changes both lists; A changes the Home list.
  await goOffline(b.ctx);
  await renameTask(b.page, 'Milk', 'Milk from B');
  await b.page.getByRole('button', { name: 'Work' }).click();
  await renameTask(b.page, 'Report', 'Report from B');
  await expect(pill(b.page)).toHaveText(/Offline/, { timeout: 15_000 });
  await renameTask(page, 'Milk', 'Milk from A');
  await settled(page);

  // B's changes reach the server after A's, so B's Home list wins; nobody
  // else touched the Work list, so B's change there is simply kept.
  await goOnline(b.ctx);
  await settled(b.page);
  await refocus(page);
  await expect.poll(() => tasksOf(page)).toEqual(['Milk from B', 'Report from B']);
  expect(await tasksOf(b.page)).toEqual(['Milk from B', 'Report from B']);

  // Different items changed at the same time both survive.
  await goOffline(b.ctx);
  await renameTask(b.page, 'Report from B', 'Report 2');
  await expect(pill(b.page)).toHaveText(/Offline/, { timeout: 15_000 });
  await renameTask(page, 'Milk from B', 'Milk 2');
  await settled(page);
  await goOnline(b.ctx);
  await settled(b.page);
  await refocus(page);
  await expect.poll(() => tasksOf(page)).toEqual(['Milk 2', 'Report 2']);
  await expect.poll(() => tasksOf(b.page)).toEqual(['Milk 2', 'Report 2']);

  await deleteSyncedCopy(page);
  await b.ctx.close();
});

test('US-018: a deleted tab stays deleted even when an older copy edits it later', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const code = await turnOnSync(page);
  const b = await newBrowser(browser);
  await openWith(b.page, null);
  await linkByTyping(b.page, code);

  await goOffline(b.ctx);
  await b.page.getByRole('button', { name: 'Work' }).click();
  await renameTask(b.page, 'Report', 'Report edited');
  await expect(pill(b.page)).toHaveText(/Offline/, { timeout: 15_000 });

  // A deletes the Work tab and its list.
  await page.locator('.burger-btn').click();
  await page.locator('.burger-tab-row', { hasText: 'Work' }).getByTitle('Edit tab').click();
  await page.getByRole('button', { name: 'Delete tab' }).click();
  await page.getByRole('button', { name: /Delete tab and 1 items/ }).click();
  await expect(pill(page)).toHaveText(/Saving…/);
  await settled(page);
  expect(await tabTitles(page)).toEqual(['Home']);

  await goOnline(b.ctx);
  await settled(b.page);
  expect(await tabTitles(b.page)).toEqual(['Home']);
  expect(await tasksOf(b.page)).toEqual(['Milk']);
  await refocus(page);
  await page.waitForTimeout(1500);
  expect(await tabTitles(page)).toEqual(['Home']);
  expect(await tasksOf(page)).toEqual(['Milk']);

  await deleteSyncedCopy(page);
  await b.ctx.close();
});

test('US-018: dark mode and the open tab stay per browser', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'], Work: ['Report'] }));
  const code = await turnOnSync(page);
  const b = await newBrowser(browser);
  await openWith(b.page, null);
  await linkByTyping(b.page, code);

  await page.locator('.theme-toggle').click();
  await page.getByRole('button', { name: 'Work' }).click();
  await addTask(page, 0, 'Late');
  expect(await tasksOf(page)).toEqual(['Late', 'Milk', 'Report']);
  await settled(page);
  await refocus(b.page);
  await expect.poll(() => tasksOf(b.page)).toEqual(['Late', 'Milk', 'Report']);
  const sa = await savedState(page);
  const sb = await savedState(b.page);
  expect(sa.darkMode).toBe(true);
  expect(sb.darkMode).toBe(false);
  expect(sb.activeTab).not.toBe(sa.activeTab);

  await deleteSyncedCopy(page);
  await b.ctx.close();
});

test('US-018: a board too big to sync is refused with a clear message', async ({ page }) => {
  const big = boardOf({ Home: ['Milk'] });
  big.items.i_note = {
    id: 'i_note',
    type: 'notes',
    parentId: 'tab_t0',
    layouts: { 12: { x: 4, y: 0, w: 4, h: 6 } },
    data: { title: 'Big', markdown: 'x'.repeat(3_900_000) }
  };
  big.childOrder.tab_t0.push('i_note');
  await openWith(page, big);
  await openSync(page);
  await page.getByRole('button', { name: 'Turn on sync' }).click();
  await page.getByRole('button', { name: 'I understand' }).click();
  const words = await wordsShown(page);
  await page.getByRole('button', { name: "I've written them down" }).click();
  await typeBack(page, words);
  await syncDialog(page).getByRole('button', { name: 'Turn on sync' }).click();
  await expect(syncDialog(page)).toContainText('The synced board would be over 5 MB');
  await expect(pill(page)).toHaveCount(0);
});

test('US-019: change code moves the board to a new code, and other browsers ask for it', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'] }));
  const code = await turnOnSync(page);
  const b = await newBrowser(browser);
  await openWith(b.page, null);
  await linkByTyping(b.page, code);

  await openSync(page);
  await page.getByRole('button', { name: 'Change code…' }).click();
  await page.getByRole('button', { name: 'Make a new code' }).click();
  await expect(page.getByRole('heading', { name: 'Your new sync code' })).toBeVisible();
  const words = await wordsShown(page);
  expect(words.join(' ')).not.toBe(code);
  await page.getByRole('button', { name: "I've written them down" }).click();
  await typeBack(page, words);
  await syncDialog(page).getByRole('button', { name: 'Change code' }).click();
  await expect(page.getByRole('heading', { name: 'Code changed' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Done' }).click();
  const newCode = words.join(' ');

  // The old code no longer opens anything.
  const c = await newBrowser(browser);
  await openWith(c.page, null);
  await openSync(c.page);
  await c.page.getByRole('button', { name: 'I have a sync code' }).click();
  await syncDialog(c.page).getByLabel('Sync code').fill(code);
  await syncDialog(c.page).getByRole('button', { name: 'Link' }).click();
  await expect(syncDialog(c.page)).toContainText('No synced board was found for this code.');
  await c.ctx.close();

  // B finds out, and links again with the new code.
  await refocus(b.page);
  await expect(pill(b.page)).toHaveText(/Sync stopped/, { timeout: 15_000 });
  await pill(b.page).click();
  await expect(syncDialog(b.page)).toContainText('the code was changed in another browser, or the synced copy was deleted');
  await b.page.getByRole('button', { name: 'Enter the new code' }).click();
  await syncDialog(b.page).getByLabel('Sync code').fill(newCode);
  await syncDialog(b.page).getByRole('button', { name: 'Link' }).click();
  await b.page.getByRole('button', { name: 'Replace it with the synced board' }).click();
  await expect(pill(b.page)).toHaveText(/Saved/, { timeout: 15_000 });
  await addTask(b.page, 0, 'After change');
  await settled(b.page);
  await refocus(page);
  await expect.poll(() => tasksOf(page)).toEqual(['After change', 'Milk']);

  await deleteSyncedCopy(page);
  await b.ctx.close();
});

test('US-019: delete synced copy removes it from the server; this browser keeps its board', async ({ page, browser }) => {
  await openWith(page, boardOf({ Home: ['Milk'] }));
  const code = await turnOnSync(page);
  const b = await newBrowser(browser);
  await openWith(b.page, null);
  await linkByTyping(b.page, code);

  await openSync(page);
  await page.getByRole('button', { name: 'Delete synced copy…' }).click();
  await expect(syncDialog(page)).toContainText("It can't be undone.");
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(pill(page)).toBeVisible();
  await page.getByRole('button', { name: 'Delete synced copy…' }).click();
  await syncDialog(page).getByRole('button', { name: 'Delete synced copy' }).click();
  await expect(pill(page)).toHaveCount(0);
  expect(await tasksOf(page)).toEqual(['Milk']);

  await refocus(b.page);
  await expect(pill(b.page)).toHaveText(/Sync stopped/, { timeout: 15_000 });
  expect(await tasksOf(b.page)).toEqual(['Milk']);
  await b.ctx.close();
});

test('US-018: the database holds only encrypted rows, and only the code can write @local', async ({ page }) => {
  await openWith(page, boardOf({ 'Private tab': ['Secret plan 42'] }));
  const code = await turnOnSync(page);
  const keys = await deriveKeys(code);

  const db = new Client({ connectionString: process.env.SYNC_DB_URL });
  await db.connect();
  try {
    const vault = await db.query('select id, write_hash from hp_sync.vaults where id = $1', [keys.vaultId]);
    expect(vault.rows).toHaveLength(1);
    expect(vault.rows[0].write_hash.toString('hex')).not.toBe(keys.writeToken);
    const rows = (await db.query('select row_id, data from hp_sync.rows where vault_id = $1', [keys.vaultId])).rows;
    expect(rows.length).toBeGreaterThanOrEqual(4); // tab order, tab, item, item order
    for (const r of rows) {
      expect(r.row_id).toMatch(/^[0-9a-f]{64}$/);
      const raw = Buffer.from(r.data, 'base64').toString('latin1');
      for (const plain of ['Secret plan', 'Private tab', 'tab_t0', 'i_list0', 'todo']) {
        expect(r.data).not.toContain(plain);
        expect(raw).not.toContain(plain);
      }
    }
  } finally {
    await db.end();
  }

  // Through the public API: the tables can't be read, and saves need the write token.
  const url = process.env.VITE_SUPABASE_URL!;
  const headers = { apikey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, 'Content-Type': 'application/json' };
  const table = await fetch(`${url}/rest/v1/rows?select=*`, { headers });
  expect(table.ok).toBe(false);
  const forged = await fetch(`${url}/rest/v1/rpc/hp_save`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_vault: keys.vaultId, p_token: 'f'.repeat(64), p_rows: [] })
  });
  expect(forged.status).toBe(400);
  expect((await forged.json()).message).toBe('not_allowed');
  const noKey = await fetch(`${url}/rest/v1/rpc/hp_pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_vault: keys.vaultId, p_since: 0 })
  });
  expect(noKey.status).toBe(401);

  await deleteSyncedCopy(page);
});

test('US-018: the server refuses an edit to a deleted row from an older copy, and limits a vault to 5 MB and 5000 rows @local', async () => {
  const url = process.env.VITE_SUPABASE_URL!;
  const headers = { apikey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, 'Content-Type': 'application/json' };
  const call = (fn: string, body: object) =>
    fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const hex = (c: string) => c.repeat(64);
  const vault = [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, '0')).join('');
  const token = hex('a');
  const save = async (rows: object[]) => (await call('hp_save', { p_vault: vault, p_token: token, p_rows: rows })).json();

  const first = await save([{ id: hex('1'), base: 0, data: 'AAAA' }]);
  const r1 = first.rows[0].rev;
  const del = await save([{ id: hex('1'), base: r1, data: null }]);
  const r2 = del.rows[0].rev;
  expect(r2).toBeGreaterThan(r1);
  const stale = await save([{ id: hex('1'), base: r1, data: 'BBBB' }]);
  expect(stale.rows[0]).toEqual({ id: hex('1'), rev: r2, refused: true });
  const pulled = await (await call('hp_pull', { p_vault: vault, p_since: 0 })).json();
  expect(pulled.rows).toEqual([{ id: hex('1'), rev: r2, data: null }]);

  const chunk = 'A'.repeat(1_900_000);
  for (const id of [hex('2'), hex('3')]) expect((await save([{ id, base: 0, data: chunk }])).rows).toHaveLength(1);
  const tooBig = await call('hp_save', { p_vault: vault, p_token: token, p_rows: [{ id: hex('4'), base: 0, data: chunk }] });
  expect(tooBig.status).toBe(400);
  expect((await tooBig.json()).message).toBe('vault_too_big');
  const after = await (await call('hp_pull', { p_vault: vault, p_since: r2 })).json();
  expect(after.rows.map((r: any) => r.id)).toEqual([hex('2'), hex('3')]); // the refused save left nothing

  expect(await (await call('hp_delete_vault', { p_vault: vault, p_token: token })).json()).toBe(true);

  // At most 5000 live rows per vault.
  const v2 = [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, '0')).join('');
  const idN = (n: number) => n.toString(16).padStart(64, '0');
  for (let start = 0; start < 5000; start += 500) {
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: idN(start + i), base: 0, data: 'AA' }));
    const res = await call('hp_save', { p_vault: v2, p_token: token, p_rows: rows });
    expect(res.status).toBe(200);
  }
  const extra = await call('hp_save', { p_vault: v2, p_token: token, p_rows: [{ id: idN(5000), base: 0, data: 'AA' }] });
  expect(extra.status).toBe(400);
  expect((await extra.json()).message).toBe('too_many_rows');
  expect(await (await call('hp_delete_vault', { p_vault: v2, p_token: token })).json()).toBe(true);
});
