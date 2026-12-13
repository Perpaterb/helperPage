import FormulaParser from 'fast-formula-parser';
import { cellKey, isFormula, literalText } from './refs';

// Evaluates every spreadsheet on the board as one workbook, so `Budget!A1`
// can reach a sheet on another tab. Cells are worked out lazily and
// remembered until the board changes.

const { DepParser, FormulaError, FormulaHelpers, Types, MAX_ROW, MAX_COLUMN } = FormulaParser as any;
interface FErr {
  readonly error: string;
}

export const CIRC: FErr = new FormulaError('#CIRC!');
const REF: FErr = FormulaError.REF;
const NAME: FErr = FormulaError.NAME;

class CircError extends Error {}

export interface SheetSource {
  sheetId: string;
  rows: number;
  cols: number;
  cells: Record<string, string>;
}

export type Value = number | string | boolean | null | FErr;

export function isError(v: unknown): v is FErr {
  return v instanceof FormulaError;
}

function numbersIn(params: any[]): number[] {
  const out: number[] = [];
  FormulaHelpers.flattenParams(params, Types.NUMBER, true, (item: any, info: any) => {
    if (item instanceof FormulaError) throw item;
    // Text and TRUE/FALSE inside ranges are skipped, as in Excel.
    if (typeof item === 'number') out.push(item);
    else if (info.isLiteral && typeof item === 'boolean') out.push(item ? 1 : 0);
  });
  return out;
}

function flatValues(param: any): any[] {
  const v = param?.value;
  if (Array.isArray(v)) return (v as any[]).flat();
  return [v];
}

function sameValue(a: any, b: any): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
  return a === b;
}

function before(a: any, b: any): number {
  // Excel's order for lookups: numbers < text < booleans.
  const rank = (x: any) => (typeof x === 'number' ? 0 : typeof x === 'string' ? 1 : 2);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === 'string') return a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0;
  return a < b ? -1 : a > b ? 1 : 0;
}

// Functions the library is missing or only has as stubs, SUM and AVERAGE
// (see below), TRIM fixed to
// collapse inner spaces like Excel, and one that shouldn't run here.
const extraFunctions = {
  // The library's SUM and AVERAGE skip error cells inside a range, which would
  // let a total quietly ignore a broken cell. These pass the error on (as Excel
  // does), and as a returned value, so IFERROR still catches it.
  SUM: (...params: any[]) => numbersIn(params).reduce((a, b) => a + b, 0),
  AVERAGE: (...params: any[]) => {
    const n = numbersIn(params);
    if (!n.length) throw FormulaError.DIV0;
    return n.reduce((a, b) => a + b, 0) / n.length;
  },
  MIN: (...params: any[]) => {
    const n = numbersIn(params);
    return n.length ? Math.min(...n) : 0;
  },
  MAX: (...params: any[]) => {
    const n = numbersIn(params);
    return n.length ? Math.max(...n) : 0;
  },
  MATCH: (lookup: any, range: any, matchType: any) => {
    const want = FormulaHelpers.accept(lookup);
    const type = FormulaHelpers.accept(matchType, Types.NUMBER, 1);
    const list = flatValues(range);
    if (type === 0) {
      const i = list.findIndex(v => sameValue(v, want));
      if (i < 0) throw FormulaError.NA;
      return i + 1;
    }
    // Sorted lookups: last position still on the right side of the value.
    let found = -1;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (v === null || v === undefined || v === '') continue;
      const cmp = before(v, want);
      if (type > 0 ? cmp <= 0 : cmp >= 0) found = i;
      else break;
    }
    if (found < 0) throw FormulaError.NA;
    return found + 1;
  },
  TRIM: (text: any) => FormulaHelpers.accept(text, Types.STRING).replace(/ +/g, ' ').trim(),
  COUNTA: (...ranges: any[]) => {
    let n = 0;
    FormulaHelpers.flattenParams(ranges, null, true, (item: any) => {
      if (item !== null && item !== undefined && item !== '') n++;
    });
    return n;
  },
  UPPER: (text: any) => FormulaHelpers.accept(text, Types.STRING).toUpperCase(),
  // Calls out to the network; not something a board formula should do.
  WEBSERVICE: () => {
    throw NAME;
  }
};

