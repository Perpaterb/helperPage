// Flowchart helpers that don't need React Flow, so the store and board search
// can use them without loading it.
import type { FlowData, FlowEdge, FlowNode, FlowShape } from '../types';

export const SHAPES: { shape: FlowShape; label: string }[] = [
  { shape: 'rect', label: 'rectangle' },
  { shape: 'round', label: 'rounded box' },
  { shape: 'ellipse', label: 'ellipse' },
  { shape: 'diamond', label: 'diamond' }
];

export const DEFAULT_FILL = '#dbeafe';
export const MIN_W = 40;
export const MIN_H = 30;
export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 3;

export function defaultFlowData(): FlowData {
  return { title: 'Flowchart', nodes: [], edges: [], bgLight: '#ffffff', bgDark: '#1f2430' };
}

export function shapeSize(shape: FlowShape): { w: number; h: number } {
  return shape === 'diamond' ? { w: 130, h: 80 } : { w: 120, h: 60 };
}

// Removing shapes also removes every arrow attached to them.
export function removeFromFlow(data: FlowData, nodeIds: Set<string>, edgeIds: Set<string>): FlowData {
  return {
    ...data,
    nodes: data.nodes.filter(n => !nodeIds.has(n.id)),
    edges: data.edges.filter(
      e => !edgeIds.has(e.id) && !nodeIds.has(e.source) && !nodeIds.has(e.target)
    )
  };
}

export function updateNodes(data: FlowData, changes: Record<string, Partial<FlowNode>>): FlowData {
  return { ...data, nodes: data.nodes.map(n => (changes[n.id] ? { ...n, ...changes[n.id] } : n)) };
}

export function updateEdge(data: FlowData, id: string, change: Partial<FlowEdge>): FlowData {
  return {
    ...data,
    edges: data.edges.map(e => {
      if (e.id !== id) return e;
      const next = { ...e, ...change };
      if (!next.label) delete next.label;
      return next;
    })
  };
}

// The side of a box that faces a point. An arrow dropped anywhere on a shape
// attaches to the side facing the shape it comes from.
export function sideFacing(
  rect: { left: number; top: number; width: number; height: number },
  x: number,
  y: number
): 't' | 'r' | 'b' | 'l' {
  const dx = (x - (rect.left + rect.width / 2)) / (rect.width || 1);
  const dy = (y - (rect.top + rect.height / 2)) / (rect.height || 1);
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'r' : 'l';
  return dy > 0 ? 'b' : 't';
}

// All the words in a chart, for board search.
export function flowMatches(data: Partial<FlowData>, q: string): boolean {
  return (
    (data.nodes || []).some(n => (n.text || '').toLowerCase().includes(q)) ||
    (data.edges || []).some(e => (e.label || '').toLowerCase().includes(q))
  );
}
