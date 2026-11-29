// The fill handle (US-015): continuing a selection along a row or column.
// Works on what was typed in the cells (not their results), so it needs no
// formula engine.

import { cellKey, isFormula } from './refs';

const DAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
// Short names first, so "May" continues as Jun.
const NAME_LISTS = [DAYS_SHORT, DAYS_LONG, MONTHS_SHORT, MONTHS_LONG];

const NUMBER = /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const TEXT_NUMBER = /^(.*?)(\d+)(\D*)$/;
const DATE = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/;

// Values of `count` cells continuing `source` (in fill order: when filling up
// or left, `source` is reversed and `backwards` is set, so a single cell
// counts down). `shift` moves a formula's references by `distance` cells
// along the fill direction.
export function fillLine(
  source: string[],
  count: number,
  shift: (formula: string, distance: number) => string,
  backwards = false
): string[] {
  const n = source.length;
  if (!n || count <= 0) return [];
  // Formulas, or a mix with them, repeat the source with references moved.
  if (source.some(isFormula)) {
    return Array.from({ length: count }, (_, k) => {
      const j = k % n;
      const v = source[j];
      return isFormula(v) ? shift(v, n + k - j) : v;
    });
  }
  // A single number is copied, as in Excel and Google Sheets.
  if (n === 1 && NUMBER.test(source[0].trim())) return repeat(source, count);
  const one = backwards ? -1 : 1; // the step for a single cell
  return (
    numbers(source, count) ??
    names(source, count, one) ??
    dates(source, count, one) ??
    textNumbers(source, count, one) ??
    repeat(source, count)
  );
}

function repeat(source: string[], count: number) {
  return Array.from({ length: count }, (_, k) => source[k % source.length]);
}

const tidy = (x: number) => String(Number(x.toPrecision(12)));

// Two or more numbers continue along their straight-line trend (the step, when
// evenly spaced); a single number is copied.
function numbers(source: string[], count: number) {
  if (source.length < 2 || !source.every(s => NUMBER.test(s.trim()))) return null;
  const ys = source.map(s => Number(s));
  const n = ys.length;
  const mx = (n - 1) / 2;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  ys.forEach((y, x) => {
    num += (x - mx) * (y - my);
    den += (x - mx) ** 2;
  });
  const slope = num / den;
  return Array.from({ length: count }, (_, k) => tidy(my + slope * (n + k - mx)));
}

// Mon, Tue / Monday / Jan, Feb / January, wrapping round, keeping the case style.
function names(source: string[], count: number, one: number) {
  for (const list of NAME_LISTS) {
    const idx = source.map(s => list.findIndex(x => x.toLowerCase() === s.trim().toLowerCase()));
    if (idx.some(i => i < 0)) continue;
    const len = list.length;
    const s = idx.length > 1 ? stepOf(idx.slice(1).map((i, k) => (i - idx[k] + len) % len)) : (one + len) % len;
    if (s === null) return null;
    const style = caseOf(source[0].trim());
    const last = idx[idx.length - 1];
    return Array.from({ length: count }, (_, k) => style(list[(last + s * (k + 1)) % len]));
  }
  return null;
}

function caseOf(s: string): (x: string) => string {
  if (s.length > 1 && s === s.toUpperCase()) return x => x.toUpperCase();
  if (s === s.toLowerCase()) return x => x.toLowerCase();
  return x => x;
}

// The same step between every pair, or null.
function stepOf(steps: number[]): number | null {
  if (!steps.length) return null;
  return steps.every(s => s === steps[0]) ? steps[0] : null;
}

// Dates typed as DD MMM YYYY: by a day, or by the selection's step in days, or
// in months when they share a day of the month (1 Jan, 1 Feb gives 1 Mar).
function dates(source: string[], count: number, one: number) {
  const ds = source.map(s => {
    const m = DATE.exec(s.trim());
    if (!m) return null;
    const mon = MONTHS_SHORT.findIndex(x => x.toLowerCase() === m[2].toLowerCase());
    if (mon < 0) return null;
    const d = new Date(Date.UTC(+m[3], mon, +m[1]));
    return d.getUTCDate() === +m[1] ? d : null;
  });
  if (ds.some(d => !d)) return null;
  const all = ds as Date[];
  const fmt = (d: Date) => `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const last = all[all.length - 1];
  if (all.length > 1 && all.every(d => d.getUTCDate() === all[0].getUTCDate())) {
    const monthIndex = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();
    const step = stepOf(all.slice(1).map((d, k) => monthIndex(d) - monthIndex(all[k])));
    if (step !== null && step !== 0) {
      return Array.from({ length: count }, (_, k) => {
        const mi = monthIndex(last) + step * (k + 1);
        const y = Math.floor(mi / 12);
        const mo = mi - y * 12;
        const day = Math.min(last.getUTCDate(), new Date(Date.UTC(y, mo + 1, 0)).getUTCDate());
        return fmt(new Date(Date.UTC(y, mo, day)));
      });
    }
  }
  const DAY = 86_400_000;
  const step = all.length > 1 ? stepOf(all.slice(1).map((d, k) => Math.round((d.getTime() - all[k].getTime()) / DAY))) : one;
  if (step === null) return null;
  return Array.from({ length: count }, (_, k) => fmt(new Date(last.getTime() + step * (k + 1) * DAY)));
}

// "Item 1" gives "Item 2"; "Q01, Q03" gives "Q05", keeping the zero padding.
function textNumbers(source: string[], count: number, one: number) {
  const ms = source.map(s => TEXT_NUMBER.exec(s));
  if (ms.some(m => !m)) return null;
  const all = ms as RegExpExecArray[];
  if (!all.every(m => m[1] === all[0][1] && m[3] === all[0][3])) return null;
  const nums = all.map(m => parseInt(m[2], 10));
  const step = nums.length > 1 ? stepOf(nums.slice(1).map((x, k) => x - nums[k])) : one;
  if (step === null) return null;
  const width = all[all.length - 1][2].length;
  const last = nums[nums.length - 1];
  return Array.from({ length: count }, (_, k) => {
    const v = last + step * (k + 1);
    const digits = String(Math.abs(v)).padStart(width, '0');
    return all[0][1] + (v < 0 ? '-' : '') + digits + all[0][3];
  });
}

// A reference: optional sheet (Name! or 'Name'!), then $A$1. Not part of a
// longer name (LOG10, A1B) and not a function call (ATAN2().
const REF = /(^|[^A-Za-z0-9_.$'])((?:[A-Za-z_][A-Za-z0-9_]*!|'[^']+'!)?)(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/g;

function colIndex(letters: string) {
  let c = 0;
  for (const ch of letters.toUpperCase()) c = c * 26 + (ch.charCodeAt(0) - 64);
  return c - 1;
}

// Moves every reference without a $ by dr rows and dc columns. Text inside
// "quotes" is left alone. A reference pushed past the top or left edge
// becomes #REF!, as in Excel.
export function shiftFormula(formula: string, dr: number, dc: number): string {
  const parts = formula.split(/("(?:[^"]|"")*")/);
  return parts
    .map((p, i) =>
      i % 2 === 1
        ? p
        : p.replace(REF, (_m, pre, sheet, cAbs, col, rAbs, row) => {
            const c = colIndex(col) + (cAbs ? 0 : dc);
            const r = parseInt(row, 10) - 1 + (rAbs ? 0 : dr);
            if (r < 0 || c < 0) return pre + '#REF!';
            const key = cellKey(r, c);
            const letters = key.match(/^[A-Z]+/)![0];
            return `${pre}${sheet}${cAbs}${letters}${rAbs}${r + 1}`;
          })
    )
    .join('');
}