let current: Workbook | null = null;
let depth = 0;
const parsers: any[] = [];
function parserAt(d: number) {
  if (!parsers[d]) {
    parsers[d] = new FormulaParser({
      functions: extraFunctions,
      onCell: (ref: any) => current!.cellForFormula(ref.sheet, ref.row - 1, ref.col - 1),
      onRange: (ref: any) => current!.rangeForFormula(ref)
    });
  }
  return parsers[d];
}
let depParser: any = null;

export class Workbook {
  private sheets = new Map<string, SheetSource>();
  private memo = new Map<string, Value>();
  private visiting = new Set<string>();

  constructor(sources: SheetSource[]) {
    for (const s of sources) {
      if (s.sheetId) this.sheets.set(s.sheetId.toLowerCase(), s);
    }
  }

  // Value of a cell (0-based row/col), evaluating its formula if needed.
  value(sheetId: string, row: number, col: number): Value {
    const sheet = this.sheets.get(sheetId.toLowerCase());
    if (!sheet) return REF;
    const prev = current;
    current = this;
    try {
      return this.evalCell(sheet, row, col);
    } catch (e) {
      if (e instanceof CircError) return CIRC;
      throw e;
    } finally {
      current = prev;
    }
  }

  private evalCell(sheet: SheetSource, row: number, col: number): Value {
    const key = sheet.sheetId.toLowerCase() + '!' + cellKey(row, col);
    if (this.memo.has(key)) return this.memo.get(key)!;
    const raw = sheet.cells[cellKey(row, col)];
    if (!isFormula(raw)) {
      const v = literalValue(raw);
      this.memo.set(key, v);
      return v;
    }
    if (this.visiting.has(key)) throw new CircError();
    this.visiting.add(key);
    let v: Value;
    try {
      // Work out everything this formula reads first, so the parser (which
      // can't be re-entered) never has to stop half way for another cell.
      for (const dep of this.depsOf(raw, sheet, row, col)) this.evalDep(dep, sheet);
      v = this.parse(raw.slice(1), sheet, row, col);
    } catch (e) {
      this.visiting.delete(key);
      if (e instanceof CircError || (e as any)?.details instanceof CircError) {
        this.memo.set(key, CIRC);
        throw new CircError();
      }
      v = isError(e) ? (e as FErr) : FormulaError.ERROR(String(e));
    }
    this.visiting.delete(key);
    this.memo.set(key, v);
    return v;
  }

  private parse(text: string, sheet: SheetSource, row: number, col: number): Value {
    const p = parserAt(depth);
    depth++;
    try {
      const res = p.parse(text, { sheet: sheet.sheetId, row: row + 1, col: col + 1 });
      return normalise(res);
    } catch (e) {
      const details = (e as any)?.details;
      if (details instanceof CircError) throw new CircError();
      // The parser wraps errors thrown part way through (an unknown
      // function's #NAME?, a missing sheet's #REF!) in #ERROR!.
      if (isError(details)) return details as FErr;
      if (isError(e)) return e as FErr;
      throw e;
    } finally {
      depth--;
    }
  }

  private depsOf(raw: string, sheet: SheetSource, row: number, col: number): any[] {
    if (!depParser) depParser = new DepParser({});
    try {
      return depParser.parse(raw.slice(1), { sheet: sheet.sheetId, row: row + 1, col: col + 1 }) || [];
    } catch {
      return []; // a syntax error shows when the formula itself is parsed
    }
  }

  private evalDep(dep: any, from: SheetSource) {
    const sheet = this.sheets.get(String(dep.sheet ?? from.sheetId).toLowerCase());
    if (!sheet) return;
    if (dep.from) {
      const r1 = dep.from.row - 1, c1 = dep.from.col - 1;
      const r2 = Math.min(dep.to.row, sheet.rows) - 1, c2 = Math.min(dep.to.col, sheet.cols) - 1;
      // Only formula cells need work; walk the stored cells, not the whole range.
      for (const k of Object.keys(sheet.cells)) {
        if (!isFormula(sheet.cells[k])) continue;
        const m = /^([A-Z]+)(\d+)$/.exec(k);
        if (!m) continue;
        const r = parseInt(m[2], 10) - 1;
        let c = 0;
        for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
        c -= 1;
        if (r >= r1 && r <= r2 && c >= c1 && c <= c2) this.evalCell(sheet, r, c);
      }
    } else {
      this.evalCell(sheet, dep.row - 1, dep.col - 1);
    }
  }

