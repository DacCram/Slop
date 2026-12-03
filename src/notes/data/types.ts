import type { InkStroke, PaperOrientation, PaperSize, PaperTemplate } from '../ink/types';

export type TagKind = 'todo' | 'important' | 'question' | 'definition' | 'custom';

export type VectorShapeKind =
  | 'rect'
  | 'rounded-rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'hexagon'
  | 'parallelogram'
  | 'star'
  | 'speech'
  | 'line'
  | 'arrow';

export interface PageShapeItem {
  id: string;
  kind: VectorShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  fillColor?: string;
  strokeWidth: number;
  rotationDeg?: number;
  /** Outline style (default solid). */
  dash?: 'solid' | 'dashed' | 'dotted';
  /** Lines and arrows: world endpoints (older ones use the box + rotation instead). */
  from?: { x: number; y: number };
  to?: { x: number; y: number };
  /** Arrowheads (default: an arrow has one at its end, a line none). */
  arrowStart?: boolean;
  arrowEnd?: boolean;
  /** Text centred inside a closed shape. */
  label?: string;
  labelColor?: string;
  labelSize?: number;
}

export interface TAccountRow {
  id: string;
  date: string;
  details: string;
  amount: string;
}

export interface FinancialLineRow {
  id: string;
  label: string;
  amount: string;
  isSubtotal?: boolean;
  isTotal?: boolean;
  isHeader?: boolean;
  indent?: boolean;
}

export interface AccountingShapeItem {
  id: string;
  kind: 't-account' | 'spl' | 'sofp';
  x: number;
  y: number;
  width: number;
  height?: number;
  title: string;
  showTitle: boolean;
  titleInputMode?: 'keyboard' | 'stylus-blank';
  currencySymbol?: string; // defaults to '£'
  // T-Account specific
  showDateCol?: boolean;
  showDetailsCol?: boolean;
  showAmountCol?: boolean;
  debitRows?: TAccountRow[];
  creditRows?: TAccountRow[];
  showTotals?: boolean;
  showBalanceLines?: boolean;
  balanceLabel?: string;
  // SPL / SOFP specific
  statementRows?: FinancialLineRow[];
  autoComputeTotals?: boolean;
}

export interface OutlineEntry {
  id: string;
  title: string;
  level: number; // 1 = Chapter/Section, 2 = Subheading/Slide, 3 = Detail
  pageNumber: number; // 1-based page/slide number within printout or page
  yOffset: number; // world Y coordinate to jump to
  /**
   * Heading position as a 0..1 ratio of the page's content rect (the crop rect for OneNote
   * printouts). Resolved against the live page layout at jump time; absent on legacy entries.
   */
  yRatio?: number;
  printoutId?: string;
  source: 'bookmark' | 'heading' | 'toc' | 'ocr' | 'pptx-section' | 'slide' | 'manual';
  visibleSubheading?: boolean;
}

export interface PdfRectPt {
  x: number; // left edge in top-down PDF points
  y: number; // top edge in top-down PDF points
  width: number;
  height: number;
}

export interface PagePrintoutTransform {
  pageId: string;
  section: string;
  pageOrder: number; // 1-based within section
  sourcePdfPageNum: number; // 1-based page in imported OneNote PDF
  originalPdfPageNum?: number; // 1-based page in relinked original PDF
  rectPt: PdfRectPt;
  sourcePageSizePt: { width: number; height: number };
  originalPageSizePt: { width: number; height: number };
  detectionMethod: 'image-placement' | 'content-bbox' | 'full-page' | 'manual';
  transformVersion: number;
  calibrated?: boolean;
  lockedAnnotationBlobId?: string;
  lockedAnnotationPdfPageIndex?: number;
  lockedAnnotationBoundsUV?: { uMin: number; vMin: number; uMax: number; vMax: number };
}

export interface SourceImageSpec {
  pageIndex: number;
  widthPx: number;
  heightPx: number;
  ppiX: number;
  ppiY: number;
  rectPt?: PdfRectPt;
}

export interface PrintoutPlacement {
  id: string;
  blobId: string;
  canonicalPdfBlobId?: string;
  conversionMode?: 'server' | 'client-fallback';
  fileName: string;
  kind: 'pdf' | 'pptx' | 'docx' | 'xlsx' | 'image';
  x: number;
  y: number;
  width: number;
  pageRange?: [number, number]; // 1-based inclusive for OneNote slices
  extractedText?: string;
  sourceImageInfo?: SourceImageSpec[];
  hasFlattenedAnnotationsWarning?: boolean;
  relinkedFromBlobId?: string;
  pageMap?: number[];
  offsetX?: number;
  offsetY?: number;
  sectionName?: string;
  sourceOneNoteBlobId?: string;
  sourceOneNotePageRange?: [number, number];
  lockedAnnotationPdfBlobId?: string;
  isOriginalBase?: boolean;
  /** Extra notebook-paper margin (in PDF points) around this printout. */
  annotationExtensionPt?: number;
  pageTransforms?: PagePrintoutTransform[];
  /** OUTLINE_ALGO_VERSION that produced this printout's Contents entries (absent = legacy). */
  outlineVersion?: number;
}

