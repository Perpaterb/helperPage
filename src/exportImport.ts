// Export chosen tabs (US-020) and import that adds tabs without touching
// anything already on the board (US-021).

import { nanoid } from 'nanoid';
import { AppState, Item, SheetData, Tab, emptyState } from './types';
import { migrateState } from './store';
import { collectReminders, claim } from './todo/reminders';
import { renameSheetInFormula, sameSheetId } from './sheet/refs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// When this browser last exported (for the sync warning in US-016).
export const LAST_EXPORT_KEY = 'helperpage.lastExport.v1';

export interface ExportFile {
  version: 1;
  tabs: Tab[];
  items: Record<string, Item>;
  childOrder: Record<string, string[]>;
}

// The tab an item sits on, following folders up; null for an item whose
// parent is gone.
function tabOf(state: Pick<AppState, 'items' | 'tabs'>, item: Item): string | null {
  const tabIds = new Set(state.tabs.map(t => t.id));
  let parent = item.parentId;
  for (let hops = 0; hops < 100; hops++) {
    if (tabIds.has(parent)) return parent;
    const up = state.items[parent];
    if (!up) return null;
    parent = up.parentId;
  }
  return null;
}

function itemsOnTabs(state: Pick<AppState, 'items' | 'tabs'>, tabIds: Set<string>): Item[] {
  return Object.values(state.items).filter(it => {
    const t = tabOf(state, it);
    return t != null && tabIds.has(t);
  });
}

// The chosen tabs and everything on them. Per-browser settings stay out.
export function buildExport(state: AppState, tabIds: string[]): ExportFile {
  const chosen = new Set(tabIds);
  // A shared tab goes out as an ordinary tab, without its code (US-027).
  const tabs = state.tabs.filter(t => chosen.has(t.id)).map(({ share: _share, ...t }) => t);
  const items = itemsOnTabs(state, chosen);
  const ids = new Set(items.map(i => i.id));
  const childOrder: Record<string, string[]> = {};
  for (const key of [...chosen, ...ids]) {
    if (state.childOrder[key]) childOrder[key] = state.childOrder[key].filter(id => ids.has(id));
  }
  return { version: 1, tabs, items: Object.fromEntries(items.map(i => [i.id, i])), childOrder };
}

const dateText = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
// Characters Windows, macOS or Linux won't take in a file name.
const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim() || 'Tab';

export function exportFileName(state: AppState, tabIds: string[], now = new Date()) {
  const date = dateText(now);
  if (tabIds.length === state.tabs.length) return `helperpage-${date}.json`;
  if (tabIds.length === 1) {
    const t = state.tabs.find(x => x.id === tabIds[0]);
    return `helperpage-${safe(t?.title || '')}-${date}.json`;
  }
  return `helperpage-${tabIds.length} tabs-${date}.json`;
}

export function downloadExport(state: AppState, tabIds: string[]) {
  const file = buildExport(state, tabIds);
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFileName(state, tabIds);
  a.click();
  URL.revokeObjectURL(url);
  try {
    localStorage.setItem(LAST_EXPORT_KEY, String(Date.now()));
  } catch {
    // Not being able to record it doesn't stop the export.
  }
}

// Reads an export file, old or new, or throws with a message for the person.
export function readImportFile(text: string): AppState {
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("This file isn't a HelperPage export (it isn't valid JSON).");
  }
  if (!parsed || typeof parsed !== 'object' || typeof parsed.items !== 'object' || !parsed.items) {
    throw new Error("This file isn't a HelperPage export.");
  }
  const state = migrateState(parsed);
  if (!Array.isArray(state.tabs) || !state.tabs.length) throw new Error('This file has no tabs in it.');
  return state;
}

// "Recipes" taken gives "Recipes (2)", then "Recipes (3)".
export function freeTitle(title: string, taken: Set<string>) {
  if (!taken.has(title)) return title;
  for (let n = 2; ; n++) {
    const t = `${title} (${n})`;
    if (!taken.has(t)) return t;
  }
}

