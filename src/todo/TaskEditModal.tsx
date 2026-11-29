import { useState } from 'react';
import { nanoid } from 'nanoid';
import { Modal } from '../components/Modal';
import { TodoEntry, TodoReminder } from '../types';
import {
  MONTHS,
  PRESETS,
  UNITS,
  UnitKey,
  DueParts,
  daysInMonth,
  describeBefore,
  formatDue,
  formatDueString,
  parseDue
} from './due';

const pad = (n: number) => String(n).padStart(2, '0');
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const MINUTES = range(0, 11).map(i => i * 5);

function today(): DueParts {
  const d = new Date();
  return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
}

// Popup for one task: its text, due date and reminders. Nothing is written
// until Save, so the whole edit is one undo step.
export function TaskEditModal({
  entry,
  onSave,
  onClose
}: {
  entry: TodoEntry;
  onSave: (e: TodoEntry) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(entry.text);
  const [due, setDue] = useState<DueParts | null>(() => parseDue(entry.due));
  const [reminders, setReminders] = useState<TodoReminder[]>(entry.reminders || []);

  const save = () => {
    const t = text.trim();
    if (!t) return;
    const next: TodoEntry = { ...entry, text: t };
    if (due) next.due = formatDueString(due);
    else delete next.due;
    if (reminders.length) next.reminders = [...reminders].sort((a, b) => b.before - a.before);
    else delete next.reminders;
    onSave(next);
  };

  return (
    <Modal title="Edit task" onClose={onClose}>
      {/* Keys and clicks stay in the popup, so Ctrl+Z here doesn't undo the list behind it. */}
      <div
        className="task-edit"
        onKeyDown={e => e.stopPropagation()}
        onMouseDown={e => e.stopPropagation()}
        onPointerDown={e => e.stopPropagation()}
      >
        <label>
          Task
          <input
            type="text"
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') save();
            }}
          />
        </label>
        <DueField due={due} setDue={setDue} />
        <RemindersField due={due} reminders={reminders} setReminders={setReminders} />
        <div className="modal-footer">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={save} disabled={!text.trim()}>
            Save
          </button>
        </div>
      </div>
    </Modal>
  );
}

