import { test, expect } from '@playwright/test';
import { addTabs, buildExport, exportFileName, readImportFile, removeTabs } from '../../src/exportImport';
import type { AppState, Item } from '../../src/types';

const item = (id: string, parentId: string, type: Item['type'], data: any): Item => ({
  id,
  type,
  parentId,
  data,
  layouts: { 12: { x: 0, y: 0, w: 2, h: 2 } }
});

// Home: a to-do. Recipes: a folder holding a note. Money: a sheet called Budget.
function board(): AppState {
  return {
    tabs: [
      { id: 'tab_home', title: 'Home' },
      { id: 'tab_rec', title: 'Recipes', bgLight: '#ffeecc' },
      { id: 'tab_money', title: 'Money' }
    ],
    items: {
      todo1: item('todo1', 'tab_home', 'todo', { title: 'Jobs', entries: [{ id: 'e1', text: 'Milk', done: false }] }),
      fold1: item('fold1', 'tab_rec', 'folder', { title: 'Cakes' }),
      note1: item('note1', 'fold1', 'notes', { title: 'Sponge', markdown: 'Eggs' }),
      orphan: item('orphan', 'gone', 'notes', { title: 'Lost', markdown: '' }),
      sheet1: item('sheet1', 'tab_money', 'sheet', {
        title: 'Budget',
        sheetId: 'Budget',
        rows: 10,
        cols: 5,
        cells: { A1: '5', B1: '=Budget!A1*2', C1: '="Budget!A1"' }
      })
    },
    childOrder: { tab_home: ['todo1'], tab_rec: ['fold1'], fold1: ['note1'], tab_money: ['sheet1'] },
    activeTab: 'tab_rec',
    darkMode: true,
    editMode: false,
    version: 1
  };
}

test('US-020: an export holds the chosen tabs and everything on them, and nothing per-browser', () => {
  const f = buildExport(board(), ['tab_rec']);
  expect(f.tabs).toEqual([{ id: 'tab_rec', title: 'Recipes', bgLight: '#ffeecc' }]);
  expect(Object.keys(f.items).sort()).toEqual(['fold1', 'note1']);
  expect(f.childOrder).toEqual({ tab_rec: ['fold1'], fold1: ['note1'] });
  expect(f).not.toHaveProperty('darkMode');
  expect(f).not.toHaveProperty('activeTab');
  expect(f).not.toHaveProperty('editMode');
  // The whole board still leaves out an item whose parent is gone.
  expect(Object.keys(buildExport(board(), ['tab_home', 'tab_rec', 'tab_money']).items)).not.toContain('orphan');
});

test('US-020: the file name says what is in it', () => {
  const s = board();
  const when = new Date(2026, 10, 30);
  expect(exportFileName(s, ['tab_rec'], when)).toBe('helperpage-Recipes-30 Nov 2026.json');
  expect(exportFileName(s, ['tab_rec', 'tab_home'], when)).toBe('helperpage-2 tabs-30 Nov 2026.json');
  expect(exportFileName(s, ['tab_home', 'tab_rec', 'tab_money'], when)).toBe('helperpage-30 Nov 2026.json');
  s.tabs[1].title = 'Work/Home: "A"';
  expect(exportFileName(s, ['tab_rec'], when)).toBe('helperpage-WorkHome A-30 Nov 2026.json');
});

test('US-021: adding gives fresh IDs, renames clashing tabs, and changes nothing already there', () => {
  const s = board();
  const before = JSON.stringify(s);
  const file = readImportFile(JSON.stringify(buildExport(board(), ['tab_rec', 'tab_home'])));
  const once = addTabs(s, file, ['tab_home', 'tab_rec']);
  expect(JSON.stringify(s)).toBe(before);
  const twice = addTabs(once.state, file, ['tab_home', 'tab_rec']);
  const titles = twice.state.tabs.map(t => t.title);
  expect(titles).toEqual(['Home', 'Recipes', 'Money', 'Home (2)', 'Recipes (2)', 'Home (3)', 'Recipes (3)']);

  // The original items are untouched and the copies hang together.
  const st = twice.state;
  for (const id of ['todo1', 'fold1', 'note1', 'sheet1']) expect(st.items[id]).toEqual(s.items[id]);
  expect(Object.keys(st.items)).toHaveLength(Object.keys(s.items).length + 6);
  const recCopy = once.addedTabs[1];
  const [folder] = st.childOrder[recCopy];
  expect(st.items[folder]).toMatchObject({ type: 'folder', parentId: recCopy, data: { title: 'Cakes' } });
  const [note] = st.childOrder[folder];
  expect(st.items[note]).toMatchObject({ type: 'notes', parentId: folder, data: { markdown: 'Eggs' } });
  expect(new Set(st.tabs.map(t => t.id)).size).toBe(st.tabs.length);
});

test('US-021: an imported sheet whose ID is taken is renamed, and its formulas follow', () => {
  const s = board();
  const file = readImportFile(JSON.stringify(buildExport(s, ['tab_money'])));
  const { state, addedTabs } = addTabs(s, file, ['tab_money']);
  const copy = state.items[state.childOrder[addedTabs[0]][0]];
  expect(copy.data).toMatchObject({ sheetId: 'Budget_2', cells: { B1: '=Budget_2!A1*2', C1: '="Budget!A1"' } });
  expect((state.items.sheet1.data as any).sheetId).toBe('Budget');
  const again = addTabs(state, file, ['tab_money']);
  expect((again.state.items[again.state.childOrder[again.addedTabs[0]][0]].data as any).sheetId).toBe('Budget_3');
});

test('US-021: undo import removes exactly the added tabs', () => {
  const s = board();
  const { state, addedTabs } = addTabs(s, readImportFile(JSON.stringify(buildExport(s, ['tab_rec']))), ['tab_rec']);
  const back = removeTabs({ ...state, activeTab: addedTabs[0] }, addedTabs);
  expect(back.tabs).toEqual(s.tabs);
  expect(back.items).toEqual(s.items);
  expect(back.childOrder).toEqual(s.childOrder);
  expect(back.activeTab).toBe('tab_home');
});

test('US-021: files from before tabs existed still import, and junk is refused with a message', () => {
  const old = readImportFile(
    JSON.stringify({ items: { a: item('a', 'root', 'notes', { title: 'N', markdown: '' }) }, childOrder: { root: ['a'] } })
  );
  expect(old.tabs.map(t => t.title)).toEqual(['Home']);
  const { state } = addTabs(board(), old, [old.tabs[0].id]);
  expect(state.tabs.at(-1)!.title).toBe('Home (2)');
  expect(Object.values(state.items).filter(i => i.data && (i.data as any).title === 'N')).toHaveLength(1);
  expect(() => readImportFile('not json')).toThrow(/isn't valid JSON/);
  expect(() => readImportFile('{"hello": 1}')).toThrow(/isn't a HelperPage export/);
});
