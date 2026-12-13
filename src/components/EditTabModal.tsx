import { useState } from 'react';
import { useStore } from '../store';
import { Tab } from '../types';
import { Modal } from './Modal';
import { ColorPicker } from './ColorPicker';
import { resolveBg } from '../colors';
import { useShare } from '../sync/ShareTab';

export function EditTabModal({
  tab,
  onClose
}: {
  tab: Tab;
  onClose: () => void;
}) {
  const { state, dispatch } = useStore();
  const share = useShare();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const update = (patch: Partial<Tab>) =>
    dispatch({ type: 'UPDATE_TAB', id: tab.id, patch });

  const field = state.darkMode ? 'bgDark' : 'bgLight';
  const currentBg = resolveBg(tab as any, state.darkMode);
  const itemCount = (state.childOrder[tab.id] || []).length;
  const canDelete = state.tabs.length > 1;

  const handleDelete = () => {
    // Deleting a shared tab only takes it off this board (US-028).
    if ((itemCount > 0 || tab.share) && !confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    dispatch({ type: 'DELETE_TAB', id: tab.id });
    onClose();
  };

  const selectAll = (e: React.FocusEvent<HTMLInputElement>) => e.target.select();
  const closeOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <Modal title="Edit tab" onClose={onClose}>
      <label>
        Title
        <input
          type="text"
          value={tab.title}
          onChange={e => update({ title: e.target.value })}
          onFocus={selectAll}
          onKeyDown={closeOnEnter}
        />
      </label>
      <div className="field-block">
        <div className="field-label">
          Background ({state.darkMode ? 'dark mode' : 'light mode'})
        </div>
        <ColorPicker
          value={currentBg}
          onChange={c => update({ [field]: c })}
        />
        <small className="muted">
          Each theme has its own colour memory. Switch mode to edit the other.
        </small>
      </div>
      {share.available && (
        <div className="field-block share-tab-block">
          <div className="field-label">{tab.share ? 'Shared tab' : 'Sharing'}</div>
          {tab.share ? (
            <small className="muted">
              Everyone with this tab's 10 word code sees and changes what's on it. The name and colour here are yours alone.
            </small>
          ) : (
            <small className="muted">Share what's on this tab with other people, using a 10 word code.</small>
          )}
          <div className="due-row">
            <button
              className="small-btn"
              onClick={() => {
                onClose();
                share.share(tab.id);
              }}
            >
              {tab.share ? 'Manage sharing…' : 'Share this tab…'}
            </button>
            {!tab.share && itemCount === 0 && state.tabs.length > 1 && (
              <button
                className="small-btn"
                onClick={() => {
                  onClose();
                  share.join({ replaceTab: tab.id });
                }}
              >
                Add a shared tab instead…
              </button>
            )}
          </div>
        </div>
      )}
      <div className="modal-footer">
        {canDelete ? (
          <button className="danger" onClick={handleDelete}>
            {tab.share
              ? confirmDelete
                ? 'Leave? Everyone else keeps it'
                : 'Leave shared tab'
              : confirmDelete
                ? `Delete tab and ${itemCount} items?`
                : 'Delete tab'}
          </button>
        ) : (
          <button className="danger" disabled>Delete tab</button>
        )}
        <button onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