// Adds the chosen tabs of `file` after the board's tabs, every tab and item
// with a fresh ID. Nothing already on the board changes.
export function addTabs(
  state: AppState,
  file: AppState,
  tabIds: string[]
): { state: AppState; addedTabs: string[] } {
  const chosen = new Set(tabIds);
  const map = new Map<string, string>();
  const tabs = file.tabs.filter(t => chosen.has(t.id));
  for (const t of tabs) map.set(t.id, 'tab_' + nanoid(8));
  const items = itemsOnTabs(file, chosen);
  for (const it of items) map.set(it.id, 'i_' + nanoid(8));

  const taken = new Set(state.tabs.map(t => t.title));
  const newTabs = tabs.map(t => {
    const title = freeTitle(t.title, taken);
    taken.add(title);
    const { share: _share, ...plain } = t; // copies are never shared tabs
    return { ...plain, id: map.get(t.id)!, title };
  });
  const newItems = { ...state.items };
  const copies: Item[] = [];
  for (const it of items) {
    const copy = structuredClone(it);
    copy.id = map.get(it.id)!;
    copy.parentId = map.get(it.parentId)!;
    newItems[copy.id] = copy;
    copies.push(copy);
  }
  renameClashingSheets(state, copies);
  const childOrder = { ...state.childOrder };
  for (const [oldId, newId] of map) {
    const order = file.childOrder[oldId];
    if (order || chosen.has(oldId)) childOrder[newId] = (order || []).filter(id => map.has(id)).map(id => map.get(id)!);
  }
  // Items missing from their parent's order (an old or hand-edited file) still show.
  for (const it of items) {
    const parent = map.get(it.parentId)!;
    const order = (childOrder[parent] ||= []);
    const id = map.get(it.id)!;
    if (!order.includes(id)) order.push(id);
  }
  return {
    state: { ...state, tabs: [...state.tabs, ...newTabs], items: newItems, childOrder },
    addedTabs: newTabs.map(t => t.id)
  };
}

// Sheet IDs are used in formulas (`Budget!A1`) and must be unique on the
// board, so an imported sheet whose ID is taken becomes Budget_2, and formulas
// in the imported sheets follow the new name.
function renameClashingSheets(state: AppState, imported: Item[]) {
  const sheets = imported.filter(it => it.type === 'sheet');
  const taken = [
    ...Object.values(state.items).filter(it => it.type === 'sheet').map(it => (it.data as SheetData).sheetId),
    ...sheets.map(it => (it.data as SheetData).sheetId)
  ].filter(Boolean);
  const isTaken = (id: string) => taken.some(t => sameSheetId(t, id));
  const boardIds = Object.values(state.items)
    .filter(it => it.type === 'sheet')
    .map(it => (it.data as SheetData).sheetId);
  const renames: [string, string][] = [];
  for (const it of sheets) {
    const data = it.data as SheetData;
    if (!boardIds.some(b => sameSheetId(b, data.sheetId))) continue;
    let n = 2;
    let id: string;
    do id = `${data.sheetId.slice(0, 26)}_${n++}`;
    while (isTaken(id));
    taken.push(id);
    renames.push([data.sheetId, id]);
    data.sheetId = id;
  }
  if (!renames.length) return;
  for (const it of sheets) {
    const data = it.data as SheetData;
    for (const key of Object.keys(data.cells)) {
      let raw = data.cells[key];
      for (const [from, to] of renames) raw = renameSheetInFormula(raw, from, to);
      data.cells[key] = raw;
    }
  }
}

// Takes tabs (and everything on them) off the board: "Undo import".
export function removeTabs(state: AppState, tabIds: string[]): AppState {
  const gone = new Set(tabIds);
  const tabs = state.tabs.filter(t => !gone.has(t.id));
  if (!tabs.length) return state;
  const doomed = new Set(itemsOnTabs(state, gone).map(i => i.id));
  const items = Object.fromEntries(Object.entries(state.items).filter(([id]) => !doomed.has(id)));
  const childOrder = Object.fromEntries(
    Object.entries(state.childOrder).filter(([k]) => !gone.has(k) && !doomed.has(k))
  );
  const activeTab = gone.has(state.activeTab) ? tabs[0].id : state.activeTab;
  return { ...state, tabs, items, childOrder, activeTab };
}

// Restore: the file becomes the board. This browser keeps its own settings.
export function restoreBoard(state: AppState, file: AppState): AppState {
  const active = file.tabs.some(t => t.id === state.activeTab) ? state.activeTab : file.tabs[0].id;
  const tabs = file.tabs.map(({ share: _share, ...t }) => t); // never shared (US-027)
  return { ...emptyState(), ...file, tabs, activeTab: active, darkMode: state.darkMode, editMode: false };
}

// Reminders on these tabs whose time has passed count as gone off, so an
// imported list doesn't greet the person with a pile of missed reminders.
export async function settlePastReminders(state: AppState, tabIds: string[], now = Date.now()) {
  const chosen = new Set(tabIds);
  const all = collectReminders(state);
  const onTabs = new Set(itemsOnTabs(state, chosen).map(i => i.id));
  const past = all.filter(r => onTabs.has(r.itemId) && r.at <= now).map(r => r.key);
  if (past.length) await claim(past, new Set(all.map(r => r.key)));
}
