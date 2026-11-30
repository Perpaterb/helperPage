import { test, expect } from '@playwright/test';
import { applyRows, rowsToState, stateToRows } from '../../src/sync/rows';
import { codeProblem, decryptRow, deriveKeys, encryptRow, newCode, rowIdFor } from '../../src/sync/crypto';
import type { AppState } from '../../src/types';

const layout = { 12: { x: 0, y: 0, w: 2, h: 2 } };
function board(): AppState {
  return {
    tabs: [
      { id: 'tab_a', title: 'A' },
      { id: 'tab_b', title: 'B' }
    ],
    items: {
      n1: { id: 'n1', type: 'notes', parentId: 'tab_a', layouts: layout, data: { title: 'One', markdown: '' } },
      f1: { id: 'f1', type: 'folder', parentId: 'tab_b', layouts: layout, data: { title: 'Folder' } },
      n2: { id: 'n2', type: 'notes', parentId: 'f1', layouts: layout, data: { title: 'Two', markdown: '' } }
    },
    childOrder: { tab_a: ['n1'], tab_b: ['f1'], f1: ['n2'] },
    activeTab: 'tab_b',
    darkMode: true,
    editMode: false,
    version: 1
  };
}

test('US-018: the board survives being turned into rows and back; per-browser settings are not rows', () => {
  const s = board();
  const rows = stateToRows(s);
  expect([...rows.keys()].sort()).toEqual(
    ['item:f1', 'item:n1', 'item:n2', 'order:f1', 'order:tab_a', 'order:tab_b', 'tab:tab_a', 'tab:tab_b', 'tabs'].sort()
  );
  for (const json of rows.values()) expect(json).not.toMatch(/darkMode|activeTab|editMode/);
  const back = rowsToState({ activeTab: 'tab_b', darkMode: false, editMode: false }, rows);
  expect(back).toEqual({ ...s, darkMode: false });
});

test('US-018: rows arriving out of step still give a board that hangs together', () => {
  const s = board();
  // A new item whose parent order hasn't arrived yet goes on the end.
  const added = applyRows(s, [
    { key: 'item:n3', json: JSON.stringify({ id: 'n3', type: 'notes', parentId: 'tab_a', layouts: layout, data: { title: 'Three', markdown: '' } }) }
  ]);
  expect(added.childOrder.tab_a).toEqual(['n1', 'n3']);
  // A deleted item drops out of its order; a deleted tab drops out of the tab list.
  const gone = applyRows(added, [
    { key: 'item:n1', json: null },
    { key: 'tab:tab_b', json: null }
  ]);
  expect(gone.childOrder.tab_a).toEqual(['n3']);
  expect(gone.tabs.map(t => t.id)).toEqual(['tab_a']);
  expect(gone.activeTab).toBe('tab_a'); // the open tab was deleted
  // A tab whose place in the tab order hasn't arrived is still shown.
  const tab = applyRows(s, [{ key: 'tab:tab_c', json: JSON.stringify({ id: 'tab_c', title: 'C' }) }]);
  expect(tab.tabs.map(t => t.id)).toEqual(['tab_a', 'tab_b', 'tab_c']);
  expect(tab.childOrder.tab_c).toEqual([]);
});

test('US-016: codes are 12 words, mistakes are named, and each code gives its own keys', async () => {
  const code = newCode();
  expect(code.split(' ')).toHaveLength(12);
  expect(codeProblem(code)).toBeNull();
  expect(codeProblem(code.toUpperCase().replace(/ /g, '-'))).toBeNull();
  expect(codeProblem('abandon abandon')).toBe('A sync code is 12 words; this has 2.');

  const a = await deriveKeys(code);
  const again = await deriveKeys(code);
  const b = await deriveKeys(newCode());
  expect(a.vaultId).toMatch(/^[0-9a-f]{64}$/);
  expect(a.writeToken).toMatch(/^[0-9a-f]{64}$/);
  expect(again.vaultId).toBe(a.vaultId);
  expect(again.writeToken).toBe(a.writeToken);
  expect(a.writeToken).not.toBe(a.vaultId);
  expect(b.vaultId).not.toBe(a.vaultId);
  expect(await rowIdFor(a, 'item:n1')).toBe(await rowIdFor(again, 'item:n1'));
  expect(await rowIdFor(a, 'item:n1')).not.toBe(await rowIdFor(b, 'item:n1'));
});

test('US-018: rows are encrypted, tied to their row, and only the right code opens them', async () => {
  const a = await deriveKeys(newCode());
  const b = await deriveKeys(newCode());
  const id = await rowIdFor(a, 'item:n1');
  const data = await encryptRow(a, id, '{"secret":"plan"}');
  expect(Buffer.from(data, 'base64').toString('latin1')).not.toContain('secret');
  expect(await encryptRow(a, id, '{"secret":"plan"}')).not.toBe(data); // fresh IV each time
  expect(await decryptRow(a, id, data)).toBe('{"secret":"plan"}');
  await expect(decryptRow(b, id, data)).rejects.toThrow();
  await expect(decryptRow(a, await rowIdFor(a, 'item:n2'), data)).rejects.toThrow();
});
