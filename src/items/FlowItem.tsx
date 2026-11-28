import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  ConnectionMode,
  MarkerType,
  applyEdgeChanges,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type EdgeChange,
  type FinalConnectionState,
  type NodeChange,
  type Viewport
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { nanoid } from 'nanoid';
import type { FlowData, FlowEdge, FlowNode, FlowShape } from '../types';
import { useItemHistory, isUndoKey } from '../history';
import { useStore } from '../store';
import { ColorPicker } from '../components/ColorPicker';
import { ShapeNode, type ShapeRfNode } from '../flow/ShapeNode';
import { LabelEdge, type LabelRfEdge } from '../flow/LabelEdge';
import { FlowContext, type FlowCtx } from '../flow/context';
import {
  DEFAULT_FILL,
  MAX_ZOOM,
  MIN_ZOOM,
  SHAPES,
  sideFacing,
  removeFromFlow,
  shapeSize,
  updateEdge,
  updateNodes
} from '../flow/model';

const nodeTypes = { shape: ShapeNode };
const edgeTypes = { label: LabelEdge };

interface Props {
  itemId: string;
  data: FlowData;
  onChange: (d: FlowData) => void;
  editMode?: boolean;
  fg?: string;
}

// Outside edit mode the chart is used like a small Miro board; in edit mode
// it is covered so the item can be moved and resized.
export function FlowItem(props: Props) {
  return (
    <ReactFlowProvider>
      <FlowCanvas {...props} />
    </ReactFlowProvider>
  );
}

function ShapeIcon({ shape }: { shape: FlowShape }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 };
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
      {shape === 'rect' && <rect x="1.5" y="2.5" width="13" height="9" {...p} />}
      {shape === 'round' && <rect x="1.5" y="2.5" width="13" height="9" rx="3" {...p} />}
      {shape === 'ellipse' && <ellipse cx="8" cy="7" rx="6.5" ry="4.8" {...p} />}
      {shape === 'diamond' && <polygon points="8,1 15,7 8,13 1,7" {...p} />}
    </svg>
  );
}

function toRfNodes(list: FlowNode[], prev: ShapeRfNode[], select: Set<string>): ShapeRfNode[] {
  const before = new Map(prev.map(n => [n.id, n]));
  return list.map(n => ({
    ...(before.get(n.id) || {}),
    id: n.id,
    type: 'shape' as const,
    position: { x: n.x, y: n.y },
    width: n.w,
    height: n.h,
    data: { shape: n.shape, text: n.text, color: n.color },
    selected: select.has(n.id)
  }));
}

function toRfEdges(list: FlowEdge[], select: Set<string>, colour: string): LabelRfEdge[] {
  return list.map(e => ({
    id: e.id,
    type: 'label' as const,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? null,
    targetHandle: e.targetHandle ?? null,
    data: { label: e.label },
    markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: colour },
    selected: select.has(e.id)
  }));
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

