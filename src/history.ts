import { useCallback, useEffect, useRef, useState } from 'react';

// Per-item undo history. Kept in a module-level map rather than component
// state so it survives an item unmounting (e.g. switching board tabs). It is
// in memory only, so a reload starts fresh.

const MAX_STEPS = 100;
const GROUP_MS = 800; // grouped changes closer together than this are one step
const SETTLE_MS = 400; // grouped editor echoes right after an undo aren't new steps

interface Entry {
  past: unknown[];
  lastPush: number;
  lastUndo: number;
  lastGroup: string | null;
}

const histories = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();

function entryFor(id: string): Entry {
  let e = histories.get(id);
  if (!e) {
    e = { past: [], lastPush: 0, lastUndo: 0, lastGroup: null };
    histories.set(id, e);
  }
  return e;
}

function notify(id: string) {
  listeners.get(id)?.forEach(fn => fn());
}

export function useItemHistory<T>(itemId: string, data: T, onChange: (d: T) => void) {
  const dataRef = useRef(data);
  dataRef.current = data;
  const [, force] = useState(0);

  useEffect(() => {
    const fn = () => force(n => n + 1);
    let set = listeners.get(itemId);
    if (!set) listeners.set(itemId, (set = new Set()));
    set.add(fn);
    return () => {
      set!.delete(fn);
    };
  }, [itemId]);

  // Apply a change and remember the state before it. With `group`, changes
  // of the same kind that arrive in quick succession (typing, dragging across
  // a colour picker) become a single undo step. A string names the kind, so a
  // colour change straight after a label edit is still its own step.
  const commit = useCallback(
    (next: T, opts: { group?: boolean | string } = {}) => {
      const e = entryFor(itemId);
      const now = Date.now();
      const kind = opts.group === true ? 'default' : opts.group || null;
      // Only grouped changes (typing in an editor) can be an editor's echo of
      // an undo; a discrete change such as a tick or a cell edit is always a step.
      const settling = !!opts.group && now - e.lastUndo < SETTLE_MS;
      const grouped =
        !!kind && kind === e.lastGroup && now - e.lastPush < GROUP_MS && e.past.length > 0;
      if (!settling && !grouped) {
        e.past.push(dataRef.current);
        if (e.past.length > MAX_STEPS) e.past.shift();
      }
      if (!settling) {
        e.lastPush = now;
        e.lastGroup = kind;
      }
      onChange(next);
      notify(itemId);
    },
    [itemId, onChange]
  );

  const undo = useCallback(() => {
    const e = entryFor(itemId);
    const prev = e.past.pop();
    if (prev === undefined) return;
    e.lastUndo = Date.now();
    e.lastPush = 0;
    e.lastGroup = null;
    onChange(prev as T);
    notify(itemId);
  }, [itemId, onChange]);

  return { commit, undo, canUndo: entryFor(itemId).past.length > 0 };
}

export function isUndoKey(e: React.KeyboardEvent | KeyboardEvent) {
  return (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z';
}

// Records an undo step for an item changed from outside it (e.g. Mark done in
// the reminder popup), so the item's own Undo button reverses it.
export function recordStep(itemId: string, prev: unknown) {
  const e = entryFor(itemId);
  e.past.push(prev);
  if (e.past.length > MAX_STEPS) e.past.shift();
  e.lastPush = Date.now();
  e.lastGroup = null;
  notify(itemId);
}
