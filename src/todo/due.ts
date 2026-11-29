// Due dates for to-do tasks. Stored as local time strings, 'YYYY-MM-DD' or
// 'YYYY-MM-DDTHH:mm', so a task due at 9am stays due at 9am wherever it's opened.

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Reminders for a task with no time count back from this hour on the day.
export const DATE_ONLY_REMINDER_HOUR = 9;

export interface DueParts {
  y: number;
  m: number; // 1-12
  d: number;
  time?: { h: number; min: number };
}

const pad = (n: number) => String(n).padStart(2, '0');

export function daysInMonth(y: number, m: number) {
  return new Date(y, m, 0).getDate();
}

export function parseDue(due: string | undefined): DueParts | null {
  if (!due) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(due);
  if (!m) return null;
  const parts: DueParts = { y: +m[1], m: +m[2], d: +m[3] };
  if (m[4] != null) parts.time = { h: +m[4], min: +m[5] };
  return parts;
}

export function formatDueString(p: DueParts) {
  const date = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  return p.time ? `${date}T${pad(p.time.h)}:${pad(p.time.min)}` : date;
}

// "28 Jun 2026" or "28 Jun 2026, 14:30"
export function formatDue(due: string | undefined) {
  const p = parseDue(due);
  if (!p) return '';
  const date = `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
  return p.time ? `${date}, ${pad(p.time.h)}:${pad(p.time.min)}` : date;
}

// The moment a task becomes overdue: its due time, or the start of the next
// day when it has no time.
export function overdueAt(due: string | undefined): number | null {
  const p = parseDue(due);
  if (!p) return null;
  if (p.time) return new Date(p.y, p.m - 1, p.d, p.time.h, p.time.min).getTime();
  return new Date(p.y, p.m - 1, p.d + 1).getTime();
}

export function isOverdue(entry: { done: boolean; due?: string }, now: number) {
  const at = overdueAt(entry.due);
  return !entry.done && at != null && now >= at;
}

// The time reminders count back from.
export function reminderAnchor(due: string | undefined): number | null {
  const p = parseDue(due);
  if (!p) return null;
  const t = p.time || { h: DATE_ONLY_REMINDER_HOUR, min: 0 };
  return new Date(p.y, p.m - 1, p.d, t.h, t.min).getTime();
}

export function reminderAt(due: string | undefined, before: number): number | null {
  const a = reminderAnchor(due);
  return a == null ? null : a - before * 60_000;
}

export const UNITS = [
  { key: 'minutes', one: 'minute', mins: 1 },
  { key: 'hours', one: 'hour', mins: 60 },
  { key: 'days', one: 'day', mins: 1440 },
  { key: 'weeks', one: 'week', mins: 10080 }
] as const;
export type UnitKey = (typeof UNITS)[number]['key'];

export const PRESETS = [0, 5, 15, 30, 60, 1440, 10080];

// "At the due time", "15 minutes before", "2 days before"
export function describeBefore(before: number) {
  if (before === 0) return 'At the due time';
  const unit = [...UNITS].reverse().find(u => before % u.mins === 0)!;
  const n = before / unit.mins;
  return `${n} ${n === 1 ? unit.one : unit.key} before`;
}
