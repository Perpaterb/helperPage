import { useContext, useEffect, useRef, useState } from 'react';
import { Handle, NodeResizer, Position, type Node, type NodeProps } from '@xyflow/react';
import type { FlowShape } from '../types';
import { textColorFor } from '../colors';
import { FlowContext } from './context';
import { MIN_H, MIN_W } from './model';

export type ShapeNodeData = { shape: FlowShape; text: string; color: string };
export type ShapeRfNode = Node<ShapeNodeData, 'shape'>;

const SIDES = [
  { id: 't', pos: Position.Top },
  { id: 'r', pos: Position.Right },
  { id: 'b', pos: Position.Bottom },
  { id: 'l', pos: Position.Left }
];

function Outline({ shape, w, h, fill }: { shape: FlowShape; w: number; h: number; fill: string }) {
  const common = { fill, className: 'flow-shape-outline', vectorEffect: 'non-scaling-stroke' as const };
  if (shape === 'ellipse') return <ellipse cx={w / 2} cy={h / 2} rx={w / 2 - 1} ry={h / 2 - 1} {...common} />;
  if (shape === 'diamond')
    return <polygon points={`${w / 2},1 ${w - 1},${h / 2} ${w / 2},${h - 1} 1,${h / 2}`} {...common} />;
  const r = shape === 'round' ? Math.min(14, h / 3, w / 3) : 2;
  return <rect x={1} y={1} width={w - 2} height={h - 2} rx={r} ry={r} {...common} />;
}

export function ShapeNode({ id, data, selected, width, height }: NodeProps<ShapeRfNode>) {
  const ctx = useContext(FlowContext)!;
  const editing = ctx.editingNode === id && !ctx.locked;
  // null until something is typed, so the editor opens showing the saved text
  // and selecting it on focus selects the right thing (a draft set in an
  // effect after opening could replace the text after it was selected).
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? data.text;
  const draftRef = useRef(value);
  draftRef.current = value;
  const w = width ?? 120;
  const h = height ?? 60;
  const fg = textColorFor(data.color);

  // Going into edit mode while typing keeps what was typed.
  useEffect(() => {
    if (ctx.locked && ctx.editingNode === id) finish(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.locked]);

  const finish = (save: boolean) => {
    if (save && draftRef.current !== data.text) ctx.setText(id, draftRef.current);
    setDraft(null);
    ctx.setEditingNode(null);
  };

  return (
    <div className={'flow-shape shape-' + data.shape} data-shape={data.shape}>
      <NodeResizer
        isVisible={!!selected && !ctx.locked && !editing}
        minWidth={MIN_W}
        minHeight={MIN_H}
        onResizeEnd={(_, p) => ctx.resize(id, { x: p.x, y: p.y, w: p.width, h: p.height })}
      />
      <svg className="flow-shape-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <Outline shape={data.shape} w={w} h={h} fill={data.color} />
      </svg>
      {editing ? (
        <textarea
          className="flow-shape-input nodrag nowheel nopan"
          aria-label="Shape text"
          autoFocus
          value={value}
          style={{ color: fg }}
          onFocus={e => e.currentTarget.select()}
          onChange={e => setDraft(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              finish(true);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              finish(false);
            }
          }}
        />
      ) : (
        <div className="flow-shape-text" style={{ color: fg }}>
          {data.text}
        </div>
      )}
      {SIDES.map(s => (
        <Handle key={s.id} id={s.id} type="source" position={s.pos} className="flow-handle" />
      ))}
    </div>
  );
}