function DueField({ due, setDue }: { due: DueParts | null; setDue: (d: DueParts | null) => void }) {
  if (!due) {
    return (
      <div className="field-block">
        <div className="field-label">Due date</div>
        <div>
          <button className="small-btn" onClick={() => setDue(today())}>
            Set a due date
          </button>
        </div>
      </div>
    );
  }
  const thisYear = new Date().getFullYear();
  const years = range(Math.min(thisYear, due.y) - 1, Math.max(thisYear + 10, due.y));
  // Changing the month or year keeps the day valid (31 Mar to Feb becomes 28 or 29 Feb).
  const set = (patch: Partial<DueParts>) => {
    const n = { ...due, ...patch };
    n.d = Math.min(n.d, daysInMonth(n.y, n.m));
    setDue(n);
  };
  return (
    <div className="field-block">
      <div className="field-label">Due date</div>
      <div className="due-row">
        <select aria-label="Day" value={due.d} onChange={e => set({ d: +e.target.value })}>
          {range(1, daysInMonth(due.y, due.m)).map(d => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select aria-label="Month" value={due.m} onChange={e => set({ m: +e.target.value })}>
          {MONTHS.map((name, i) => (
            <option key={name} value={i + 1}>
              {name}
            </option>
          ))}
        </select>
        <select aria-label="Year" value={due.y} onChange={e => set({ y: +e.target.value })}>
          {years.map(y => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <button className="small-btn" onClick={() => setDue(null)}>
          Remove
        </button>
      </div>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={!!due.time}
          onChange={e => set({ time: e.target.checked ? { h: 9, min: 0 } : undefined })}
        />
        Add a time
      </label>
      {due.time && (
        <div className="due-row">
          <select
            aria-label="Hour"
            value={due.time.h}
            onChange={e => set({ time: { ...due.time!, h: +e.target.value } })}
          >
            {range(0, 23).map(h => (
              <option key={h} value={h}>
                {pad(h)}
              </option>
            ))}
          </select>
          <span>:</span>
          <select
            aria-label="Minute"
            value={due.time.min}
            onChange={e => set({ time: { ...due.time!, min: +e.target.value } })}
          >
            {/* A time saved before (or imported) that isn't on a 5 minute step stays selectable. */}
            {(MINUTES.includes(due.time.min) ? MINUTES : [...MINUTES, due.time.min].sort((a, b) => a - b)).map(
              m => (
                <option key={m} value={m}>
                  {pad(m)}
                </option>
              )
            )}
          </select>
        </div>
      )}
      <div className="muted">Due {formatDue(formatDueString(due))}</div>
    </div>
  );
}

function RemindersField({
  due,
  reminders,
  setReminders
}: {
  due: DueParts | null;
  reminders: TodoReminder[];
  setReminders: (r: TodoReminder[]) => void;
}) {
  const [choice, setChoice] = useState('60');
  const [amount, setAmount] = useState('2');
  const [unit, setUnit] = useState<UnitKey>('hours');
  const [error, setError] = useState('');
  const disabled = !due;

  const add = () => {
    let before: number;
    if (choice === 'custom') {
      const n = Number(amount);
      if (!Number.isInteger(n) || n < 1 || n > 9999) {
        setError('Enter a whole number from 1 to 9999.');
        return;
      }
      before = n * UNITS.find(u => u.key === unit)!.mins;
    } else before = Number(choice);
    if (reminders.some(r => r.before === before)) {
      setError(`"${describeBefore(before)}" is already set.`);
      return;
    }
    setError('');
    setReminders([...reminders, { id: nanoid(6), before }].sort((a, b) => b.before - a.before));
  };

  return (
    <div className={'field-block reminders-field' + (disabled ? ' disabled' : '')}>
      <div className="field-label">Reminders</div>
      {disabled && <div className="muted">Set a due date to add reminders.</div>}
      {reminders.length > 0 && (
        <ul className="reminder-list">
          {reminders.map(r => (
            <li key={r.id}>
              <span>{describeBefore(r.before)}</span>
              <button
                className="icon-btn"
                aria-label={`Remove reminder ${describeBefore(r.before)}`}
                title="Remove reminder"
                onClick={() => setReminders(reminders.filter(x => x.id !== r.id))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="due-row">
        <select
          aria-label="New reminder"
          value={choice}
          disabled={disabled}
          onChange={e => {
            setChoice(e.target.value);
            setError('');
          }}
        >
          {PRESETS.map(p => (
            <option key={p} value={p}>
              {describeBefore(p)}
            </option>
          ))}
          <option value="custom">Custom…</option>
        </select>
        {choice === 'custom' && (
          <>
            <input
              type="number"
              aria-label="Custom amount"
              className="reminder-amount"
              min={1}
              max={9999}
              value={amount}
              disabled={disabled}
              onChange={e => setAmount(e.target.value)}
            />
            <select
              aria-label="Custom unit"
              value={unit}
              disabled={disabled}
              onChange={e => setUnit(e.target.value as UnitKey)}
            >
              {UNITS.map(u => (
                <option key={u.key} value={u.key}>
                  {u.key} before
                </option>
              ))}
            </select>
          </>
        )}
        <button className="small-btn" onClick={add} disabled={disabled}>
          Add reminder
        </button>
      </div>
      {error && <div className="field-error">{error}</div>}
      {due && !due.time && reminders.length > 0 && (
        <div className="muted">No time is set, so reminders count back from 09:00 on the due day.</div>
      )}
      <NotificationPermission />
      <div className="muted">Reminders only go off while HelperPage is open in a browser tab.</div>
    </div>
  );
}

function NotificationPermission() {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [perm, setPerm] = useState(() => (supported ? Notification.permission : 'denied'));
  if (!supported) return <div className="muted">This browser can't show system notifications.</div>;
  if (perm === 'granted') return <div className="muted">System notifications are on.</div>;
  if (perm === 'denied')
    return <div className="muted">System notifications are blocked in this browser's settings.</div>;
  return (
    <div>
      <button
        className="small-btn"
        onClick={async () => {
          const p = await Notification.requestPermission();
          setPerm(p);
        }}
      >
        Allow system notifications
      </button>
    </div>
  );
}
