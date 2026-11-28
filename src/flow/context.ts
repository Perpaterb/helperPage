import { createContext } from 'react';

// What the custom shape and arrow components need from the chart they are in.
export interface FlowCtx {
  locked: boolean; // edit mode: the chart is covered and can't be changed
  editingNode: string | null;
  editingEdge: string | null;
  setEditingNode: (id: string | null) => void;
  setEditingEdge: (id: string | null) => void;
  setText: (id: string, text: string) => void;
  setLabel: (id: string, label: string) => void;
  resize: (id: string, box: { x: number; y: number; w: number; h: number }) => void;
}

export const FlowContext = createContext<FlowCtx | null>(null);
