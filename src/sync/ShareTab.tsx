import { nanoid } from 'nanoid';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { useStore } from '../store';
import { AppState, Item, Tab } from '../types';
import { Modal } from '../components/Modal';
import { addTabs, freeTitle, settlePastReminders } from '../exportImport';
import { ServerError, SyncConfig, deleteVault, describeError, syncConfig } from './api';
import { SyncKeys, deriveShareKeys, newShareCode, shareCodeProblem, tidyWords } from './crypto';
import {
  EngineOptions,
  SHARED_PUSH_DELAY_MS,
  SyncEngine,
  SyncRecord,
  SyncStatus,
  fetchVault,
  markMoved,
  uploadRows
} from './engine';
import { RowChange, Rows, applyRows, sharedRows, tabOfItem } from './rows';

// Shared tabs (US-024 to US-028). Each shared tab is its own encrypted vault,
// opened by a 10 word code; this provider runs one engine per shared tab on
// the board and holds the share, join and manage popups.

const RECORD_PREFIX = 'helperpage.share.v1.';

// A record that says items were synced while none are here is not trusted:
// sending those as deletes would empty the tab for everyone. Starting afresh
// pulls them back instead.
function readShareRecord(tabId: string, code: string, state: AppState): SyncRecord {
  try {
    const r = JSON.parse(localStorage.getItem(RECORD_PREFIX + tabId) || 'null') as SyncRecord | null;
    const hasItems = Object.values(state.items).some(it => it.parentId === tabId);
    const snapItems = r ? Object.entries(r.snap).some(([k, [h]]) => k.startsWith('item:') && h !== '-') : false;
    if (r && r.code === code && (hasItems || !snapItems)) return r;
  } catch {
    // unreadable: start afresh
  }
  return { code, since: 0, snap: {} };
}
function writeShareRecord(tabId: string, r: SyncRecord | null) {
  try {
    if (r) localStorage.setItem(RECORD_PREFIX + tabId, JSON.stringify(r));
    else localStorage.removeItem(RECORD_PREFIX + tabId);
  } catch {
    // Storage full: the engine still works for this visit.
  }
}

export const shareLinkFor = (code: string) =>
  `${location.origin}${location.pathname}#tab=${tidyWords(code).split(' ').join('-')}`;

const errorText = (e: unknown) =>
  e instanceof ServerError ? describeError(e.code) : "Couldn't reach the sync server. Check the connection and try again.";

// Only a shared tab's own rows are taken from its vault, and its items always
// belong to that tab, whatever a row says.
// An item whose ID is already used elsewhere on my board is never taken over.
// Items whose parent is a folder in the tab (older boards) keep that parent.
function acceptFor(tabId: string, getState: () => AppState) {
  const inTab = (id: string) => {
    const it = getState().items[id];
    return !!it && tabOfItem(getState(), it) === tabId;
  };
  return (c: RowChange): RowChange | null => {
    if (c.key === 'order:' + tabId) return c;
    if (c.key.startsWith('order:')) return inTab(c.key.slice(6)) || !getState().items[c.key.slice(6)] ? c : null;
    if (!c.key.startsWith('item:')) return null;
    const id = c.key.slice(5);
    if (getState().items[id] && !inTab(id)) return null;
    if (c.json == null) return c;
    try {
      const it = JSON.parse(c.json) as Item;
      if (!it || typeof it !== 'object' || it.id !== id) return null;
      if (it.parentId === tabId || inTab(it.parentId)) return c;
      return { key: c.key, json: JSON.stringify({ ...it, parentId: tabId }) };
    } catch {
      return null;
    }
  };
}

// A tab and everything in it, as pulled from its vault, added to the board.
function withSharedTab(state: AppState, tab: Tab, rows: Rows, atIndex?: number): AppState {
  const accept = acceptFor(tab.id, () => state);
  const changes = [...rows].map(([key, json]) => accept({ key, json })).filter((c): c is RowChange => !!c);
  const tabs = [...state.tabs];
  tabs.splice(atIndex ?? tabs.length, 0, tab);
  return applyRows({ ...state, tabs, childOrder: { ...state.childOrder, [tab.id]: [] } }, changes);
}

