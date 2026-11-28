import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { SheetData } from '../types';
import { useStore } from '../store';
import { useItemHistory, isUndoKey } from '../history';
import { workbookFor, show, SheetSource } from '../sheet/engine';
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

interface Pos {
  r: number;
  c: number;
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
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const editingRef = useRef<Editing | null>(null);
  const setEditing = (e: Editing | null) => {
    editingRef.current = e;
    setEditingState(e);
  };
  // Latest values for the document-level copy/paste listeners.
  const live = useRef({ data, cursor, anchor, commit });
  live.current = { data, cursor, anchor, commit };

  const wb = workbookFor(state.items, () =>
    Object.values(state.items)
      .filter(i => i.type === 'sheet')
      .map(i => i.data as SheetSource)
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
        <input
          className="sheet-formula"
          aria-label="Formula bar"
          value={barValue}
          spellCheck={false}
          onFocus={() => {
            if (!editingRef.current) startEdit(raw(cursor), 'bar');
          }}
          onChange={e => {
            const ed = editingRef.current;
            setEditing(ed ? { ...ed, text: e.target.value } : { ...cursor, text: e.target.value, from: 'bar' });
          }}
          onKeyDown={onEditorKey}
          onBlur={() => {
            if (editingRef.current?.from === 'bar') commitEdit();
          }}
        />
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
                        (isCursor ? ' cursor' : '')
                      }
                      onPointerDown={e => onCellPointerDown({ r, c }, e)}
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
                            const n = e.target.value.length;
                            e.target.setSelectionRange(n, n);
                          }}
                          aria-label={`Edit ${key}`}
                          value={editing!.text}
                          spellCheck={false}
                          onChange={e => setEditing({ ...editing!, text: e.target.value })}
                          onKeyDown={onEditorKey}
                          onBlur={() => {
                            if (editingRef.current?.from === 'cell') commitEdit();
                          }}
                        />
                      ) : isEditing ? (
                        <span className="sheet-cell-text">{editing!.text}</span>
                      ) : (
                        <span className="sheet-cell-text">{s!.text}</span>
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
