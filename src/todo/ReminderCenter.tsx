import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { formatDue } from './due';
import { PendingReminder, claim, collectReminders } from './reminders';
import { Alerts, taskPath } from './agenda';

// More than two minutes late when first seen (the page was closed, or the computer
// was asleep) and a reminder is shown as missed.
const MISSED_MS = 120_000;
// Re-check at least this often, so a timer delayed by sleep can't stall reminders.
const MAX_WAIT_MS = 60_000;

// Reminders that have gone off and haven't been dismissed (US-022), kept per
// browser so they're still listed after a reload. Separate from the record of
// which reminders have gone off, so reminders from before the drop-down don't
// all appear at once.
export const ALERTS_KEY = 'helperpage.reminders.alerts.v1';
const PRUNE_MS = 30 * 86_400_000;

type Stored = Record<string, { missed: boolean; firedAt: number }>;

function readAlerts(): Stored {
  try {
    return JSON.parse(localStorage.getItem(ALERTS_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function writeAlerts(a: Stored) {
  try {
    localStorage.setItem(ALERTS_KEY, JSON.stringify(a));
  } catch {
    // Storage full or blocked: the list still works until a reload.
  }
}

// Watches every to-do list on every tab. When reminders come due it adds them
// to the list and calls onFire (the bell opens); with the page out of view it
// also sends a system notification if allowed.
export function useReminderAlerts(onFire: () => void) {
  const { state } = useStore();
  const [stored, setStored] = useState<Stored>(readAlerts);
  const handled = useRef(new Set<string>());
  const [tick, setTick] = useState(0);
  const fire = useRef(onFire);
  fire.current = onFire;

  const update = useCallback((change: (a: Stored) => Stored) => {
    const next = change(readAlerts());
    writeAlerts(next);
    setStored(next);
  }, []);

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
        const got = dueNow.filter(r => mine.includes(r.key));
        if (!got.length) return;
        update(a => {
          const next = { ...a };
          const t = Date.now();
          for (const k of Object.keys(next)) if (!live.has(k) && t - next[k].firedAt > PRUNE_MS) delete next[k];
          for (const r of got) next[r.key] = { missed: now - r.at > MISSED_MS, firedAt: t };
          return next;
        });
        fire.current();
        systemNotify(got, now, r => taskPath(state, r.itemId, r.text));
      });
    }
    const next = Math.min(...all.filter(r => !r.done && r.at > now).map(r => r.at));
    if (!isFinite(next)) return;
    const t = window.setTimeout(() => setTick(n => n + 1), Math.min(next - now, MAX_WAIT_MS));
    return () => window.clearTimeout(t);
  }, [state, tick, update]);

  useEffect(() => {
    const fn = () => setTick(n => n + 1);
    // Another browser tab dismissed or added one.
    const onStorage = (e: StorageEvent) => {
      if (e.key === ALERTS_KEY) setStored(readAlerts());
    };
    document.addEventListener('visibilitychange', fn);
    window.addEventListener('focus', fn);
    window.addEventListener('storage', onStorage);
    return () => {
      document.removeEventListener('visibilitychange', fn);
      window.removeEventListener('focus', fn);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const alerts: Alerts = stored;
  const dismiss = useCallback(
    (keys: string[]) =>
      update(a => {
        const next = { ...a };
        for (const k of keys) delete next[k];
        return next;
      }),
    [update]
  );
  return { alerts, dismiss };
}

function systemNotify(list: PendingReminder[], now: number, pathOf: (r: PendingReminder) => string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible') return;
  // Several reminders of one task at once (say one missed while the page was
  // closed, and one now) send one notification: the latest.
  const latest = new Map<string, PendingReminder>();
  for (const r of list) {
    const k = r.itemId + ':' + r.entryId;
    const cur = latest.get(k);
    if (!cur || r.at > cur.at) latest.set(k, r);
  }
  for (const r of latest.values()) {
    try {
      const missed = now - r.at > MISSED_MS;
      const n = new Notification(`${missed ? 'Missed reminder' : 'Reminder'}: ${r.text}`, {
        body: `Due ${formatDue(r.due)}. ${pathOf(r)}`,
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
