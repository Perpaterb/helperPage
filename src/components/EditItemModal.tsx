import { useState } from 'react';
import { useStore, sheetIdTaken } from '../store';
import { Modal } from './Modal';
import { ButtonData, NotesData, TodoData, FolderData, SketchData, VideoData, SheetData, FlowData } from '../types';
import { sheetIdProblem } from '../sheet/refs';
import { sharedSheetClash } from '../sheet/scope';
import { parseYouTubeUrl } from '../youtube';
import { resolveBg } from '../colors';
import { ColorPicker } from './ColorPicker';
import { TextSize, TextSizes, withTextSize } from '../textSize';

export function EditItemModal({
  itemId,
  slotCount,
  onClose,
  onDelete
}: {
  itemId: string;
  slotCount: number;
  onClose: () => void;
  onDelete: () => void;
}) {
  const { state, dispatch } = useStore();
  const item = state.items[itemId];
  if (!item) return null;

  const update = (data: any) =>
    dispatch({ type: 'UPDATE_ITEM_DATA', id: itemId, data: { ...item.data, ...data } });

  const field = state.darkMode ? 'bgDark' : 'bgLight';
  const currentBg = resolveBg(item.data as any, state.darkMode);

  const otherTabs = state.tabs.filter(t => t.id !== item.parentId);

  const handleMoveToTab = (toTabId: string) => {
    dispatch({ type: 'MOVE_ITEM_TO_TAB', id: itemId, toTab: toTabId, slotCount });
    onClose();
  };

  const ColorField = () => (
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
  );

  const sizes = (item.data as { textSizes?: TextSizes }).textSizes;
  const Size = ({ part, label }: { part: string; label: string }) => (
    <TextSizeField
      label={label}
      value={sizes?.[part] || 'm'}
      onChange={v => update({ textSizes: withTextSize(sizes, part, v) })}
    />
  );

  const selectAll = (e: React.FocusEvent<HTMLInputElement>) => e.target.select();
  const closeOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onClose();
    }
  };

  const exportNotesMd = () => {
    const d = item.data as NotesData;
    const title = d.title || 'notes';
    const safe = title.replace(/[^a-z0-9_\- ]/gi, '').trim() || 'notes';
    const blob = new Blob([d.markdown || ''], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safe + '.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal title={`Edit ${item.type}`} onClose={onClose}>
      {item.type === 'button' && (
        <>
          <label>
            Text
            <input
              type="text"
              value={(item.data as ButtonData).text}
              onChange={e => update({ text: e.target.value })}
              onFocus={selectAll}
              onKeyDown={closeOnEnter}
            />
          </label>
          <label>
            URL
            <input
              type="text"
              value={(item.data as ButtonData).url}
              onChange={e => update({ url: e.target.value })}
              onFocus={selectAll}
              onKeyDown={closeOnEnter}
            />
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={(item.data as ButtonData).showFavicon !== false}
              onChange={e => update({ showFavicon: e.target.checked })}
            />
            Show favicon
          </label>
          <Size part="label" label="Text size" />
          <ColorField />
        </>
      )}
      {item.type === 'todo' && (
        <>
          <label>
            Title
            <input
              type="text"
              value={(item.data as TodoData).title}
              onChange={e => update({ title: e.target.value })}
              onFocus={selectAll}
              onKeyDown={closeOnEnter}
            />
          </label>
          <Size part="title" label="Title size" />
          <Size part="entries" label="Task size" />
          <ColorField />
        </>
      )}
      {item.type === 'notes' && (
        <>
          <label>
            Title
            <input
              type="text"
              value={(item.data as NotesData).title}
              onChange={e => update({ title: e.target.value })}
              onFocus={selectAll}
              onKeyDown={closeOnEnter}
            />
          </label>
          <Size part="title" label="Title size" />
          <label>
            Markdown
            <textarea
              rows={10}
              value={(item.data as NotesData).markdown}
              onChange={e => update({ markdown: e.target.value })}
            />
          </label>
          <button className="move-tab-btn" onClick={exportNotesMd}>
            ⇩ Export as Markdown
          </button>
          <ColorField />
        </>
      )}
      {item.type === 'folder' && (
        <>
          <label>
            Title
            <input
              type="text"
              value={(item.data as FolderData).title}
              onChange={e => update({ title: e.target.value })}
              onFocus={selectAll}
              onKeyDown={closeOnEnter}
            />
          </label>
          <Size part="title" label="Title size" />
          <ColorField />
        </>
      )}
      {item.type === 'sketch' && (
        <>
          <label>
            Title
            <input
              type="text"
              value={(item.data as SketchData).title || ''}
              onChange={e => update({ title: e.target.value })}
              onFocus={selectAll}
              onKeyDown={closeOnEnter}
            />
          </label>
          <Size part="title" label="Title size" />
          <ColorField />
        </>
      )}
      {item.type === 'video' && (
        <>
          <label>
            Title
            <input
              type="text"
              value={(item.data as VideoData).title}
              onChange={e => update({ title: e.target.value })}
              onFocus={selectAll}
              onKeyDown={closeOnEnter}
            />
          </label>
          <VideoLinkField
            data={item.data as VideoData}
            onValid={(url, ref) => update({ url, videoId: ref.videoId, start: ref.start })}
            onEnter={onClose}
          />
          <Size part="title" label="Title size" />
          <ColorField />
        </>
      )}
      {item.type === 'sheet' && (
        <>
          <label>
            Title
            <input
              type="text"
              value={(item.data as SheetData).title}
              onChange={e => update({ title: e.target.value })}
              onFocus={selectAll}
              onKeyDown={closeOnEnter}
            />
          </label>
          <SheetIdField
            current={(item.data as SheetData).sheetId}
            problem={id =>
              sheetIdProblem(id) ||
              (sheetIdTaken(state, id, itemId) ? `Another spreadsheet is already called ${id}.` : null)
            }
            onSave={id => dispatch({ type: 'RENAME_SHEET', id: itemId, sheetId: id })}
            onEnter={onClose}
          />
          {sharedSheetClash(state, item) && (
            <div className="field-error" role="note">
              One of your own spreadsheets is also called {(item.data as SheetData).sheetId}. Formulas on your own tabs
              use yours; formulas on this shared tab use this one.
            </div>
          )}
          <Size part="title" label="Title size" />
          <Size part="cells" label="Cell size" />
          <ColorField />
        </>
      )}
      {item.type === 'flow' && (
        <>
          <label>
            Title
            <input
              type="text"
              value={(item.data as FlowData).title}
              onChange={e => update({ title: e.target.value })}
              onFocus={selectAll}
              onKeyDown={closeOnEnter}
            />
          </label>
          <Size part="title" label="Title size" />
          <Size part="shapes" label="Shape text size" />
          <Size part="labels" label="Arrow label size" />
          <ColorField />
        </>
      )}
      {otherTabs.length > 0 && (
        <div className="field-block">
          <div className="field-label">Move to tab</div>
          <div className="move-tab-list">
            {otherTabs.map(t => (
              <button
                key={t.id}
                className="move-tab-btn"
                onClick={() => handleMoveToTab(t.id)}
              >
                {t.title}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="modal-footer">
        <button className="danger" onClick={onDelete}>
          Delete
        </button>
        <button onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}

// Keeps its own draft so an invalid link can be shown with an error
// without ever being written into the item.
function VideoLinkField({
  data,
  onValid,
  onEnter
}: {
  data: VideoData;
  onValid: (url: string, ref: { videoId: string; start: number }) => void;
  onEnter: () => void;
}) {
  const [draft, setDraft] = useState(data.url || '');
  const invalid = draft.trim() !== '' && !parseYouTubeUrl(draft);
  return (
    <label>
      YouTube link
      <input
        type="text"
        value={draft}
        placeholder="https://www.youtube.com/watch?v=..."
        autoFocus={!data.videoId}
        aria-invalid={invalid}
        onChange={e => {
          setDraft(e.target.value);
          const ref = parseYouTubeUrl(e.target.value);
          if (ref) onValid(e.target.value.trim(), ref);
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !invalid) {
            e.preventDefault();
            onEnter();
          }
        }}
      />
      {invalid && (
        <small className="field-error" role="alert">
          That isn't a YouTube video link, so it hasn't been saved.
        </small>
      )}
    </label>
  );
}

const SIZE_OPTIONS: { value: TextSize; label: string }[] = [
  { value: 's', label: 'Small' },
  { value: 'm', label: 'Medium' },
  { value: 'l', label: 'Large' }
];

function TextSizeField({
  label,
  value,
  onChange
}: {
  label: string;
  value: TextSize;
  onChange: (v: TextSize) => void;
}) {
  return (
    <div className="field-block text-size-field" role="group" aria-label={label}>
      <div className="field-label">{label}</div>
      <div className="text-size-options">
        {SIZE_OPTIONS.map(o => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// The ID is only saved when it is valid and unique, and only when the field is
// left (or Enter is pressed), so formulas elsewhere are rewritten once rather
// than on every keystroke.
function SheetIdField({
  current,
  problem,
  onSave,
  onEnter
}: {
  current: string;
  problem: (id: string) => string | null;
  onSave: (id: string) => void;
  onEnter: () => void;
}) {
  const [draft, setDraft] = useState(current);
  const trimmed = draft.trim();
  const error = trimmed === current ? null : problem(trimmed);
  const save = () => {
    if (!error && trimmed !== current) onSave(trimmed);
  };
  return (
    <label>
      <span>
        Sheet ID, used in formulas on other sheets as <code>{(error ? current : trimmed) || 'Budget'}!A1</code>
      </span>
      <input
        type="text"
        value={draft}
        aria-invalid={!!error}
        spellCheck={false}
        onChange={e => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={e => {
          if (e.key === 'Enter' && !error) {
            e.preventDefault();
            save();
            onEnter();
          }
        }}
      />
      {error && (
        <small className="field-error" role="alert">
          {error} The ID stays {current}.
        </small>
      )}
    </label>
  );
}