// Leaves a shared tab: an ordinary copy in its place, or nothing.
export async function leaveTab(state: AppState, tabId: string, keep: boolean): Promise<AppState> {
  if (!keep) return removeTab(state, tabId);
  const next = privateCopy(state, tabId);
  const added = next.tabs.filter(t => !state.tabs.some(o => o.id === t.id)).map(t => t.id);
  await settlePastReminders(next, added);
  return next;
}

// Swaps a shared tab for an ordinary copy with fresh IDs, in the same place.
export function privateCopy(state: AppState, tabId: string): AppState {
  const idx = state.tabs.findIndex(t => t.id === tabId);
  const without = removeTab(state, tabId, true);
  const { state: next, addedTabs } = addTabs(without, state, [tabId]);
  const tabs = [...next.tabs];
  const [copy] = tabs.splice(tabs.length - 1, 1);
  tabs.splice(idx, 0, copy);
  return { ...next, tabs, activeTab: state.activeTab === tabId ? addedTabs[0] : next.activeTab };
}

export function removeTab(state: AppState, tabId: string, allowEmpty = false): AppState {
  let tabs = state.tabs.filter(t => t.id !== tabId);
  const items = { ...state.items };
  const childOrder = { ...state.childOrder };
  for (const it of Object.values(state.items)) {
    if (tabOfItem(state, it) !== tabId) continue;
    delete items[it.id];
    delete childOrder[it.id];
  }
  delete childOrder[tabId];
  if (!tabs.length && !allowEmpty) {
    tabs = [{ id: 'tab_' + nanoid(8), title: 'Home' }];
    childOrder[tabs[0].id] = [];
  }
  const activeTab = state.activeTab === tabId ? tabs[0]?.id : state.activeTab;
  return { ...state, tabs, items, childOrder, activeTab };
}

type Popup =
  | { p: 'share'; tabId: string }
  | { p: 'manage'; tabId: string }
  | { p: 'join'; code: string; replaceTab?: string; rekeyTab?: string };

interface ShareCtx {
  available: boolean;
  statusOf: (tabId: string) => SyncStatus | undefined;
  share: (tabId: string) => void; // opens the share popup, or manage when already shared
  join: (opts?: { replaceTab?: string }) => void;
}
const Ctx = createContext<ShareCtx>({ available: false, statusOf: () => undefined, share: () => {}, join: () => {} });
export const useShare = () => useContext(Ctx);

