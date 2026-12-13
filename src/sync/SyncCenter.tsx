import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { useStore } from '../store';
import { AppState } from '../types';
import { Modal } from '../components/Modal';
import { addTabs, downloadExport, LAST_EXPORT_KEY, settlePastReminders } from '../exportImport';
import { SyncConfig, ServerError, deleteVault, describeError, syncConfig } from './api';
import { SyncKeys, codeProblem, codeWords, deriveKeys, newCode, tidyWords } from './crypto';
import { SyncEngine, SyncRecord, SyncStatus, fetchVault, readRecord, uploadBoard, writeRecord } from './engine';
import { rowsToState } from './rows';

// Encrypted sync between browsers (US-016 to US-019): the popup, the status
// indicator and the engine's lifetime.

interface SyncCtx {
  available: boolean;
  open: () => void;
}
const Ctx = createContext<SyncCtx>({ available: false, open: () => {} });
export const useSync = () => useContext(Ctx);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateText = (t: number) => {
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
function lastExport() {
  try {
    const t = Number(localStorage.getItem(LAST_EXPORT_KEY));
    return t ? dateText(t) : 'never';
  } catch {
    return 'never';
  }
}

export const linkFor = (code: string) =>
  `${location.origin}${location.pathname}#sync=${codeWords(code).join('-')}`;

// A board worth asking about before replacing it: anything beyond the empty "Home" tab.
const hasBoard = (s: AppState) => Object.keys(s.items).length > 0 || s.tabs.length > 1 || s.tabs[0]?.title !== 'Home';

const errorText = (e: unknown) =>
  e instanceof ServerError ? describeError(e.code) : "Couldn't reach the sync server. Check the connection and try again.";

// The board vault holds no shared tab contents (US-027): a shared tab this
// browser already has keeps what's in it, and its engine carries on.
function keepSharedContents(next: AppState, local: AppState): AppState {
  const items = { ...next.items };
  const childOrder = { ...next.childOrder };
  for (const t of next.tabs) {
    const mine = local.tabs.find(o => o.id === t.id);
    if (!t.share || mine?.share?.code !== t.share.code) continue;
    for (const it of Object.values(local.items)) if (it.parentId === t.id) items[it.id] = it;
    childOrder[t.id] = local.childOrder[t.id] || [];
  }
  return { ...next, items, childOrder };
}

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const cfg = useMemo(syncConfig, []);
  const { state, dispatch } = useStore();
  const stateRef = useRef(state);
  stateRef.current = state;
  const engine = useRef<SyncEngine | null>(null);
  const [record, setRecord] = useState<SyncRecord | null>(() => (cfg ? readRecord() : null));
  const [status, setStatus] = useState<SyncStatus>({ kind: 'saving' });
  const [modal, setModal] = useState(false);
  const [linkCode, setLinkCode] = useState('');

  const startEngine = useCallback(
    (keys: SyncKeys, rec: SyncRecord) => {
      engine.current?.stop();
      writeRecord(rec);
      setRecord(rec);
      engine.current = new SyncEngine(
        cfg!,
        keys,
        rec,
        () => stateRef.current,
        changes => dispatch({ type: 'SYNC_APPLY', changes }),
        setStatus
      );
    },
    [cfg, dispatch]
  );

  // A browser that was already linked carries on syncing.
  useEffect(() => {
    if (!cfg || !record) return;
    let live = true;
    deriveKeys(record.code).then(keys => live && startEngine(keys, record));
    return () => {
      live = false;
      engine.current?.stop();
      engine.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engine.current?.changed();
  }, [state]);

  // A link from another browser: #sync=word-word-... opens the link step, and
  // the code is taken out of the address bar straight away.
  useEffect(() => {
    if (!cfg) return;
    const m = /^#sync=([a-z-]+)$/i.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    setLinkCode(tidyWords(m[1]));
    setModal(true);
  }, [cfg]);

  const stopHere = useCallback(() => {
    engine.current?.stop();
    engine.current = null;
    writeRecord(null);
    setRecord(null);
  }, []);

  const api = useMemo(
    () => ({
      async turnOn(code: string) {
        const keys = await deriveKeys(code);
        const rec = await uploadBoard(cfg!, keys, code, stateRef.current);
        setStatus({ kind: 'saved' });
        startEngine(keys, rec);
      },
      // Returns false when no synced board has this code.
      async link(code: string, mode: 'replace' | 'add' | 'ask'): Promise<boolean | 'ask'> {
        const keys = await deriveKeys(code);
        const got = await fetchVault(cfg!, keys);
        if (!got) return false;
        const local = stateRef.current;
        if (mode === 'ask' && hasBoard(local)) return 'ask';
        let next = keepSharedContents(rowsToState(local, got.rows), local);
        if (mode === 'add') {
          // Ordinary tabs are added as copies (US-021); shared tabs keep their
          // IDs and codes, so they stay shared (US-027).
          next = addTabs(next, local, local.tabs.filter(t => !t.share).map(t => t.id)).state;
          for (const t of local.tabs) {
            if (!t.share || next.tabs.some(o => o.id === t.id)) continue;
            const items = { ...next.items };
            for (const it of Object.values(local.items)) if (it.parentId === t.id) items[it.id] = it;
            next = { ...next, tabs: [...next.tabs, t], items, childOrder: { ...next.childOrder, [t.id]: local.childOrder[t.id] || [] } };
          }
        }
        // Reminders new to this browser that are already past count as gone off.
        await settlePastReminders(next, next.tabs.map(t => t.id));
        dispatch({ type: 'IMPORT', state: next });
        setStatus({ kind: 'saving' });
        startEngine(keys, { code, since: got.since, snap: got.snap });
        return true;
      },
      async changeCode(code: string) {
        const old = await deriveKeys(record!.code);
        const keys = await deriveKeys(code);
        engine.current?.stop();
        const rec = await uploadBoard(cfg!, keys, code, stateRef.current);
        await deleteVault(cfg!, old.vaultId, old.writeToken);
        setStatus({ kind: 'saved' });
        startEngine(keys, rec);
      },
      async deleteCopy() {
        const keys = await deriveKeys(record!.code);
        await deleteVault(cfg!, keys.vaultId, keys.writeToken);
        stopHere();
      }
    }),
    [cfg, record, startEngine, stopHere, dispatch]
  );

  const ctx = useMemo(() => ({ available: !!cfg, open: () => setModal(true) }), [cfg]);

  return (
    <Ctx.Provider value={ctx}>
      {children}
      {cfg && record && <StatusPill status={status} onClick={() => setModal(true)} />}
      {cfg && modal && (
        <SyncModal
          cfg={cfg}
          record={record}
          status={status}
          initialCode={linkCode}
          api={api}
          stopHere={stopHere}
          onClose={() => {
            setModal(false);
            setLinkCode('');
          }}
        />
      )}
    </Ctx.Provider>
  );
}

const STATUS_TEXT: Record<SyncStatus['kind'], string> = {
  saving: 'Saving…',
  saved: 'Saved',
  offline: 'Offline',
  error: 'Not synced',
  gone: 'Sync stopped',
  moved: 'Sync stopped'
};

function StatusPill({ status, onClick }: { status: SyncStatus; onClick: () => void }) {
  return (
    <button
      className={'sync-status ' + status.kind}
      role="status"
      aria-label="Sync status"
      title={status.kind === 'error' ? status.message : 'Sync between browsers'}
      onClick={onClick}
    >
      <span className="sync-dot" aria-hidden="true" />
      {STATUS_TEXT[status.kind]}
    </button>
  );
}

function CodeWords({ code }: { code: string }) {
  return (
    <ol className="sync-words" aria-label="Sync code">
      {codeWords(code).map((w, i) => (
        <li key={i}>
          <span className="muted">{i + 1}</span> {w}
        </li>
      ))}
    </ol>
  );
}

function ShareCode({ code }: { code: string }) {
  const link = linkFor(code);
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
      <CodeWords code={code} />
      <div className="sync-share">
        <div className="sync-qr" aria-label="QR code for linking a browser" role="img" dangerouslySetInnerHTML={{ __html: svg }} />
        <div className="sync-share-side">
          <div className="muted">To link another browser, scan this, open the link there, or type the words in.</div>
          <input type="text" readOnly aria-label="Link for another browser" value={link} onFocus={e => e.target.select()} />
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

type View =
  | { v: 'menu' }
  | { v: 'warn' }
  | { v: 'show'; code: string; change: boolean }
  | { v: 'confirm'; code: string; change: boolean; ask: number[] }
  | { v: 'done'; code: string; changed: boolean }
  | { v: 'enter' }
  | { v: 'choose'; code: string }
  | { v: 'reveal-ask' }
  | { v: 'reveal' }
  | { v: 'change-ask' }
  | { v: 'delete-ask' }
  | { v: 'stop-ask' };

function pickThree() {
  const all = Array.from({ length: 12 }, (_, i) => i);
  const out: number[] = [];
  while (out.length < 3) {
    const n = all.splice(crypto.getRandomValues(new Uint32Array(1))[0] % all.length, 1)[0];
    out.push(n);
  }
  return out.sort((a, b) => a - b);
}

function SyncModal({
  record,
  status,
  initialCode,
  api,
  stopHere,
  onClose
}: {
  cfg: SyncConfig;
  record: SyncRecord | null;
  status: SyncStatus;
  initialCode: string;
  api: {
    turnOn: (c: string) => Promise<void>;
    link: (c: string, m: 'replace' | 'add' | 'ask') => Promise<boolean | 'ask'>;
    changeCode: (c: string) => Promise<void>;
    deleteCopy: () => Promise<void>;
  };
  stopHere: () => void;
  onClose: () => void;
}) {
  const { state } = useStore();
  const [view, setView] = useState<View>(() => (initialCode && !record ? { v: 'enter' } : { v: 'menu' }));
  const [typed, setTyped] = useState(initialCode);
  const [answers, setAnswers] = useState(['', '', '']);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [exported, setExported] = useState(lastExport);

  const go = (next: View) => {
    setError('');
    setView(next);
  };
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

  const linkWith = (mode: 'replace' | 'add' | 'ask') =>
    run(async () => {
      const code = view.v === 'choose' ? view.code : tidyWords(typed);
      if (view.v !== 'choose') {
        const p = codeProblem(code);
        if (p) {
          setError(p);
          return;
        }
      }
      const res = await api.link(code, mode);
      if (res === false) setError('No synced board was found for this code. Check the words.');
      else if (res === 'ask') go({ v: 'choose', code });
      else onClose();
    });

  // A browser whose synced copy is gone.
  if (record && status.kind === 'gone' && view.v === 'menu') {
    return (
      <Modal title="Sync between browsers" onClose={onClose}>
        <p>
          The synced copy for this browser's code is gone: the code was changed in another browser, or the synced copy
          was deleted. This browser's board is still here.
        </p>
        <div className="modal-footer">
          <button
            onClick={() => {
              stopHere();
              go({ v: 'enter' });
            }}
          >
            Enter the new code
          </button>
          <button
            className="primary"
            onClick={() => {
              stopHere();
              onClose();
            }}
          >
            Stop syncing in this browser
          </button>
        </div>
      </Modal>
    );
  }

  let body: React.ReactNode = null;
  let title = 'Sync between browsers';

  if (view.v === 'menu' && !record) {
    body = (
      <>
        <p>
          Keep this board the same in every browser you use. There's no account, email or password: a 12 word sync code
          is the only key.
        </p>
        <ul className="sync-points">
          <li>
            <strong>End-to-end encrypted.</strong> Your board is encrypted in this browser before anything is sent, and
            is only decrypted in a browser that has the code. The server holds scrambled data it can't read, and
            neither can we.
          </li>
          <li>
            <strong>Only the 12 words open it.</strong> Without them, nobody (including us) can get anything back.
            Guessing is not realistic: there are about 340 trillion trillion trillion possible codes, and the words
            must be in the right order.
          </li>
          <li>
            <strong>Lose the code, lose the synced copy.</strong> If you also lose this browser's data (cleared
            browsing data, a dead computer), your only backup is the last JSON file you exported.
          </li>
          <li>
            <strong>Nothing is overwritten without asking.</strong> Entering the code in a browser that already has a
            board asks whether to replace it or add its tabs to the synced board.
          </li>
          <li>Undo history stays in each browser and isn't synced.</li>
        </ul>
        <div className="modal-footer">
          <button onClick={() => go({ v: 'enter' })}>I have a sync code</button>
          <button className="primary" onClick={() => go({ v: 'warn' })}>
            Turn on sync
          </button>
        </div>
      </>
    );
  } else if (view.v === 'menu' && record) {
    body = (
      <>
        <p>
          Sync is on in this browser. Status: <strong>{STATUS_TEXT[status.kind]}</strong>
          {status.kind === 'error' && <span className="field-error"> {status.message}</span>}
        </p>
        <div className="sync-actions">
          <button className="small-btn" onClick={() => go({ v: 'reveal-ask' })}>
            Show my code
          </button>
          <button className="small-btn" onClick={() => go({ v: 'change-ask' })}>
            Change code…
          </button>
          <button className="small-btn" onClick={() => go({ v: 'delete-ask' })}>
            Delete synced copy…
          </button>
          <button className="small-btn" onClick={() => go({ v: 'stop-ask' })}>
            Stop syncing in this browser…
          </button>
        </div>
      </>
    );
  } else if (view.v === 'warn') {
    title = 'Before you turn on sync';
    body = (
      <>
        <div className="sync-warning" role="alert">
          <strong>Keep the sync code safe.</strong> If you lose it, nobody can get the synced copy back, not even the
          site's owner. Your only backup is then the last JSON file you exported.
        </div>
        <p>
          Last export from this browser: <strong>{exported}</strong>{' '}
          <button
            className="small-btn"
            onClick={() => {
              downloadExport(state, state.tabs.map(t => t.id));
              setExported(lastExport());
            }}
          >
            Export now
          </button>
        </p>
        <div className="modal-footer">
          <button onClick={() => go({ v: 'menu' })}>Back</button>
          <button className="primary" onClick={() => go({ v: 'show', code: newCode(), change: false })}>
            I understand
          </button>
        </div>
      </>
    );
  } else if (view.v === 'show') {
    title = view.change ? 'Your new sync code' : 'Your sync code';
    body = (
      <>
        <p>Write these 12 words down, in order, and keep them somewhere safe. Anyone with them can open and change the board.</p>
        <CodeWords code={view.code} />
        <div className="modal-footer">
          <button onClick={() => go(view.change ? { v: 'menu' } : { v: 'warn' })}>Back</button>
          <button
            className="primary"
            onClick={() => {
              setAnswers(['', '', '']);
              go({ v: 'confirm', code: view.code, change: view.change, ask: pickThree() });
            }}
          >
            I've written them down
          </button>
        </div>
      </>
    );
  } else if (view.v === 'confirm') {
    title = 'Check your sync code';
    const words = codeWords(view.code);
    const check = () => {
      const wrong = view.ask.find((n, i) => answers[i].trim().toLowerCase() !== words[n]);
      if (wrong !== undefined) {
        setError(`Word ${wrong + 1} doesn't match. Check what you wrote down.`);
        return;
      }
      void run(async () => {
        if (view.change) await api.changeCode(view.code);
        else await api.turnOn(view.code);
        go({ v: 'done', code: view.code, changed: view.change });
      });
    };
    body = (
      <>
        <p>Type these words from your code, to be sure it's written down correctly.</p>
        <div className="due-row">
          {view.ask.map((n, i) => (
            <label key={n}>
              Word {n + 1}
              <input
                type="text"
                autoComplete="off"
                value={answers[i]}
                onChange={e => setAnswers(a => a.map((x, j) => (j === i ? e.target.value : x)))}
                onKeyDown={e => e.key === 'Enter' && check()}
              />
            </label>
          ))}
        </div>
        <div className="modal-footer">
          <button onClick={() => go({ v: 'show', code: view.code, change: view.change })}>Back</button>
          <button className="primary" disabled={busy} onClick={check}>
            {view.change ? 'Change code' : 'Turn on sync'}
          </button>
        </div>
      </>
    );
  } else if (view.v === 'done') {
    title = view.changed ? 'Code changed' : 'Sync is on';
    body = (
      <>
        <p>
          {view.changed
            ? 'The board is now synced under the new code and the old synced copy is deleted. Other browsers will ask for the new code.'
            : 'This board is now synced.'}
        </p>
        <ShareCode code={view.code} />
        <div className="modal-footer">
          <span />
          <button className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </>
    );
  } else if (view.v === 'enter') {
    title = 'Link this browser';
    body = (
      <>
        <label>
          Sync code
          <textarea
            rows={3}
            value={typed}
            autoComplete="off"
            spellCheck={false}
            placeholder="The 12 words, in order"
            onChange={e => setTyped(e.target.value)}
          />
        </label>
        <div className="modal-footer">
          <button onClick={() => go({ v: 'menu' })}>Back</button>
          <button className="primary" disabled={busy || !typed.trim()} onClick={() => linkWith('ask')}>
            Link
          </button>
        </div>
      </>
    );
  } else if (view.v === 'choose') {
    title = 'This browser already has a board';
    body = (
      <>
        <p>Choose what happens to the board in this browser. Nothing changes until you pick one.</p>
        <div className="sync-actions">
          <button className="small-btn" disabled={busy} onClick={() => linkWith('replace')}>
            Replace it with the synced board
          </button>
          <button className="small-btn" disabled={busy} onClick={() => linkWith('add')}>
            Add this browser's tabs to the synced board
          </button>
        </div>
        <p className="muted">Replacing removes this browser's tabs here; export them first if you want to keep a copy.</p>
        <div className="modal-footer">
          <button onClick={onClose}>Cancel</button>
          <span />
        </div>
      </>
    );
  } else if (view.v === 'reveal-ask') {
    body = (
      <>
        <p>Anyone who sees the code can open and change the synced board. Show it?</p>
        <div className="modal-footer">
          <button onClick={() => go({ v: 'menu' })}>Back</button>
          <button className="primary" onClick={() => go({ v: 'reveal' })}>
            Show the code
          </button>
        </div>
      </>
    );
  } else if (view.v === 'reveal') {
    body = (
      <>
        <ShareCode code={record!.code} />
        <div className="modal-footer">
          <button onClick={() => go({ v: 'menu' })}>Back</button>
          <span />
        </div>
      </>
    );
  } else if (view.v === 'change-ask') {
    body = (
      <>
        <p>
          A new code replaces this one, for example if someone has seen it. The board is encrypted again under the new
          code and the old synced copy is deleted, so other browsers will need the new code.
        </p>
        <div className="modal-footer">
          <button onClick={() => go({ v: 'menu' })}>Back</button>
          <button className="primary" onClick={() => go({ v: 'show', code: newCode(), change: true })}>
            Make a new code
          </button>
        </div>
      </>
    );
  } else if (view.v === 'delete-ask') {
    body = (
      <>
        <p>
          This deletes the synced copy from the server, and every browser stops syncing. This browser keeps its board.
          It can't be undone.
        </p>
        <div className="modal-footer">
          <button onClick={() => go({ v: 'menu' })}>Back</button>
          <button className="danger" disabled={busy} onClick={() => run(async () => (await api.deleteCopy(), onClose()))}>
            Delete synced copy
          </button>
        </div>
      </>
    );
  } else if (view.v === 'stop-ask') {
    body = (
      <>
        <p>This browser forgets the code and keeps its board, without syncing. The synced copy and other browsers carry on.</p>
        <div className="modal-footer">
          <button onClick={() => go({ v: 'menu' })}>Back</button>
          <button
            className="primary"
            onClick={() => {
              stopHere();
              onClose();
            }}
          >
            Stop syncing here
          </button>
        </div>
      </>
    );
  }

  return (
    <Modal title={title} onClose={onClose}>
      <div className="sync-modal" onKeyDown={e => e.stopPropagation()}>
        {body}
        {error && <div className="field-error">{error}</div>}
      </div>
    </Modal>
  );
}
