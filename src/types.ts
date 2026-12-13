import type { TextSizes } from './textSize';

export type ItemType = 'button' | 'todo' | 'notes' | 'folder' | 'sketch' | 'video' | 'sheet' | 'flow';

export interface ButtonData {
  textSizes?: TextSizes;
  text: string;
  url: string;
  bg?: string;
  bgLight?: string;
  bgDark?: string;
  showFavicon?: boolean;
}
export interface TodoReminder {
  id: string;
  before: number; // minutes before the due time
}
export interface TodoEntry {
  id: string;
  text: string;
  done: boolean;
  due?: string; // local time: 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm'
  reminders?: TodoReminder[];
}
export interface TodoData {
  textSizes?: TextSizes;
  title: string;
  entries: TodoEntry[];
  bgLight?: string;
  bgDark?: string;
}
export interface NotesData {
  textSizes?: TextSizes;
  title: string;
  markdown: string;
  bgLight?: string;
  bgDark?: string;
}

export interface FolderData {
  textSizes?: TextSizes;
  title: string;
  bgLight?: string;
  bgDark?: string;
}

export interface SketchStroke {
  color: string;
  width: number;
  points: number[]; // flattened [x0, y0, x1, y1, ...] in 0-1000 normalized space
}

export interface SketchData {
  textSizes?: TextSizes;
  title?: string;
  bgLight?: string;
  bgDark?: string;
  strokes: SketchStroke[];
  penColor?: string;
  penSize?: number;
}

export interface VideoData {
  textSizes?: TextSizes;
  title: string;
  url: string; // the link as pasted
  videoId: string; // empty until a valid link is set
  start: number; // seconds
  bgLight?: string;
  bgDark?: string;
}

export interface SheetData {
  textSizes?: TextSizes;
  title: string;
  sheetId: string; // unique across the board, used in formulas as `ID!A1`
  rows: number;
  cols: number;
  colWidths?: number[]; // px per column; missing entries use the default
  cells: Record<string, string>; // "A1" -> what was typed ("=SUM(...)", "12", "text")
  bgLight?: string;
  bgDark?: string;
}

export type FlowShape = 'rect' | 'round' | 'ellipse' | 'diamond';

// Positions and sizes are in chart units (pixels at 100% zoom).
export interface FlowNode {
  id: string;
  shape: FlowShape;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color: string; // fill, #rrggbb
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string; // 't' | 'r' | 'b' | 'l'
  targetHandle?: string;
  label?: string;
}

export interface FlowData {
  textSizes?: TextSizes;
  title: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  viewport?: { x: number; y: number; zoom: number };
  bgLight?: string;
  bgDark?: string;
}

export type ItemData = ButtonData | TodoData | NotesData | FolderData | SketchData | VideoData | SheetData | FlowData;

export interface SizePos {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Item {
  id: string;
  type: ItemType;
  parentId: string; // tab id
  data: ItemData;
  layouts: Record<number, SizePos | null>;
}

export interface Tab {
  id: string;
  title: string;
  bgLight?: string;
  bgDark?: string;
  // A shared tab (US-024): its contents live in their own vault, opened by
  // this 10 word code. `name` is the tab's name when it was first shared,
  // the same for everyone; `title` is this person's own name for it.
  share?: { code: string; name: string };
}

export interface AppState {
  items: Record<string, Item>;
  childOrder: Record<string, string[]>;
  tabs: Tab[];
  activeTab: string;
  darkMode: boolean;
  editMode: boolean;
  lastMovedItem?: string;
  version: 1;
}

export const DEFAULT_TAB_ID = 'tab_default';

export const emptyState = (): AppState => ({
  items: {},
  childOrder: { [DEFAULT_TAB_ID]: [] },
  tabs: [{ id: DEFAULT_TAB_ID, title: 'Home' }],
  activeTab: DEFAULT_TAB_ID,
  darkMode: false,
  editMode: false,
  version: 1
});