export function SharedTabsProvider({ children }: { children: React.ReactNode }) {
  const cfg = useMemo(syncConfig, []);
  const { state, dispatch } = useStore();
  const stateRef = useRef(state);
  stateRef.current = state;
  const engines = useRef(new Map<string, { code: string; engine: SyncEngine | null }>());
  const [statuses, setStatuses] = useState<Record<string, SyncStatus>>({});
  const [popup, setPopup] = useState<Popup | null>(null);

  const setStatus = useCallback((tabId: string, s: SyncStatus) => setStatuses(m => ({ ...m, [tabId]: s })), []);

  // One engine per shared tab on the board. This runs before the effect that
  // tells engines about changes, so a tab that's gone is stopped first.
  const shareKey = state.tabs.map(t => (t.share ? t.id + ':' + t.share.code : '')).join(',');
  useEffect(() => {
    if (!cfg) return;
    const want = new Map(state.tabs.filter(t => t.share).map(t => [t.id, t.share!.code]));
    for (const [tabId, e] of engines.current) {
      if (want.get(tabId) === e.code) continue;
      e.engine?.stop();
      engines.current.delete(tabId);
      if (!want.has(tabId)) {
        // Left, or gone in another browser: forget it and its leftovers.
        writeShareRecord(tabId, null);
        dispatch({ type: 'DROP_TAB_ITEMS', id: tabId });
        setStatuses(m => {
          const { [tabId]: _gone, ...rest } = m;
          return rest;
        });
      }
    }
    for (const [tabId, code] of want) {
      if (engines.current.has(tabId)) continue;
      const slot: { code: string; engine: SyncEngine | null } = { code, engine: null };
      engines.current.set(tabId, slot);
      void deriveShareKeys(code).then(keys => {
        if (engines.current.get(tabId) !== slot) return;
        slot.engine = startEngine(cfg, keys, tabId, code);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, shareKey]);

  const startEngine = (cfg: SyncConfig, keys: SyncKeys, tabId: string, code: string) => {
    const opts: EngineOptions = {
      rowsOf: s => sharedRows(s, tabId),
      saveRecord: r => writeShareRecord(tabId, r),
      pushDelay: SHARED_PUSH_DELAY_MS,
      fast: () => stateRef.current.activeTab === tabId,
      accept: acceptFor(tabId, () => stateRef.current),
      live: s => s.tabs.some(t => t.id === tabId && t.share?.code === code)
    };
    return new SyncEngine(
      cfg,
      keys,
      readShareRecord(tabId, code, stateRef.current),
      () => stateRef.current,
      changes => dispatch({ type: 'SYNC_APPLY', changes }),
      s => setStatus(tabId, s),
      opts
    );
  };

  useEffect(() => {
    for (const e of engines.current.values()) e.engine?.changed();
  }, [state]);

  useEffect(
    () => () => {
      for (const e of engines.current.values()) e.engine?.stop();
      engines.current.clear();
    },
    []
  );

  // A share link: #tab=word-word-... opens the join popup; the code leaves the
  // address bar straight away.
  useEffect(() => {
    if (!cfg) return;
    const read = () => {
      const m = /^#tab=([a-z-]+)$/i.exec(location.hash);
      if (!m) return;
      history.replaceState(null, '', location.pathname + location.search);
      setPopup({ p: 'join', code: tidyWords(m[1]) });
    };
    read();
    // A link pasted into a page that's already open only changes the hash.
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [cfg]);

  const ctx = useMemo<ShareCtx>(
    () => ({
      available: !!cfg,
      statusOf: tabId => statuses[tabId],
      share: tabId =>
        setPopup({ p: stateRef.current.tabs.find(t => t.id === tabId)?.share ? 'manage' : 'share', tabId }),
      join: opts => setPopup({ p: 'join', code: '', replaceTab: opts?.replaceTab })
    }),
    [cfg, statuses]
  );

  const active = state.tabs.find(t => t.id === state.activeTab);
  const activeStatus = active?.share ? statuses[active.id] : undefined;
  const close = () => setPopup(null);

  return (
    <Ctx.Provider value={ctx}>
      {children}
      {cfg && active?.share && (activeStatus?.kind === 'moved' || activeStatus?.kind === 'gone') && (
        <EndedBanner
          tab={active}
          moved={activeStatus.kind === 'moved'}
          onRekey={() => setPopup({ p: 'join', code: '', rekeyTab: active.id })}
        />
      )}
      {cfg && popup?.p === 'share' && <ShareModal cfg={cfg} tabId={popup.tabId} onClose={close} />}
      {cfg && popup?.p === 'manage' && (
        <ManageModal cfg={cfg} tabId={popup.tabId} status={statuses[popup.tabId]} onClose={close} />
      )}
      {cfg && popup?.p === 'join' && (
        <JoinModal cfg={cfg} initialCode={popup.code} replaceTab={popup.replaceTab} rekeyTab={popup.rekeyTab} onClose={close} />
      )}
    </Ctx.Provider>
  );
}

// The little shared mark at the right of a shared tab's name (US-024). Its
// label says how the tab is doing.
const ICON_TEXT: Record<SyncStatus['kind'], string> = {
  saving: 'saving…',
  saved: 'in step',
  offline: 'offline',
  error: 'not synced',
  gone: 'deleted for everyone',
  moved: 'code changed'
};
export function SharedIcon({ status }: { status?: SyncStatus }) {
  const ended = status?.kind === 'moved' || status?.kind === 'gone';
  const label = 'Shared tab: ' + (status ? ICON_TEXT[status.kind] : 'connecting…');
  return (
    <span className={'tab-shared-icon' + (ended ? ' ended' : '')} role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <circle cx="5" cy="5" r="2.4" fill="currentColor" />
        <circle cx="11.5" cy="6" r="2" fill="currentColor" />
        <path d="M0.8 14c0-2.8 1.9-4.6 4.2-4.6s4.2 1.8 4.2 4.6z" fill="currentColor" />
        <path d="M10.2 14c0-1.6-.5-2.9-1.4-3.8.8-.6 1.6-.9 2.7-.9 2 0 3.7 1.6 3.7 4.7z" fill="currentColor" />
      </svg>
    </span>
  );
}

function EndedBanner({ tab, moved, onRekey }: { tab: Tab; moved: boolean; onRekey: () => void }) {
  const { state, dispatch } = useStore();
  return (
    <div className="share-ended" role="alert">
      <span>
        {moved
          ? `The code for "${tab.title}" was changed by someone who shares it. Ask them for the new code.`
          : `"${tab.title}" was deleted for everyone by someone who shared it.`}
      </span>
      {moved && (
        <button className="small-btn" onClick={onRekey}>
          Enter the new code
        </button>
      )}
      <button
        className="small-btn"
        onClick={async () => dispatch({ type: 'IMPORT', state: await leaveTab(state, tab.id, true) })}
      >
        Keep my copy as an ordinary tab
      </button>
      <button className="small-btn" onClick={async () => dispatch({ type: 'IMPORT', state: await leaveTab(state, tab.id, false) })}>
        Remove the tab
      </button>
    </div>
  );
}

function CodeBlock({ code }: { code: string }) {
  const link = shareLinkFor(code);
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  }, [link]);
  const [copied, setCopied] = useState('');
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied('');
    }
  };
  return (
    <div className="field-block">
      <ol className="sync-words" aria-label="Shared tab code">
        {tidyWords(code)
          .split(' ')
          .map((w, i) => (
            <li key={i}>
              <span className="muted">{i + 1}</span> {w}
            </li>
          ))}
      </ol>
      <div className="sync-share">
        <div className="sync-qr" aria-label="QR code for the shared tab" role="img" dangerouslySetInnerHTML={{ __html: svg }} />
        <div className="sync-share-side">
          <div className="muted">To add this tab, scan this, open the link, or type the 10 words into "Add shared tab…".</div>
          <input type="text" readOnly aria-label="Link to the shared tab" value={link} onFocus={e => e.target.select()} />
          <div className="due-row">
            <button className="small-btn" onClick={() => copy(tidyWords(code), 'words')}>
              Copy words
            </button>
            <button className="small-btn" onClick={() => copy(link, 'link')}>
              Copy link
            </button>
            {copied && <span className="muted">Copied the {copied}.</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

const CONTROL_WARNING = (
  <div className="sync-warning" role="alert">
    <strong>You're giving up control of this tab.</strong> Anyone with the code can see and change everything on it,
    change its code, or delete it for everyone. There is no owner: once it's shared, everyone who has the code has the
    same control as you. Only share it with people you trust, and keep the code private.
  </div>
);

function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

function ShareModal({ cfg, tabId, onClose }: { cfg: SyncConfig; tabId: string; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const stateNow = useRef(state);
  stateNow.current = state;
  const [sharedAs, setSharedAs] = useState(tabId);
  const tab = state.tabs.find(t => t.id === sharedAs);
  const [code, setCode] = useState<string | null>(null);
  const { busy, error, run } = useRun();
  if (!tab) return null;

  const share = () =>
    run(async () => {
      const newCode = await newShareCode();
      const keys = await deriveShareKeys(newCode);
      const share = { code: newCode, name: tab.title };
      // A shared tab gets a fresh random ID: it's how everyone's copies are
      // matched, and every board's first tab has the same built-in ID.
      const id = 'tab_' + nanoid(12);
      const s = withTabId(stateRef(state, tabId, share), tabId, id);
      const rec = await uploadRows(cfg, keys, newCode, sharedRows(s, id));
      writeShareRecord(id, rec);
      dispatch({ type: 'IMPORT', state: { ...withTabId(stateRef(stateNow.current, tabId, share), tabId, id), editMode: stateNow.current.editMode } });
      setSharedAs(id);
      setCode(newCode);
    });

  return (
    <Modal title={code ? 'Tab shared' : 'Share this tab'} onClose={onClose}>
      <div className="sync-modal" onKeyDown={e => e.stopPropagation()}>
        {code ? (
          <>
            <p>
              "{tab.title}" is shared. Give these 10 words, the link or the QR code to the people you want to share it
              with. Changes show for everyone within a few seconds.
            </p>
            <CodeBlock code={code} />
            <div className="modal-footer">
              <span />
              <button className="primary" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              Sharing makes a 10 word code for "{tab.title}". Everyone with it sees the same tab, and their changes show
              for everyone. It's end-to-end encrypted: the server only holds scrambled data it can't read.
            </p>
            {CONTROL_WARNING}
            <ul className="sync-points">
              <li>Each person names the tab and picks its colour for themselves; only what's on it is shared.</li>
              <li>Formulas in its spreadsheets can only use spreadsheets on this tab.</li>
              <li>Board sync isn't needed. With board sync on, your board code brings this tab back too.</li>
            </ul>
            <div className="modal-footer">
              <button onClick={onClose}>Cancel</button>
              <button className="primary" disabled={busy} onClick={share}>
                I understand, share it
              </button>
            </div>
          </>
        )}
        {error && <div className="field-error">{error}</div>}
      </div>
    </Modal>
  );
}

// The board with a tab's ID changed everywhere it's used.
function withTabId(state: AppState, from: string, to: string): AppState {
  const items: AppState['items'] = {};
  for (const it of Object.values(state.items)) items[it.id] = it.parentId === from ? { ...it, parentId: to } : it;
  const childOrder = { ...state.childOrder };
  childOrder[to] = childOrder[from] || [];
  delete childOrder[from];
  return {
    ...state,
    items,
    childOrder,
    tabs: state.tabs.map(t => (t.id === from ? { ...t, id: to } : t)),
    activeTab: state.activeTab === from ? to : state.activeTab
  };
}

// The board as it will be once this tab is shared, for the first upload.
function stateRef(state: AppState, tabId: string, share: Tab['share']): AppState {
  return { ...state, tabs: state.tabs.map(t => (t.id === tabId ? { ...t, share } : t)) };
}

type ManageView = 'menu' | 'reveal' | 'change-ask' | 'changed' | 'leave-ask' | 'delete-ask' | 'deleted';

const STATUS_TEXT: Record<SyncStatus['kind'], string> = {
  saving: 'Saving…',
  saved: 'In step',
  offline: 'Offline',
  error: 'Not synced',
  gone: 'Deleted for everyone',
  moved: 'Code changed'
};

function ManageModal({
  cfg,
  tabId,
  status,
  onClose
}: {
  cfg: SyncConfig;
  tabId: string;
  status?: SyncStatus;
  onClose: () => void;
}) {
  const { state, dispatch } = useStore();
  const tab = state.tabs.find(t => t.id === tabId);
  const [view, setView] = useState<ManageView>('menu');
  const [newCode, setNewCode] = useState('');
  const { busy, error, setError, run } = useRun();
  if (!tab?.share) return null;
  const share = tab.share;
  const go = (v: ManageView) => {
    setError('');
    setView(v);
  };
  const leave = async (keep: boolean) => {
    dispatch({ type: 'IMPORT', state: await leaveTab(state, tabId, keep) });
    onClose();
  };

  let body: React.ReactNode;
  if (view === 'menu') {
    body = (
      <>
        <p>
          "{tab.title}" is a shared tab. Status: <strong>{status ? STATUS_TEXT[status.kind] : 'Connecting…'}</strong>
          {status?.kind === 'error' && <span className="field-error"> {status.message}</span>}
        </p>
        {share.name !== tab.title && <p className="muted">It was called "{share.name}" when it was first shared.</p>}
        <div className="sync-actions">
          <button className="small-btn" onClick={() => go('reveal')}>
            Show code
          </button>
          <button className="small-btn" onClick={() => go('change-ask')}>
            Change code…
          </button>
          <button className="small-btn" onClick={() => go('leave-ask')}>
            Leave shared tab…
          </button>
          <button className="small-btn" onClick={() => go('delete-ask')}>
            Delete for everyone…
          </button>
        </div>
      </>
    );
  } else if (view === 'reveal') {
    body = (
      <>
        {CONTROL_WARNING}
        <CodeBlock code={share.code} />
        <div className="modal-footer">
          <button onClick={() => go('menu')}>Back</button>
          <span />
        </div>
      </>
    );
  } else if (view === 'change-ask') {
    body = (
      <>
        <p>
          A new code replaces this one, for example to cut someone off. The tab is copied to the new code and the old
          copy is emptied, so everyone else will need the new code from you.
        </p>
        <div className="modal-footer">
          <button onClick={() => go('menu')}>Back</button>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const code = await newShareCode();
                const [oldKeys, keys] = await Promise.all([deriveShareKeys(share.code), deriveShareKeys(code)]);
                const next = { code, name: share.name };
                const rec = await uploadRows(cfg, keys, code, sharedRows(stateRef(state, tabId, next), tabId));
                writeShareRecord(tabId, rec);
                dispatch({ type: 'UPDATE_TAB', id: tabId, patch: { share: next } });
                await markMoved(cfg, oldKeys);
                setNewCode(code);
                go('changed');
              })
            }
          >
            Make a new code
          </button>
        </div>
      </>
    );
  } else if (view === 'changed') {
    body = (
      <>
        <p>The tab now uses this new code. Give it to the people who should still have the tab.</p>
        <CodeBlock code={newCode} />
        <div className="modal-footer">
          <span />
          <button className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </>
    );
  } else if (view === 'leave-ask') {
    body = (
      <>
        <p>Leaving takes the tab off your board only. Everyone else keeps it.</p>
        <div className="sync-actions">
          <button className="small-btn" onClick={() => leave(true)}>
            Leave and keep a private copy
          </button>
          <button className="small-btn" onClick={() => leave(false)}>
            Leave and remove the tab
          </button>
        </div>
        <div className="modal-footer">
          <button onClick={() => go('menu')}>Back</button>
          <span />
        </div>
      </>
    );
  } else if (view === 'delete-ask') {
    body = (
      <>
        <p>
          This deletes the shared copy from the server for everyone. The others keep what's on their screen as an
          ordinary tab, or remove it. It can't be undone.
        </p>
        <div className="modal-footer">
          <button onClick={() => go('menu')}>Back</button>
          <button
            className="danger"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const keys = await deriveShareKeys(share.code);
                await deleteVault(cfg, keys.vaultId, keys.writeToken);
                go('deleted');
              })
            }
          >
            Delete for everyone
          </button>
        </div>
      </>
    );
  } else {
    body = (
      <>
        <p>The shared copy is deleted. What should happen to the tab on your board?</p>
        <div className="sync-actions">
          <button className="small-btn" onClick={() => leave(true)}>
            Keep it as an ordinary tab
          </button>
          <button className="small-btn" onClick={() => leave(false)}>
            Remove the tab
          </button>
        </div>
      </>
    );
  }

  return (
    <Modal title="Shared tab" onClose={view === 'deleted' ? () => void leave(true) : onClose}>
      <div className="sync-modal" onKeyDown={e => e.stopPropagation()}>
        {body}
        {error && <div className="field-error">{error}</div>}
      </div>
    </Modal>
  );
}

