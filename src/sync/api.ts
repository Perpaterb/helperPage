// Calls to the three database functions in
// supabase/migrations/0001_encrypted_sync.sql, through Supabase's Data API.

export interface SyncConfig {
  url: string;
  key: string;
}

// Set at build time; without both, sync is hidden (US-016).
export function syncConfig(): SyncConfig | null {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
  return url && key ? { url: url.replace(/\/+$/, ''), key } : null;
}

// The server answered with an error (as opposed to not being reachable).
export class ServerError extends Error {
  constructor(public code: string) {
    super(code);
  }
}
export class OfflineError extends Error {}

async function rpc<T>(cfg: SyncConfig, fn: string, args: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(args)
    });
  } catch {
    throw new OfflineError('offline');
  }
  const text = await res.text();
  if (!res.ok) {
    let code = `http_${res.status}`;
    try {
      code = JSON.parse(text).message || code;
    } catch {
      // not JSON: keep the status
    }
    if (res.status >= 500 && res.status !== 500) throw new OfflineError(code); // gateway down or project paused
    throw new ServerError(code);
  }
  return JSON.parse(text) as T;
}

export interface PulledRow {
  id: string;
  rev: number;
  data: string | null;
}
export interface PullResult {
  exists: boolean;
  rows?: PulledRow[];
  more?: boolean;
}
export const pull = (cfg: SyncConfig, vault: string, since: number) =>
  rpc<PullResult>(cfg, 'hp_pull', { p_vault: vault, p_since: since });

export interface SaveRow {
  id: string;
  base: number;
  data: string | null;
}
export interface SaveResult {
  rows: { id: string; rev: number; refused?: boolean }[];
}
export const save = (cfg: SyncConfig, vault: string, token: string, rows: SaveRow[]) =>
  rpc<SaveResult>(cfg, 'hp_save', { p_vault: vault, p_token: token, p_rows: rows });

export const deleteVault = (cfg: SyncConfig, vault: string, token: string) =>
  rpc<boolean>(cfg, 'hp_delete_vault', { p_vault: vault, p_token: token });

// Words for the person, from the server's error codes.
export function describeError(code: string) {
  switch (code) {
    case 'vault_too_big':
      return 'The synced board would be over 5 MB, so this change was not synced. Remove something large, or stop syncing.';
    case 'too_many_rows':
      return 'The synced board would have over 5000 parts, so this change was not synced.';
    case 'row_too_big':
      return 'One item is too large to sync (over about 1.5 MB).';
    case 'not_allowed':
      return 'This code is not allowed to change the synced copy.';
    default:
      return `Sync failed (${code}).`;
  }
}