  // Called by the parser while it evaluates a formula.
  cellForFormula(sheetName: string, row: number, col: number): Value {
    const sheet = this.sheets.get(String(sheetName).toLowerCase());
    if (!sheet) return REF;
    if (row >= sheet.rows || col >= sheet.cols) return null;
    // Normally already worked out by evalDep; if not, this evaluates it with
    // a parser one level deeper.
    return this.evalCell(sheet, row, col);
  }

  rangeForFormula(ref: any): Value[][] {
    const sheet = this.sheets.get(String(ref.sheet).toLowerCase());
    // A range must be an array, so a missing sheet is thrown (and unwrapped
    // from the parser's #ERROR! in parse()).
    if (!sheet) throw REF;
    const r1 = ref.from.row - 1, c1 = ref.from.col - 1;
    const r2 = Math.min(ref.to.row === MAX_ROW ? sheet.rows : ref.to.row, sheet.rows) - 1;
    const c2 = Math.min(ref.to.col === MAX_COLUMN ? sheet.cols : ref.to.col, sheet.cols) - 1;
    const out: Value[][] = [];
    for (let r = r1; r <= r2; r++) {
      const line: Value[] = [];
      for (let c = c1; c <= c2; c++) line.push(this.evalCell(sheet, r, c));
      out.push(line);
    }
    return out.length ? out : [[null]];
  }
}

function normalise(res: any): Value {
  if (res === undefined || res === null) return 0;
  if (Array.isArray(res)) return normalise(Array.isArray(res[0]) ? res[0][0] : res[0]);
  if (typeof res === 'object' && !isError(res)) return FormulaError.VALUE;
  if (typeof res === 'number' && !isFinite(res)) return FormulaError.NUM;
  return res;
}

export function literalValue(raw: string | undefined): Value {
  if (raw === undefined || raw === '') return null;
  if (raw[0] === "'") return raw.slice(1);
  const t = raw.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return Number(t);
  if (/^true$/i.test(t)) return true;
  if (/^false$/i.test(t)) return false;
  return literalText(raw);
}

// Formulas whose top-level function returns a date serial show it as a date.
const DATE_FORMULA = /^=\s*(TODAY|DATE|EDATE|EOMONTH|WORKDAY|WORKDAY\.INTL|DATEVALUE)\s*\(/i;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function serialToDate(serial: number): string {
  const d = new Date(Math.round((serial - 25569) * 86400000));
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export interface Shown {
  text: string;
  kind: 'empty' | 'number' | 'text' | 'bool' | 'error';
}

export function show(v: Value, raw?: string): Shown {
  if (v === null || v === undefined) return { text: '', kind: 'empty' };
  if (isError(v)) return { text: (v as FErr).error, kind: 'error' };
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE', kind: 'bool' };
  if (typeof v === 'number') {
    if (raw && DATE_FORMULA.test(raw)) return { text: serialToDate(v), kind: 'number' };
    const text = Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(12)));
    return { text, kind: 'number' };
  }
  return { text: String(v), kind: 'text' };
}

// One workbook per board state and formula scope (the board, or a shared
// tab: see scope.ts); every spreadsheet in that scope shares it.
const cached = new Map<string, { key: unknown[]; wb: Workbook }>();
export function workbookFor(key: unknown | unknown[], sources: () => SheetSource[], scope = 'own'): Workbook {
  const keys = Array.isArray(key) ? key : [key];
  let c = cached.get(scope);
  if (!c || c.key.length !== keys.length || c.key.some((k, i) => k !== keys[i])) {
    c = { key: keys, wb: new Workbook(sources()) };
    cached.set(scope, c);
  }
  return c.wb;
}