interface Found {
  code: string;
  tabId: string;
  name: string;
  rows: Rows;
  since: number;
  snap: SyncRecord['snap'];
}

function JoinModal({
  cfg,
  initialCode,
  replaceTab,
  rekeyTab,
  onClose
}: {
  cfg: SyncConfig;
  initialCode: string;
  replaceTab?: string;
  rekeyTab?: string;
  onClose: () => void;
}) {
  const { state, dispatch } = useStore();
  const [typed, setTyped] = useState(initialCode);
  const [found, setFound] = useState<Found | null>(null);
  const [title, setTitle] = useState('');
  const { busy, error, setError, run } = useRun();

  const look = () =>
    run(async () => {
      const code = tidyWords(typed);
      const problem = await shareCodeProblem(code);
      if (problem) return setError(problem);
      const got = await fetchVault(cfg, await deriveShareKeys(code));
      if (!got) return setError('No shared tab was found for this code. It may have been deleted, or a word is wrong.');
      if (got.rows.has('moved')) return setError("This code was changed by someone who shares the tab. Ask them for the new code.");
      let meta: { tabId?: string; name?: string } = {};
      try {
        meta = JSON.parse(got.rows.get('meta') || '{}');
      } catch {
        // no usable meta row
      }
      if (!meta.tabId) return setError("This code doesn't open a shared tab.");
      if (rekeyTab && meta.tabId !== rekeyTab) return setError('That code is for a different shared tab.');
      const have = state.tabs.find(t => t.id === meta.tabId);
      if (!rekeyTab && have) return setError(`This tab is already on your board, as "${have.title}".`);
      setFound({ code, tabId: meta.tabId, name: meta.name || 'Shared tab', rows: got.rows, since: got.since, snap: got.snap });
      setTitle(freeTitle(meta.name || 'Shared tab', new Set(state.tabs.map(t => t.title))));
    });

  const add = () =>
    run(async () => {
      if (!found) return;
      const name = title.trim() || found.name;
      let base = state;
      let at: number | undefined;
      if (rekeyTab) {
        at = base.tabs.findIndex(t => t.id === rekeyTab);
        base = removeTab(base, rekeyTab);
      } else if (replaceTab && base.tabs.length > 1 && !(base.childOrder[replaceTab] || []).length) {
        at = base.tabs.findIndex(t => t.id === replaceTab);
        base = removeTab(base, replaceTab);
      }
      const old = rekeyTab ? state.tabs.find(t => t.id === rekeyTab) : undefined;
      const tab: Tab = { ...(old || {}), id: found.tabId, title: old ? old.title : name, share: { code: found.code, name: found.name } };
      const next = { ...withSharedTab(base, tab, found.rows, at), activeTab: found.tabId };
      // Reminders already past on the tab count as gone off, as on import.
      await settlePastReminders(next, [found.tabId]);
      writeShareRecord(found.tabId, { code: found.code, since: found.since, snap: found.snap });
      dispatch({ type: 'IMPORT', state: next });
      onClose();
    });

  return (
    <Modal title={rekeyTab ? 'New code for this tab' : 'Add shared tab'} onClose={onClose}>
      <div className="sync-modal" onKeyDown={e => e.stopPropagation()}>
        {!found ? (
          <>
            <label>
              Shared tab code
              <textarea
                rows={3}
                value={typed}
                autoComplete="off"
                spellCheck={false}
                placeholder="The 10 words, in order"
                onChange={e => setTyped(e.target.value)}
              />
            </label>
            <div className="modal-footer">
              <button onClick={onClose}>Cancel</button>
              <button className="primary" disabled={busy || !typed.trim()} onClick={look}>
                Next
              </button>
            </div>
          </>
        ) : (
          <>
            {rekeyTab ? (
              <p>Found it. The tab will carry on with the new code.</p>
            ) : (
              <>
                <p>Found "{found.name}". You can give it your own name; nobody else sees it.</p>
                <label>
                  Tab name
                  <input type="text" value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} />
                </label>
                <p className="muted">
                  Everyone with the code can change or delete this tab, and their changes show for you within a few
                  seconds.
                </p>
              </>
            )}
            <div className="modal-footer">
              <button onClick={() => setFound(null)}>Back</button>
              <button className="primary" disabled={busy} onClick={add}>
                {rekeyTab ? 'Use the new code' : 'Add tab'}
              </button>
            </div>
          </>
        )}
        {error && <div className="field-error">{error}</div>}
      </div>
    </Modal>
  );
}