function FlowCanvas({ itemId, data, onChange, editMode = false, fg = '#1a1a1a' }: Props) {
  const rf = useReactFlow<ShapeRfNode, LabelRfEdge>();
  const { state } = useStore();
  const { commit, undo, canUndo } = useItemHistory(itemId, data, onChange);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [editingNode, setEditingNode] = useState<string | null>(null);
  const [editingEdge, setEditingEdge] = useState<string | null>(null);
  const [colourOpen, setColourOpen] = useState(false);
  const selectNext = useRef<Set<string> | null>(null);
  // Fit a chart that has never been viewed, once, when it opens. React Flow
  // re-applies `fitView` when shapes appear, which would zoom on every add.
  const [fitOnOpen] = useState(() => !data.viewport && data.nodes.length > 0);

  // React Flow keeps its own copy for smooth dragging; the item data is the
  // saved truth and every finished change goes through `commit`.
  const [nodes, setNodes] = useState<ShapeRfNode[]>(() => toRfNodes(data.nodes, [], new Set()));
  const [edges, setEdges] = useState<LabelRfEdge[]>(() => toRfEdges(data.edges, new Set(), fg));
  const live = useRef({ data, commit, nodes, edges });
  live.current = { data, commit, nodes, edges };

  useEffect(() => {
    setNodes(prev => {
      const sel = selectNext.current ?? new Set(prev.filter(n => n.selected).map(n => n.id));
      selectNext.current = null;
      return toRfNodes(data.nodes, prev, sel);
    });
  }, [data.nodes]);
  useEffect(() => {
    setEdges(prev => toRfEdges(data.edges, new Set(prev.filter(e => e.selected).map(e => e.id)), fg));
  }, [data.edges, fg]);

  const selectedNodes = nodes.filter(n => n.selected);
  const selectedEdges = edges.filter(e => e.selected);
  const hasSelection = selectedNodes.length + selectedEdges.length > 0;
  useEffect(() => {
    if (selectedNodes.length === 0) setColourOpen(false);
  }, [selectedNodes.length]);
  useEffect(() => {
    if (editMode) setColourOpen(false);
  }, [editMode]);

  const ctx: FlowCtx = useMemo(
    () => ({
      locked: editMode,
      editingNode,
      editingEdge,
      setEditingNode,
      setEditingEdge,
      setText: (id, text) => live.current.commit(updateNodes(live.current.data, { [id]: { text } })),
      setLabel: (id, label) => live.current.commit(updateEdge(live.current.data, id, { label })),
      resize: (id, b) => {
        const n = live.current.data.nodes.find(x => x.id === id);
        if (!n) return;
        const box = { x: b.x, y: b.y, w: Math.round(b.w), h: Math.round(b.h) };
        if (n.x === box.x && n.y === box.y && n.w === box.w && n.h === box.h) return;
        live.current.commit(updateNodes(live.current.data, { [id]: box }));
      }
    }),
    [editMode, editingNode, editingEdge]
  );

  const onNodesChange = useCallback(
    (changes: NodeChange<ShapeRfNode>[]) =>
      setNodes(ns => applyNodeChanges(changes.filter(c => c.type !== 'remove'), ns)),
    []
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChange<LabelRfEdge>[]) =>
      setEdges(es => applyEdgeChanges(changes.filter(c => c.type !== 'remove'), es)),
    []
  );

  const onNodeDragStop = useCallback((_: unknown, __: unknown, dragged: ShapeRfNode[]) => {
    const { data: d, commit: c } = live.current;
    const changes: Record<string, Partial<FlowNode>> = {};
    for (const n of dragged) {
      const old = d.nodes.find(x => x.id === n.id);
      if (old && (old.x !== n.position.x || old.y !== n.position.y))
        changes[n.id] = { x: n.position.x, y: n.position.y };
    }
    if (Object.keys(changes).length) c(updateNodes(d, changes));
  }, []);

  const addEdge = (source: string, sourceHandle: string | null, target: string, targetHandle: string | null) => {
    if (source === target) return;
    const { data: d, commit: c } = live.current;
    const edge: FlowEdge = { id: 'e_' + nanoid(8), source, target };
    if (sourceHandle) edge.sourceHandle = sourceHandle;
    if (targetHandle) edge.targetHandle = targetHandle;
    c({ ...d, edges: [...d.edges, edge] });
  };

  const onConnect = useCallback((conn: Connection) => {
    addEdge(conn.source, conn.sourceHandle ?? null, conn.target, conn.targetHandle ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // React Flow only connects when the arrow is dropped on a handle; dropping
  // anywhere on a shape attaches it to the side facing where it came from.
  const onConnectEnd = useCallback((event: MouseEvent | TouchEvent, cs: FinalConnectionState) => {
    if (cs.isValid || !cs.fromNode) return;
    const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
    if (!pt) return;
    const el = document.elementFromPoint(pt.clientX, pt.clientY);
    const nodeEl = el?.closest('.react-flow__node') as HTMLElement | null;
    if (!nodeEl || !wrapRef.current?.contains(nodeEl)) return;
    const target = nodeEl.dataset.id;
    if (!target || target === cs.fromNode.id) return;
    const fromEl = wrapRef.current.querySelector(`.react-flow__node[data-id="${cs.fromNode.id}"]`);
    const from = fromEl?.getBoundingClientRect();
    const side = from
      ? sideFacing(nodeEl.getBoundingClientRect(), from.left + from.width / 2, from.top + from.height / 2)
      : null;
    addEdge(cs.fromNode.id, cs.fromHandle?.id ?? null, target, side);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addShape = (shape: FlowShape) => {
    const { data: d, commit: c } = live.current;
    const size = shapeSize(shape);
    const box = wrapRef.current?.querySelector('.react-flow')?.getBoundingClientRect();
    const centre = box
      ? rf.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
      : { x: 0, y: 0 };
    let x = Math.round(centre.x - size.w / 2);
    let y = Math.round(centre.y - size.h / 2);
    // Step new shapes down and across so they don't land exactly on each other.
    while (d.nodes.some(n => n.x === x && n.y === y)) {
      x += 20;
      y += 20;
    }
    const node: FlowNode = { id: 'n_' + nanoid(8), shape, x, y, ...size, text: '', color: DEFAULT_FILL };
    selectNext.current = new Set([node.id]);
    setEdges(es => es.map(e => (e.selected ? { ...e, selected: false } : e)));
    c({ ...d, nodes: [...d.nodes, node] });
  };

  const deleteSelected = () => {
    const nIds = new Set(live.current.nodes.filter(n => n.selected).map(n => n.id));
    const eIds = new Set(live.current.edges.filter(e => e.selected).map(e => e.id));
    if (!nIds.size && !eIds.size) return;
    live.current.commit(removeFromFlow(live.current.data, nIds, eIds));
  };

  const setColour = (color: string) => {
    const ids = live.current.nodes.filter(n => n.selected).map(n => n.id);
    if (!ids.length) return;
    // Dragging across the picker is one undo step.
    live.current.commit(
      updateNodes(live.current.data, Object.fromEntries(ids.map(id => [id, { color }]))),
      { group: 'colour:' + ids.join(',') }
    );
  };

  const saveViewport = useCallback((vp: Viewport) => {
    const d = live.current.data;
    const old = d.viewport;
    if (old && old.x === vp.x && old.y === vp.y && old.zoom === vp.zoom) return;
    // The view is saved with the chart but isn't an undo step.
    onChange({ ...d, viewport: { x: vp.x, y: vp.y, zoom: vp.zoom } });
  }, [onChange]);

  // These are asynchronous in React Flow 12 (fitView waits for the next
  // render), so the view is saved once they have finished.
  const zoomBy = async (fn: 'zoomIn' | 'zoomOut' | 'fit') => {
    if (fn === 'fit') await rf.fitView({ padding: 0.2, maxZoom: 1.5, duration: 0 });
    else await rf[fn]({ duration: 0 });
    saveViewport(rf.getViewport());
  };

  // Ctrl+scroll and pinch are handled by React Flow. Cmd+scroll on a Mac isn't
  // (it lets the page scroll when preventScrolling is off), so zoom here.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.metaKey || e.ctrlKey) return;
      const pane = el.querySelector('.react-flow');
      if (!pane) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = pane.getBoundingClientRect();
      const vp = rf.getViewport();
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, vp.zoom * Math.pow(2, -e.deltaY * 0.002)));
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const next = { x: px - ((px - vp.x) * zoom) / vp.zoom, y: py - ((py - vp.y) * zoom) / vp.zoom, zoom };
      rf.setViewport(next);
      saveViewport(next);
    };
    el.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => el.removeEventListener('wheel', onWheel, { capture: true });
  }, [rf, saveViewport]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isTyping(e.target) || editMode) return;
    if (isUndoKey(e)) {
      e.preventDefault();
      undo();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelected();
    } else if ((e.key === 'Enter' || e.key === 'F2') && selectedNodes.length === 1) {
      e.preventDefault();
      setEditingNode(selectedNodes[0].id);
    }
  };

  const colour = selectedNodes[0]?.data.color ?? DEFAULT_FILL;

  return (
    <FlowContext.Provider value={ctx}>
      <div className="item-flow">
        <div className="item-flow-header">
          <span className="item-flow-title">{data.title || 'Flowchart'}</span>
          <button
            className="flow-tool"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (Ctrl/Cmd+Z)"
            aria-label="Undo"
          >
            ↶
          </button>
        </div>
        <div
          ref={wrapRef}
          className="item-flow-canvas"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          onPointerDownCapture={e => {
            if (!isTyping(e.target) && !(e.target as HTMLElement).closest('.flow-colour-pop'))
              wrapRef.current?.focus({ preventScroll: true });
          }}
        >
          <ReactFlow<ShapeRfNode, LabelRfEdge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeDragStop={onNodeDragStop}
            onConnect={onConnect}
            onConnectEnd={onConnectEnd}
            onNodeDoubleClick={(_, n) => !editMode && setEditingNode(n.id)}
            onEdgeDoubleClick={(_, ed) => !editMode && setEditingEdge(ed.id)}
            onMoveEnd={(_, vp) => saveViewport(vp)}
            defaultViewport={data.viewport ?? { x: 0, y: 0, zoom: 1 }}
            fitView={fitOnOpen}
            fitViewOptions={{ padding: 0.2, maxZoom: 1.5 }}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            connectionMode={ConnectionMode.Loose}
            connectionRadius={24}
            zoomOnScroll={false}
            zoomOnPinch
            zoomOnDoubleClick={false}
            zoomActivationKeyCode={null}
            panOnScroll={false}
            panOnDrag
            preventScrolling={false}
            deleteKeyCode={null}
            selectionKeyCode={null}
            disableKeyboardA11y
            nodesDraggable={!editMode}
            nodesConnectable={!editMode}
            elementsSelectable={!editMode}
            colorMode={state.darkMode ? 'dark' : 'light'}
            proOptions={{ hideAttribution: true }}
          />
          <div className="flow-toolbar" role="toolbar" aria-label="Flowchart tools">
            {SHAPES.map(s => (
              <button
                key={s.shape}
                className="flow-tool"
                onClick={() => addShape(s.shape)}
                title={'Add ' + s.label}
                aria-label={'Add ' + s.label}
              >
                <ShapeIcon shape={s.shape} />
              </button>
            ))}
            <button
              className="flow-tool flow-colour-btn"
              onClick={() => setColourOpen(o => !o)}
              disabled={selectedNodes.length === 0}
              title="Shape colour"
              aria-label="Shape colour"
              aria-expanded={colourOpen}
            >
              <span className="flow-colour-swatch" style={{ background: colour }} />
            </button>
            <button
              className="flow-tool"
              onClick={deleteSelected}
              disabled={!hasSelection}
              title="Delete selected (Delete)"
              aria-label="Delete selected"
            >
              🗑
            </button>
          </div>
          {colourOpen && selectedNodes.length > 0 && (
            <div className="flow-colour-pop nodrag nowheel" role="dialog" aria-label="Shape colour">
              <ColorPicker value={colour} onChange={setColour} />
            </div>
          )}
          <div className="flow-zoom" role="toolbar" aria-label="Zoom">
            <button className="flow-tool" onClick={() => zoomBy('zoomOut')} title="Zoom out" aria-label="Zoom out">
              −
            </button>
            <button className="flow-tool" onClick={() => zoomBy('zoomIn')} title="Zoom in" aria-label="Zoom in">
              +
            </button>
            <button
              className="flow-tool"
              onClick={() => zoomBy('fit')}
              title="Show the whole chart"
              aria-label="Fit chart"
            >
              ⤢
            </button>
          </div>
        </div>
      </div>
    </FlowContext.Provider>
  );
}
