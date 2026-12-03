export interface InkPoint {
  x: number;
  y: number;
  p: number;
  tx: number;
  ty: number;
  t: number;
}

export interface NormalizedInkPoint {
  nx: number; // u = (x - rect.x) / rect.width across target printout rect (may be <0 or >1 for margin ink)
  ny: number; // v = (y - rect.y) / rect.height across target printout rect (may be <0 or >1 for margin ink)
  p: number;
  tx: number;
  ty: number;
  t: number;
}

export type PenTool =
  | 'pen'
  | 'pencil'
  | 'highlighter'
  | 'fountain'
  | 'ballpoint'
  | 'brush';

export type ToolKind =
  | 'pen'
  | 'highlighter'
  | 'eraser-stroke'
  | 'eraser-pixel'
  | 'lasso-freeform'
  | 'lasso-rect'
  | 'text'
  | 'pan'
  | 'shape';

export type ShapeKind = 'line' | 'arrow' | 'rect' | 'ellipse' | 'triangle' | 'diamond' | 'polygon';

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface InkStroke {
  id: string;
  tool: PenTool;
  color: string;
  size: number;
  opacity: number;
  points: InkPoint[];
  createdAt: number;
  bbox: BBox;
  audioClipId?: string;
  audioOffsetMs?: number;
  shapeKind?: ShapeKind;
  // Normalised PDF-page coordinate storage (independent of bitmap resolution)
  coordSpace?: 'world' | 'normalized-page';
  printoutId?: string;
  printoutPageIndex?: number;
  normalizedPoints?: NormalizedInkPoint[];
  widthPt?: number;
}

export type PaperTemplate = 'blank' | 'lined' | 'grid' | 'dotted';
export type PaperSize = 'continuous' | 'a4' | 'a5' | 'a6';
export type PaperOrientation = 'portrait' | 'landscape';

export interface FavouritePenSlot {
  id: string;
  label: string;
  tool: 'pen';
  color: string;
  size: number;
}

export interface RulerState {
  visible: boolean;
  cx: number;
  cy: number;
  angleDeg: number;
  length: number;
}

export interface ViewportTransform {
  tx: number;
  ty: number;
  scale: number;
}

export interface InkTelemetry {
  pointerType: string;
  pressure: number;
  hasHardwarePressure: boolean;
  tiltX: number;
  tiltY: number;
  coalescedCount: number;
  predictedCount: number;
  inputToPaintMs: number;
  palmTouchesIgnored: number;
  activeTool: ToolKind;
}

export const DEFAULT_FAVOURITE_PENS: FavouritePenSlot[] = [
  { id: 'slot-1', label: 'Black Pen', tool: 'pen', color: '#000000', size: 2.8 },
  { id: 'slot-2', label: 'Blue Pen', tool: 'pen', color: '#1d4ed8', size: 2.4 },
  { id: 'slot-3', label: 'Red Pen', tool: 'pen', color: '#dc2626', size: 2.6 },
];

export const HIGHLIGHTER_COLORS: readonly { label: string; hex: string }[] = [
  { label: 'Lemon', hex: '#FFF200' },
  { label: 'Lime', hex: '#2EFF66' },
  { label: 'Pink', hex: '#FF4DA6' },
  { label: 'Cyan', hex: '#00E5FF' },
];

export const CURATED_INK_SWATCHES: readonly { label: string; hex: string }[] = [
  { label: 'Black', hex: '#000000' },
  { label: 'Cobalt', hex: '#1d4ed8' },
  { label: 'Crimson', hex: '#dc2626' },
  { label: 'Forest', hex: '#15803d' },
];

export const PEN_WIDTH_MULTIPLIERS: readonly { label: string; mult: number }[] = [
  { label: 'S', mult: 0.72 },
  { label: 'M', mult: 1.0 },
  { label: 'L', mult: 1.55 },
];
