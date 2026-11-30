// Keeps this browser's board and the encrypted copy on the server in step
// (US-018). The local board stays the working copy; the engine compares it
// with what was last synced, row by row, and sends only what changed.
//
// What was last synced is kept as a hash and revision per row (not a second
// copy of the board), in localStorage with the code, so changes made offline
// or just before a reload are still found and sent later.

import { AppState } from '../types';
import { SyncKeys, decryptRow, encryptRow, rowIdFor } from './crypto';
import { ServerError, SyncConfig, describeError, pull, save } from './api';
import { RowChange, Rows, hashOf, stateToRows } from './rows';

export const SYNC_KEY = 'helperpage.sync.v1';
const GONE = '-'; // hash of a deleted row
export const PUSH_DELAY_MS = 2000;
export const POLL_MS = 30_000;
export const RETRY_MS = 5000;
const BATCH = 200;
// Keeps each request to about 1 MB once encrypted (base64 adds a third), as
// gateways limit request sizes. A row bigger than that goes on its own.
const BATCH_BYTES = 700_000;

function batches(keys: string[], rows: Rows): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  let bytes = 0;
  for (const k of keys) {
    const size = (rows.get(k)?.length ?? 0) + k.length;
    if (cur.length && (cur.length >= BATCH || bytes + size > BATCH_BYTES)) {
      out.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(k);
    bytes += size;
  }
  if (cur.length) out.push(cur);
  return out;
}
const MAX_BYTES = 5 * 1024 * 1024;

export interface SyncRecord {
  code: string;
  since: number;
  snap: Record<string, [string, number]>; // row key -> [hash, revision]
}

export function readRecord(): SyncRecord | null {
  try {
    const r = JSON.parse(localStorage.getItem(SYNC_KEY) || 'null');
    return r && typeof r.code === 'string' ? r : null;
  } catch {
    return null;
  }
}
export function writeRecord(r: SyncRecord | null) {
  try {
    if (r) localStorage.setItem(SYNC_KEY, JSON.stringify(r));
    else localStorage.removeItem(SYNC_KEY);
  } catch {
    // Storage full: the engine still works for this visit.
  }
}

export type SyncStatus =
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'offline' }
  | { kind: 'error'; message: string }
  | { kind: 'gone' };

interface Payload {
  k: string; // row key
  j: string; // row JSON
}

// Every row of a vault, decrypted: used when linking a browser.
export async function fetchVault(cfg: SyncConfig, keys: SyncKeys) {
  const rows: Rows = new Map();
  const snap: SyncRecord['snap'] = {};
  let since = 0;
  for (;;) {
    const res = await pull(cfg, keys.vaultId, since);
    if (!res.exists) return null;
    for (const r of res.rows || []) {
      since = Math.max(since, r.rev);
      if (r.data == null) continue;
      const p = JSON.parse(await decryptRow(keys, r.id, r.data)) as Payload;
      rows.set(p.k, p.j);
      snap[p.k] = [hashOf(p.j), r.rev];
    }
    if (!res.more) break;
  }
  return { rows, snap, since };
}

export class SyncEngine {
  private rec: SyncRecord;
  private ids = new Map<string, string>(); // row key -> row ID
  private timer: number | null = null;
  private busy = false;
  private again = false;
  private stopped = false;
  private poll: number;
  private wake = () => this.syncSoon(0);
  private onVisible = () => {
    if (document.visibilityState === 'visible') this.syncSoon(0);
  };

  constructor(
    private cfg: SyncConfig,
    private keys: SyncKeys,
    record: SyncRecord,
    private getState: () => AppState,
    private apply: (changes: RowChange[]) => void,
    private onStatus: (s: SyncStatus) => void
  ) {
    this.rec = record;
    window.addEventListener('focus', this.wake);
    window.addEventListener('online', this.wake);
    document.addEventListener('visibilitychange', this.onVisible);
    this.poll = window.setInterval(() => this.syncSoon(0), POLL_MS);
    this.syncSoon(0);
  }

  stop() {
    this.stopped = true;
    if (this.timer != null) clearTimeout(this.timer);
    clearInterval(this.poll);
    window.removeEventListener('focus', this.wake);
    window.removeEventListener('online', this.wake);
    document.removeEventListener('visibilitychange', this.onVisible);
  }

  // The board changed here: show "Saving…" and send it after a short pause.
  changed() {
    if (this.stopped) return;
    if (this.pending().length) this.onStatus({ kind: 'saving' });
    this.syncSoon(PUSH_DELAY_MS);
  }

