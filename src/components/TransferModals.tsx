import { useState } from 'react';
import { Modal } from './Modal';
import { AppState, Tab } from '../types';

// Ticks for a list of tabs, all ticked to start with.
function TabChecklist({
  tabs,
  chosen,
  setChosen
}: {
  tabs: Tab[];
  chosen: Set<string>;
  setChosen: (s: Set<string>) => void;
}) {
  const all = chosen.size === tabs.length;
  return (
    <div className="field-block">
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={all}
          onChange={() => setChosen(all ? new Set() : new Set(tabs.map(t => t.id)))}
        />
        All tabs
      </label>
      <ul className="transfer-tabs" aria-label="Tabs">
        {tabs.map(t => (
          <li key={t.id}>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={chosen.has(t.id)}
                onChange={() => {
                  const next = new Set(chosen);
                  if (next.has(t.id)) next.delete(t.id);
                  else next.add(t.id);
                  setChosen(next);
                }}
              />
              {t.title}
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

const keepOrder = (tabs: Tab[], chosen: Set<string>) => tabs.filter(t => chosen.has(t.id)).map(t => t.id);

export function ExportModal({
  state,
  onExport,
  onClose
}: {
  state: AppState;
  onExport: (tabIds: string[]) => void;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState(() => new Set(state.tabs.map(t => t.id)));
  return (
    <Modal title="Export tabs" onClose={onClose}>
      <div className="muted">Choose the tabs to put in the file. Share it, or keep it as a backup.</div>
      <TabChecklist tabs={state.tabs} chosen={chosen} setChosen={setChosen} />
      <div className="modal-footer">
        <button onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!chosen.size} onClick={() => onExport(keepOrder(state.tabs, chosen))}>
          Export
        </button>
      </div>
    </Modal>
  );
}

export function ImportModal({
  file,
  boardTabs,
  onAdd,
  onRestore,
  onClose
}: {
  file: AppState;
  boardTabs: number;
  onAdd: (tabIds: string[]) => void;
  onRestore: () => void;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState(() => new Set(file.tabs.map(t => t.id)));
  const [confirming, setConfirming] = useState(false);
  const n = chosen.size;

  if (confirming) {
    return (
      <Modal title="Restore whole board" onClose={onClose}>
        <p>
          This replaces all {boardTabs} {boardTabs === 1 ? 'tab' : 'tabs'} on this board with the{' '}
          {file.tabs.length} {file.tabs.length === 1 ? 'tab' : 'tabs'} in the file. It can't be undone.
        </p>
        <div className="modal-footer">
          <button onClick={() => setConfirming(false)}>Back</button>
          <button className="danger" onClick={onRestore}>
            Replace my board
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Import tabs" onClose={onClose}>
      <div className="muted">The tabs you tick are added after your own. Nothing on your board changes.</div>
      <TabChecklist tabs={file.tabs} chosen={chosen} setChosen={setChosen} />
      <div className="modal-footer">
        <button onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!n} onClick={() => onAdd(keepOrder(file.tabs, chosen))}>
          {n === 1 ? 'Add 1 tab' : `Add ${n} tabs`}
        </button>
      </div>
      <div className="burger-divider" />
      <div className="field-block">
        <div className="muted">Restoring a backup instead? This replaces everything on this board with the file.</div>
        <div>
          <button className="small-btn" onClick={() => setConfirming(true)}>
            Restore whole board from backup…
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ImportNotice({
  titles,
  onUndo,
  onClose
}: {
  titles: string[];
  onUndo: () => void;
  onClose: () => void;
}) {
  return (
    <div className="import-notice" role="status">
      <span>
        Added {titles.length === 1 ? 'tab' : `${titles.length} tabs`}: {titles.join(', ')}
      </span>
      <button className="small-btn" onClick={onUndo}>
        Undo import
      </button>
      <button className="icon-btn" aria-label="Close" title="Close" onClick={onClose}>
        ×
      </button>
    </div>
  );
}

export function MessageModal({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <p>{text}</p>
      <div className="modal-footer">
        <span />
        <button className="primary" onClick={onClose}>
          OK
        </button>
      </div>
    </Modal>
  );
}
