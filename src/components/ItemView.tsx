import { lazy, Suspense } from 'react';
import { ButtonItem } from '../items/ButtonItem';
import { TodoItem } from '../items/TodoItem';
import { NotesItem } from '../items/NotesItem';
import { FolderItem } from '../items/FolderItem';
import { SketchItem } from '../items/SketchItem';
import { VideoItem } from '../items/VideoItem';
import { Item, ButtonData, TodoData, NotesData, FolderData, SketchData, VideoData, SheetData, FlowData } from '../types';

// The formula engine is large, so it only loads when a board has a spreadsheet.
const SheetItem = lazy(() => import('../items/SheetItem').then(m => ({ default: m.SheetItem })));
// React Flow is only loaded when a board has a flowchart.
const FlowItem = lazy(() => import('../items/FlowItem').then(m => ({ default: m.FlowItem })));
import { useStore } from '../store';
import { Corner } from '../uiContext';
import { textSizeVars } from '../textSize';

interface Props {
  item: Item;
  editMode: boolean;
  resizeMode: boolean;
  isDragging: boolean;
  activeCorner: Corner | null;
  onEdit: () => void;
  onStartResize: () => void;
  onExitResize: () => void;
  onMoveStart: (e: React.PointerEvent) => void;
  onResizeCornerDown: (corner: Corner, ev: React.PointerEvent) => void;
  searchQuery?: string;
  style?: React.CSSProperties;
  bg?: string;
  fg?: string;
  slotW?: number;
}

export function ItemView({
  item,
  editMode,
  resizeMode,
  isDragging,
  activeCorner,
  onEdit,
  onStartResize,
  onExitResize,
  onMoveStart,
  onResizeCornerDown,
  searchQuery,
  style,
  bg,
  fg,
  slotW
}: Props) {
  const { dispatch } = useStore();
  const blocked = editMode || resizeMode;
  const isFolder = item.type === 'folder';

  let inner: React.ReactNode = null;
  if (item.type === 'button') {
    inner = <ButtonItem data={item.data as ButtonData} />;
  } else if (item.type === 'todo') {
    inner = (
      <TodoItem
        itemId={item.id}
        data={item.data as TodoData}
        onChange={d => dispatch({ type: 'UPDATE_ITEM_DATA', id: item.id, data: d })}
        searchQuery={searchQuery}
        editMode={editMode}
      />
    );
  } else if (item.type === 'notes') {
    inner = (
      <NotesItem
        itemId={item.id}
        data={item.data as NotesData}
        onChange={d => dispatch({ type: 'UPDATE_ITEM_DATA', id: item.id, data: d })}
        searchQuery={searchQuery}
      />
    );
  } else if (item.type === 'folder') {
    inner = (
      <FolderItem
        data={item.data as FolderData}
        bg={bg || '#ccc'}
        fg={fg || '#000'}
        onHeaderPointerDown={e => {
          if (editMode && !resizeMode && e.button === 0) {
            onMoveStart(e);
          }
        }}
      />
    );
  } else if (item.type === 'sketch') {
    inner = (
      <SketchItem
        data={item.data as SketchData}
        onChange={d => dispatch({ type: 'UPDATE_ITEM_DATA', id: item.id, data: d })}
        editable={editMode || resizeMode}
      />
    );
  } else if (item.type === 'video') {
    inner = <VideoItem data={item.data as VideoData} fg={fg} />;
  } else if (item.type === 'sheet') {
    inner = (
      <Suspense fallback={<div className="item-sheet-loading">Loading spreadsheet…</div>}>
        <SheetItem
          itemId={item.id}
          data={item.data as SheetData}
          onChange={d => dispatch({ type: 'UPDATE_ITEM_DATA', id: item.id, data: d })}
          editMode={editMode || resizeMode}
        />
      </Suspense>
    );
  } else if (item.type === 'flow') {
    inner = (
      <Suspense fallback={<div className="item-sheet-loading">Loading flowchart…</div>}>
        <FlowItem
          itemId={item.id}
          data={item.data as FlowData}
          onChange={d => dispatch({ type: 'UPDATE_ITEM_DATA', id: item.id, data: d })}
          editMode={editMode || resizeMode}
          fg={fg}
        />
      </Suspense>
    );
  }

  const cls =
    'item type-' +
    item.type +
    (editMode ? ' edit' : '') +
    (resizeMode ? ' resize' : '') +
    (isDragging ? ' dragging' : '');

  return (
    <div
      className={cls}
      style={style}
      onPointerDown={e => {
        // Folders: only header drags (handled by FolderItem). Skip here.
        if (isFolder) return;
        if (editMode && !resizeMode && e.button === 0) {
          onMoveStart(e);
        }
      }}
      data-item-id={item.id}
      data-slot-w={slotW}
    >
      <div
        className={'item-content' + (blocked ? ' blocked' : '')}
        style={textSizeVars(item.data as any)}
      >
        {inner}
      </div>

      {editMode && !resizeMode && (
        <div className="item-actions">
          <button
            className="icon-btn"
            title="Edit"
            onPointerDown={e => e.stopPropagation()}
            onClick={e => {
              e.stopPropagation();
              onEdit();
            }}
          >
            ✎
          </button>
          <button
            className="icon-btn"
            title="Resize"
            onPointerDown={e => e.stopPropagation()}
            onClick={e => {
              e.stopPropagation();
              onStartResize();
            }}
          >
            ⤡
          </button>
        </div>
      )}

      {resizeMode && (
        <>
          {(['tl', 'tr', 'bl', 'br'] as const).map(c => (
            <div
              key={c}
              className={'corner-handle ' + c + (activeCorner === c ? ' active' : '')}
              onPointerDown={e => {
                e.stopPropagation();
                e.preventDefault();
                onResizeCornerDown(c, e);
              }}
            />
          ))}
          <button
            className="resize-confirm"
            onPointerDown={e => e.stopPropagation()}
            onClick={e => {
              e.stopPropagation();
              onExitResize();
            }}
            title="Done"
          >
            ✓
          </button>
        </>
      )}
    </div>
  );
}
