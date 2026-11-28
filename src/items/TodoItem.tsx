import { useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import { TodoData } from '../types';
import { useItemHistory, isUndoKey } from '../history';

// Outside edit mode: tick, add and reorder (drag the ⠿ handle).
// In edit mode: the item itself moves, and tasks can only be deleted.
export function TodoItem({
  itemId,
  data,
  onChange,
  searchQuery,
  editMode
}: {
  itemId: string;
  data: TodoData;
  onChange: (d: TodoData) => void;
  searchQuery?: string;
  editMode?: boolean;
}) {
  const { commit, undo, canUndo } = useItemHistory(itemId, data, onChange);
  const [draft, setDraft] = useState('');
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  const add = () => {
    const text = draft.trim();
    if (!text) return;
    commit({ ...data, entries: [...data.entries, { id: nanoid(6), text, done: false }] });
    setDraft('');
  };
  const toggle = (id: string) => {
    commit({
      ...data,
      entries: data.entries.map(e => (e.id === id ? { ...e, done: !e.done } : e))
    });
  };
  const del = (id: string) => {
    commit({ ...data, entries: data.entries.filter(e => e.id !== id) });
  };

  // Index the dragged row would land at, from the pointer's height against
  // each row's midpoint.
  const targetIndex = (clientY: number) => {
    let idx = 0;
    rowRefs.current.forEach((el, i) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (clientY > r.top + r.height / 2) idx = i + 1;
    });
    return idx;
  };

  const startReorder = (from: number, ev: React.PointerEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    const grip = ev.currentTarget as HTMLElement;
    grip.setPointerCapture(ev.pointerId);
    let to = from;
    setDrag({ from, to });
    const move = (e: PointerEvent) => {
      // Near the top or bottom of a list that's taller than the tile, scroll it.
      const list = listRef.current;
      if (list) {
        const r = list.getBoundingClientRect();
        if (e.clientY < r.top + 16) list.scrollTop -= 8;
        else if (e.clientY > r.bottom - 16) list.scrollTop += 8;
      }
      to = targetIndex(e.clientY);
      setDrag({ from, to });
    };
    const end = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      setDrag(null);
      // `to` is an insertion point in the original list; adjust for the
      // removed row when moving downwards.
      const dest = to > from ? to - 1 : to;
      if (dest === from) return;
      const next = [...data.entries];
      const [moved] = next.splice(from, 1);
      next.splice(dest, 0, moved);
      commit({ ...data, entries: next });
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  };

  const q = searchQuery?.toLowerCase() || '';
  const matches = (text: string) => !q || text.toLowerCase().includes(q);

  const dropLine = (idx: number) => {
    if (!drag) return '';
    if (drag.to === drag.from || drag.to === drag.from + 1) return '';
    if (drag.to === idx) return ' drop-before';
    if (idx === data.entries.length - 1 && drag.to === data.entries.length) return ' drop-after';
    return '';
  };

  return (
    <div
      className="item-todo"
      tabIndex={-1}
      onMouseDown={e => e.stopPropagation()}
      onKeyDown={e => {
        if (!isUndoKey(e)) return;
        const t = e.target as HTMLElement;
        if (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'text' && draft) return;
        e.preventDefault();
        undo();
      }}
    >
      <div className="item-todo-header">
        <span className="item-todo-title">{data.title || 'To-do'}</span>
        <button
          className="item-undo-btn"
          onClick={undo}
          disabled={!canUndo}
          title="Undo"
          aria-label="Undo"
        >
          ↶
        </button>
      </div>
      <div className="item-todo-list" ref={listRef}>
        {data.entries.map((e, idx) => (
          <div
            key={e.id}
            ref={el => (rowRefs.current[idx] = el)}
            className={
              'todo-row' +
              (e.done ? ' done' : '') +
              (drag?.from === idx ? ' dragging' : '') +
              dropLine(idx)
            }
            style={q && !matches(e.text) ? { opacity: 0.2 } : undefined}
          >
            {!editMode && (
              <span
                className="todo-grip"
                title="Drag to reorder"
                onPointerDown={ev => startReorder(idx, ev)}
              >
                ⠿
              </span>
            )}
            <input
              type="checkbox"
              checked={e.done}
              disabled={editMode}
              onChange={() => toggle(e.id)}
            />
            <span className="todo-text">{e.text}</span>
            {editMode && (
              <button
                className="todo-del"
                onPointerDown={ev => ev.stopPropagation()}
                onClick={ev => {
                  ev.stopPropagation();
                  del(e.id);
                }}
                title="Delete task"
                aria-label={`Delete ${e.text}`}
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>
      <form
        className="todo-add"
        onSubmit={ev => {
          ev.preventDefault();
          add();
        }}
      >
        <input
          type="text"
          placeholder="Add task…"
          value={draft}
          onChange={e => setDraft(e.target.value)}
        />
        <button type="submit">+</button>
      </form>
    </div>
  );
}
