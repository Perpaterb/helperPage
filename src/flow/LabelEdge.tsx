import { useContext, useEffect, useRef, useState } from 'react';
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react';
import { FlowContext } from './context';

export type LabelEdgeData = { label?: string };
export type LabelRfEdge = Edge<LabelEdgeData, 'label'>;

// An arrow with an optional text label at its middle. Double-click the arrow
// (or its label) to edit the label.
export function LabelEdge(props: EdgeProps<LabelRfEdge>) {
  const { id, data, markerEnd, selected } = props;
  const ctx = useContext(FlowContext)!;
  const [path, lx, ly] = getBezierPath(props);
  const editing = ctx.editingEdge === id && !ctx.locked;
  const label = data?.label || '';
  const [draft, setDraft] = useState(label);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    if (editing) setDraft(label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  useEffect(() => {
    if (ctx.locked && ctx.editingEdge === id) finish(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.locked]);

  const finish = (save: boolean) => {
    const next = draftRef.current.trim();
    if (save && next !== label) ctx.setLabel(id, next);
    ctx.setEditingEdge(null);
  };

  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} interactionWidth={18} />
      {(editing || label) && (
        <EdgeLabelRenderer>
          <div
            className={'flow-edge-label nodrag nopan' + (selected ? ' selected' : '')}
            data-edge-label={id}
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}
            onDoubleClick={e => {
              e.stopPropagation();
              if (!ctx.locked) ctx.setEditingEdge(id);
            }}
          >
            {editing ? (
              <input
                className="flow-edge-input nowheel"
                aria-label="Arrow label"
                autoFocus
                value={draft}
                size={Math.max(6, draft.length + 1)}
                onFocus={e => e.currentTarget.select()}
                onChange={e => setDraft(e.target.value)}
                onBlur={() => finish(true)}
                onKeyDown={e => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    finish(true);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    finish(false);
                  }
                }}
              />
            ) : (
              label
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
