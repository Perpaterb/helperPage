import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { TodoData } from '../types';
import { recordStep } from '../history';
import { Modal } from '../components/Modal';
import { formatDue } from './due';
import { PendingReminder, claim, collectReminders } from './reminders';

// More than two minutes late when first seen (the page was closed, or the computer
// was asleep) and a reminder is shown as missed.
const MISSED_MS = 120_000;
// Re-check at least this often, so a timer delayed by sleep can't stall reminders.
const MAX_WAIT_MS = 60_000;

type Shown = PendingReminder & { missed: boolean };

// Mounted once for the whole board: watches every to-do list on every tab and
// shows reminders as they come due.
export function ReminderCenter() {
  const { state, dispatch } = useStore();
  const [shown, setShown] = useState<Shown[]>([]);
  const handled = useRef(new Set<string>());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const all = collectReminders(state);
    const now = Date.now();
    const dueNow = all.filter(r => !r.done && r.at <= now && !handled.current.has(r.key));
    if (dueNow.length) {
      dueNow.forEach(r => handled.current.add(r.key));
      const live = new Set(all.map(r => r.key));
      claim(
        dueNow.map(r => r.key),
        live
      ).then(mine => {
        const got = dueNow.filter(r => mine.includes(r.key)).map(r => ({ ...r, missed: now - r.at > MISSED_MS }));
        if (!got.length) return;
        setShown(s => [...s, ...got.filter(g => !s.some(x => x.key === g.key))]);
        systemNotify(got);
      });
    }
    const next = Math.min(...all.filter(r => !r.done && r.at > now).map(r => r.at));
    if (!isFinite(next)) return;
    const t = window.setTimeout(() => setTick(n => n + 1), Math.min(next - now, MAX_WAIT_MS));
    return () => window.clearTimeout(t);
  }, [state, tick]);

  useEffect(() => {
    const fn = () => setTick(n => n + 1);
    document.addEventListener('visibilitychange', fn);
    window.addEventListener('focus', fn);
    return () => {
      document.removeEventListener('visibilitychange', fn);
      window.removeEventListener('focus', fn);
    };
  }, []);

  // A task ticked, edited or deleted since its reminder went off leaves the popup.
  const entryOf = (r: Shown) => {
    const item = state.items[r.itemId];
    if (!item || item.type !== 'todo') return null;
    return (item.data as TodoData).entries.find(e => e.id === r.entryId) || null;
  };
  const visible = shown.filter(r => {
    const e = entryOf(r);
    return e && !e.done && e.due === r.due;
  });

  if (!visible.length) return null;
  const rows = latestPerTask(visible);

  // Dismissing a task clears every reminder of it that has gone off.
  const taskOf = (r: Shown) => r.itemId + ':' + r.entryId;
  const dismiss = (r: Shown) => setShown(s => s.filter(x => taskOf(x) !== taskOf(r)));
  const markDone = (r: Shown) => {
    const item = state.items[r.itemId];
    const data = item.data as TodoData;
    recordStep(r.itemId, data);
    dispatch({
      type: 'UPDATE_ITEM_DATA',
      id: r.itemId,
      data: { ...data, entries: data.entries.map(e => (e.id === r.entryId ? { ...e, done: true } : e)) }
    });
    dismiss(r);
  };

  return (
    <Modal
      title={rows.length === 1 ? 'Reminder' : `${rows.length} reminders`}
      onClose={() => setShown([])}
    >
      <ul className="reminder-popup" aria-label="Reminders">
        {rows.map(r => (
          <li key={r.key} className="reminder-popup-row">
            <div className="reminder-popup-text">
              <strong>{entryOf(r)!.text}</strong>
              {r.missed && <span className="reminder-missed">Missed</span>}
              <div className="muted">Due {formatDue(r.due)}</div>
              <div className="muted">
                {r.listTitle}
                {r.tabTitle ? `, on the ${r.tabTitle} tab` : ''}
              </div>
            </div>
            <div className="reminder-popup-actions">
              <button className="primary" onClick={() => markDone(r)} aria-label={`Mark done: ${r.text}`}>
                Mark done
              </button>
              <button onClick={() => dismiss(r)} aria-label={`Dismiss: ${r.text}`}>
                Dismiss
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

// Several reminders of one task due at once (say "1 day before" missed while
// the page was closed, and "15 minutes before" now) show as one row: the latest.
function latestPerTask(list: Shown[]) {
  const by = new Map<string, Shown>();
  for (const r of list) {
    const k = r.itemId + ':' + r.entryId;
    const cur = by.get(k);
    if (!cur || r.at > cur.at) by.set(k, r);
  }
  return list.filter(r => by.get(r.itemId + ':' + r.entryId) === r);
}

function systemNotify(list: Shown[]) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible') return;
  for (const r of latestPerTask(list)) {
    try {
      const n = new Notification(`${r.missed ? 'Missed reminder' : 'Reminder'}: ${r.text}`, {
        body: `Due ${formatDue(r.due)}. ${r.listTitle}${r.tabTitle ? `, on the ${r.tabTitle} tab` : ''}`,
        tag: r.key
      });
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch {
      // Some browsers (Android Chrome) only allow notifications from a service worker.
    }
  }
}