  private syncSoon(ms: number) {
    if (this.stopped) return;
    if (this.timer != null) clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.cycle();
    }, ms);
  }

  private async cycle() {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    try {
      do {
        this.again = false;
        if (!(await this.pullChanges())) return;
        // Let React apply what was pulled before reading the board to push.
        await new Promise(r => setTimeout(r, 0));
        await this.pushChanges();
      } while (this.again && !this.stopped);
      if (!this.stopped) this.onStatus(this.pending().length ? { kind: 'saving' } : { kind: 'saved' });
    } catch (e) {
      if (this.stopped) return;
      if (e instanceof ServerError) this.onStatus({ kind: 'error', message: describeError(e.code) });
      else this.onStatus({ kind: 'offline' });
      this.syncSoon(RETRY_MS);
    } finally {
      this.busy = false;
    }
  }

  private async idOf(key: string) {
    let id = this.ids.get(key);
    if (!id) {
      id = await rowIdFor(this.keys, key);
      this.ids.set(key, id);
    }
    return id;
  }

  private save() {
    if (!this.stopped) writeRecord(this.rec);
  }

  // Row keys whose local JSON differs from what was last synced.
  private pending(rows = stateToRows(this.getState())) {
    const out: string[] = [];
    for (const [k, json] of rows) if (this.rec.snap[k]?.[0] !== hashOf(json)) out.push(k);
    for (const [k, [h]] of Object.entries(this.rec.snap)) if (h !== GONE && !rows.has(k)) out.push(k);
    return out;
  }

  // Returns false when the vault is gone (its code was changed or it was deleted).
  private async pullChanges(): Promise<boolean> {
    const byId = new Map<string, string>();
    const local = stateToRows(this.getState());
    for (const k of new Set([...local.keys(), ...Object.keys(this.rec.snap)])) byId.set(await this.idOf(k), k);
    const changes: RowChange[] = [];
    for (;;) {
      const res = await pull(this.cfg, this.keys.vaultId, this.rec.since);
      if (!res.exists) {
        if (this.rec.since > 0 || Object.keys(this.rec.snap).length) {
          this.onStatus({ kind: 'gone' });
          this.stop();
          return false;
        }
        return true; // a new vault: the first save creates it
      }
      for (const r of res.rows || []) {
        this.rec.since = Math.max(this.rec.since, r.rev);
        let key: string | undefined;
        let json: string | null = null;
        if (r.data == null) key = byId.get(r.id);
        else {
          const p = JSON.parse(await decryptRow(this.keys, r.id, r.data)) as Payload;
          key = p.k;
          json = p.j;
          this.ids.set(key, r.id);
        }
        if (!key) continue; // a deleted row this browser never had
        const mine = local.get(key);
        const snapHash = this.rec.snap[key]?.[0];
        const myHash = mine == null ? GONE : hashOf(mine);
        if (json == null) {
          // Deleted elsewhere: it stays deleted, even if it was changed here.
          if (mine != null) changes.push({ key, json: null });
          this.rec.snap[key] = [GONE, r.rev];
        } else if (myHash !== (snapHash ?? GONE) && !(snapHash == null && mine == null)) {
          // Changed here too and not yet sent: this browser's change is sent
          // next, and the change that reaches the server last wins.
          this.rec.snap[key] = [snapHash ?? GONE, r.rev];
        } else {
          const h = hashOf(json);
          if (myHash !== h) changes.push({ key, json });
          this.rec.snap[key] = [h, r.rev];
        }
      }
      if (!res.more) break;
    }
    this.save();
    if (changes.length) this.apply(changes);
    return true;
  }

  private async pushChanges() {
    const rows = stateToRows(this.getState());
    const keys = this.pending(rows);
    if (!keys.length) return;
    let bytes = 0;
    for (const json of rows.values()) bytes += json.length;
    if (bytes * 1.4 > MAX_BYTES) throw new ServerError('vault_too_big');
    const refused: RowChange[] = [];
    for (const batch of batches(keys, rows)) {
      const out = await Promise.all(
        batch.map(async k => {
          const id = await this.idOf(k);
          const json = rows.get(k);
          const data = json == null ? null : await encryptRow(this.keys, id, JSON.stringify({ k, j: json } satisfies Payload));
          return { id, base: this.rec.snap[k]?.[1] ?? 0, data };
        })
      );
      const res = await save(this.cfg, this.keys.vaultId, this.keys.writeToken, out);
      const keyOf = new Map(batch.map((k, n) => [out[n].id, k]));
      for (const r of res.rows) {
        const k = keyOf.get(r.id)!;
        if (r.refused) {
          refused.push({ key: k, json: null });
          this.rec.snap[k] = [GONE, r.rev];
        } else {
          const json = rows.get(k);
          this.rec.snap[k] = [json == null ? GONE : hashOf(json), r.rev];
        }
      }
      this.save();
    }
    if (refused.length) this.apply(refused);
  }
}

// Encrypts and saves the whole board to a vault (a new code, or a changed
// one) and returns the record to sync on from. Throws if any part fails, so a
// code is only reported as working once the server has everything.
export async function uploadBoard(cfg: SyncConfig, keys: SyncKeys, code: string, state: AppState): Promise<SyncRecord> {
  const rows = stateToRows(state);
  let bytes = 0;
  for (const json of rows.values()) bytes += json.length;
  if (bytes * 1.4 > MAX_BYTES) throw new ServerError('vault_too_big');
  const rec: SyncRecord = { code, since: 0, snap: {} };
  const keysList = [...rows.keys()];
  for (const batch of batches(keysList, rows)) {
    const out = await Promise.all(
      batch.map(async k => {
        const id = await rowIdFor(keys, k);
        return { id, base: 0, data: await encryptRow(keys, id, JSON.stringify({ k, j: rows.get(k)! } satisfies Payload)) };
      })
    );
    const res = await save(cfg, keys.vaultId, keys.writeToken, out);
    res.rows.forEach((r, n) => {
      rec.snap[batch[n]] = [hashOf(rows.get(batch[n])!), r.rev];
      rec.since = Math.max(rec.since, r.rev);
    });
  }
  return rec;
}
