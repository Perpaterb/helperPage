import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { TodoData } from '../types';
import { recordStep } from '../history';
import { formatDue } from './due';
import { collectReminders } from './reminders';
import { useReminderAlerts } from './ReminderCenter';
import { SECTIONS, dueRows, formatTime, reminderRows } from './agenda';

type Which = 'reminders' | 'due' | null;

// The bell (reminders that went off, US-022) and calendar (due dates, US-023)
// in the top bar. Only one drop-down is open at a time. They float under their
// buttons without a backdrop and never take the cursor, so whatever you were
// doing carries on.
export function TopBarAlerts({ showTask }: { showTask: (itemId: string, entryId: string) => void }) {
  const { state, dispatch } = useStore();
  const [open, setOpen] = useState<Which>(null);
  const { alerts, dismiss } = useReminderAlerts(() => setOpen('reminders'));
  const wrapRef = useRef<HTMLDivElement | null>(null);

  // Overdue counts change with time, not only with the board.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => setNow(Date.now()), [state, open]);

  // A click anywhere else closes the drop-down, and still does what it was aimed at.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  const reminders = reminderRows(state, alerts);
  const due = dueRows(state, now);
  const overdue = due.filter(r => r.section === 'Overdue').length;

  const markDone = (itemId: string, entryId: string) => {
    const item = state.items[itemId];
    if (!item || item.type !== 'todo') return;
    const data = item.data as TodoData;
    recordStep(itemId, data);
    dispatch({
      type: 'UPDATE_ITEM_DATA',
      id: itemId,
      data: { ...data, entries: data.entries.map(e => (e.id === entryId ? { ...e, done: true } : e)) }
    });
    // Every reminder of the task goes with it.
    dismiss(collectReminders(state).filter(r => r.itemId === itemId && r.entryId === entryId).map(r => r.key));
  };

  const go = (itemId: string, entryId: string) => {
    setOpen(null);
    showTask(itemId, entryId);
  };
  // Rows are clickable, but their buttons do their own thing.
  const rowProps = (itemId: string, entryId: string, label: string) => ({
    role: 'button',
    tabIndex: 0,
    'aria-label': `Show ${label}`,
    onClick: (e: React.MouseEvent) => {
      if (!(e.target as HTMLElement).closest('button')) go(itemId, entryId);
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        go(itemId, entryId);
      }
    }
  });
  const onPanelKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') setOpen(null);
  };

  return (
    <div className="topbar-alerts" ref={wrapRef}>
      <button
        className={'alert-btn' + (open === 'due' ? ' open' : '')}
        aria-label={`Due dates${overdue ? `, ${overdue} overdue` : ''}`}
        aria-expanded={open === 'due'}
        title="Due dates"
        onClick={() => setOpen(open === 'due' ? null : 'due')}
      >
        <span aria-hidden="true">📅</span>
        {overdue > 0 && (
          <span className="alert-count overdue" data-testid="due-count">
            {overdue}
          </span>
        )}
      </button>
      <button
        className={'alert-btn' + (open === 'reminders' ? ' open' : '')}
        aria-label={`Reminders${reminders.length ? `, ${reminders.length}` : ''}`}
        aria-expanded={open === 'reminders'}
        title="Reminders"
        onClick={() => setOpen(open === 'reminders' ? null : 'reminders')}
      >
        <span aria-hidden="true">🔔</span>
        {reminders.length > 0 && (
          <span className="alert-count" data-testid="reminder-count">
            {reminders.length}
          </span>
        )}
      </button>

      {open === 'reminders' && (
        <div className="alert-panel" role="region" aria-label="Reminders list" onKeyDown={onPanelKey}>
          <div className="alert-panel-head">
            <h3>Reminders</h3>
            <button className="icon-btn" title="Close" onClick={() => setOpen(null)}>
              ×
            </button>
          </div>
          {reminders.length === 0 ? (
            <p className="muted alert-empty">No reminders</p>
          ) : (
            <ul className="alert-list">
              {reminders.map(({ reminder: r, label, missed }) => (
                <li key={r.key} className="alert-row" {...rowProps(r.itemId, r.entryId, label)}>
                  <div className="alert-row-text">
                    <strong>{label}</strong>
                    {missed && <span className="reminder-missed">Missed</span>}
                    <div className="muted">Went off {formatTime(r.at)}</div>
                    <div className="muted">Due {formatDue(r.due)}</div>
                  </div>
                  <div className="alert-row-actions">
                    <button className="primary" onClick={() => markDone(r.itemId, r.entryId)} aria-label={`Mark done: ${label}`}>
                      Mark done
                    </button>
                    <button onClick={() => dismiss([r.key])} aria-label={`Dismiss: ${label}`}>
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {open === 'due' && (
        <div className="alert-panel" role="region" aria-label="Due dates list" onKeyDown={onPanelKey}>
          <div className="alert-panel-head">
            <h3>Due dates</h3>
            <button className="icon-btn" title="Close" onClick={() => setOpen(null)}>
              ×
            </button>
          </div>
          {due.length === 0 ? (
            <p className="muted alert-empty">No due dates</p>
          ) : (
            SECTIONS.filter(s => due.some(r => r.section === s)).map(s => (
              <section key={s} className={'alert-section' + (s === 'Overdue' ? ' overdue' : '')} aria-label={s}>
                <h4>{s}</h4>
                <ul className="alert-list">
                  {due
                    .filter(r => r.section === s)
                    .map(r => (
                      <li key={r.itemId + ':' + r.entryId} className="alert-row" {...rowProps(r.itemId, r.entryId, r.path)}>
                        <div className="alert-row-text">
                          <strong>{r.path}</strong>
                          <div className="alert-due">{formatDue(r.due)}</div>
                        </div>
                        <div className="alert-row-actions">
                          <button className="primary" onClick={() => markDone(r.itemId, r.entryId)} aria-label={`Mark done: ${r.path}`}>
                            Mark done
                          </button>
                        </div>
                      </li>
                    ))}
                </ul>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}
