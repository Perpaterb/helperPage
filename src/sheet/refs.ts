// Spreadsheet helpers that don't need the formula engine, so the store and
// edit popup can use them without loading it.

export const DEFAULT_ROWS = 10;
export const DEFAULT_COLS = 5;
export const DEFAULT_COL_WIDTH = 80;
export const MIN_COL_WIDTH = 30;

// 0 -> A, 25 -> Z, 26 -> AA
export function colName(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// row and col are 0-based; keys look like "A1".
export function cellKey(row: number, col: number): string {
  return colName(col) + (row + 1);
}

export function parseKey(key: string): { row: number; col: number } | null {
  const m = /^([A-Z]+)(\d+)$/.exec(key);
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: parseInt(m[2], 10) - 1, col: col - 1 };
}

export function isFormula(raw: string | undefined): boolean {
  return !!raw && raw.length > 1 && raw[0] === '=';
}

// Text typed or pasted as a literal: a leading apostrophe means "show the rest
// as text", the same as Excel and Google Sheets.
export function literalText(raw: string): string {
  return raw[0] === "'" ? raw.slice(1) : raw;
}

// A sheet ID is used in formulas as `ID!A1`, so it must be a plain word that
// can't be mistaken for a cell reference or a value.
export function sheetIdProblem(id: string): string | null {
  if (!id) return 'A sheet ID is needed.';
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(id))
    return 'Use letters, numbers and _ only, starting with a letter (no spaces).';
  if (id.length > 30) return 'Keep the sheet ID to 30 characters or fewer.';
  if (/^[A-Za-z]{1,3}[0-9]+$/.test(id)) return `${id} looks like a cell reference.`;
  if (/^R[0-9]*C[0-9]*$/i.test(id)) return `${id} looks like a cell reference.`;
  if (/^(TRUE|FALSE)$/i.test(id)) return `${id} can't be used as a sheet ID.`;
  return null;
}

export function sameSheetId(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function nextSheetId(taken: string[]): string {
  const lower = new Set(taken.map(t => t.toLowerCase()));
  for (let n = 1; ; n++) {
    const id = 'Sheet' + n;
    if (!lower.has(id.toLowerCase())) return id;
  }
}

// Rewrites `Old!A1` (and `'Old'!A1`) to `New!A1` in a formula, leaving text
// inside "quoted strings" alone. Matching ignores case, like sheet lookups.
export function renameSheetInFormula(raw: string, oldId: string, newId: string): string {
  if (!isFormula(raw)) return raw;
  const esc = oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^A-Za-z0-9_.!'])(?:${esc}|'${esc}')!`, 'gi');
  // Split into alternating code and "string" parts; strings use "" to escape.
  const parts = raw.split(/("(?:[^"]|"")*")/);
  return parts.map((p, i) => (i % 2 === 1 ? p : p.replace(re, `$1${newId}!`))).join('');
}

// Tab separated text, as Excel and Google Sheets put on the clipboard. Cells
// holding tabs, newlines or quotes are wrapped in quotes with "" escapes.
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  let quoted = false;
  let atCellStart = true;
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && atCellStart) {
      quoted = true;
      atCellStart = false;
      i++;
      continue;
    }
    if (ch === '\t') {
      row.push(cell);
      cell = '';
      atCellStart = true;
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      atCellStart = true;
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    cell += ch;
    atCellStart = false;
    i++;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function toTsv(rows: string[][]): string {
  return rows
    .map(r =>
      r.map(c => (/[\t\n\r"]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join('\t')
    )
    .join('\n');
}

// What a pasted value is stored as: always a plain value, never a formula.
export function pastedRaw(text: string): string {
  return text[0] === '=' || text[0] === "'" ? "'" + text : text;
}
