// Which spreadsheets a formula can see (US-026). A shared tab's formulas only
// see that tab's sheets, so everyone who shares it gets the same answers.
// Everywhere else sees the board's own sheets plus shared ones; when a shared
// sheet has the same ID as one of my own, mine wins.

import { AppState, Item, SheetData } from '../types';
import { sharedTabIds, tabOfItem } from '../sync/rows';
import { sameSheetId } from './refs';

const OWN = 'own';

// The scope a sheet item's formulas run in: a shared tab's ID, or 'own'.
export function scopeOf(state: Pick<AppState, 'tabs' | 'items'>, item: Pick<Item, 'parentId'>): string {
  const tab = tabOfItem(state, item);
  return tab && state.tabs.some(t => t.id === tab && t.share) ? tab : OWN;
}

export function sheetsInScope(state: Pick<AppState, 'tabs' | 'items'>, scope: string): Item[] {
  const sheets = Object.values(state.items).filter(i => i.type === 'sheet');
  if (scope !== OWN) return sheets.filter(i => tabOfItem(state, i) === scope);
  const shared = sharedTabIds(state);
  const isShared = (i: Item) => shared.has(tabOfItem(state, i) ?? '');
  const own = sheets.filter(i => !isShared(i));
  const ownIds = own.map(i => (i.data as SheetData).sheetId).filter(Boolean);
  const visibleShared = sheets.filter(
    i => isShared(i) && !ownIds.some(id => sameSheetId(id, (i.data as SheetData).sheetId))
  );
  return [...own, ...visibleShared];
}

// A sheet in a shared tab whose ID is also used on my own board: my own
// formulas use mine, so the edit popup warns about it.
export function sharedSheetClash(state: Pick<AppState, 'tabs' | 'items'>, item: Item): boolean {
  if (item.type !== 'sheet' || scopeOf(state, item) === OWN) return false;
  const id = (item.data as SheetData).sheetId;
  const shared = sharedTabIds(state);
  return Object.values(state.items).some(
    o =>
      o.type === 'sheet' &&
      o.id !== item.id &&
      !shared.has(tabOfItem(state, o) ?? '') &&
      sameSheetId((o.data as SheetData).sheetId, id)
  );
}
