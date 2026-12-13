import { Page, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { deriveShareKeys } from '../../src/sync/crypto';

// Shared tab tests (US-024 to US-028) talk to the same Supabase project the
// site was built against: SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY, or the
// VITE_ settings in the environment or .env.local.
function setting(name: string): string {
  const env = process.env[name] || process.env['VITE_' + name];
  if (env) return env;
  if (existsSync('.env.local')) {
    const m = new RegExp(`^VITE_${name}=(.*)$`, 'm').exec(readFileSync('.env.local', 'utf8'));
    if (m) return m[1].trim();
  }
  throw new Error(`${name} is not set`);
}
export const api = () => ({ url: setting('SUPABASE_URL').replace(/\/+$/, ''), key: setting('SUPABASE_PUBLISHABLE_KEY') });

export async function rpc(fn: string, args: object) {
  const { url, key } = api();
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  return res.json();
}

// Every row of a shared tab's vault, as the server holds it.
export async function vaultRows(code: string): Promise<{ exists: boolean; rows: { id: string; rev: number; data: string | null }[] }> {
  const keys = await deriveShareKeys(code);
  const rows: any[] = [];
  let since = 0;
  for (;;) {
    const res = await rpc('hp_pull', { p_vault: keys.vaultId, p_since: since });
    if (!res.exists) return { exists: false, rows };
    rows.push(...(res.rows || []));
    for (const r of res.rows || []) since = Math.max(since, r.rev);
    if (!res.more) break;
  }
  return { exists: true, rows };
}

// Removes test vaults from the server, so tests leave nothing behind.
export async function cleanup(...codes: string[]) {
  for (const code of codes) {
    const keys = await deriveShareKeys(code);
    await rpc('hp_delete_vault', { p_vault: keys.vaultId, p_token: keys.writeToken });
  }
}

export const dialog = (page: Page) => page.locator('.modal');
export const tabButton = (page: Page, title: string) => page.locator('.all-tabs .tab-btn', { hasText: title });
export const sharedIcon = (page: Page, title: string) => tabButton(page, title).getByRole('img', { name: /Shared tab/ });

export async function openTabPopup(page: Page, title: string) {
  await page.locator('.burger-btn').click();
  await page.locator('.burger-tab-row', { hasText: title }).getByTitle('Edit tab').click();
  await expect(dialog(page)).toBeVisible();
}

export async function codeShown(page: Page): Promise<string[]> {
  const items = await page.getByRole('list', { name: 'Shared tab code' }).getByRole('listitem').allTextContents();
  return items.map(t => t.replace(/^\s*\d+\s*/, '').trim());
}

// Shares a tab through the real popups and returns its code.
export async function shareTab(page: Page, title: string): Promise<string> {
  await openTabPopup(page, title);
  await page.getByRole('button', { name: 'Share this tab…' }).click();
  await page.getByRole('button', { name: 'I understand, share it' }).click();
  await expect(page.getByRole('heading', { name: 'Tab shared' })).toBeVisible({ timeout: 15_000 });
  const words = await codeShown(page);
  expect(words).toHaveLength(10);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await inStep(page, title);
  return words.join(' ');
}

export async function openJoin(page: Page) {
  await page.locator('.burger-btn').click();
  await page.getByRole('button', { name: '+ Add shared tab…' }).click();
  await expect(dialog(page)).toBeVisible();
}

// Adds a shared tab by typing its code; `name` replaces the suggested name.
export async function joinTab(page: Page, code: string, name?: string) {
  await openJoin(page);
  await dialog(page).getByLabel('Shared tab code').fill(code);
  await dialog(page).getByRole('button', { name: 'Next' }).click();
  await expect(dialog(page).getByLabel('Tab name')).toBeVisible({ timeout: 15_000 });
  if (name) await dialog(page).getByLabel('Tab name').fill(name);
  await dialog(page).getByRole('button', { name: 'Add tab' }).click();
  await expect(dialog(page)).toHaveCount(0, { timeout: 15_000 });
}

// Waits until this browser has sent everything for a shared tab.
export async function inStep(page: Page, title: string) {
  await expect(sharedIcon(page, title)).toHaveAccessibleName('Shared tab: in step', { timeout: 15_000 });
}

export async function manage(page: Page, title: string) {
  await openTabPopup(page, title);
  await page.getByRole('button', { name: 'Manage sharing…' }).click();
  await expect(page.getByRole('heading', { name: 'Shared tab' })).toBeVisible();
}

// The texts of every to-do task on a tab, from the saved board.
export async function tasksOnTab(page: Page, title: string): Promise<string[]> {
  return page.evaluate(t => {
    const s = JSON.parse(localStorage.getItem('helperpage.state.v1') || 'null');
    const tab = s.tabs.find((x: any) => x.title === t);
    if (!tab) return [];
    return (Object.values(s.items) as any[])
      .filter(i => i.parentId === tab.id && i.type === 'todo')
      .flatMap(i => i.data.entries.map((e: any) => e.text))
      .sort();
  }, title);
}

// A word list code with its last word changed so only the checksum is wrong.
export function badChecksum(code: string, wordlist: string[]) {
  const words = code.split(' ');
  const n = wordlist.indexOf(words[9]);
  words[9] = wordlist[n ^ 1];
  return words.join(' ');
}
