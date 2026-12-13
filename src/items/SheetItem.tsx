import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { SheetData } from '../types';
import { useStore } from '../store';
import { useItemHistory, isUndoKey } from '../history';
import { workbookFor, show, SheetSource } from '../sheet/engine';
import { scopeOf, sheetsInScope } from '../sheet/scope';
import {
  cellKey,
  colName,
  parseKey,
  parseTsv,
  pastedRaw,
  toTsv,
  DEFAULT_COL_WIDTH,
  MIN_COL_WIDTH
} from '../sheet/refs';
import { FUNCTIONS, FnInfo, activeArg, findFunction, suggest, syntax } from '../sheet/functions';
import { formulaContext } from '../sheet/formulaContext';
import { fillLine, shiftFormula } from '../sheet/fill';

interface Pos {
  r: number;
  c: number;
}
type FillDir = 'down' | 'up' | 'right' | 'left';
interface FillArea {
  r1: number;
  r2: number;
  c1: number;
  c2: number;
  dir: FillDir;
  count: number;
}
interface Editing extends Pos {
  text: string;
  from: 'cell' | 'bar';
}

// Outside edit mode the grid is used like a small Excel: click or arrow to a
// cell, type to edit, Enter/Tab to move on. In edit mode it is covered so the
// item can be moved.
export function SheetItem({
  itemId,
  data,
  onChange,
  editMode
}: {
  itemId: string;
  data: SheetData;
  onChange: (d: SheetData) => void;
  editMode?: boolean;
}) {
  const { state } = useStore();
  const { commit, undo, canUndo } = useItemHistory(itemId, data, onChange);
  const [cursor, setCursor] = useState<Pos>({ r: 0, c: 0 });
  const [anchor, setAnchor] = useState<Pos>({ r: 0, c: 0 });
  const [editing, setEditingState] = useState<Editing | null>(null);
  const [resize, setResize] = useState<{ col: number; w: number } | null>(null);
  // Formula helper (US-014): caret in the active editor, highlighted
  // suggestion, a suggestion list closed with Escape, the fx list, and the
  // reference being placed by clicking cells.
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [fxOpen, setFxOpenState] = useState(false);
  const [fxQuery, setFxQuery] = useState('');
  const fxOpenRef = useRef(false);
  const setFxOpen = (v: boolean) => {
    fxOpenRef.current = v;
    setFxOpenState(v);
    if (v) setFxQuery('');
  };
  const [pointRange, setPointRange] = useState<{ r1: number; r2: number; c1: number; c2: number } | null>(null);
  const pointRef = useRef<{ start: number; end: number } | null>(null);
  const pointingRef = useRef(false);
  const pendingCaret = useRef<number | null>(null);
  const barRef = useRef<HTMLInputElement | null>(null);
  // Fill handle (US-015): the area being dragged out.
  const [fill, setFill] = useState<FillArea | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const editingRef = useRef<Editing | null>(null);
  const setEditing = (e: Editing | null) => {
    editingRef.current = e;
    setEditingState(e);
    if (!e) {
      pointRef.current = null;
      setPointRange(null);
      setDismissed(null);
    }
  };
  // Latest values for the document-level copy/paste listeners.
  const live = useRef({ data, cursor, anchor, commit });
  live.current = { data, cursor, anchor, commit };

  const scope = scopeOf(state, state.items[itemId] ?? { parentId: state.activeTab });
  const wb = workbookFor(
    [state.items, state.tabs],
    () => sheetsInScope(state, scope).map(i => i.data as SheetSource),
    scope
  );

  const rows = data.rows;
  const cols = data.cols;
  const widthOf = (c: number) =>
    resize?.col === c ? resize.w : data.colWidths?.[c] ?? DEFAULT_COL_WIDTH;
  const raw = (p: Pos) => data.cells[cellKey(p.r, p.c)] ?? '';
  const shown = (r: number, c: number) => {
    const rawText = data.cells[cellKey(r, c)];
    return show(wb.value(data.sheetId, r, c), rawText);
  };

  const sel = {
    r1: Math.min(cursor.r, anchor.r),
    r2: Math.max(cursor.r, anchor.r),
    c1: Math.min(cursor.c, anchor.c),
    c2: Math.max(cursor.c, anchor.c)
  };

  const focusGrid = () => wrapRef.current?.focus({ preventScroll: true });

  const scrollToCell = (p: Pos) => {
    requestAnimationFrame(() => {
      const el = gridRef.current?.querySelector(`[data-cell="${cellKey(p.r, p.c)}"]`);
      (el as HTMLElement | null)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  };

  const moveTo = (p: Pos, extend = false) => {
    const next = { r: Math.max(0, Math.min(rows - 1, p.r)), c: Math.max(0, Math.min(cols - 1, p.c)) };
    setCursor(next);
    if (!extend) setAnchor(next);
    scrollToCell(next);
  };

  const setCells = (changes: Record<string, string>, extra: Partial<SheetData> = {}) => {
    const cells = { ...data.cells };
    for (const [k, v] of Object.entries(changes)) {
      if (v === '') delete cells[k];
      else cells[k] = v;
    }
    commit({ ...data, ...extra, cells });
  };

  const commitEdit = useCallback(() => {
    const e = editingRef.current;
    if (!e) return;
    setEditing(null);
    const key = cellKey(e.r, e.c);
    if ((data.cells[key] ?? '') === e.text) return;
    setCells({ [key]: e.text });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, commit]);

  const cellInputRef = useRef<HTMLInputElement | null>(null);
  const startEdit = (text: string, from: 'cell' | 'bar' = 'cell') => {
    // Render the editor now and focus it, so fast typing after the first key
    // lands in the box instead of being lost before it appears.
    flushSync(() => {
      setAnchor(cursor);
      setEditing({ r: cursor.r, c: cursor.c, text, from });
    });
    if (from === 'cell') cellInputRef.current?.focus();
  };

  const activeInput = () =>
    editingRef.current?.from === 'bar' ? barRef.current : cellInputRef.current;

  // Replace the editor's text and put the caret at `at` once it has rendered.
  const setText = (text: string, at: number) => {
    const ed = editingRef.current;
    if (!ed) return;
    pendingCaret.current = at;
    setCaret(at);
    setEditing({ ...ed, text });
  };
  useLayoutEffect(() => {
    const at = pendingCaret.current;
    if (at == null) return;
    pendingCaret.current = null;
    const el = activeInput();
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(at, at);
  });

  const ctx = editing ? formulaContext(editing.text, caret) : null;
  const wordKey = ctx?.word ? `${ctx.word.start}:${ctx.word.text}` : null;
  const suggestions = ctx?.word && wordKey !== dismissed ? suggest(ctx.word.text) : [];
  const hintFn = ctx?.call ? findFunction(ctx.call.name) : undefined;
  useEffect(() => setPick(0), [wordKey]);

  // Typed text: the reference being placed by clicking is finished.
  const onEditorChange = (text: string, at: number | null) => {
    pointRef.current = null;
    setPointRange(null);
    setCaret(at ?? text.length);
    const ed = editingRef.current;
    setEditing(ed ? { ...ed, text } : { ...cursor, text, from: 'bar' });
  };

  const insertFunction = (f: FnInfo) => {
    const ed = editingRef.current;
    if (!ed) return;
    const c = formulaContext(ed.text, caret);
    const start = c?.word ? c.word.start : caret;
    const end = c?.word ? c.word.end : caret;
    // Replacing a name that already has its bracket (=SU|M(A1)) keeps that
    // bracket; a function put in front of a bracket, =|(A1)*4, gets its own.
    const hasParen = !!c?.word && ed.text[end] === '(';
    const ins = f.name + (hasParen ? '' : '(');
    setText(ed.text.slice(0, start) + ins + ed.text.slice(end), start + ins.length + (hasParen ? 1 : 0));
  };

  // From the fx list. While typing, it goes in at the caret. Otherwise the
  // selected cell is edited: added to the end of a formula that is waiting
  // for a value (=A1+), or replacing the cell with =NAME( (Escape undoes it).
  const insertFromList = (f: FnInfo) => {
    setFxOpen(false);
    if (editingRef.current) {
      insertFunction(f);
      return;
    }
    const cur = raw(cursor);
    const c = formulaContext(cur, cur.length);
    const text = c?.canInsertRef ? cur + f.name + '(' : '=' + f.name + '(';
    startEdit(text); // the editor opens with the caret at the end
  };

  // Clicking a cell while typing a formula, where a reference can go, puts the
  // cell's reference in; dragging makes it a range. Clicking again straight
  // after replaces the reference just placed. Returns false when the click
  // should end the edit instead.
  const startPoint = (p: Pos, e: React.PointerEvent) => {
    const ed = editingRef.current;
    const input = activeInput();
    if (!ed || !input) return false;
    const selStart = input.selectionStart ?? ed.text.length;
    const selEnd = input.selectionEnd ?? selStart;
    let start: number;
    let end: number;
    const prev = pointRef.current;
    if (prev && prev.end === selStart && selStart === selEnd) {
      start = prev.start;
      end = prev.end;
    } else {
      if (!formulaContext(ed.text, selStart)?.canInsertRef) return false;
      start = selStart;
      end = selEnd;
    }
    e.preventDefault();
    pointingRef.current = true; // keeps focus in the editor (see onMouseDown)
    const place = (a: Pos, b: Pos) => {
      const r = { r1: Math.min(a.r, b.r), r2: Math.max(a.r, b.r), c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c) };
      const ref =
        r.r1 === r.r2 && r.c1 === r.c2 ? cellKey(r.r1, r.c1) : `${cellKey(r.r1, r.c1)}:${cellKey(r.r2, r.c2)}`;
      const cur = editingRef.current!;
      const text = cur.text.slice(0, start) + ref + cur.text.slice(end);
      end = start + ref.length;
      setText(text, end);
      pointRef.current = { start, end };
      setPointRange(r);
    };
    place(p, p);
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let last = p;
    const move = (ev: PointerEvent) => {
      const q = cellAt(ev.clientX, ev.clientY);
      if (q && (q.r !== last.r || q.c !== last.c)) {
        last = q;
        place(p, q);
      }
    };
    const up = () => {
      pointingRef.current = false;
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
    return true;
  };

  // Entering edit mode while typing keeps what was typed.
  useEffect(() => {
    if (editMode && editingRef.current) commitEdit();
  }, [editMode, commitEdit]);

  // A smaller sheet (row/column removed, or undo) may leave the cursor outside.
  useEffect(() => {
    if (cursor.r >= rows || cursor.c >= cols) moveTo({ r: cursor.r, c: cursor.c });
    if (anchor.r >= rows || anchor.c >= cols)
      setAnchor({ r: Math.min(anchor.r, rows - 1), c: Math.min(anchor.c, cols - 1) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cols]);

  const clearSelection = () => {
    const changes: Record<string, string> = {};
    for (let r = sel.r1; r <= sel.r2; r++)
      for (let c = sel.c1; c <= sel.c2; c++) if (data.cells[cellKey(r, c)] !== undefined) changes[cellKey(r, c)] = '';
    if (Object.keys(changes).length) setCells(changes);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Keys typed in the cell editor bubble up here; they are the editor's.
    if (e.target !== e.currentTarget) return;
    if (editMode || editingRef.current) return;
    if (isUndoKey(e)) {
      e.preventDefault();
      undo();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return; // copy/paste arrive as events
    const k = e.key;
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1]
    };
    if (moves[k]) {
      e.preventDefault();
      moveTo({ r: cursor.r + moves[k][0], c: cursor.c + moves[k][1] }, e.shiftKey);
    } else if (k === 'Tab') {
      e.preventDefault();
      moveTo({ r: cursor.r, c: cursor.c + (e.shiftKey ? -1 : 1) });
    } else if (k === 'Enter' || k === 'F2') {
      e.preventDefault();
      startEdit(raw(cursor));
    } else if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      clearSelection();
    } else if (k.length === 1) {
      // Typing over a cell replaces it, as in Excel.
      e.preventDefault();
      startEdit(k);
    }
  };

  const onEditorKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const ed = editingRef.current;
    if (!ed) return;
    if (suggestions.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const n = suggestions.length;
        setPick(i => (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        insertFunction(suggestions[Math.min(pick, suggestions.length - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(wordKey);
        return;
      }
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      commitEdit();
      if (e.key === 'Enter') moveTo({ r: ed.r + (e.shiftKey ? -1 : 1), c: ed.c });
      else moveTo({ r: ed.r, c: ed.c + (e.shiftKey ? -1 : 1) });
      focusGrid();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setEditing(null);
      focusGrid();
    }
  };

  // Copy, cut and paste work on the focused grid. Copies carry the values as
  // shown, and pastes are stored as plain values, so nothing ever links back
  // to where it came from.
  useEffect(() => {
    const mine = () => !editMode && !editingRef.current && document.activeElement === wrapRef.current;
    const selected = () => {
      const { cursor: cu, anchor: an } = live.current;
      return {
        r1: Math.min(cu.r, an.r),
        r2: Math.max(cu.r, an.r),
        c1: Math.min(cu.c, an.c),
        c2: Math.max(cu.c, an.c)
      };
    };
    const copyText = () => {
      const s = selected();
      const out: string[][] = [];
      for (let r = s.r1; r <= s.r2; r++) {
        const line: string[] = [];
        for (let c = s.c1; c <= s.c2; c++) line.push(shownRef.current(r, c).text);
        out.push(line);
      }
      return toTsv(out);
    };
    const onCopy = (e: ClipboardEvent) => {
      if (!mine() || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', copyText());
    };
    const onCut = (e: ClipboardEvent) => {
      if (!mine() || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', copyText());
      const s = selected();
      const { data: d, commit: cm } = live.current;
      const cells = { ...d.cells };
      for (let r = s.r1; r <= s.r2; r++) for (let c = s.c1; c <= s.c2; c++) delete cells[cellKey(r, c)];
      cm({ ...d, cells });
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!mine() || !e.clipboardData) return;
      const text = e.clipboardData.getData('text/plain');
      if (!text) return;
      e.preventDefault();
      const grid = parseTsv(text);
      if (!grid.length) return;
      const s = selected();
      const { data: d, commit: cm } = live.current;
      const height = grid.length;
      const width = Math.max(...grid.map(r => r.length));
      const cells = { ...d.cells };
      for (let i = 0; i < height; i++)
        for (let j = 0; j < width; j++) {
          const k = cellKey(s.r1 + i, s.c1 + j);
          const v = grid[i][j] ?? '';
          if (v === '') delete cells[k];
          else cells[k] = pastedRaw(v);
        }
      // Grow the sheet when the pasted block runs past its edge.
      const rowsNeeded = Math.max(d.rows, s.r1 + height);
      const colsNeeded = Math.max(d.cols, s.c1 + width);
      cm({ ...d, cells, rows: rowsNeeded, cols: colsNeeded });
      setAnchor({ r: s.r1, c: s.c1 });
      setCursor({ r: s.r1 + height - 1, c: s.c1 + width - 1 });
    };
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
    };
  }, [editMode]);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // Click and drag to select; double-click to edit.
  const cellAt = (x: number, y: number): Pos | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-cell]') as HTMLElement | null;
    if (!el || !gridRef.current?.contains(el)) return null;
    const p = parseKey(el.dataset.cell!);
    return p ? { r: p.row, c: p.col } : null;
  };
  const onCellPointerDown = (p: Pos, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (editingRef.current) {
      // Clicking the cell being typed in places the caret; anywhere else ends the edit.
      const ed = editingRef.current;
      if (ed.from === 'cell' && ed.r === p.r && ed.c === p.c) return;
      if (startPoint(p, e)) return;
      commitEdit();
    }
    e.preventDefault();
    focusGrid();
    if (e.shiftKey) setCursor(p);
    else {
      setCursor(p);
      setAnchor(p);
    }
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const q = cellAt(ev.clientX, ev.clientY);
      if (q) setCursor(q);
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  // Drag the fill handle to continue the selection down, up, right or left:
  // whichever way the pointer has gone furthest past the selection.
  const startFill = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    focusGrid();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const s0 = { ...sel };
    let area: FillArea | null = null;
    const move = (ev: PointerEvent) => {
      // Near the grid's edge, scroll it so the fill can go past what's visible.
      // Measured inside the scrollbars, so the zone is over cells, not the bar.
      const g = gridRef.current;
      if (g) {
        const b = g.getBoundingClientRect();
        const bottom = b.top + g.clientTop + g.clientHeight;
        const right = b.left + g.clientLeft + g.clientWidth;
        if (ev.clientY > bottom - 20) g.scrollTop += 10;
        else if (ev.clientY < b.top + 34) g.scrollTop -= 10;
        if (ev.clientX > right - 20) g.scrollLeft += 10;
        else if (ev.clientX < b.left + 44) g.scrollLeft -= 10;
      }
      const q = cellAt(ev.clientX, ev.clientY);
      if (!q) return;
      const ways: [FillDir, number][] = [
        ['down', q.r - s0.r2],
        ['up', s0.r1 - q.r],
        ['right', q.c - s0.c2],
        ['left', s0.c1 - q.c]
      ];
      const [dir, count] = ways.reduce((a, b) => (b[1] > a[1] ? b : a));
      if (count <= 0) area = null;
      else if (dir === 'down') area = { ...s0, r2: s0.r2 + count, dir, count };
      else if (dir === 'up') area = { ...s0, r1: s0.r1 - count, dir, count };
      else if (dir === 'right') area = { ...s0, c2: s0.c2 + count, dir, count };
      else area = { ...s0, c1: s0.c1 - count, dir, count };
      setFill(area);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      setFill(null);
      if (area) applyFill(s0, area);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  const applyFill = (s0: typeof sel, a: FillArea) => {
    const d = live.current.data;
    const get = (r: number, c: number) => d.cells[cellKey(r, c)] ?? '';
    const changes: Record<string, string> = {};
    const vertical = a.dir === 'down' || a.dir === 'up';
    const back = a.dir === 'up' || a.dir === 'left';
    const sign = back ? -1 : 1;
    const lines = vertical ? [s0.c1, s0.c2] : [s0.r1, s0.r2];
    for (let line = lines[0]; line <= lines[1]; line++) {
      const along = vertical ? [s0.r1, s0.r2] : [s0.c1, s0.c2];
      const source: string[] = [];
      for (let i = along[0]; i <= along[1]; i++) source.push(vertical ? get(i, line) : get(line, i));
      if (back) source.reverse();
      const out = fillLine(
        source,
        a.count,
        (f, dist) => (vertical ? shiftFormula(f, sign * dist, 0) : shiftFormula(f, 0, sign * dist)),
        back
      );
      out.forEach((v, k) => {
        const i = back ? along[0] - 1 - k : along[1] + 1 + k;
        changes[vertical ? cellKey(i, line) : cellKey(line, i)] = v;
      });
    }
    // Only actual changes, so filling blanks over blanks isn't an undo step.
    for (const [k, v] of Object.entries(changes)) if ((d.cells[k] ?? '') === v) delete changes[k];
    if (Object.keys(changes).length) setCells(changes);
    // The whole filled area ends up selected.
    if (back) {
      setCursor({ r: a.r2, c: a.c2 });
      setAnchor({ r: a.r1, c: a.c1 });
    } else {
      setCursor({ r: a.r1, c: a.c1 });
      setAnchor({ r: a.r2, c: a.c2 });
    }
  };

  const startColResize = (c: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = widthOf(c);
    let w = startW;
    setResize({ col: c, w });
    const move = (ev: PointerEvent) => {
      w = Math.max(MIN_COL_WIDTH, Math.round(startW + ev.clientX - startX));
      setResize({ col: c, w });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      setResize(null);
      if (w === startW) return;
      const widths = Array.from({ length: cols }, (_, i) => data.colWidths?.[i] ?? DEFAULT_COL_WIDTH);
      widths[c] = w;
      commit({ ...data, colWidths: widths });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  const addRow = () => commit({ ...data, rows: rows + 1 });
  const addCol = () => commit({ ...data, cols: cols + 1 });
  const removeRow = () => {
    if (rows <= 1) return;
    const cells = { ...data.cells };
    for (let c = 0; c < cols; c++) delete cells[cellKey(rows - 1, c)];
    commit({ ...data, rows: rows - 1, cells });
  };
  const removeCol = () => {
    if (cols <= 1) return;
    const cells = { ...data.cells };
    for (let r = 0; r < rows; r++) delete cells[cellKey(r, cols - 1)];
    commit({ ...data, cols: cols - 1, cells, colWidths: data.colWidths?.slice(0, cols - 1) });
  };

  const barValue = editing ? editing.text : raw(cursor);

  return (
    <div className="item-sheet" onMouseDown={e => e.stopPropagation()}>
      <div className="item-sheet-header">
        <span className="item-sheet-title">{data.title || 'Spreadsheet'}</span>
        <span className="item-sheet-id" title="Use this ID in formulas on other sheets">
          {data.sheetId}
        </span>
        <span className="item-sheet-tools">
          <button className="sheet-tool" onClick={addRow} title="Add a row" aria-label="Add row">+R</button>
          <button className="sheet-tool" onClick={removeRow} disabled={rows <= 1} title="Remove the last row" aria-label="Remove last row">−R</button>
          <button className="sheet-tool" onClick={addCol} title="Add a column" aria-label="Add column">+C</button>
          <button className="sheet-tool" onClick={removeCol} disabled={cols <= 1} title="Remove the last column" aria-label="Remove last column">−C</button>
          <button className="item-undo-btn" onClick={undo} disabled={!canUndo} title="Undo" aria-label="Undo">↶</button>
        </span>
      </div>
      <div className="item-sheet-bar">
        <span className="sheet-ref" aria-label="Selected cell">{cellKey(cursor.r, cursor.c)}</span>
        <button
          className={'sheet-fx' + (fxOpen ? ' on' : '')}
          aria-label="Insert function"
          aria-expanded={fxOpen}
          title="Insert a function"
          onMouseDown={e => e.preventDefault()}
          onClick={() => setFxOpen(!fxOpen)}
        >
          <i>fx</i>
        </button>
        <input
          className="sheet-formula"
          aria-label="Formula bar"
          ref={barRef}
          value={barValue}
          spellCheck={false}
          onFocus={() => {
            if (!editingRef.current) startEdit(raw(cursor), 'bar');
          }}
          onChange={e => onEditorChange(e.target.value, e.target.selectionStart)}
          onSelect={e => setCaret(e.currentTarget.selectionStart ?? 0)}
          onKeyDown={onEditorKey}
          onBlur={() => {
            if (fxOpenRef.current) return;
            if (editingRef.current?.from === 'bar') commitEdit();
          }}
        />
      {!editMode && editing && !fxOpen && (suggestions.length > 0 || hintFn) && (
        <div
          className={'sheet-helper' + (suggestions.length ? '' : ' hint-only')}
          onMouseDown={e => e.preventDefault()}
        >
          {suggestions.length > 0 ? (
            <ul className="sheet-suggest" role="listbox" aria-label="Function suggestions">
              {suggestions.map((f, i) => (
                <li
                  key={f.name}
                  role="option"
                  aria-selected={i === pick}
                  className={i === pick ? 'on' : ''}
                  ref={el => {
                    if (el && i === pick) el.scrollIntoView({ block: 'nearest' });
                  }}
                  onClick={() => insertFunction(f)}
                >
                  <b>{f.name}</b>
                  <span>{f.desc}</span>
                </li>
              ))}
            </ul>
          ) : (
            hintFn && <FunctionHint f={hintFn} arg={ctx!.call!.arg} />
          )}
        </div>
      )}
      {!editMode && fxOpen && (
        <FunctionList
          query={fxQuery}
          setQuery={setFxQuery}
          onPick={insertFromList}
          onClose={() => {
            setFxOpen(false);
            if (editingRef.current) pendingCaret.current = caret;
          }}
        />
      )}
      </div>
      <div
        className="item-sheet-grid"
        ref={el => {
          wrapRef.current = el;
          gridRef.current = el;
        }}
        tabIndex={editMode ? -1 : 0}
        role="grid"
        aria-label={`${data.title || 'Spreadsheet'} grid`}
        onKeyDown={onKeyDown}
      >
        <table>
          <colgroup>
            <col style={{ width: 32 }} />
            {Array.from({ length: cols }, (_, c) => (
              <col key={c} style={{ width: widthOf(c) }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="sheet-corner" />
              {Array.from({ length: cols }, (_, c) => (
                <th key={c} className={c >= sel.c1 && c <= sel.c2 ? 'on' : ''}>
                  {colName(c)}
                  <span
                    className="sheet-col-resize"
                    aria-label={`Resize column ${colName(c)}`}
                    onPointerDown={e => startColResize(c, e)}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }, (_, r) => (
              <tr key={r}>
                <th className={r >= sel.r1 && r <= sel.r2 ? 'on' : ''}>{r + 1}</th>
                {Array.from({ length: cols }, (_, c) => {
                  const key = cellKey(r, c);
                  const inSel = r >= sel.r1 && r <= sel.r2 && c >= sel.c1 && c <= sel.c2;
                  const isCursor = r === cursor.r && c === cursor.c;
                  const isEditing = editing && editing.r === r && editing.c === c;
                  const s = isEditing ? null : shown(r, c);
                  return (
                    <td
                      key={c}
                      data-cell={key}
                      role="gridcell"
                      aria-selected={inSel}
                      className={
                        (s ? 'k-' + s.kind : '') +
                        (inSel ? ' sel' : '') +
                        (isCursor ? ' cursor' : '') +
                        (pointRange && r >= pointRange.r1 && r <= pointRange.r2 && c >= pointRange.c1 && c <= pointRange.c2
                          ? ' point'
                          : '') +
                        (fill && !inSel && r >= fill.r1 && r <= fill.r2 && c >= fill.c1 && c <= fill.c2 ? ' fill' : '')
                      }
                      onPointerDown={e => onCellPointerDown({ r, c }, e)}
                      onMouseDown={e => {
                        // A click that placed a reference keeps the caret in the editor.
                        if (pointingRef.current) {
                          e.preventDefault();
                          pointingRef.current = false;
                        }
                      }}
                      onDoubleClick={() => {
                        if (!editingRef.current) startEdit(raw({ r, c }));
                      }}
                    >
                      {isEditing && editing!.from === 'cell' ? (
                        <input
                          className="sheet-cell-input"
                          ref={cellInputRef}
                          autoFocus
                          onFocus={e => {
                            if (pendingCaret.current != null) return;
                            const n = e.target.value.length;
                            e.target.setSelectionRange(n, n);
                            setCaret(n);
                          }}
                          aria-label={`Edit ${key}`}
                          value={editing!.text}
                          spellCheck={false}
                          onChange={e => onEditorChange(e.target.value, e.target.selectionStart)}
                          onSelect={e => setCaret(e.currentTarget.selectionStart ?? 0)}
                          onKeyDown={onEditorKey}
                          onBlur={() => {
                            if (fxOpenRef.current) return;
                            if (editingRef.current?.from === 'cell') commitEdit();
                          }}
                        />
                      ) : isEditing ? (
                        <span className="sheet-cell-text">{editing!.text}</span>
                      ) : (
                        <span className="sheet-cell-text">{s!.text}</span>
                      )}
                      {!editMode && !editing && r === sel.r2 && c === sel.c2 && (
                        <span
                          className="sheet-fill-handle"
                          aria-label="Fill handle"
                          title="Drag to fill"
                          onPointerDown={startFill}
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// "SUMIF(range, criteria, [sum_range])" with the argument the caret is in shown bold.
function FunctionHint({ f, arg }: { f: FnInfo; arg: number }) {
  const on = activeArg(f, arg);
  return (
    <div className="sheet-hint" role="note" aria-label="Formula hint">
      <div className="sheet-hint-syntax">
        {f.name}(
        {f.args.map((a, i) => (
          <span key={i}>
            {i > 0 && ', '}
            {i === on ? <b>{a}</b> : a}
          </span>
        ))}
        )
      </div>
      <div className="sheet-hint-desc">{f.desc}</div>
    </div>
  );
}

// The fx list: every function, searchable by name or description.
function FunctionList({
  query,
  setQuery,
  onPick,
  onClose
}: {
  query: string;
  setQuery: (q: string) => void;
  onPick: (f: FnInfo) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const q = query.trim().toLowerCase();
  const list = q
    ? FUNCTIONS.filter(f => f.name.toLowerCase().includes(q) || f.desc.toLowerCase().includes(q))
    : FUNCTIONS;
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current?.contains(t) || t.closest('.sheet-fx')) return;
      onClose();
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [onClose]);
  return (
    <div
      className="sheet-fx-pop"
      role="dialog"
      aria-label="Functions"
      ref={ref}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
        if (e.key === 'Enter' && list.length) onPick(list[0]);
      }}
    >
      <input
        type="text"
        className="sheet-fx-search"
        aria-label="Search functions"
        placeholder="Search functions…"
        autoFocus
        value={query}
        onChange={e => setQuery(e.target.value)}
      />
      <ul>
        {list.map(f => (
          <li key={f.name}>
            <button onClick={() => onPick(f)} aria-label={f.name}>
              <span className="sheet-fx-syntax">{syntax(f)}</span>
              <span className="sheet-fx-desc">{f.desc}</span>
              <span className="sheet-fx-example">
                {f.example}
                {f.result ? ` gives ${f.result}` : ''}
              </span>
            </button>
          </li>
        ))}
        {!list.length && <li className="sheet-fx-none">No function matches.</li>}
      </ul>
    </div>
  );
}
