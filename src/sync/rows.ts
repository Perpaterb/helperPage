// The board as sync rows (US-018): one row per tab, per item, and per list of
// children (a tab's or folder's item order), plus one for the order of tabs.
// Merging is row by row, so changes to different items never overwrite each
// other. Dark mode, edit mode and the active tab are not rows: they stay per
// browser.

import { AppState, Item, Tab } from '../types';

export type Rows = Map<string, string>; // row key -> JSON

export function stateToRows(s: AppState): Rows {
  const rows: Rows = new Map();
  rows.set('tabs', JSON.stringify(s.tabs.map(t => t.id)));
  for (const t of s.tabs) rows.set('tab:' + t.id, JSON.stringify(t));
  for (const it of Object.values(s.items)) rows.set('item:' + it.id, JSON.stringify(it));
  for (const [parent, order] of Object.entries(s.childOrder)) rows.set('order:' + parent, JSON.stringify(order));
  return rows;
}

// Tabs whose contents live in a shared tab vault (US-024).
export const sharedTabIds = (s: Pick<AppState, 'tabs'>) => new Set(s.tabs.filter(t => t.share).map(t => t.id));

// The tab an item sits on, following folders up (older boards can have items
// whose parent is a folder); null when its parent is gone.
export function tabOfItem(s: Pick<AppState, 'items' | 'tabs'>, item: Pick<Item, 'parentId'>): string | null {
  let parent = item.parentId;
  for (let hops = 0; hops < 100; hops++) {
    if (s.tabs.some(t => t.id === parent)) return parent;
    const up = s.items[parent];
    if (!up) return null;
    parent = up.parentId;
  }
  return null;
}

// The board vault's rows: everything except what's inside shared tabs. A
// shared tab's own row stays, with its code (US-027).
export function boardRows(s: AppState): Rows {
  const shared = sharedTabIds(s);
  const rows = stateToRows(s);
  if (!shared.size) return rows;
  for (const it of Object.values(s.items)) {
    const tab = tabOfItem(s, it);
    if (tab && shared.has(tab)) {
      rows.delete('item:' + it.id);
      rows.delete('order:' + it.id); // a folder's own child order
    }
  }
  for (const id of shared) rows.delete('order:' + id);
  return rows;
}

// A shared tab vault's rows: a fixed `meta` row, the tab's items and its
// item order. The tab's name, colour and place stay with each person.
export function sharedRows(s: AppState, tabId: string): Rows {
  const rows: Rows = new Map();
  const tab = s.tabs.find(t => t.id === tabId);
  if (!tab?.share) return rows;
  rows.set('meta', JSON.stringify({ tabId, name: tab.share.name }));
  for (const it of Object.values(s.items)) {
    if (tabOfItem(s, it) !== tabId) continue;
    rows.set('item:' + it.id, JSON.stringify(it));
    if (s.childOrder[it.id]) rows.set('order:' + it.id, JSON.stringify(s.childOrder[it.id]));
  }
  rows.set('order:' + tabId, JSON.stringify(s.childOrder[tabId] || []));
  return rows;
}

export interface RowChange {
  key: string;
  json: string | null; // null: the row was deleted
}

// The board with these rows replaced or removed, tidied so it always hangs
// together (rows from one save can arrive in separate pulls).
export function applyRows(s: AppState, changes: RowChange[]): AppState {
  if (!changes.length) return s;
  const rows = stateToRows(s);
  for (const c of changes) {
    if (c.json == null) rows.delete(c.key);
    else rows.set(c.key, c.json);
  }
  return rowsToState(s, rows);
}

export function rowsToState(s: Pick<AppState, 'activeTab' | 'darkMode' | 'editMode'>, rows: Rows): AppState {
  const tabRows = new Map<string, Tab>();
  const items: Record<string, Item> = {};
  const childOrder: Record<string, string[]> = {};
  let tabOrder: string[] = [];
  for (const [key, json] of rows) {
    const v = JSON.parse(json);
    if (key === 'tabs') tabOrder = v;
    else if (key.startsWith('tab:')) tabRows.set(key.slice(4), v);
    else if (key.startsWith('item:')) items[key.slice(5)] = v;
    else if (key.startsWith('order:')) childOrder[key.slice(6)] = v;
  }
  const tabs = tabOrder.filter(id => tabRows.has(id)).map(id => tabRows.get(id)!);
  for (const [id, t] of tabRows) if (!tabOrder.includes(id)) tabs.push(t);

  // Orders list only items that exist, each once; an item missing from its
  // parent's order goes on the end.
  for (const key of Object.keys(childOrder)) {
    const seen = new Set<string>();
    childOrder[key] = childOrder[key].filter(id => items[id] && items[id].parentId === key && !seen.has(id) && seen.add(id));
  }
  for (const id of Object.keys(childOrder)) if (!tabRows.has(id) && !items[id]) delete childOrder[id];
  for (const it of Object.values(items)) {
    const order = (childOrder[it.parentId] ||= []);
    if (!order.includes(it.id)) order.push(it.id);
  }
  for (const t of tabs) childOrder[t.id] ||= [];

  const activeTab = tabs.some(t => t.id === s.activeTab) ? s.activeTab : tabs[0]?.id;
  return {
    items,
    childOrder,
    tabs,
    activeTab,
    darkMode: s.darkMode,
    editMode: s.editMode,
    version: 1
  } as AppState;
}

// A quick string hash (cyrb53), used to tell whether a row changed since it
// was last synced without keeping a second copy of the board.
export function hashOf(str: string) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
