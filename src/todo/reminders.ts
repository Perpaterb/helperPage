import { AppState, TodoData } from '../types';
import { reminderAt } from './due';

// Every reminder on the board, across all tabs. A reminder's key includes the
// task's due date, so moving the due date makes it a new reminder that goes
// off again.

export interface PendingReminder {
  key: string;
  itemId: string;
  entryId: string;
  at: number;
  text: string;
  due: string;
  listTitle: string;
  tabTitle: string;
  done: boolean;
}

export const FIRED_KEY = 'helperpage.reminders.v1';
const PRUNE_MS = 30 * 86_400_000;

export function collectReminders(state: AppState): PendingReminder[] {
  const out: PendingReminder[] = [];
  for (const item of Object.values(state.items)) {
    if (item.type !== 'todo') continue;
    const data = item.data as TodoData;
    const tabTitle = state.tabs.find(t => t.id === item.parentId)?.title || '';
    for (const e of data.entries) {
      if (!e.due || !e.reminders) continue;
      for (const r of e.reminders) {
        const at = reminderAt(e.due, r.before);
        if (at == null) continue;
        out.push({
          key: `${item.id}:${e.id}:${r.id}:${e.due}`,
          itemId: item.id,
          entryId: e.id,
          at,
          text: e.text,
          due: e.due,
          listTitle: data.title || 'To-do',
          tabTitle,
          done: e.done
        });
      }
    }
  }
  return out;
}

function readFired(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(FIRED_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function isFired(key: string) {
  return key in readFired();
}

// Marks these reminders as gone off and returns the ones this browser tab
// claimed. Runs under a Web Lock where available, so when two tabs of
// HelperPage check at the same moment only one of them shows each reminder.
// Keys for reminders no longer on the board are dropped after 30 days to keep
// the record small (not straight away: another tab may have a newer board).
export async function claim(keys: string[], live: Set<string>): Promise<string[]> {
  const run = () => {
    const fired = readFired();
    const mine = keys.filter(k => !(k in fired));
    const now = Date.now();
    for (const k of mine) fired[k] = now;
    for (const k of Object.keys(fired)) if (!live.has(k) && now - fired[k] > PRUNE_MS) delete fired[k];
    try {
      localStorage.setItem(FIRED_KEY, JSON.stringify(fired));
    } catch {
      // Storage full or blocked: still show them in this tab.
    }
    return mine;
  };
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request('helperpage-reminders', run);
  }
  return run();
}