export interface TextBoxItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontFamily: 'sans' | 'serif' | 'mono';
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
  styleVariant?: 'body' | 'h1' | 'h2' | 'quote' | 'code';
  isChecklist?: boolean;
  checked?: boolean;
  tag?: TagKind;
  customTagLabel?: string;
  restorableStrokes?: InkStroke[];
}

export interface NoteTableItem {
  id: string;
  x: number;
  y: number;
  width: number;
  colWidths: number[];
  rows: string[][];
}

export interface PageImageItem {
  id: string;
  blobId: string;
  fileName: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageTagItem {
  id: string;
  kind: TagKind;
  label: string;
  x: number;
  y: number;
  done?: boolean;
  linkedPageId?: string;
}

export interface AudioClipMeta {
  id: string;
  blobId: string;
  mimeType: string;
  durationMs: number;
  createdAt: number;
}

export interface PageVersionSnapshot {
  id: string;
  createdAt: number;
  label: string;
  strokes: InkStroke[];
  textBoxes: TextBoxItem[];
  tables: NoteTableItem[];
  tags: PageTagItem[];
  shapes?: PageShapeItem[];
  accountingShapes?: AccountingShapeItem[];
}

export interface NotePage {
  id: string;
  notebookId: string;
  sectionId: string;
  parentPageId?: string | null;
  title: string;
  order: number;
  paperTemplate: PaperTemplate;
  paperSize: PaperSize;
  paperOrientation: PaperOrientation;
  paperColor?: string;
  lineColor?: string;
  strokes: InkStroke[];
  textBoxes: TextBoxItem[];
  tables: NoteTableItem[];
  shapes?: PageShapeItem[];
  accountingShapes?: AccountingShapeItem[];
  images: PageImageItem[];
  printouts: PrintoutPlacement[];
  outline?: OutlineEntry[];
  tags: PageTagItem[];
  audioClips: AudioClipMeta[];
  ocrText: string;
  versions: PageVersionSnapshot[];
  isFavourite?: boolean;
  lastViewport?: {
    tx: number;
    ty: number;
    scale: number;
    worldX: number;
    worldY: number;
    updatedAt: number;
  };
  createdAt: number;
  updatedAt: string; // HLC string
  updatedWallMs: number;
  deleted?: boolean;
  deletedAt?: number;
  purged?: boolean;
}

export interface NoteSection {
  id: string;
  notebookId: string;
  title: string;
  color: string;
  order: number;
  passwordHash?: string | null;
  linkedDeckName?: string;
  createdAt: number;
  updatedAt: string; // HLC string
  deleted?: boolean;
  deletedAt?: number;
  purged?: boolean;
}

export interface ExamCountdownConfig {
  examName: string;
  targetDate: string; // YYYY-MM-DD
}

export interface NoteNotebook {
  id: string;
  title: string;
  courseCode?: string; // e.g. AC116, AC113, LW1LBS
  folder?: string;
  coverColor: string;
  examCountdown?: ExamCountdownConfig | null;
  isFavourite?: boolean;
  order: number;
  createdAt: number;
  updatedAt: string; // HLC string
  deleted?: boolean;
  deletedAt?: number;
  purged?: boolean;
  /** Where the notebook was last read, on any device (synced, last writer wins). */
  lastVisit?: NotebookVisit;
}

/** The page and scroll position someone last had open in a notebook, and on which device. */
export interface NotebookVisit {
  pageId: string;
  tx: number;
  ty: number;
  scale: number;
  worldX: number;
  worldY: number;
  /** Wall-clock ms when the visit was recorded. */
  at: number;
  /** Random per-install id, so a device can tell its own visits from others'. */
  deviceId: string;
  /** Human label such as "iPad" or "Windows PC". */
  deviceLabel: string;
}

export interface CustomPageTemplate {
  id: string;
  name: string;
  paperTemplate: PaperTemplate;
  paperSize: PaperSize;
  paperOrientation: PaperOrientation;
  paperColor?: string;
  lineColor?: string;
  strokes: InkStroke[];
  textBoxes: TextBoxItem[];
  tables: NoteTableItem[];
  createdAt: number;
  updatedAt: string;
  deleted?: boolean;
}

export interface NotesDatabaseState {
  notebooks: NoteNotebook[];
  sections: NoteSection[];
  pages: NotePage[];
  templates: CustomPageTemplate[];
  stats: Record<string, number>; // YYYY-MM-DD -> edits count
}

export interface StoredBlobRecord {
  id: string;
  name: string;
  mimeType: string;
  bytes: ArrayBuffer;
  createdAt: number;
}
