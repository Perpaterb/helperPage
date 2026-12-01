// What the top bar's reminders and due dates drop-downs list (US-022, US-023).
// Pure functions of the board and the time, so they're tested directly.

import { AppState, TodoData } from '../types';
import { MONTHS, isOverdue, parseDue } from './due';
import { collectReminders, PendingReminder } from './reminders';

const pad = (n: number) => String(n).padStart(2, '0');

// "1 Dec 2026, 11:00"
export function formatTime(ms: number) {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// The tab an item sits on, following parents up (an item may be inside a folder).
export function tabOf(state: AppState, itemId: string) {
  const seen = new Set<string>();
  let id: string | undefined = itemId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const tab = state.tabs.find(t => t.id === id);
    if (tab) return tab;
    id = state.items[id]?.parentId;
  }
  return undefined;
}

// "{tab}/{list}/{task}"
export function taskPath(state: AppState, itemId: string, text: string) {
  const item = state.items[itemId];
  const list = (item?.data as TodoData | undefined)?.title || 'To-do';
  return `${tabOf(state, itemId)?.title || ''}/${list}/${text}`;
}

export function ordinal(n: number) {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th';
  return n + suffix;
}

export interface Alert {
  missed: boolean;
}
export type Alerts = Record<string, Alert>; // reminder key -> how it went off

export interface ReminderRow {
  reminder: PendingReminder;
  label: string; // "2nd reminder for Home/To-do/Pick up kids"
  path: string;
  missed: boolean;
}

// Reminders that have gone off and haven't been dismissed, oldest first. Only
// reminders still on the board for a task that isn't done are listed (a moved
// due date makes new reminders, so the old ones drop out).
export function reminderRows(state: AppState, alerts: Alerts): ReminderRow[] {
  const all = collectReminders(state);
  const byTask = new Map<string, PendingReminder[]>();
  for (const r of all) {
    const k = r.itemId + ':' + r.entryId;
    if (!byTask.has(k)) byTask.set(k, []);
    byTask.get(k)!.push(r);
  }
  for (const list of byTask.values()) list.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
  return all
    .filter(r => !r.done && alerts[r.key])
    .map(r => {
      const siblings = byTask.get(r.itemId + ':' + r.entryId)!;
      const path = taskPath(state, r.itemId, r.text);
      const label =
        siblings.length === 1
          ? `Reminder for ${path}`
          : `${ordinal(siblings.indexOf(r) + 1)} reminder for ${path}`;
      return { reminder: r, label, path, missed: alerts[r.key].missed };
    })
    .sort((a, b) => a.reminder.at - b.reminder.at || a.label.localeCompare(b.label));
}

export const SECTIONS = ['Overdue', 'Today', 'Tomorrow', 'This week', 'This month', 'Later'] as const;
export type Section = (typeof SECTIONS)[number];

export interface DueRow {
  itemId: string;
  entryId: string;
  text: string;
  due: string;
  path: string;
  section: Section;
  sortAt: number;
}

const dayStart = (y: number, m: number, d: number) => new Date(y, m, d).getTime();

// Which heading a due date falls under, as seen at `now` (local time). Weeks
// run Monday to Sunday.
export function sectionOf(due: string, now: number): Section {
  if (isOverdue({ done: false, due }, now)) return 'Overdue';
  const p = parseDue(due)!;
  const n = new Date(now);
  const today = dayStart(n.getFullYear(), n.getMonth(), n.getDate());
  const day = dayStart(p.y, p.m - 1, p.d);
  const tomorrow = dayStart(n.getFullYear(), n.getMonth(), n.getDate() + 1);
  if (day <= today) return 'Today';
  if (day === tomorrow) return 'Tomorrow';
  const daysToSunday = (7 - n.getDay()) % 7; // getDay: 0 is Sunday
  const sunday = dayStart(n.getFullYear(), n.getMonth(), n.getDate() + daysToSunday);
  if (day <= sunday) return 'This week';
  if (p.y === n.getFullYear() && p.m - 1 === n.getMonth()) return 'This month';
  return 'Later';
}

// Every task that isn't done and has a due date, soonest first. A task with
// no time sorts at the start of its day.
export function dueRows(state: AppState, now: number): DueRow[] {
  const out: DueRow[] = [];
  for (const item of Object.values(state.items)) {
    if (item.type !== 'todo') continue;
    for (const e of (item.data as TodoData).entries) {
      const p = parseDue(e.due);
      if (e.done || !p) continue;
      out.push({
        itemId: item.id,
        entryId: e.id,
        text: e.text,
        due: e.due!,
        path: taskPath(state, item.id, e.text),
        section: sectionOf(e.due!, now),
        sortAt: new Date(p.y, p.m - 1, p.d, p.time?.h || 0, p.time?.min || 0).getTime()
      });
    }
  }
  return out.sort((a, b) => a.sortAt - b.sortAt || a.path.localeCompare(b.path));
}
