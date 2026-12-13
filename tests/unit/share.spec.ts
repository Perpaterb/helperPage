import { test, expect } from '@playwright/test';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { codeProblem, deriveKeys, deriveShareKeys, newCode, newShareCode, shareCodeProblem } from '../../src/sync/crypto';
import { boardRows, sharedRows, stateToRows } from '../../src/sync/rows';
import { scopeOf, sharedSheetClash, sheetsInScope } from '../../src/sheet/scope';
import type { AppState } from '../../src/types';

test('US-024: shared tab codes are 10 list words with a checksum that catches any changed word', async () => {
  for (let n = 0; n < 50; n++) {
    const code = await newShareCode();
    const words = code.split(' ');
    expect(words).toHaveLength(10);
    for (const w of words) expect(wordlist).toContain(w);
    expect(await shareCodeProblem(code)).toBeNull();
  }
  // Changing only checksum bits of the last word is always caught.
  const code = await newShareCode();
  const words = code.split(' ');
  const last = wordlist.indexOf(words[9]);
  for (let bit = 0; bit < 6; bit++) {
    const bad = [...words.slice(0, 9), wordlist[last ^ (1 << bit)]].join(' ');
    expect(await shareCodeProblem(bad)).toContain("don't make a valid code");
  }
  // A board code is named as one, and isn't accepted the other way round either.
  expect(await shareCodeProblem(newCode())).toContain("That's a 12 word board sync code");
  expect(codeProblem(code)).toContain('A sync code is 12 words; this has 10.');
});

test('US-024: shared tab codes open different vaults from board codes', async () => {
  const code = await newShareCode();
  const a = await deriveShareKeys(code);
  const b = await deriveShareKeys(code.toUpperCase().split(' ').join('-'));
  expect(a.vaultId).toBe(b.vaultId);
  expect(a.writeToken).not.toBe(a.vaultId);
  const board = await deriveKeys(newCode());
  expect(board.vaultId).not.toBe(a.vaultId);
});

const layout = { 12: { x: 0, y: 0, w: 2, h: 2 } };
function board(): AppState {
  return {
    tabs: [
      { id: 'tab_a', title: 'Mine' },
      { id: 'tab_s', title: 'My name for it', bgLight: '#ff0000', share: { code: 'x', name: 'Shared' } }
    ],
    items: {
      a1: { id: 'a1', type: 'sheet', parentId: 'tab_a', layouts: layout, data: { title: '', sheetId: 'Budget', rows: 1, cols: 1, cells: {} } },
      s1: { id: 's1', type: 'sheet', parentId: 'tab_s', layouts: layout, data: { title: '', sheetId: 'Budget', rows: 1, cols: 1, cells: {} } },
      f1: { id: 'f1', type: 'folder', parentId: 'tab_s', layouts: layout, data: { title: 'Folder' } },
      s2: { id: 's2', type: 'sheet', parentId: 'f1', layouts: layout, data: { title: '', sheetId: 'Totals', rows: 1, cols: 1, cells: {} } }
    },
    childOrder: { tab_a: ['a1'], tab_s: ['s1', 'f1'], f1: ['s2'] },
    activeTab: 'tab_a',
    darkMode: false,
    editMode: false,
    version: 1
  };
}

test('US-026/US-027: a shared tab\'s contents go to its vault only; the board keeps just the tab row', async () => {
  const s = board();
  const b = boardRows(s);
  expect([...b.keys()].sort()).toEqual(['item:a1', 'order:tab_a', 'tab:tab_a', 'tab:tab_s', 'tabs']);
  expect(JSON.parse(b.get('tab:tab_s')!)).toMatchObject({ title: 'My name for it', share: { code: 'x', name: 'Shared' } });
  const sh = sharedRows(s, 'tab_s');
  expect([...sh.keys()].sort()).toEqual(['item:f1', 'item:s1', 'item:s2', 'meta', 'order:f1', 'order:tab_s']);
  // Nothing personal goes to the shared vault.
  const all = [...sh.values()].join();
  expect(all).not.toContain('My name for it');
  expect(all).not.toContain('#ff0000');
  expect(JSON.parse(sh.get('meta')!)).toEqual({ tabId: 'tab_s', name: 'Shared' });
  // Together they're the whole board.
  expect(new Set([...b.keys(), ...sh.keys()].filter(k => k !== 'meta'))).toEqual(new Set(stateToRows(s).keys()));
  // A tab that isn't shared (or is gone) has no shared rows at all.
  expect(sharedRows(s, 'tab_a').size).toBe(0);
  expect(sharedRows(s, 'nope').size).toBe(0);
});

test('US-026: formula scope: a shared tab sees only its own sheets; my own sheet wins on a clash', async () => {
  const s = board();
  expect(scopeOf(s, s.items.s2)).toBe('tab_s');
  expect(scopeOf(s, s.items.a1)).toBe('own');
  expect(sheetsInScope(s, 'tab_s').map(i => i.id).sort()).toEqual(['s1', 's2']);
  // Own scope: my Budget (not the shared one), plus the shared Totals.
  expect(sheetsInScope(s, 'own').map(i => i.id).sort()).toEqual(['a1', 's2']);
  expect(sharedSheetClash(s, s.items.s1)).toBe(true);
  expect(sharedSheetClash(s, s.items.s2)).toBe(false);
  expect(sharedSheetClash(s, s.items.a1)).toBe(false);
});
