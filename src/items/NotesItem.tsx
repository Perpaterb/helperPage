import { useState } from 'react';
import { NotesData } from '../types';
import { CrepeEditor } from './CrepeEditor';
import { useItemHistory, isUndoKey } from '../history';

export function NotesItem({
  itemId,
  data,
  onChange
}: {
  itemId: string;
  data: NotesData;
  onChange: (d: NotesData) => void;
  searchQuery?: string;
}) {
  const [codeView, setCodeView] = useState(false);
  const { commit, undo, canUndo } = useItemHistory(itemId, data, onChange);
  // Typing is grouped so one undo removes a burst of edits, not one letter.
  const setMarkdown = (markdown: string) => {
    if (markdown === data.markdown) return;
    commit({ ...data, markdown }, { group: true });
  };
  return (
    <div className="item-notes" onMouseDown={e => e.stopPropagation()}>
      <div className="item-notes-header">
        <span className="item-notes-title">{data.title || 'Notes'}</span>
        <button
          className="notes-mode-btn"
          onClick={() => setCodeView(!codeView)}
          title={codeView ? 'Switch to live preview' : 'Switch to raw markdown'}
        >
          {codeView ? 'Preview' : 'Code'}
        </button>
        <span className="item-notes-spacer">
          <button
            className="item-undo-btn"
            onClick={undo}
            disabled={!canUndo}
            title="Undo"
            aria-label="Undo"
          >
            ↶
          </button>
        </span>
      </div>
      <div className="item-notes-body">
        {codeView ? (
          <textarea
            className="notes-editor"
            value={data.markdown}
            onChange={e => setMarkdown(e.target.value)}
            onKeyDown={e => {
              // The browser's own textarea undo goes one letter at a time here,
              // so use the grouped item history instead.
              if (isUndoKey(e)) {
                e.preventDefault();
                undo();
              }
            }}
            spellCheck={false}
            placeholder="Write markdown here…"
          />
        ) : (
          <CrepeEditor
            value={data.markdown}
            onChange={setMarkdown}
          />
        )}
      </div>
    </div>
  );
}
