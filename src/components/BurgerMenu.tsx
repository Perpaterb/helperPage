import { useEffect, useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import { useStore } from '../store';
import { AppState, Tab } from '../types';
import { useSync } from '../sync/SyncCenter';
import { SharedIcon, useShare } from '../sync/ShareTab';
import { ExportModal, ImportModal, ImportNotice, MessageModal } from './TransferModals';
import {
  addTabs,
  downloadExport,
  readImportFile,
  removeTabs,
  restoreBoard,
  settlePastReminders
} from '../exportImport';
import { EditTabModal } from './EditTabModal';
import { resolveBg, textColorFor } from '../colors';

export function BurgerMenu() {
  const { state, dispatch } = useStore();
  const sync = useSync();
  const share = useShare();
  const [open, setOpen] = useState(false);
  const [editTab, setEditTab] = useState<Tab | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const dragIdx = useRef<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  // Close menu when clicking/tapping outside of it
  useEffect(() => {
    if (!open) return;
    const handler = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t)) return;
      if (btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    // Use capture so we see the event before React's synthetic handlers
    document.addEventListener('pointerdown', handler, true);
    return () => document.removeEventListener('pointerdown', handler, true);
  }, [open]);

  const [exporting, setExporting] = useState(false);
  const [importFile, setImportFile] = useState<AppState | null>(null);
  const [importError, setImportError] = useState('');
  const [notice, setNotice] = useState<{ tabs: string[]; titles: string[] } | null>(null);

  const doExport = () => {
    setExporting(true);
    setOpen(false);
  };

  const doImport = () => {
    fileRef.current?.click();
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    setOpen(false);
    if (!f) return;
    try {
      setImportFile(readImportFile(await f.text()));
    } catch (err) {
      setImportError((err as Error).message);
    }
  };

  const addFromFile = async (tabIds: string[]) => {
    if (!importFile) return;
    const { state: next, addedTabs } = addTabs(state, importFile, tabIds);
    // Before the board changes, so the reminder check never sees them as missed.
    await settlePastReminders(next, addedTabs);
    dispatch({ type: 'IMPORT', state: { ...next, activeTab: addedTabs[0] } });
    setNotice({ tabs: addedTabs, titles: next.tabs.filter(t => addedTabs.includes(t.id)).map(t => t.title) });
    setImportFile(null);
  };

  const restoreFromFile = async () => {
    if (!importFile) return;
    const next = restoreBoard(state, importFile);
    await settlePastReminders(next, next.tabs.map(t => t.id));
    dispatch({ type: 'IMPORT', state: next });
    setNotice(null);
    setImportFile(null);
  };

  const handleDragStart = (idx: number) => {
    dragIdx.current = idx;
  };

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    setDragOverIdx(idx);
  };

  const handleDrop = (idx: number) => {
    const from = dragIdx.current;
    if (from == null || from === idx) {
      dragIdx.current = null;
      setDragOverIdx(null);
      return;
    }
    const newTabs = [...state.tabs];
    const [moved] = newTabs.splice(from, 1);
    newTabs.splice(idx, 0, moved);
    dispatch({ type: 'REORDER_TABS', tabs: newTabs });
    dragIdx.current = null;
    setDragOverIdx(null);
  };

  const handleDragEnd = () => {
    dragIdx.current = null;
    setDragOverIdx(null);
  };

  return (
    <>
      <button ref={btnRef} className="burger-btn" onClick={() => setOpen(!open)} title="Menu">
        ☰
      </button>
      {open && (
        <div ref={menuRef} className="burger-menu">
          <button
            onClick={() => {
              dispatch({ type: 'TOGGLE_EDIT' });
              setOpen(false);
            }}
          >
            {state.editMode ? '✓ Edit mode' : 'Edit mode'}
          </button>
          <button onClick={doImport}>Import JSON…</button>
          <button onClick={doExport}>Export JSON…</button>
          {sync.available && (
            <button
              onClick={() => {
                sync.open();
                setOpen(false);
              }}
            >
              Sync between browsers…
            </button>
          )}
          <button
            onClick={() => {
              dispatch({ type: 'TOGGLE_DARK' });
              setOpen(false);
            }}
          >
            {state.darkMode ? '☀ Light mode' : '☾ Dark mode'}
          </button>

          <div className="burger-divider" />
          <div className="burger-section-label">Tabs</div>

          <div className="burger-tabs-list">
            {state.tabs.map((tab, idx) => {
              const bg = resolveBg(tab as any, state.darkMode);
              const fg = textColorFor(bg);
              const isActive = tab.id === state.activeTab;
              return (
                <div
                  key={tab.id}
                  className={
                    'burger-tab-row' +
                    (isActive ? ' active' : '') +
                    (dragOverIdx === idx ? ' drag-over' : '')
                  }
                  draggable
                  onDragStart={() => handleDragStart(idx)}
                  onDragOver={e => handleDragOver(e, idx)}
                  onDrop={() => handleDrop(idx)}
                  onDragEnd={handleDragEnd}
                >
                  <button
                    className="burger-tab-select"
                    onClick={() => {
                      dispatch({ type: 'SET_ACTIVE_TAB', id: tab.id });
                      setOpen(false);
                    }}
                  >
                    <span
                      className="burger-tab-dot"
                      style={{ background: bg, color: fg }}
                    />
                    <span className="burger-tab-title">{tab.title}</span>
                    {tab.share && <SharedIcon status={share.statusOf(tab.id)} />}
                  </button>
                  <button
                    className="burger-tab-edit"
                    onClick={() => setEditTab(tab)}
                    title="Edit tab"
                  >
                    ✎
                  </button>
                  <span className="burger-tab-grip" title="Drag to reorder">⠿</span>
                </div>
              );
            })}
          </div>

          <button
            className="burger-tab-add"
            onClick={() => {
              const newId = 'tab_' + nanoid(8);
              dispatch({ type: 'ADD_TAB', id: newId });
              setOpen(false);
              setEditTab({ id: newId, title: `Tab ${state.tabs.length + 1}` });
            }}
          >
            + New tab
          </button>
          {share.available && (
            <button
              className="burger-tab-add"
              onClick={() => {
                setOpen(false);
                share.join();
              }}
            >
              + Add shared tab…
            </button>
          )}
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="application/json"
        style={{ display: 'none' }}
        onChange={onFile}
      />
      {exporting && (
        <ExportModal
          state={state}
          onClose={() => setExporting(false)}
          onExport={ids => {
            downloadExport(state, ids);
            setExporting(false);
          }}
        />
      )}
      {importFile && (
        <ImportModal
          file={importFile}
          boardTabs={state.tabs.length}
          onAdd={addFromFile}
          onRestore={restoreFromFile}
          onClose={() => setImportFile(null)}
        />
      )}
      {importError && <MessageModal title="Import" text={importError} onClose={() => setImportError('')} />}
      {notice && (
        <ImportNotice
          titles={notice.titles}
          onClose={() => setNotice(null)}
          onUndo={() => {
            dispatch({ type: 'IMPORT', state: removeTabs(state, notice.tabs) });
            setNotice(null);
          }}
        />
      )}
      {editTab && (
        <EditTabModal
          tab={state.tabs.find(t => t.id === editTab.id) || editTab}
          onClose={() => setEditTab(null)}
        />
      )}
    </>
  );
}
