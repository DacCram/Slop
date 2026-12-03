import React, {
  Suspense,
  lazy,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  Eraser,
  FileUp,
  Globe,
  Hand,
  Highlighter,
  History,
  Image as ImageIcon,
  Lasso,
  Link2,
  ListTree,
  Lock,
  Maximize2,
  Mic,
  Minimize2,
  Minus,
  Palette,
  PanelLeft,
  Pencil,
  PenTool as PenIcon,
  Pin,
  PinOff,
  Plus,
  Redo2,
  Ruler,
  Search,
  Settings,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  Square,
  Table2,
  Tag,
  Trash2,
  Type,
  Undo2,
  Wand2,
  FolderInput,
  X,
  MoreHorizontal,
  Share as ShareIcon,
  Download,
  FileImage,
  FileCode2,
  BookCopy,
  Hash,
  CornerUpLeft,
} from 'lucide-react';
import { flushSync } from 'react-dom';
import {
  EditorSearchField,
  useEditorSearchOverlayShortcut,
  type EditorSearchCommand,
  type EditorSearchHit,
} from '../components/EditorSearchField';
import { SharePdfPopover } from '../components/SharePdfPopover';
import { useSharePdf } from '../features/useSharePdf';
import { safePdfName } from '../features/sharePdf';
import {
  downloadFile,
  exportNotebookPdfFile,
  exportPngFile,
  exportSvgFile,
  selectNotebookPages,
  slopcardsCsvFile,
} from '../features/pageExportActions';
import {
  createSofpShape,
  createSplShape,
  createTAccountShape,
} from '../accounting/accountingShapes';
import {
  ContinuousPageStage,
  type ContinuousPageStageHandle,
  type StageVisiblePage,
} from '../canvas/ContinuousPageStage';
import { NotesThemePicker } from '../components/NotesThemePicker';
import { PageThumbnail } from '../components/PageThumbnail';
import { storeFileAsBlob } from '../components/SecondaryModals';

import { TemplateTray, type AccountingTemplateKind } from '../components/TemplateTray';
import { tidyStroke } from '../ink/tidy';
import { LiquidIndicator } from '../motion/LiquidIndicator';
const ContentsOutlineDrawer = lazy(() =>
  import('../components/ContentsOutlineDrawer').then((m) => ({ default: m.ContentsOutlineDrawer })),
);
const ExportAndSlopcardsModal = lazy(() =>
  import('../components/ExportAndSlopcardsModal').then((m) => ({
    default: m.ExportAndSlopcardsModal,
  })),
);
const RelinkPdfModal = lazy(() =>
  import('../components/RelinkPdfModal').then((m) => ({ default: m.RelinkPdfModal })),
);
const ImmersiveReaderModal = lazy(() =>
  import('../components/SecondaryModals').then((m) => ({ default: m.ImmersiveReaderModal })),
);
const PasswordLockModal = lazy(() =>
  import('../components/SecondaryModals').then((m) => ({ default: m.PasswordLockModal })),
);
const VersionHistoryModal = lazy(() =>
  import('../components/SecondaryModals').then((m) => ({ default: m.VersionHistoryModal })),
);
import {
  createVectorShapeItem,
  duplicateVectorShape,
  translateVectorShape,
} from '../components/VectorShapeLayer';
import { loadBlobRecord, readNotesSetting, savePagePreview, writeNotesSetting } from '../data/idbStore';
import { applyStoredNotesTheme, setDocumentTopBarColor } from '../hooks/notesTheme';
import { localOutline, pointsToSvgPath } from '../components/vectorShapeGeometry';
import { visitFromOtherDevice } from '../data/notebookVisit';
import { LaserPointer } from '../canvas/LaserPointer';
import { isTouchLogEnabled, TouchLogPanel } from '../canvas/TouchLogPanel';
import { useNotes } from '../data/NotesContext';
import type {
  NotePage,
  OutlineEntry,
  PagePrintoutTransform,
  PrintoutPlacement,
  SourceImageSpec,
  TagKind,
  VectorShapeKind,
} from '../data/types';
import { loadDocumentFromFile } from '../docs/officeAndImageDocuments';
import { describeOfficeConversion, type OfficeConversionResult } from '../docs/officeConversionNote';

// The Office converter (pdf-lib, JSZip) loads only when an Office file is imported.
const loadOfficeToPdf = () => import('../docs/officeToPdf');
import {
  extractDocxOutlineEntries,
  extractPdfOutline,
  extractPptxOutlineEntries,
  findActiveOutlineEntry,
  getOutlineRefreshPlan,
  getVisibleChapters,
  isNoisyOutline,
  mergeOutlineForPrintout,
  OUTLINE_ALGO_VERSION,
  reextractPrintoutOutline,
  resolveOutlineEntryWorldY,
} from '../docs/outline';
import {
  detectPdfPagePrintoutRects,
  inspectPdfPageImages,
} from '../docs/pdfDocument';
import { SETTING_NOTES_AUTH_TOKEN } from '../sync/notesSyncAdapter';
import {
  createAudioUrlForClip,
  startPageAudioRecording,
  type ActiveAudioRecorder,
} from '../features/audioSync';
import {
  getStoredGeminiKey,
  recognizeHandwritingWithGemini,
} from '../features/ocrAndSearch';
import { useOsShortcuts } from '../hooks/useOsShortcuts';
import type { PlacedPageRect } from '../ink/coordinates';
import {
  duplicateSelectedStrokes,
  recolorSelectedStrokes,
  translateStrokes,
} from '../ink/lasso';
import {
  CURATED_INK_SWATCHES,
  HIGHLIGHTER_COLORS,
  type InkStroke,
  type PaperSize,
  type PaperTemplate,
  type RulerState,
  type ToolKind,
} from '../ink/types';
import { SLOPNOTES_APP_VERSION } from '../version';

interface EditorViewProps {
  pageId: string;
  onSelectPage: (pageId: string) => void;
  onOpenNotebook: (notebookId: string) => void;
  onBackDashboard: () => void;
  onOpenCommandPalette: (view?: 'search' | 'shortcuts') => void;
  onOpenSettings: () => void;
  onOpenFindTags: () => void;
  onOpenTodos: () => void;
  onOpenClipper: () => void;
}

function getDefaultEditorTool(): ToolKind {
  if (typeof navigator === 'undefined') return 'pan';
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const touchPoints = navigator.maxTouchPoints || 0;
  const isTouchTabletOrPhone =
    /iPad|iPhone|iPod|Android/i.test(ua) ||
    ((platform === 'MacIntel' || /Macintosh/i.test(ua)) && touchPoints > 1) ||
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches);
  return isTouchTabletOrPhone ? 'pen' : 'pan';
}

const SETTING_PEN_THICKNESS = 'slopnotes.tool.penThickness';
const SETTING_HIGHLIGHTER_THICKNESS = 'slopnotes.tool.highlighterThickness';
const SETTING_ERASER_THICKNESS = 'slopnotes.tool.eraserThickness';
const SETTING_SHAPE_SNAP = 'slopnotes.tool.shapeSnap';
const SETTING_HL_STRAIGHTEN = 'slopnotes.tool.highlighterStraighten';
const SETTING_AUTO_FADE_CHROME = 'slopnotes.tool.autoFadeChrome';
const SETTING_HANDWRITING_CLEANUP = 'slopnotes.tool.handwritingCleanup';
const SETTING_OVERVIEW_PINNED = 'slopnotes.editor.overviewPinned';
const SETTING_SCRIBBLE_ERASE = 'slopnotes.tool.scribbleErase';
const SETTING_FINGER_DRAWING = 'slopnotes.tool.fingerDrawing';
const SETTING_PEN_COLOR = 'slopnotes.tool.penColor';
const SETTING_HIGHLIGHTER_COLOR = 'slopnotes.tool.highlighterColor';
const SETTING_ERASER_MODE = 'slopnotes.tool.eraserMode';
const SETTING_LASSO_MODE = 'slopnotes.tool.lassoMode';
const SETTING_DARK_PAPER = 'slopnotes.tool.darkPaper';

function readStoredThickness(key: string, fallback: number, min: number, max: number): number {
  const raw = readNotesSetting(key);
  const parsed = raw ? Number(raw) : NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function readStoredBool(key: string, fallback: boolean): boolean {
  const raw = readNotesSetting(key);
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return fallback;
}

function readStoredString(key: string, fallback: string): string {
  const raw = readNotesSetting(key);
  return raw && raw.trim().length > 0 ? raw : fallback;
}

const PAPER_TONES: readonly { label: string; color: string | undefined; dark: boolean }[] = [
  { label: 'Ivory', color: undefined, dark: false },
  { label: 'Warm Cream', color: '#FBF6EA', dark: false },
  { label: 'Sage Tint', color: '#F1F4EE', dark: false },
  { label: 'Obsidian', color: undefined, dark: true },
];

const VECTOR_SHAPE_OPTIONS: readonly { kind: VectorShapeKind; label: string }[] = [
  { kind: 'rect', label: 'Rectangle' },
  { kind: 'rounded-rect', label: 'Rounded' },
  { kind: 'ellipse', label: 'Circle' },
  { kind: 'triangle', label: 'Triangle' },
  { kind: 'diamond', label: 'Diamond' },
  { kind: 'hexagon', label: 'Hexagon' },
  { kind: 'parallelogram', label: 'Slant' },
  { kind: 'star', label: 'Star' },
  { kind: 'speech', label: 'Bubble' },
  { kind: 'line', label: 'Line' },
  { kind: 'arrow', label: 'Arrow' },
];

/** A small drawing of a shape kind, from the same geometry the page uses. */
function ShapeKindPreview({ kind }: { kind: VectorShapeKind }) {
  if (kind === 'line' || kind === 'arrow') {
    return (
      <svg width="26" height="20" viewBox="0 0 26 20" aria-hidden>
        <path d="M3 17 L23 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        {kind === 'arrow' && (
          <path d="M15 3.4 L23 3 L20.6 10.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        )}
      </svg>
    );
  }
  const w = kind === 'ellipse' || kind === 'diamond' || kind === 'star' || kind === 'hexagon' ? 18 : 22;
  const h = kind === 'speech' ? 18 : 16;
  const d = pointsToSvgPath(
    localOutline(kind, w, h).map((p) => ({ x: p.x + (26 - w) / 2, y: p.y + (20 - h) / 2 })),
    true,
  );
  return (
    <svg width="26" height="20" viewBox="0 0 26 20" aria-hidden>
      <path d={d} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

export function EditorView({
  pageId,
  onSelectPage,
  onOpenNotebook,
  onBackDashboard,
  onOpenCommandPalette,
  onOpenSettings,
  onOpenFindTags,
  onOpenTodos,
  onOpenClipper,
}: EditorViewProps) {
  const {
    activeNotebooks,
    activePages,
    sections,
    pages,
    openTodos,
    saveState,
    unlockedSectionIds,
    createSection,
    renameSection,
    createPage,
    renamePage,
    deletePage,
    updatePage,
    savePageAsTemplate,
    recordNotebookVisit,
  } = useNotes();

  const { isApple, formatShortcut } = useOsShortcuts();
  const stageRef = useRef<ContinuousPageStageHandle | null>(null);
  // Laser pointer (presenting): Pencil/mouse draw a fading trail over the stage, never saved.
  const stageHostRef = useRef<HTMLDivElement | null>(null);
  const [laserOn, setLaserOn] = useState(false);
  useEffect(() => {
    if (!laserOn) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLaserOn(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [laserOn]);

  // On-device input diagnostics (?touchlog); off unless asked for.
  const [touchLogOn] = useState(isTouchLogEnabled);
  const dockRowRef = useRef<HTMLDivElement | null>(null);
  const eraserModeRowRef = useRef<HTMLDivElement | null>(null);
  const lassoModeRowRef = useRef<HTMLDivElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  const page = useMemo(
    () => pages.find((p) => p.id === pageId && !p.deleted) ?? pages.find((p) => !p.deleted),
    [pages, pageId],
  );
  const notebook = useMemo(
    () => activeNotebooks.find((n) => n.id === page?.notebookId),
    [activeNotebooks, page?.notebookId],
  );
  const section = useMemo(
    () => sections.find((s) => s.id === page?.sectionId),
    [sections, page?.sectionId],
  );

  // The page overview drawer starts closed (the top bar already switches notebook, section and
  // page); it stays open across visits only if the user pins it.
  const [sidebarPinned, setSidebarPinned] = useState<boolean>(() =>
    readStoredBool(SETTING_OVERVIEW_PINNED, false),
  );
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    readStoredBool(SETTING_OVERVIEW_PINNED, false),
  );
  useEffect(() => {
    writeNotesSetting(SETTING_OVERVIEW_PINNED, sidebarPinned ? '1' : '0');
  }, [sidebarPinned]);
  const [outlinePinned, setOutlinePinned] = useState<boolean>(false);
  const [outlineOpen, setOutlineOpen] = useState<boolean>(false);
  const [activeOutlineEntryId, setActiveOutlineEntryId] = useState<string | null>(null);
  const [placedPages, setPlacedPages] = useState<PlacedPageRect[]>([]);
  const [fullscreen, setFullscreen] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);

  // Lock root viewport while Editor is active so iPadOS never zooms or scrolls the shell
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.editorActive = 'true';
    window.scrollTo(0, 0);
    return () => {
      delete document.documentElement.dataset.editorActive;
    };
  }, []);

  // Floating Popover states
  const [nbSwitcherOpen, setNbSwitcherOpen] = useState(false);
  const [secSwitcherOpen, setSecSwitcherOpen] = useState(false);
  const [pageSwitcherOpen, setPageSwitcherOpen] = useState(false);
  const [sidebarSecSwitcherOpen, setSidebarSecSwitcherOpen] = useState(false);
  const [insertOpen, setInsertOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [thicknessOpen, setThicknessOpen] = useState(false);
  const [toolSubmenu, setToolSubmenu] = useState<'none' | 'eraser' | 'lasso' | 'shapes'>('none');

  // Per-page undo/redo stacks (versions stripped to avoid memory bloat)
  const pageRef = useRef(page);
  pageRef.current = page;
  const [undoStack, setUndoStack] = useState<NotePage[]>([]);
  const [redoStack, setRedoStack] = useState<NotePage[]>([]);
  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    setSelectedVectorShapeId(null);
    setSelectedAccountingShapeId(null);
  }, [page?.id]);

  const mutatePage = useCallback(
    (next: NotePage, opts?: { undoable?: boolean }) => {
      const cur = pageRef.current;
      if (!cur) return;
      if (opts?.undoable) {
        const lightSnap: NotePage = cur.versions?.length ? { ...cur, versions: [] } : cur;
        setUndoStack((prev) => [...prev.slice(-29), lightSnap]);
        setRedoStack([]);
      }
      pageRef.current = next;
      void updatePage(next);
    },
    [updatePage],
  );

  const handleUndo = useCallback(() => {
    const cur = pageRef.current;
    if (!cur || undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    const lightCur: NotePage = cur.versions?.length ? { ...cur, versions: [] } : cur;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-29), lightCur]);
    const restored: NotePage = { ...prev, versions: cur.versions ?? prev.versions };
    pageRef.current = restored;
    void updatePage(restored);
  }, [undoStack, updatePage]);

  const handleRedo = useCallback(() => {
    const cur = pageRef.current;
    if (!cur || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const lightCur: NotePage = cur.versions?.length ? { ...cur, versions: [] } : cur;
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-29), lightCur]);
    const restored: NotePage = { ...next, versions: cur.versions ?? next.versions };
    pageRef.current = restored;
    void updatePage(restored);
  }, [redoStack, updatePage]);

  // Drawing tools state (PC opens in View/Pan mode; iPad/touch opens in Pen mode)
  const [activeTool, setActiveToolState] = useState<ToolKind>(() => getDefaultEditorTool());
  const [penColor, setPenColor] = useState<string>(() =>
    readStoredString(SETTING_PEN_COLOR, '#000000'),
  );
  const [highlighterColor, setHighlighterColor] = useState<string>(() =>
    readStoredString(SETTING_HIGHLIGHTER_COLOR, HIGHLIGHTER_COLORS[0].hex),
  );
  const [penThickness, setPenThickness] = useState<number>(() =>
    readStoredThickness(SETTING_PEN_THICKNESS, 3, 1, 16),
  );
  const [highlighterThickness, setHighlighterThickness] = useState<number>(() =>
    readStoredThickness(SETTING_HIGHLIGHTER_THICKNESS, 20, 10, 40),
  );
  const [eraserThickness, setEraserThickness] = useState<number>(() =>
    readStoredThickness(SETTING_ERASER_THICKNESS, 14, 6, 48),
  );
  const [lastEraserMode, setLastEraserMode] = useState<'eraser-stroke' | 'eraser-pixel'>(() =>
    readStoredString(SETTING_ERASER_MODE, 'eraser-stroke') === 'eraser-pixel'
      ? 'eraser-pixel'
      : 'eraser-stroke',
  );
  const [lastLassoMode, setLastLassoMode] = useState<'lasso-freeform' | 'lasso-rect'>(() =>
    readStoredString(SETTING_LASSO_MODE, 'lasso-freeform') === 'lasso-rect'
      ? 'lasso-rect'
      : 'lasso-freeform',
  );
  const [scrolledDown, setScrolledDown] = useState<boolean>(false);
  const [darkPaper, setDarkPaper] = useState<boolean>(() =>
    readStoredBool(SETTING_DARK_PAPER, false),
  );
  const [fingerDrawing, setFingerDrawing] = useState<boolean>(() =>
    readStoredBool(SETTING_FINGER_DRAWING, false),
  );
  const [shapeSnapEnabled, setShapeSnapEnabled] = useState<boolean>(() =>
    readStoredBool(SETTING_SHAPE_SNAP, true),
  );
  const [scribbleEraseEnabled, setScribbleEraseEnabled] = useState<boolean>(() =>
    readStoredBool(SETTING_SCRIBBLE_ERASE, false),
  );
  const [handwritingCleanup, setHandwritingCleanup] = useState<boolean>(() =>
    readStoredBool(SETTING_HANDWRITING_CLEANUP, true),
  );
  const [highlighterStraighten, setHighlighterStraighten] = useState<boolean>(() =>
    readStoredBool(SETTING_HL_STRAIGHTEN, true),
  );
  const [autoFadeChrome, setAutoFadeChrome] = useState<boolean>(() =>
    readStoredBool(SETTING_AUTO_FADE_CHROME, false),
  );
  useEffect(() => {
    writeNotesSetting(SETTING_HL_STRAIGHTEN, highlighterStraighten ? '1' : '0');
  }, [highlighterStraighten]);
  useEffect(() => {
    writeNotesSetting(SETTING_AUTO_FADE_CHROME, autoFadeChrome ? '1' : '0');
  }, [autoFadeChrome]);

  useEffect(() => {
    writeNotesSetting(SETTING_PEN_COLOR, penColor);
  }, [penColor]);
  useEffect(() => {
    writeNotesSetting(SETTING_HIGHLIGHTER_COLOR, highlighterColor);
  }, [highlighterColor]);
  useEffect(() => {
    writeNotesSetting(SETTING_ERASER_MODE, lastEraserMode);
  }, [lastEraserMode]);
  useEffect(() => {
    writeNotesSetting(SETTING_LASSO_MODE, lastLassoMode);
  }, [lastLassoMode]);
  useEffect(() => {
    writeNotesSetting(SETTING_DARK_PAPER, darkPaper ? '1' : '0');
  }, [darkPaper]);
  useEffect(() => {
    writeNotesSetting(SETTING_FINGER_DRAWING, fingerDrawing ? '1' : '0');
  }, [fingerDrawing]);
  useEffect(() => {
    writeNotesSetting(SETTING_SHAPE_SNAP, shapeSnapEnabled ? '1' : '0');
  }, [shapeSnapEnabled]);
  useEffect(() => {
    writeNotesSetting(SETTING_SCRIBBLE_ERASE, scribbleEraseEnabled ? '1' : '0');
  }, [scribbleEraseEnabled]);
  useEffect(() => {
    writeNotesSetting(SETTING_HANDWRITING_CLEANUP, handwritingCleanup ? '1' : '0');
  }, [handwritingCleanup]);
  const [zoom, setZoom] = useState<number>(1.0);
  const [ruler, setRuler] = useState<RulerState>({
    visible: false,
    cx: 480,
    cy: 340,
    angleDeg: 0,
    length: 520,
  });
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);
  const [selectedTextBoxIds, setSelectedTextBoxIds] = useState<string[]>([]);
  const [selectedVectorShapeId, setSelectedVectorShapeId] = useState<string | null>(null);
  const [selectedAccountingShapeId, setSelectedAccountingShapeId] = useState<string | null>(null);
  const [clipboardStrokes, setClipboardStrokes] = useState<InkStroke[]>([]);
  const [clipboardTextBoxes, setClipboardTextBoxes] = useState<NotePage['textBoxes']>([]);

  const validSelectedStrokeIds = useMemo(() => {
    if (!page || selectedStrokeIds.length === 0) return [];
    const live = new Set(page.strokes.map((s) => s.id));
    return selectedStrokeIds.filter((id) => live.has(id));
  }, [page, selectedStrokeIds]);

  const validSelectedTextBoxIds = useMemo(() => {
    if (!page || selectedTextBoxIds.length === 0) return [];
    const live = new Set(page.textBoxes.map((tb) => tb.id));
    return selectedTextBoxIds.filter((id) => live.has(id));
  }, [page, selectedTextBoxIds]);

  const [renamingTarget, setRenamingTarget] = useState<{ kind: 'page' | 'section'; id: string } | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [editingHeaderTitle, setEditingHeaderTitle] = useState(false);
  const [headerTitleDraft, setHeaderTitleDraft] = useState('');

  const activeColor = activeTool === 'highlighter' ? highlighterColor : penColor;
  const setActiveColor = (hex: string) => {
    if (activeTool === 'highlighter') setHighlighterColor(hex);
    else setPenColor(hex);
  };

  // Audio sync state
  const recorderRef = useRef<ActiveAudioRecorder | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const [recordingClipId, setRecordingClipId] = useState<string | null>(null);
  const [recordingStartedAt, setRecordingStartedAt] = useState<number | null>(null);
  const [audioStatus, setAudioStatus] = useState<string | null>(null);

  // Modals
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportModalTab, setExportModalTab] = useState<'flashcards' | 'tasks'>('flashcards');
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOverlayOpen, setSearchOverlayOpen] = useState(false);
  const searchOverlayInputRef = useRef<HTMLInputElement | null>(null);
  const [visiblePage, setVisiblePage] = useState<StageVisiblePage | null>(null);
  const [goToOpen, setGoToOpen] = useState(false);
  const [goToDraft, setGoToDraft] = useState('');
  const [jumpBack, setJumpBack] = useState<{ y: number; label: string } | null>(null);
  const sharePdf = useSharePdf({
    onOutcome: (outcome, file) => {
      if (outcome === 'downloaded') {
        setStatusBanner(`Saved ${file.name}`);
        window.setTimeout(() => setStatusBanner(null), 2800);
      }
    },
  });
  const [readerOpen, setReaderOpen] = useState(false);
  const [lockModalOpen, setLockModalOpen] = useState(false);
  const [versionModalOpen, setVersionModalOpen] = useState(false);
  const [relinkModalOpen, setRelinkModalOpen] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [retryingConversion, setRetryingConversion] = useState(false);
  const fallbackPrintout = page?.printouts.find(
    (pr) => pr.conversionMode === 'client-fallback',
  );

  // Tool switches prime the canvas input pipeline synchronously, then let React catch up in a
  // transition, so the very next Pencil stroke uses the new tool with no perceptible lag.
  const brushSettingsRef = useRef({
    penColor,
    highlighterColor,
    penThickness,
    highlighterThickness,
    eraserThickness,
  });
  brushSettingsRef.current = {
    penColor,
    highlighterColor,
    penThickness,
    highlighterThickness,
    eraserThickness,
  };
  const intendedToolRef = useRef<ToolKind>(activeTool);
  const lastRenderedToolRef = useRef<ToolKind>(activeTool);
  if (lastRenderedToolRef.current !== activeTool) {
    lastRenderedToolRef.current = activeTool;
    intendedToolRef.current = activeTool;
  }
  const setActiveTool = useCallback((next: ToolKind | ((cur: ToolKind) => ToolKind)) => {
    const resolved = typeof next === 'function' ? next(intendedToolRef.current) : next;
    intendedToolRef.current = resolved;
    const b = brushSettingsRef.current;
    const nextIsEraser = resolved === 'eraser-stroke' || resolved === 'eraser-pixel';
    stageRef.current?.primeBrush({
      tool: resolved,
      color: resolved === 'highlighter' ? b.highlighterColor : b.penColor,
      size: nextIsEraser
        ? b.eraserThickness
        : resolved === 'highlighter'
          ? b.highlighterThickness
          : b.penThickness,
    });
    startTransition(() => setActiveToolState(resolved));
  }, []);

  const isEraser = activeTool === 'eraser-stroke' || activeTool === 'eraser-pixel';
  const activeSize = isEraser
    ? eraserThickness
    : activeTool === 'highlighter'
      ? highlighterThickness
      : penThickness;

  const updateActiveThickness = useCallback(
    (nextVal: number) => {
      if (isEraser) {
        const clamped = Math.min(48, Math.max(6, Math.round(nextVal)));
        setEraserThickness(clamped);
        writeNotesSetting(SETTING_ERASER_THICKNESS, String(clamped));
      } else if (activeTool === 'highlighter') {
        const clamped = Math.min(40, Math.max(10, Math.round(nextVal)));
        setHighlighterThickness(clamped);
        writeNotesSetting(SETTING_HIGHLIGHTER_THICKNESS, String(clamped));
      } else {
        const clamped = Math.min(16, Math.max(1, Math.round(nextVal)));
        setPenThickness(clamped);
        writeNotesSetting(SETTING_PEN_THICKNESS, String(clamped));
      }
    },
    [isEraser, activeTool],
  );

  // Sync iPad Safari / PWA top bar color to the active page surface; restore app theme on exit
  const editorSurfaceBg = darkPaper ? '#1A1A19' : (page?.paperColor ?? '#FDFCF9');
  useEffect(() => {
    setDocumentTopBarColor(editorSurfaceBg, darkPaper);
  }, [editorSurfaceBg, darkPaper]);

  useEffect(() => {
    return () => {
      applyStoredNotesTheme();
    };
  }, []);

  // Prune any empty placeholder text boxes when switching away from Text mode
  const prevToolRef = useRef<ToolKind>(activeTool);
  useEffect(() => {
    const prevTool = prevToolRef.current;
    prevToolRef.current = activeTool;
    if (prevTool === 'text' && activeTool !== 'text' && page) {
      const hasEmpty = page.textBoxes.some((tb) => tb.text.trim().length === 0);
      if (hasEmpty) {
        void updatePage({
          ...page,
          textBoxes: page.textBoxes.filter((tb) => tb.text.trim().length > 0),
        });
      }
    }
  }, [activeTool, page, updatePage]);
  const isSectionLocked = Boolean(section?.passwordHash && !unlockedSectionIds.has(section.id));

  const closeAllPopovers = useCallback(() => {
    setNbSwitcherOpen(false);
    setSecSwitcherOpen(false);
    setPageSwitcherOpen(false);
    setSidebarSecSwitcherOpen(false);
    setInsertOpen(false);
    setStudioOpen(false);
    setThicknessOpen(false);
    setToolSubmenu('none');
    setMoreOpen(false);
    setGoToOpen(false);
  }, []);

  const lastPreviewCaptureAtRef = useRef<number>(0);
  // Cross-device resume: remember (and sync) the page and place being read in this notebook.
  const recordVisitNow = useCallback(() => {
    const cur = pageRef.current;
    const vp = stageRef.current?.getViewport?.();
    if (!cur || !vp || !recordNotebookVisit) return;
    const safeScale = Math.max(0.1, vp.scale);
    recordNotebookVisit(cur.notebookId, {
      pageId: cur.id,
      tx: vp.tx,
      ty: vp.ty,
      scale: vp.scale,
      worldX: Math.max(0, -vp.tx / safeScale),
      worldY: Math.max(0, (76 - vp.ty) / safeScale),
    });
  }, [recordNotebookVisit]);

  const captureCurrentPreview = useCallback(() => {
    recordVisitNow();
    const curId = pageRef.current?.id;
    if (!curId) return;
    const dataUrl = stageRef.current?.captureViewportPreview();
    if (dataUrl) {
      lastPreviewCaptureAtRef.current = Date.now();
      void savePagePreview(curId, dataUrl);
    }
  }, [recordVisitNow]);

  // Leaving the app (switching device, locking the iPad) records the place straight away.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') recordVisitNow();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', recordVisitNow);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', recordVisitNow);
    };
  }, [recordVisitNow]);

  // Opening a page counts as a visit once the stage has restored its place.
  useEffect(() => {
    const id = window.setTimeout(recordVisitNow, 1200);
    return () => window.clearTimeout(id);
  }, [page?.id, recordVisitNow]);

  // Another device read further on this page since this device last had it open.
  const resumeViewport = useMemo(() => {
    const v = visitFromOtherDevice(notebook?.lastVisit);
    return v ? { pageId: v.pageId, worldY: v.worldY, scale: v.scale, at: v.at } : null;
  }, [notebook?.lastVisit]);

  const handleBackDashboard = useCallback(() => {
    captureCurrentPreview();
    onBackDashboard();
  }, [captureCurrentPreview, onBackDashboard]);

  const handleSelectPage = useCallback(
    (nextPageId: string) => {
      if (nextPageId !== pageRef.current?.id) {
        captureCurrentPreview();
      }
      onSelectPage(nextPageId);
    },
    [captureCurrentPreview, onSelectPage],
  );

  // Capture a live viewport preview lazily when idle (throttled to 6s debounce & 20s cooldown)
  useEffect(() => {
    if (!page?.id) return;
    const targetPageId = page.id;
    let idleId: number | null = null;
    const sinceLast = Date.now() - lastPreviewCaptureAtRef.current;
    const delayMs = Math.max(6000, 20_000 - sinceLast);
    const timer = window.setTimeout(() => {
      const runCapture = () => {
        const dataUrl = stageRef.current?.captureViewportPreview();
        if (dataUrl) {
          lastPreviewCaptureAtRef.current = Date.now();
          void savePagePreview(targetPageId, dataUrl);
        }
      };
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
      if (typeof ric === 'function') {
        idleId = ric(runCapture, { timeout: 2000 });
      } else {
        runCapture();
      }
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      if (idleId !== null) {
        (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(idleId);
      }
    };
  }, [page?.id, page?.updatedWallMs]);

  const hasOpenChromeRef = useRef(false);
  hasOpenChromeRef.current =
    nbSwitcherOpen ||
    secSwitcherOpen ||
    pageSwitcherOpen ||
    sidebarSecSwitcherOpen ||
    insertOpen ||
    studioOpen ||
    thicknessOpen ||
    toolSubmenu !== 'none' ||
    (!sidebarPinned && sidebarOpen) ||
    (!outlinePinned && outlineOpen);

  const handleCanvasInteractionStart = useCallback(() => {
    if (!hasOpenChromeRef.current) return;
    closeAllPopovers();
    if (!sidebarPinned) {
      setSidebarOpen(false);
    }
    if (!outlinePinned) {
      setOutlineOpen(false);
    }
  }, [closeAllPopovers, sidebarPinned, outlinePinned]);

  const lastPointerActivateTsRef = useRef(0);
  const activateOnPointerDown = useCallback(
    (e: React.PointerEvent, action: () => void) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      lastPointerActivateTsRef.current = performance.now();
      action();
    },
    [],
  );
  const shouldIgnoreClickAfterPointer = useCallback(
    () => performance.now() - lastPointerActivateTsRef.current < 400,
    [],
  );

  // Close any open dropdown/popover when clicking outside
  const anyPopoverOpen =
    nbSwitcherOpen ||
    secSwitcherOpen ||
    pageSwitcherOpen ||
    sidebarSecSwitcherOpen ||
    insertOpen ||
    studioOpen ||
    thicknessOpen ||
    moreOpen ||
    goToOpen ||
    toolSubmenu !== 'none';

  useEffect(() => {
    if (!anyPopoverOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-popover-root="true"], [data-modal-backdrop="true"]')) return;
      closeAllPopovers();
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [anyPopoverOpen, closeAllPopovers]);

  const toggleRuler = useCallback(() => {
    const center = stageRef.current?.getViewportCenterWorld() ?? { x: 480, y: 340 };
    setRuler((r) =>
      r.visible
        ? { ...r, visible: false }
        : {
            ...r,
            visible: true,
            cx: Math.round(center.x),
            cy: Math.round(center.y),
          },
    );
  }, []);

  const handleRetryServerConversion = useCallback(async () => {
    const current = pageRef.current;
    const fallback = current?.printouts.find((pr) => pr.conversionMode === 'client-fallback');
    if (!current || !fallback) return;
    const token = readNotesSetting(SETTING_NOTES_AUTH_TOKEN);
    if (!token) {
      setStatusBanner('Sign in with Google or a setup token before retrying server conversion.');
      return;
    }
    setRetryingConversion(true);
    try {
      const original = await loadBlobRecord(fallback.blobId);
      if (!original) {
        setStatusBanner('Original Office file is missing locally; cannot retry conversion.');
        return;
      }
      const { convertOfficeToCanonicalPdf } = await loadOfficeToPdf();
      const converted = await convertOfficeToCanonicalPdf(
        {
          name: fallback.fileName,
          bytes: original.bytes.slice(0) as ArrayBuffer,
        },
        { authToken: token },
      );
      if (!converted || converted.mode !== 'server') {
        setStatusBanner('Server conversion is unavailable. The on-device fallback PDF is unchanged.');
        return;
      }
      const { PDFDocument } = await import('pdf-lib');
      const newPageCount = (await PDFDocument.load(converted.bytes)).getPageCount();
      if (fallback.canonicalPdfBlobId) {
        const oldPdf = await loadBlobRecord(fallback.canonicalPdfBlobId);
        if (oldPdf) {
          const oldPageCount = (await PDFDocument.load(oldPdf.bytes)).getPageCount();
          if (oldPageCount !== newPageCount) {
            setStatusBanner(
              `Server PDF has ${newPageCount} pages vs ${oldPageCount} in the fallback; keeping the aligned fallback.`,
            );
            return;
          }
        }
      }
      const pdfCopy = new Uint8Array(converted.bytes.byteLength);
      pdfCopy.set(converted.bytes);
      const stored = await storeFileAsBlob(
        new File([pdfCopy.buffer as ArrayBuffer], `${fallback.fileName}.pdf`, {
          type: 'application/pdf',
        }),
      );
      const latest = pageRef.current ?? current;
      void updatePage({
        ...latest,
        printouts: latest.printouts.map((pr) =>
          pr.id === fallback.id
            ? {
                ...pr,
                canonicalPdfBlobId: stored.blobId,
                conversionMode: 'server' as const,
              }
            : pr,
        ),
      });
      setStatusBanner('Server conversion succeeded. The printout now uses the canonical PDF.');
      setTimeout(() => setStatusBanner(null), 2800);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setRetryingConversion(false);
    }
  }, [updatePage]);

  const handleInsertVectorShape = useCallback(
    (kind: VectorShapeKind) => {
      if (!page) return;
      const center = stageRef.current?.getViewportCenterWorld() ?? { x: 320, y: 260 };
      const countOffset = ((page.shapes?.length ?? 0) % 5) * 20;
      const item = createVectorShapeItem(
        kind,
        Math.max(40, Math.round(center.x - 80 + countOffset)),
        Math.max(40, Math.round(center.y - 60 + countOffset)),
        penColor,
      );
      mutatePage(
        {
          ...page,
          shapes: [...(page.shapes ?? []), item],
        },
        { undoable: true },
      );
      setSelectedVectorShapeId(item.id);
      setSelectedAccountingShapeId(null);
      setToolSubmenu('none');
    },
    [page, penColor, mutatePage],
  );

  const handleInsertAccountingShape = useCallback(
    (template: AccountingTemplateKind, at?: { clientX: number; clientY: number }) => {
      if (!page) return;
      let x: number;
      let y: number;
      const dropped = at ? stageRef.current?.clientToWorld(at.clientX, at.clientY) : undefined;
      if (dropped) {
        // Dropped from the tray: put the card's top-left just under the pointer.
        x = Math.round(dropped.x - 24);
        y = Math.max(0, Math.round(dropped.y - 18));
      } else {
        const center = stageRef.current?.getViewportCenterWorld() ?? { x: 320, y: 260 };
        const offset = ((page.accountingShapes?.length ?? 0) % 4) * 24;
        x = Math.max(40, Math.round(center.x - 260 + offset));
        y = Math.max(40, Math.round(center.y - 120 + offset));
      }
      const item =
        template === 't-keyboard'
          ? createTAccountShape(x, y, { titleInputMode: 'keyboard' })
          : template === 't-stylus'
            ? createTAccountShape(x, y, { titleInputMode: 'stylus-blank' })
            : template === 'spl'
              ? createSplShape(x, y)
              : createSofpShape(x, y);
      mutatePage(
        {
          ...page,
          accountingShapes: [...(page.accountingShapes ?? []), item],
        },
        { undoable: true },
      );
      setSelectedAccountingShapeId(item.id);
      setSelectedVectorShapeId(null);
      setToolSubmenu('none');
    },
    [page, mutatePage],
  );

  const handleInsertPrintout = async (file: File) => {
    if (!page) return;
    setStatusBanner(`Importing ${file.name}...`);
    try {
      const { blobId } = await storeFileAsBlob(file);
      const rawBytes = await file.arrayBuffer();
      const lowerName = file.name.toLowerCase();
      const kind: PrintoutPlacement['kind'] = lowerName.endsWith('.pptx')
        ? 'pptx'
        : lowerName.endsWith('.docx')
          ? 'docx'
          : lowerName.endsWith('.xlsx')
            ? 'xlsx'
            : lowerName.endsWith('.pdf')
              ? 'pdf'
              : 'image';

      const maxBoxBottom = page.textBoxes.reduce(
        (m, tb) => Math.max(m, tb.y + Math.max(48, tb.height)),
        24,
      );
      const maxPlacedBottom = placedPages.reduce((m, p) => Math.max(m, p.y + p.height), 24);
      const maxPrintoutBottom = page.printouts.reduce((m, p) => Math.max(m, p.y + 920), 24);
      const nextY = Math.max(48, maxBoxBottom + 36, maxPlacedBottom + 36, maxPrintoutBottom + 36);

      const printoutId = `pr_${Date.now().toString(36)}`;
      const printoutWidth = 760;
      let extractedText = '';
      let pageOffsets: number[] = [];
      let imageOnlyPages = 0;
      let docPageCount = 1;
      let canonicalPdfBlobId: string | undefined;
      let conversionMode: PrintoutPlacement['conversionMode'];
      let sourceImageInfo: SourceImageSpec[] | undefined;
      let pageTransforms: PagePrintoutTransform[] | undefined;
      let detectedSectionName: string | undefined;
      let sourceOneNoteBlobId: string | undefined;
      let hasFlattenedAnnotationsWarning = false;
      let extractedOutline: OutlineEntry[] = [];

      // Convert Office files first so layout, Contents, navigation and export all use the canonical PDF.
      let officeConversion: OfficeConversionResult | null = null;
      let layoutFile: File = file;
      if (kind === 'pptx' || kind === 'docx' || kind === 'xlsx') {
        const { convertOfficeToCanonicalPdf } = await loadOfficeToPdf();
        officeConversion = await convertOfficeToCanonicalPdf(
          { name: file.name, bytes: rawBytes },
          { authToken: readNotesSetting(SETTING_NOTES_AUTH_TOKEN) },
        );
        if (officeConversion) {
          const canonicalCopy = new Uint8Array(officeConversion.bytes.byteLength);
          canonicalCopy.set(officeConversion.bytes);
          layoutFile = new File([canonicalCopy.buffer as ArrayBuffer], `${file.name}.pdf`, {
            type: 'application/pdf',
          });
        }
      }

      const workerImport =
        kind === 'pdf'
          ? await (await import('../docs/pdfTaskWorkerClient')).analyzePdfImportInWorker({
              bytes: rawBytes,
              fileName: file.name,
              printoutId,
              nextY,
              printoutWidth,
              sectionName: section?.title,
              geminiApiKey: getStoredGeminiKey(),
            })
          : null;

      if (workerImport) {
        docPageCount = workerImport.docPageCount;
        extractedText = workerImport.extractedText;
        imageOnlyPages = workerImport.imageOnlyPages;
        sourceImageInfo = workerImport.sourceImageInfo;
        pageTransforms = workerImport.pageTransforms;
        extractedOutline = workerImport.extractedOutline;
      } else {
        const doc = await loadDocumentFromFile(layoutFile);
        extractedText = (await doc.extractAllText?.()) ?? '';
        let curOffset = nextY;
        for (let i = 0; i < doc.pageCount; i++) {
          pageOffsets.push(curOffset);
          const info = doc.getPageInfo(i);
          if (info.isImageOnly) imageOnlyPages++;
          const drawH = Math.round(info.height * (printoutWidth / Math.max(1, info.width)));
          curOffset += drawH + 36;
        }
        docPageCount = doc.pageCount;
        doc.dispose?.();
      }

      if (kind === 'pptx' || kind === 'docx' || kind === 'xlsx') {
        const canonicalPdfBytes = officeConversion?.bytes ?? null;
        conversionMode = officeConversion?.mode;
        if (canonicalPdfBytes) {
          const safePdfCopy = new Uint8Array(canonicalPdfBytes.byteLength);
          safePdfCopy.set(canonicalPdfBytes);
          const pdfFile = new File([safePdfCopy.buffer as ArrayBuffer], `${file.name}.pdf`, {
            type: 'application/pdf',
          });
          const storedPdf = await storeFileAsBlob(pdfFile);
          canonicalPdfBlobId = storedPdf.blobId;
        }
        // Contents priority: canonical-PDF bookmarks, then source outlines.
        if (canonicalPdfBytes) {
          extractedOutline = await extractPdfOutline(canonicalPdfBytes, {
            printoutId,
            pageOffsets,
            baseYOffset: nextY,
            bookmarksOnly: true,
          }).catch(() => []);
        }
        if (extractedOutline.length === 0) {
          if (kind === 'pptx') {
            extractedOutline = await extractPptxOutlineEntries(
              rawBytes,
              printoutId,
              pageOffsets,
            ).catch(() => []);
          } else if (kind === 'docx' && canonicalPdfBytes) {
            extractedOutline = await extractDocxOutlineEntries(rawBytes, canonicalPdfBytes, {
              printoutId,
              pageOffsets,
              baseYOffset: nextY,
            }).catch(() => []);
          }
          if (isNoisyOutline(extractedOutline)) extractedOutline = [];
        }
      } else if (kind === 'pdf') {
        if (!workerImport) {
          const [imgSpecs, detectedTransforms] = await Promise.all([
            inspectPdfPageImages(rawBytes).catch(() => undefined),
            detectPdfPagePrintoutRects(rawBytes, {
              printoutId,
              sectionName: section?.title,
              isOneNoteHint: /OneNote/i.test(file.name),
            }).catch(() => undefined),
          ]);
          const outline = await extractPdfOutline(rawBytes, {
            printoutId,
            pageOffsets,
            baseYOffset: nextY,
            geminiApiKey: getStoredGeminiKey(),
            cropRectsPt: detectedTransforms?.map((t) => t.rectPt),
          }).catch(() => []);
          sourceImageInfo = imgSpecs;
          pageTransforms = detectedTransforms;
          extractedOutline = outline;
        }

        const hasSubPageRects = Boolean(
          pageTransforms?.some((t) => t.detectionMethod === 'image-placement'),
        );
        const uniqueSections = Array.from(
          new Set((pageTransforms ?? []).map((t) => t.section).filter(Boolean)),
        );
        if (uniqueSections.length === 1) {
          detectedSectionName = uniqueSections[0];
        } else if (uniqueSections.length > 1) {
          detectedSectionName = uniqueSections[0];
        }

        const looksLikeOneNotePrintout =
          (/onenote|printout/i.test(file.name) && imageOnlyPages > 0) ||
          hasSubPageRects ||
          uniqueSections.length > 1;
        const mostlyImageOnly =
          docPageCount > 0 &&
          imageOnlyPages >= Math.ceil(docPageCount * 0.5) &&
          extractedText.trim().length < 40;
        if (looksLikeOneNotePrintout || mostlyImageOnly) {
          hasFlattenedAnnotationsWarning = true;
          sourceOneNoteBlobId = blobId;
        }
      }

      const placement: PrintoutPlacement = {
        id: printoutId,
        blobId,
        canonicalPdfBlobId,
        conversionMode,
        sourceOneNoteBlobId,
        fileName: file.name,
        kind,
        x: 32,
        y: nextY,
        width: printoutWidth,
        extractedText,
        sourceImageInfo,
        sectionName: detectedSectionName ?? section?.title,
        pageTransforms,
        hasFlattenedAnnotationsWarning,
      };

      const nextOutline =
        extractedOutline.length > 0
          ? [...(page.outline ?? []), ...extractedOutline]
          : page.outline;
      const visibleOutlineCount = getVisibleChapters(nextOutline ?? []).length;
      mutatePage(
        {
          ...page,
          printouts: [...page.printouts, placement],
          outline: nextOutline,
        },
        { undoable: true },
      );
      setTimeout(() => stageRef.current?.fitToWidth(), 180);
      if (hasFlattenedAnnotationsWarning) {
        setStatusBanner(
          `Inserted "${file.name}" — flattened image-only OneNote printout detected. Use Page Studio → Relink Original PDF to swap in the crisp source PDF.`,
        );
      } else {
        const fallbackNote = describeOfficeConversion(officeConversion);
        setStatusBanner(
          `Inserted "${file.name}"${fallbackNote}${visibleOutlineCount > 0 ? ` (${visibleOutlineCount} outline entries)` : ''}.`,
        );
        if (conversionMode !== 'client-fallback') {
          setTimeout(() => setStatusBanner(null), 2800);
        }
      }
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInsertImage = async (file: File) => {
    if (!page) return;
    const { blobId } = await storeFileAsBlob(file);
    const center = stageRef.current?.getViewportCenterWorld() ?? { x: 300, y: 250 };
    mutatePage(
      {
        ...page,
        images: [
          ...page.images,
          {
            id: `img_${Date.now().toString(36)}`,
            blobId,
            fileName: file.name,
            x: Math.max(32, Math.round(center.x - 180)),
            y: Math.max(32, Math.round(center.y - 130)),
            width: 360,
            height: 260,
          },
        ],
      },
      { undoable: true },
    );
  };

  const handleToggleAudioRecord = async () => {
    if (!page) return;
    if (recorderRef.current) {
      const { meta } = await recorderRef.current.stop();
      recorderRef.current = null;
      setRecordingClipId(null);
      setRecordingStartedAt(null);
      mutatePage({ ...page, audioClips: [...page.audioClips, meta] });
      setAudioStatus(`Saved ${Math.round(meta.durationMs / 1000)}s audio clip.`);
      return;
    }
    try {
      const rec = await startPageAudioRecording();
      recorderRef.current = rec;
      setRecordingClipId(rec.clipId);
      setRecordingStartedAt(rec.startedAt);
      setAudioStatus('Recording lecture audio (strokes sync automatically)...');
    } catch (err) {
      setAudioStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTapAudioStroke = useCallback(async (clipId: string, offsetMs: number) => {
    const cur = pageRef.current;
    if (!cur) return;
    const clip = cur.audioClips.find((c) => c.id === clipId);
    if (!clip) return;
    const url = await createAudioUrlForClip(clip.blobId);
    if (!url) return;
    if (!audioElRef.current) audioElRef.current = new Audio();
    audioElRef.current.src = url;
    audioElRef.current.currentTime = Math.max(0, offsetMs / 1000);
    await audioElRef.current.play();
    setAudioStatus(`Playing from ${Math.round(offsetMs / 1000)}s`);
  }, []);

  const handleStageTapAudioStroke = useCallback(
    (cid: string, off: number) => {
      void handleTapAudioStroke(cid, off);
    },
    [handleTapAudioStroke],
  );

  const handleSelectionChange = useCallback((ids: string[], tbIds?: string[]) => {
    setSelectedStrokeIds(ids);
    setSelectedTextBoxIds(tbIds ?? []);
  }, []);

  const handleTogglePenEraser = useCallback(() => {
    setActiveTool((t) =>
      t === 'eraser-stroke' || t === 'eraser-pixel' ? 'pen' : lastEraserMode,
    );
  }, [lastEraserMode]);

  const handleShapeSnapped = useCallback((shape: string) => {
    setStatusBanner(`${shape} · keep holding and drag to resize`);
    setTimeout(() => setStatusBanner(null), 1800);
  }, []);

  const handleExitTextTool = useCallback(() => setActiveTool('pen'), [setActiveTool]);

  // File the current page (e.g. a Quick Note) into another notebook's first section.
  const handleMovePageToNotebook = useCallback(
    async (targetNotebookId: string) => {
      const cur = pageRef.current;
      if (!cur || cur.notebookId === targetNotebookId) return;
      const targetNb = activeNotebooks.find((n) => n.id === targetNotebookId);
      if (!targetNb) return;
      let targetSec = sections
        .filter((s) => s.notebookId === targetNotebookId && !s.deleted)
        .sort((a, b) => a.order - b.order)[0];
      if (!targetSec) {
        targetSec = await createSection(targetNotebookId, 'General', targetNb.coverColor);
      }
      const destOrder = pages.filter((p) => p.sectionId === targetSec!.id && !p.deleted).length;
      mutatePage(
        {
          ...cur,
          notebookId: targetNotebookId,
          sectionId: targetSec.id,
          parentPageId: undefined,
          order: destOrder,
        },
        { undoable: true },
      );
      setStatusBanner(`Moved to ${targetNb.title} · ${targetSec.title}`);
      window.setTimeout(() => setStatusBanner(null), 2400);
    },
    [activeNotebooks, sections, pages, createSection, mutatePage],
  );

  const handleHandwritingConvert = async (mode: 'text' | 'math') => {
    if (!page) return;
    const targetStrokes =
      selectedStrokeIds.length > 0
        ? page.strokes.filter((s) => selectedStrokeIds.includes(s.id))
        : page.strokes;
    if (targetStrokes.length === 0) {
      setStatusBanner('Select or write strokes first.');
      return;
    }
    setOcrBusy(true);
    try {
      const text = await recognizeHandwritingWithGemini({
        strokes: targetStrokes,
        mode,
        apiKey: getStoredGeminiKey(),
      });
      const minX = Math.min(...targetStrokes.map((s) => s.bbox.minX));
      const minY = Math.min(...targetStrokes.map((s) => s.bbox.minY));
      const idSet = new Set(targetStrokes.map((s) => s.id));
      mutatePage(
        {
          ...page,
          strokes: page.strokes.filter((s) => !idSet.has(s.id)),
          textBoxes: [
            ...page.textBoxes,
            {
              id: `tb_ocr_${Date.now().toString(36)}`,
              x: minX,
              y: minY,
              width: 360,
              height: 80,
              text,
              fontFamily: mode === 'math' ? 'mono' : 'sans',
              fontSize: 16,
              bold: false,
              italic: false,
              underline: false,
              color: darkPaper ? '#f5f3ee' : '#141413',
              restorableStrokes: targetStrokes,
            },
          ],
          ocrText: `${page.ocrText}\n${text}`.trim(),
        },
        { undoable: true },
      );
      setSelectedStrokeIds([]);
      setStatusBanner(mode === 'math' ? 'Converted ink to math.' : 'Converted handwriting to text.');
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setOcrBusy(false);
    }
  };

  const pageIdActive = page?.id;
  useEffect(() => {
    if (!pageIdActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const curPage = pageRef.current;
      if (!curPage) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);

      if (e.key === 'Escape') {
        if (readerOpen) {
          setReaderOpen(false);
          return;
        }
        if (searchOverlayOpen) {
          setSearchOverlayOpen(false);
          return;
        }
        if (
          nbSwitcherOpen ||
          secSwitcherOpen ||
          pageSwitcherOpen ||
          sidebarSecSwitcherOpen ||
          insertOpen ||
          studioOpen ||
          thicknessOpen ||
          moreOpen ||
          goToOpen ||
          toolSubmenu !== 'none'
        ) {
          closeAllPopovers();
          return;
        }
        if (selectedVectorShapeId || selectedAccountingShapeId) {
          setSelectedVectorShapeId(null);
          setSelectedAccountingShapeId(null);
          return;
        }
        if (validSelectedStrokeIds.length > 0 || validSelectedTextBoxIds.length > 0) {
          e.preventDefault();
          setSelectedStrokeIds([]);
          setSelectedTextBoxIds([]);
          return;
        }
        if (fullscreen) {
          setFullscreen(false);
          return;
        }
        if (activeTool === 'text') {
          setActiveTool('pen');
        }
        return;
      }

      if (isTyping) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && key === 'g') {
        e.preventDefault();
        closeAllPopovers();
        setGoToDraft('');
        setGoToOpen(true);
        return;
      }
      if (!mod && e.key === '?') {
        e.preventDefault();
        onOpenCommandPalette('shortcuts');
        return;
      }
      if (mod && key === 'a') {
        e.preventDefault();
        setSelectedStrokeIds(curPage.strokes.map((s) => s.id));
        setSelectedTextBoxIds(curPage.textBoxes.map((tb) => tb.id));
        return;
      }
      if (mod && key === 'd' && selectedVectorShapeId) {
        e.preventDefault();
        const source = (curPage.shapes ?? []).find((sh) => sh.id === selectedVectorShapeId);
        if (!source) return;
        const copy = duplicateVectorShape(source);
        mutatePage({ ...curPage, shapes: [...(curPage.shapes ?? []), copy] }, { undoable: true });
        setSelectedVectorShapeId(copy.id);
        return;
      }
      if (
        selectedVectorShapeId &&
        !mod &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        const source = (curPage.shapes ?? []).find((sh) => sh.id === selectedVectorShapeId);
        if (source) {
          e.preventDefault();
          const step = e.shiftKey ? 20 : 2;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          const moved = translateVectorShape(source, dx, dy);
          mutatePage(
            { ...curPage, shapes: (curPage.shapes ?? []).map((sh) => (sh.id === moved.id ? moved : sh)) },
            { undoable: true },
          );
          return;
        }
      }
      if (mod && key === 'd') {
        e.preventDefault();
        if (validSelectedStrokeIds.length === 0 && validSelectedTextBoxIds.length === 0) return;
        const sSet = new Set(validSelectedStrokeIds);
        const tSet = new Set(validSelectedTextBoxIds);
        const { all, newIds } = duplicateSelectedStrokes(curPage.strokes, sSet);
        const dupBoxes = curPage.textBoxes
          .filter((tb) => tSet.has(tb.id))
          .map((tb) => ({
            ...tb,
            id: `tb_dup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            x: tb.x + 24,
            y: tb.y + 24,
          }));
        mutatePage(
          { ...curPage, strokes: all, textBoxes: [...curPage.textBoxes, ...dupBoxes] },
          { undoable: true },
        );
        setSelectedStrokeIds(newIds);
        setSelectedTextBoxIds(dupBoxes.map((b) => b.id));
        return;
      }
      if (mod && key === 'c') {
        if (validSelectedStrokeIds.length === 0 && validSelectedTextBoxIds.length === 0) return;
        e.preventDefault();
        const sSet = new Set(validSelectedStrokeIds);
        const tSet = new Set(validSelectedTextBoxIds);
        setClipboardStrokes(curPage.strokes.filter((s) => sSet.has(s.id)));
        setClipboardTextBoxes(curPage.textBoxes.filter((tb) => tSet.has(tb.id)));
        setStatusBanner('Copied selection to clipboard.');
        return;
      }
      if (mod && key === 'v') {
        if (clipboardStrokes.length === 0 && clipboardTextBoxes.length === 0) return;
        e.preventDefault();
        const pastedStrokes = translateStrokes(
          clipboardStrokes,
          new Set(clipboardStrokes.map((s) => s.id)),
          24,
          24,
        ).map((s) => ({
          ...s,
          id: `${s.id}_p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        }));
        const pastedBoxes = clipboardTextBoxes.map((tb) => ({
          ...tb,
          id: `tb_p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          x: tb.x + 24,
          y: tb.y + 24,
        }));
        mutatePage(
          {
            ...curPage,
            strokes: [...curPage.strokes, ...pastedStrokes],
            textBoxes: [...curPage.textBoxes, ...pastedBoxes],
          },
          { undoable: true },
        );
        setSelectedStrokeIds(pastedStrokes.map((s) => s.id));
        setSelectedTextBoxIds(pastedBoxes.map((b) => b.id));
        return;
      }
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        stageRef.current?.stepZoom(0.1);
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        stageRef.current?.stepZoom(-0.1);
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        stageRef.current?.resetZoom();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedVectorShapeId) {
          e.preventDefault();
          mutatePage(
            {
              ...curPage,
              shapes: (curPage.shapes ?? []).filter((sh) => sh.id !== selectedVectorShapeId),
            },
            { undoable: true },
          );
          setSelectedVectorShapeId(null);
          return;
        }
        if (selectedAccountingShapeId) {
          e.preventDefault();
          mutatePage(
            {
              ...curPage,
              accountingShapes: (curPage.accountingShapes ?? []).filter(
                (ac) => ac.id !== selectedAccountingShapeId,
              ),
            },
            { undoable: true },
          );
          setSelectedAccountingShapeId(null);
          return;
        }
        if (validSelectedStrokeIds.length > 0 || validSelectedTextBoxIds.length > 0) {
          e.preventDefault();
          const sSet = new Set(validSelectedStrokeIds);
          const tSet = new Set(validSelectedTextBoxIds);
          mutatePage(
            {
              ...curPage,
              strokes: curPage.strokes.filter((s) => !sSet.has(s.id)),
              textBoxes: curPage.textBoxes.filter((tb) => !tSet.has(tb.id)),
            },
            { undoable: true },
          );
          setSelectedStrokeIds([]);
          setSelectedTextBoxIds([]);
          return;
        }
      }
      if (
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight') &&
        (validSelectedStrokeIds.length > 0 || validSelectedTextBoxIds.length > 0)
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 20 : 4;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const sSet = new Set(validSelectedStrokeIds);
        const tSet = new Set(validSelectedTextBoxIds);
        mutatePage(
          {
            ...curPage,
            strokes: translateStrokes(curPage.strokes, sSet, dx, dy),
            textBoxes: curPage.textBoxes.map((tb) =>
              tSet.has(tb.id) ? { ...tb, x: tb.x + dx, y: tb.y + dy } : tb,
            ),
          },
          { undoable: true },
        );
        return;
      }

      // Slide / PDF page navigation (PageUp / PageDown / Home / End)
      if (
        (e.key === 'PageDown' || e.key === 'PageUp' || e.key === 'Home' || e.key === 'End') &&
        placedPages.length > 0
      ) {
        e.preventDefault();
        const sorted = [...placedPages].sort((a, b) => a.y - b.y);
        const curY = stageRef.current?.getCurrentWorldY() ?? 0;
        let curIdx = 0;
        for (let i = 0; i < sorted.length; i++) {
          if (sorted[i].y <= curY + 60) curIdx = i;
        }
        let targetIdx = curIdx;
        if (e.key === 'PageDown') targetIdx = Math.min(sorted.length - 1, curIdx + 1);
        else if (e.key === 'PageUp') targetIdx = Math.max(0, curIdx - 1);
        else if (e.key === 'Home') targetIdx = 0;
        else if (e.key === 'End') targetIdx = sorted.length - 1;
        stageRef.current?.scrollToWorldY(sorted[targetIdx].y);
        return;
      }

      if (!mod && !e.altKey) {
        if (key === 'v') setActiveTool('pan');
        else if (key === 'l') setActiveTool(lastLassoMode);
        else if (key === 'e') setActiveTool(lastEraserMode);
        else if (key === 'b') setActiveTool('pen');
        else if (key === 'h') setActiveTool('highlighter');
        else if (key === 't') setActiveTool('text');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    pageIdActive,
    readerOpen,
    nbSwitcherOpen,
    secSwitcherOpen,
    pageSwitcherOpen,
    sidebarSecSwitcherOpen,
    insertOpen,
    studioOpen,
    thicknessOpen,
    toolSubmenu,
    activeTool,
    lastEraserMode,
    lastLassoMode,
    validSelectedStrokeIds,
    validSelectedTextBoxIds,
    selectedVectorShapeId,
    selectedAccountingShapeId,
    clipboardStrokes,
    clipboardTextBoxes,
    placedPages,
    handleUndo,
    handleRedo,
    mutatePage,
    closeAllPopovers,
    searchOverlayOpen,
    moreOpen,
    goToOpen,
    fullscreen,
    onOpenCommandPalette,
  ]);

  // ---- Jumps remember where you were, so a Contents/search/go-to jump can be undone ----
  const jumpToWorldY = useCallback((y: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const from = stage.getCurrentWorldY();
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    if (Math.abs(y - from) > vh * 1.2) {
      const rects = stage.getPlacedPages();
      let label = 'previous spot';
      for (const r of rects) if (r.y <= from + 40) label = `p. ${r.pageIndex + 1}`;
      setJumpBack({ y: from, label });
    }
    stage.scrollToWorldY(y);
  }, []);

  useEffect(() => {
    if (!jumpBack) return;
    const t = window.setTimeout(() => setJumpBack(null), 12000);
    return () => window.clearTimeout(t);
  }, [jumpBack]);

  const jumpToPrintoutPage = useCallback(
    (printoutId: string, pageIndex: number) => {
      const rect = stageRef.current
        ?.getPlacedPages()
        .find((r) => r.printoutId === printoutId && r.pageIndex === pageIndex);
      if (rect) jumpToWorldY(rect.y - 12);
    },
    [jumpToWorldY],
  );

  // ---- Find in document: highlight hits on the stage and bring the active one on screen ----
  const handleSearchHits = useCallback((hits: EditorSearchHit[], activeIndex: number) => {
    const exact = hits.map((h, i) => ({ h, i })).filter(({ h }) => !h.approximate);
    const rects = exact.map(({ h }) => ({ x: h.x, y: h.y, width: h.width, height: h.height }));
    const active = exact.findIndex(({ i }) => i === activeIndex);
    stageRef.current?.setSearchHits(rects, active);
  }, []);
  const handleSearchJump = useCallback((rect: { x: number; y: number; width: number; height: number }) => {
    stageRef.current?.scrollToWorldRect(rect);
  }, []);
  const getSearchPlacedPages = useCallback(() => stageRef.current?.getPlacedPages() ?? [], []);
  const getSearchDocument = useCallback(
    (printoutId: string) => stageRef.current?.getPrintoutDocument(printoutId) ?? null,
    [],
  );
  const getSearchViewportWorldY = useCallback(() => stageRef.current?.getCurrentWorldY() ?? 0, []);
  const openSearchOverlay = useCallback(() => {
    closeAllPopovers();
    // Focus inside the tap so iOS raises the keyboard.
    flushSync(() => setSearchOverlayOpen(true));
    searchOverlayInputRef.current?.focus();
  }, [closeAllPopovers]);
  useEditorSearchOverlayShortcut(() => {
    closeAllPopovers();
    setSearchOverlayOpen(true);
  }, Boolean(page));
  useEffect(() => {
    if (!searchOverlayOpen) stageRef.current?.setSearchHits([], -1);
  }, [searchOverlayOpen]);

  // ---- Exports (moved here from the old share modal) ----
  const runExport = useCallback(async (label: string, make: () => Promise<File>) => {
    setMoreOpen(false);
    setStatusBanner(`${label}…`);
    try {
      const file = await make();
      downloadFile(file);
      setStatusBanner(`Saved ${file.name}`);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : String(err));
    }
    window.setTimeout(() => setStatusBanner(null), 3200);
  }, []);
  const exportPagePdf = useCallback(() => {
    if (!page) return;
    closeAllPopovers();
    sharePdf.share([page], safePdfName(page.title), 'download');
  }, [page, sharePdf, closeAllPopovers]);
  const exportNotebookPdf = useCallback(() => {
    if (!page) return;
    void runExport('Exporting notebook PDF', () =>
      exportNotebookPdfFile(selectNotebookPages(pages, page.notebookId), notebook?.title ?? 'Notebook'),
    );
  }, [page, pages, notebook, runExport]);
  const exportPng = useCallback(() => {
    if (page) void runExport('Rendering PNG', () => exportPngFile(page));
  }, [page, runExport]);
  const exportSvg = useCallback(() => {
    if (page) void runExport('Exporting SVG', () => exportSvgFile(page));
  }, [page, runExport]);
  const exportSlopcardsCsv = useCallback(() => {
    if (page) void runExport('Building SlopCards CSV', () => slopcardsCsvFile(page, notebook, section));
  }, [page, notebook, section, runExport]);
  const openSlopcardsModal = useCallback(
    (tab: 'flashcards' | 'tasks') => {
      closeAllPopovers();
      setExportModalTab(tab);
      setExportModalOpen(true);
    },
    [closeAllPopovers],
  );

  const searchCommands = useMemo<EditorSearchCommand[]>(
    () => [
      { id: 'export-pdf', label: 'Download page as PDF', keywords: ['export', 'pdf', 'download', 'save'], run: exportPagePdf },
      { id: 'laser', label: 'Laser pointer', keywords: ['present', 'point', 'pointer', 'teach', 'screen share'], run: () => setLaserOn((v) => !v) },
      { id: 'share-pdf', label: 'Share page as PDF', keywords: ['share', 'send', 'airdrop', 'mail'], run: () => { if (page) sharePdf.share([page], safePdfName(page.title)); } },
      { id: 'export-notebook', label: 'Download whole notebook as PDF', keywords: ['export', 'notebook', 'pdf'], run: exportNotebookPdf },
      { id: 'export-png', label: 'Export page as PNG (300 DPI)', keywords: ['png', 'image', 'picture'], run: exportPng },
      { id: 'export-svg', label: 'Export page as SVG', keywords: ['svg', 'vector'], run: exportSvg },
      { id: 'slopcards-csv', label: 'SlopCards CSV', keywords: ['csv', 'anki', 'flashcards', 'slopcards'], run: exportSlopcardsCsv },
      { id: 'flashcards', label: 'Make flashcards…', keywords: ['flashcards', 'slopcards', 'gemini', 'study'], run: () => openSlopcardsModal('flashcards') },
      { id: 'tasks', label: 'Send to-dos to Tasks…', keywords: ['tasks', 'todo', 'to-do'], run: () => openSlopcardsModal('tasks') },
      { id: 'go-to-page', label: 'Go to page…', hint: formatShortcut('G'), keywords: ['page', 'jump', 'goto'], run: () => { setGoToDraft(''); setGoToOpen(true); } },
      { id: 'contents', label: 'Show Contents', keywords: ['contents', 'outline', 'chapters', 'toc'], run: () => setOutlineOpen(true) },
      { id: 'fullscreen', label: 'Zen fullscreen', keywords: ['fullscreen', 'zen', 'focus'], run: () => setFullscreen(true) },
      { id: 'shortcuts', label: 'Keyboard shortcuts', hint: '?', keywords: ['keys', 'help', 'shortcuts'], run: () => onOpenCommandPalette('shortcuts') },
      { id: 'settings', label: 'Settings', keywords: ['settings', 'preferences', 'theme'], run: onOpenSettings },
    ],
    [page, sharePdf, exportPagePdf, exportNotebookPdf, exportPng, exportSvg, exportSlopcardsCsv, openSlopcardsModal, formatShortcut, onOpenCommandPalette, onOpenSettings],
  );

  // The share orb: native share sheet on iPad/iPhone, a download on PC.
  const handleShareClick = useCallback(() => {
    if (!page) return;
    closeAllPopovers();
    sharePdf.share([page], safePdfName(page.title));
  }, [page, sharePdf, closeAllPopovers]);
  const handleSharePointerDown = useCallback(() => {
    if (page) sharePdf.prewarm([page], safePdfName(page.title));
  }, [page, sharePdf]);
  const sharePdfReset = sharePdf.reset;
  useEffect(() => () => sharePdfReset(), [page?.id, sharePdfReset]);

  // Contents produced by an older detector are refreshed once, in idle time, against the live
  // layout. Manual bookmarks and other printouts' entries are never touched.
  const outlineRefreshRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!page || placedPages.length === 0) return;
    const todo = page.printouts.filter(
      (pr) => getOutlineRefreshPlan(pr) && !outlineRefreshRef.current.has(pr.id),
    );
    if (todo.length === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        for (const pr of todo) {
          if (cancelled) return;
          outlineRefreshRef.current.add(pr.id);
          const plan = getOutlineRefreshPlan(pr);
          if (!plan) continue;
          try {
            const rec = await loadBlobRecord(plan.blobId);
            if (!rec || cancelled) continue;
            const placed = stageRef.current?.getPlacedPages() ?? placedPages;
            const extracted = await reextractPrintoutOutline(rec.bytes, pr, placed, {
              geminiApiKey: getStoredGeminiKey(),
            });
            const latest = pageRef.current;
            if (cancelled || !latest || latest.id !== page.id) return;
            void updatePage({
              ...latest,
              outline:
                extracted.length > 0
                  ? mergeOutlineForPrintout(latest.outline, pr.id, extracted)
                  : latest.outline,
              printouts: latest.printouts.map((x) =>
                x.id === pr.id ? { ...x, outlineVersion: OUTLINE_ALGO_VERSION } : x,
              ),
            });
          } catch {
            // Keep the old Contents; try again next session.
          }
        }
      })();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [page?.id, page?.printouts.length, placedPages.length, updatePage]);

  if (!page) {
    return (
      <div className="lg-desk-bg flex h-[100dvh] items-center justify-center text-[var(--sn-ink)]">
        <button
          type="button"
          onClick={onBackDashboard}
          className="rounded-full bg-[var(--sn-active-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--sn-active-ink)]"
        >
          Back to Notebooks
        </button>
      </div>
    );
  }

  if (readerOpen) {
    return (
      <Suspense fallback={null}>
        <ImmersiveReaderModal open page={page} onClose={() => setReaderOpen(false)} />
      </Suspense>
    );
  }

  const nbSections = sections
    .filter((s) => s.notebookId === page.notebookId && !s.deleted)
    .sort((a, b) => a.order - b.order);
  const secPages = pages
    .filter((p) => p.sectionId === page.sectionId && !p.deleted)
    .sort((a, b) => a.order - b.order);

  const isLasso = activeTool === 'lasso-freeform' || activeTool === 'lasso-rect';
  const inkOrHighlighterSwatches =
    activeTool === 'highlighter' ? HIGHLIGHTER_COLORS : CURATED_INK_SWATCHES;

  const saveDotColor =
    saveState === 'saved' ? '#2E8B57' : saveState === 'saving' ? '#D97757' : '#8C8982';

  const hasSlides = page.printouts.some((pr) => pr.kind === 'pptx' || pr.kind === 'pdf');

  return (
    <div
      data-testid="editor-view"
      style={{
        backgroundColor: editorSurfaceBg,
        touchAction: 'none',
        overscrollBehavior: 'none',
      }}
      className="relative h-[100dvh] w-full overflow-hidden text-[var(--sn-ink)]"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files?.[0];
        if (f) void handleInsertPrintout(f);
      }}
    >
      {/* Full-Bleed Infinite Whiteboard Stage (Bottom-most interactive layer) */}
      <div ref={stageHostRef} className="absolute inset-0 z-0 flex">
        <LaserPointer active={laserOn} containerRef={stageHostRef} />
        {isSectionLocked ? (
          <div className="lg-desk-bg flex flex-1 flex-col items-center justify-center gap-4 p-6">
            <div className="lg-orb h-14 w-14 text-[var(--sn-accent)]">
              <Lock className="h-6 w-6" />
            </div>
            <p className="sn-serif text-xl font-medium">
              Section &ldquo;{section?.title}&rdquo; is locked
            </p>
            <button
              type="button"
              onClick={() => setLockModalOpen(true)}
              className="rounded-full bg-[var(--sn-active-bg)] px-6 py-2.5 text-xs font-semibold text-[var(--sn-active-ink)] shadow-lg"
            >
              Unlock Section
            </button>
          </div>
        ) : (
          <ContinuousPageStage
            ref={stageRef}
            page={page}
            activeTool={activeTool}
            activeColor={activeColor}
            activeSize={activeSize}
            activeOpacity={1}
            darkPaper={darkPaper}
            fingerDrawing={fingerDrawing}
            shapeSnapEnabled={shapeSnapEnabled}
            scribbleEraseEnabled={scribbleEraseEnabled}
            handwritingCleanup={handwritingCleanup}
            highlighterStraighten={highlighterStraighten}
            autoFadeChrome={autoFadeChrome}
            ruler={ruler}
            onRulerChange={setRuler}
            activeAudioClipId={recordingClipId}
            activeAudioStartedAt={recordingStartedAt}
            onTapAudioStroke={handleStageTapAudioStroke}
            selectedStrokeIds={validSelectedStrokeIds}
            selectedTextBoxIds={validSelectedTextBoxIds}
            onSelectionChange={handleSelectionChange}
            selectedVectorShapeId={selectedVectorShapeId}
            onSelectVectorShape={setSelectedVectorShapeId}
            selectedAccountingShapeId={selectedAccountingShapeId}
            onSelectAccountingShape={setSelectedAccountingShapeId}
            onPageMutate={mutatePage}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onZoomChange={setZoom}
            onTogglePenEraser={handleTogglePenEraser}
            onShapeSnapped={handleShapeSnapped}
            onExitTextTool={handleExitTextTool}
            onCanvasInteractionStart={handleCanvasInteractionStart}
            onPlacedPagesChange={setPlacedPages}
            onViewportSettled={captureCurrentPreview}
            resumeViewport={resumeViewport}
            onScrolledDownChange={setScrolledDown}
            onVisiblePageChange={setVisiblePage}
          />
        )}
      </div>

      {/* Top Floating HUD Row (Left Navigation Capsule + Right Utility Cluster) */}
      {!fullscreen && (
        <header
          style={{ touchAction: 'none', overscrollBehavior: 'none' }}
          className="sn-editor-chrome pointer-events-none fixed inset-x-0 z-40 flex items-start justify-between gap-2 px-3 sn-float-top sn-safe-x sm:px-4"
        >
          {/* Top-Left Navigation Capsule: Notebook / Section / Page dropdowns + Page rename */}
          <div
            data-popover-root="true"
            data-no-canvas-touch="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="lg-pill pointer-events-auto relative flex min-w-0 max-w-[68vw] shrink items-center gap-1 px-1.5 py-1.5 sm:max-w-[62vw] lg:max-w-[38vw] xl:max-w-[34vw]"
          >
            <button
              type="button"
              data-testid="btn-editor-back"
              onClick={handleBackDashboard}
              title="Back to Notebooks"
              aria-label="Back to Notebooks"
              className="lg-orb h-8 w-8 shrink-0 text-[var(--sn-ink)]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                closeAllPopovers();
                setSidebarOpen((s) => !s);
              }}
              title="Page overview"
              aria-label="Toggle page overview"
              className={`lg-orb h-8 w-8 shrink-0 ${
                sidebarOpen ? 'lg-orb-active' : 'text-[var(--sn-muted)]'
              }`}
            >
              <PanelLeft className="h-4 w-4" />
            </button>

            {/* Inline Notebook Switcher */}
            <div className="relative hidden sm:block">
              <button
                type="button"
                data-testid="editor-notebook-switcher"
                onClick={() => {
                  const next = !nbSwitcherOpen;
                  closeAllPopovers();
                  setNbSwitcherOpen(next);
                }}
                title="Switch notebook"
                className="inline-flex max-w-[140px] items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-[var(--sn-ink)] transition hover:bg-[var(--sn-surface-soft)]"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: notebook?.coverColor ?? 'var(--sn-accent)' }}
                />
                <span className="truncate">{notebook?.title ?? 'Notebook'}</span>
                <span className="text-[10px] text-[var(--sn-subtle)]">▾</span>
              </button>

              {nbSwitcherOpen && (
                <div
                  data-testid="editor-notebook-menu"
                  className="lg-surface-strong absolute left-0 top-11 z-50 w-60 rounded-[26px] p-2"
                >
                  <div className="px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                    Notebooks
                  </div>
                  <div className="max-h-64 space-y-0.5 overflow-y-auto sn-scrollbar-thin">
                    {activeNotebooks.map((nb) => (
                      <div key={nb.id} className="group/nbrow flex items-center gap-1">
                        <button
                          type="button"
                          data-testid={`switch-notebook-${nb.id}`}
                          data-current={nb.id === notebook?.id ? 'true' : undefined}
                          onClick={() => {
                            setNbSwitcherOpen(false);
                            onOpenNotebook(nb.id);
                          }}
                          className={`flex min-w-0 flex-1 items-center justify-between rounded-full px-3 py-2 text-left text-xs transition ${
                            nb.id === notebook?.id
                              ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                              : 'sn-menu-row text-[var(--sn-ink)]'
                          }`}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: nb.coverColor }}
                            />
                            <span className="truncate">{nb.title}</span>
                          </span>
                          {nb.folder && (
                            <span className="ml-2 shrink-0 text-[10px] opacity-70">{nb.folder}</span>
                          )}
                        </button>
                        {nb.id !== notebook?.id && (
                          <button
                            type="button"
                            data-testid={`move-page-to-notebook-${nb.id}`}
                            title={`Move this page to ${nb.title}`}
                            aria-label={`Move this page to ${nb.title}`}
                            onClick={() => {
                              setNbSwitcherOpen(false);
                              void handleMovePageToNotebook(nb.id);
                            }}
                            className="lg-orb h-7 w-7 shrink-0 text-[var(--sn-muted)] opacity-70 transition group-hover/nbrow:opacity-100 hover:text-[var(--sn-accent)]"
                          >
                            <FolderInput className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="px-3 pb-1 pt-1.5 text-[10px] leading-snug text-[var(--sn-subtle)]">
                    Tap a notebook to open it, or <FolderInput className="inline h-3 w-3" /> to move this page there.
                  </div>
                </div>
              )}
            </div>

            <span className="hidden text-xs text-[var(--sn-subtle)] sm:inline">/</span>

            {/* Inline Section Switcher */}
            <div className="relative hidden sm:block">
              <button
                type="button"
                data-testid="editor-section-switcher"
                onClick={() => {
                  const next = !secSwitcherOpen;
                  closeAllPopovers();
                  setSecSwitcherOpen(next);
                }}
                title="Switch section"
                className="inline-flex max-w-[130px] items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-[var(--sn-ink)] transition hover:bg-[var(--sn-surface-soft)]"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: section?.color ?? 'var(--sn-accent)' }}
                />
                <span className="truncate">{section?.title ?? 'Section'}</span>
                <ChevronDown className="h-3 w-3 shrink-0 text-[var(--sn-subtle)]" />
              </button>

              {secSwitcherOpen && (
                <div
                  data-testid="editor-section-menu"
                  className="lg-surface-strong absolute left-0 top-11 z-50 w-56 rounded-[26px] p-2"
                >
                  <div className="px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                    Sections
                  </div>
                  <div className="max-h-60 space-y-0.5 overflow-y-auto sn-scrollbar-thin">
                    {nbSections.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        data-testid={`switch-section-${s.id}`}
                        data-current={s.id === page.sectionId ? 'true' : undefined}
                        onClick={() => {
                          setSecSwitcherOpen(false);
                          const firstPage = pages.find((p) => p.sectionId === s.id && !p.deleted);
                          if (firstPage) onSelectPage(firstPage.id);
                          else void createPage(page.notebookId, s.id).then((np) => onSelectPage(np.id));
                        }}
                        className={`flex w-full items-center justify-between rounded-full px-3 py-2 text-left text-xs transition ${
                          s.id === page.sectionId
                            ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                            : 'sn-menu-row text-[var(--sn-ink)]'
                        }`}
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: s.color }}
                          />
                          <span className="truncate">{s.title}</span>
                        </span>
                        {s.passwordHash && <Lock className="ml-1.5 h-3 w-3 shrink-0 opacity-70" />}
                      </button>
                    ))}
                  </div>
                  <div className="my-1 h-px bg-[var(--sn-glass-border)]" />
                  <button
                    type="button"
                    data-testid="top-add-section"
                    onClick={() => {
                      setSecSwitcherOpen(false);
                      void createSection(page.notebookId, `Section ${nbSections.length + 1}`).then((ns) => {
                        void createPage(page.notebookId, ns.id).then((np) => onSelectPage(np.id));
                      });
                    }}
                    className="flex w-full items-center gap-2 rounded-full px-3 py-2 text-left text-xs font-medium text-[var(--sn-accent)] transition hover:bg-[var(--sn-accent-soft)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Section</span>
                  </button>
                </div>
              )}
            </div>

            <span className="hidden text-xs text-[var(--sn-subtle)] md:inline">/</span>

            {/* Inline Page Switcher + Edit Page Name */}
            <div className="relative hidden items-center gap-0.5 md:flex">
              {editingHeaderTitle ? (
                <input
                  value={headerTitleDraft}
                  onChange={(e) => setHeaderTitleDraft(e.target.value)}
                  onBlur={() => {
                    if (headerTitleDraft.trim()) void renamePage(page.id, headerTitleDraft);
                    setEditingHeaderTitle(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (headerTitleDraft.trim()) void renamePage(page.id, headerTitleDraft);
                      setEditingHeaderTitle(false);
                    } else if (e.key === 'Escape') {
                      setEditingHeaderTitle(false);
                    }
                  }}
                  autoFocus
                  className="lg-input w-40 rounded-full px-2.5 py-1 text-xs"
                />
              ) : (
                <button
                  type="button"
                  data-testid="editor-page-title"
                  onClick={() => {
                    const next = !pageSwitcherOpen;
                    closeAllPopovers();
                    setPageSwitcherOpen(next);
                  }}
                  onDoubleClick={() => {
                    closeAllPopovers();
                    setHeaderTitleDraft(page.title);
                    setEditingHeaderTitle(true);
                  }}
                  title="Switch page (double-click to rename)"
                  className="inline-flex max-w-[165px] items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-[var(--sn-muted)] transition hover:bg-[var(--sn-surface-soft)] hover:text-[var(--sn-ink)]"
                >
                  <span className="truncate">{page.title}</span>
                  <ChevronDown className="h-3 w-3 shrink-0 text-[var(--sn-subtle)]" />
                </button>
              )}

              {pageSwitcherOpen && (
                <div
                  data-testid="editor-page-menu"
                  className="lg-surface-strong absolute left-0 top-11 z-50 w-60 rounded-[26px] p-2"
                >
                  <div className="px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                    Pages
                  </div>
                  <div className="max-h-60 space-y-0.5 overflow-y-auto sn-scrollbar-thin">
                    {secPages.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`switch-page-${p.id}`}
                        data-current={p.id === page.id ? 'true' : undefined}
                        onClick={() => {
                          setPageSwitcherOpen(false);
                          onSelectPage(p.id);
                        }}
                        className={`flex w-full items-center justify-between rounded-full px-3 py-2 text-left text-xs transition ${
                          p.id === page.id
                            ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                            : 'sn-menu-row text-[var(--sn-ink)]'
                        }`}
                      >
                        <span className="truncate">{p.title}</span>
                      </button>
                    ))}
                  </div>
                  <div className="my-1 h-px bg-[var(--sn-glass-border)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setPageSwitcherOpen(false);
                      void createPage(page.notebookId, page.sectionId, `Page ${secPages.length + 1}`).then(
                        (np) => onSelectPage(np.id),
                      );
                    }}
                    className="flex w-full items-center gap-2 rounded-full px-3 py-2 text-left text-xs font-medium text-[var(--sn-accent)] transition hover:bg-[var(--sn-accent-soft)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Page</span>
                  </button>
                </div>
              )}
            </div>

            <span
              title={`Save status: ${saveState}`}
              className="mx-1 hidden h-2 w-2 shrink-0 rounded-full lg:inline-block"
              style={{ backgroundColor: saveDotColor }}
            />

          </div>

          {/* Integrated search: a real field in the top bar on iPad landscape and PC */}
          <div
            data-popover-root="true"
            data-no-canvas-touch="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="pointer-events-auto relative hidden min-w-[200px] flex-1 justify-center px-1 lg:flex"
          >
            <EditorSearchField
              variant="inline"
              page={page}
              getPlacedPages={getSearchPlacedPages}
              getDocument={getSearchDocument}
              getViewportWorldY={getSearchViewportWorldY}
              outline={getVisibleChapters(page.outline ?? [])}
              onJumpToOutline={(entry) =>
                jumpToWorldY(resolveOutlineEntryWorldY(entry, stageRef.current?.getPlacedPages() ?? placedPages))
              }
              commands={searchCommands}
              onHitsChange={handleSearchHits}
              onJump={handleSearchJump}
              onOpenPage={onSelectPage}
            />
          </div>

          {/* Top-Right Floating Utility Cluster */}
          <div
            data-popover-root="true"
            data-no-canvas-touch="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="pointer-events-auto relative flex shrink-0 items-center gap-1.5"
          >
            {/* Search orb for narrower screens (opens a full-width search sheet) */}
            <button
              type="button"
              data-testid="btn-editor-search"
              onClick={openSearchOverlay}
              title={`Search (${formatShortcut('F')})`}
              aria-label="Search"
              className="lg-orb h-10 w-10 text-[var(--sn-ink)] lg:hidden"
            >
              <Search className="h-4 w-4" />
            </button>
            {/* Contents & Outline Orb (Right Side) */}
            <button
              type="button"
              data-testid="btn-contents-outline"
              onClick={() => {
                closeAllPopovers();
                setOutlineOpen((o) => {
                  const next = !o;
                  if (next && page.outline?.length) {
                    const curY = stageRef.current?.getCurrentWorldY() ?? 0;
                    const match = findActiveOutlineEntry(
                      getVisibleChapters(page.outline),
                      curY,
                      stageRef.current?.getPlacedPages() ?? placedPages,
                    );
                    if (match) setActiveOutlineEntryId(match.id);
                  }
                  return next;
                });
              }}
              title="Document Contents & Outline"
              aria-label="Contents Outline"
              className={`lg-orb h-10 w-10 ${
                outlineOpen ? 'lg-orb-active' : 'text-[var(--sn-ink)]'
              }`}
            >
              <ListTree className="h-4 w-4" />
            </button>

            {/* Insert (+) Orb */}
            <button
              type="button"
              data-testid="btn-editor-insert-menu"
              onClick={() => {
                const next = !insertOpen;
                closeAllPopovers();
                setInsertOpen(next);
              }}
              title="Insert PDF, Image, Table, Audio or Tags"
              aria-label="Insert menu"
              className={`lg-orb h-10 w-10 ${
                insertOpen ? 'lg-orb-active' : 'text-[var(--sn-ink)]'
              }`}
            >
              <Plus className="h-4 w-4" />
            </button>

            {/* Studio / Paper Inspector Orb */}
            <button
              type="button"
              data-testid="btn-editor-studio-menu"
              onClick={() => {
                const next = !studioOpen;
                closeAllPopovers();
                setStudioOpen(next);
              }}
              title="Paper Template, Dark Paper, Relink PDF & Tools"
              aria-label="Paper & Studio Inspector"
              className={`lg-orb h-10 w-10 ${
                studioOpen ? 'lg-orb-active' : 'text-[var(--sn-ink)]'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            {/* Share: the system share sheet on iPad/iPhone, a PDF download on PC */}
            <button
              type="button"
              data-testid="btn-editor-share"
              onPointerDown={handleSharePointerDown}
              onClick={handleShareClick}
              title="Share as PDF"
              aria-label="Share as PDF"
              className={`lg-orb h-10 w-10 ${
                sharePdf.state.phase !== 'idle' ? 'lg-orb-active' : 'text-[var(--sn-ink)]'
              }`}
            >
              <ShareIcon className="h-4 w-4" />
            </button>

            {/* More: exports, SlopCards, page tools */}
            <button
              type="button"
              data-testid="btn-editor-more-menu"
              onClick={() => {
                const next = !moreOpen;
                closeAllPopovers();
                setMoreOpen(next);
              }}
              title="Export & more"
              aria-label="More"
              aria-expanded={moreOpen}
              className={`lg-orb h-10 w-10 ${moreOpen ? 'lg-orb-active' : 'text-[var(--sn-ink)]'}`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              title="Settings & Shortcuts"
              aria-label="Settings"
              className="lg-orb hidden h-10 w-10 text-[var(--sn-muted)] xl:inline-flex"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                closeAllPopovers();
                setFullscreen(true);
              }}
              title="Zen Fullscreen (Esc to leave)"
              aria-label="Fullscreen"
              className="lg-orb hidden h-10 w-10 text-[var(--sn-muted)] xl:inline-flex"
            >
              <Maximize2 className="h-4 w-4" />
            </button>

            <SharePdfPopover
              state={sharePdf.state}
              onShareNow={sharePdf.shareNow}
              onDownload={sharePdf.download}
              onCancel={sharePdf.dismiss}
              onMoreOptions={() => {
                sharePdf.dismiss();
                closeAllPopovers();
                setMoreOpen(true);
              }}
              className="absolute right-0 top-12 z-50"
            />

            {moreOpen && (
              <div
                data-testid="editor-more-popover"
                className="lg-surface-strong absolute right-0 top-12 z-50 max-h-[78dvh] w-[19rem] overflow-y-auto rounded-[26px] p-2 text-xs sn-scrollbar-thin xl:w-[34rem]"
              >
                <div className="xl:grid xl:grid-cols-2 xl:gap-x-2">
                  <div>
                    <div className="px-3 pb-1 pt-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                      Export
                    </div>
                    {[
                      { id: 'btn-export-page-pdf', icon: <Download className="h-3.5 w-3.5" />, label: 'Download PDF', hint: 'This page · vector, with bookmarks', run: exportPagePdf },
                      { id: 'btn-export-notebook-pdf', icon: <BookCopy className="h-3.5 w-3.5" />, label: 'Whole notebook PDF', hint: notebook?.title ?? 'All pages in this notebook', run: exportNotebookPdf },
                      { id: 'btn-export-png-300dpi', icon: <FileImage className="h-3.5 w-3.5" />, label: 'PNG image', hint: '300 DPI, for printing', run: exportPng },
                      { id: 'btn-export-svg', icon: <FileCode2 className="h-3.5 w-3.5" />, label: 'SVG vector', hint: 'Ink, shapes and text', run: exportSvg },
                    ].map((row) => (
                      <button
                        key={row.id}
                        type="button"
                        data-testid={row.id}
                        onClick={row.run}
                        className="sn-menu-row flex min-h-[44px] w-full items-center gap-3 rounded-[18px] px-3 py-2 text-left"
                      >
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--sn-surface-soft)] text-[var(--sn-accent)]">
                          {row.icon}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[13px] font-medium text-[var(--sn-ink)]">{row.label}</span>
                          <span className="block truncate text-[11px] text-[var(--sn-muted)]">{row.hint}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <div>
                    <div className="px-3 pb-1 pt-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                      Study
                    </div>
                    {[
                      { id: 'btn-more-flashcards', icon: <Sparkles className="h-3.5 w-3.5" />, label: 'Make flashcards…', hint: 'SlopCards · Gemini or CSV', run: () => openSlopcardsModal('flashcards') },
                      { id: 'btn-export-slopcards-csv', icon: <Table2 className="h-3.5 w-3.5" />, label: 'SlopCards CSV', hint: 'Download a deck file', run: exportSlopcardsCsv },
                      { id: 'btn-more-tasks', icon: <CheckSquare className="h-3.5 w-3.5" />, label: 'Send to-dos to Tasks…', hint: 'SlopCards Tasks', run: () => openSlopcardsModal('tasks') },
                      { id: 'btn-more-goto', icon: <Hash className="h-3.5 w-3.5" />, label: 'Go to page…', hint: formatShortcut('G'), run: () => { closeAllPopovers(); setGoToDraft(''); setGoToOpen(true); } },
                    ].map((row) => (
                      <button
                        key={row.id}
                        type="button"
                        data-testid={row.id}
                        onClick={row.run}
                        className="sn-menu-row flex min-h-[44px] w-full items-center gap-3 rounded-[18px] px-3 py-2 text-left"
                      >
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--sn-surface-soft)] text-[var(--sn-accent)]">
                          {row.icon}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[13px] font-medium text-[var(--sn-ink)]">{row.label}</span>
                          <span className="block truncate text-[11px] text-[var(--sn-muted)]">{row.hint}</span>
                        </span>
                      </button>
                    ))}
                    <div className="xl:hidden">
                      <div className="mx-3 my-1 h-px bg-[var(--sn-glass-border)]" />
                      <button
                        type="button"
                        onClick={() => {
                          closeAllPopovers();
                          onOpenSettings();
                        }}
                        className="sn-menu-row flex min-h-[44px] w-full items-center gap-3 rounded-[18px] px-3 py-2 text-left text-[13px] font-medium text-[var(--sn-ink)]"
                      >
                        <Settings className="h-4 w-4 text-[var(--sn-muted)]" /> Settings
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeAllPopovers();
                          setFullscreen(true);
                        }}
                        className="sn-menu-row flex min-h-[44px] w-full items-center gap-3 rounded-[18px] px-3 py-2 text-left text-[13px] font-medium text-[var(--sn-ink)]"
                      >
                        <Maximize2 className="h-4 w-4 text-[var(--sn-muted)]" /> Zen fullscreen
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Insert Liquid Glass Popover */}
            {insertOpen && (
              <div
                data-testid="editor-insert-popover"
                className="lg-surface-strong absolute right-0 top-12 z-50 w-72 rounded-[28px] p-3 text-xs"
              >
                <div className="mb-2 px-2 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                  Insert onto Page
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="btn-insert-pdf"
                    onClick={() => {
                      setInsertOpen(false);
                      docInputRef.current?.click();
                    }}
                    className="col-span-2 flex items-center gap-2.5 rounded-full bg-[var(--sn-accent-soft)] px-3 py-2 font-semibold text-[var(--sn-accent)] transition hover:opacity-90"
                  >
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--sn-accent)] text-white">
                      <FileUp className="h-3.5 w-3.5" />
                    </span>
                    PDF / Office Printout
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInsertOpen(false);
                      imgInputRef.current?.click();
                    }}
                    className="flex items-center gap-2 rounded-full px-2.5 py-2 text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft)]"
                  >
                    <ImageIcon className="h-3.5 w-3.5 text-[var(--sn-muted)]" /> Picture
                  </button>

                  <button
                    type="button"
                    data-testid="btn-insert-audio"
                    onClick={() => {
                      setInsertOpen(false);
                      void handleToggleAudioRecord();
                    }}
                    className={`flex items-center gap-2 rounded-full px-2.5 py-2 ${
                      recordingClipId
                        ? 'bg-rose-500 font-semibold text-white'
                        : 'text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft)]'
                    }`}
                  >
                    <Mic className="h-3.5 w-3.5" /> {recordingClipId ? 'Stop Audio' : 'Audio'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInsertOpen(false);
                      const center = stageRef.current?.getViewportCenterWorld() ?? { x: 256, y: 160 };
                      mutatePage(
                        {
                          ...page,
                          textBoxes: [
                            ...page.textBoxes,
                            {
                              id: `tb_${Date.now().toString(36)}`,
                              x: Math.max(32, Math.round(center.x - 160)),
                              y: Math.max(32, Math.round(center.y - 30)),
                              width: 320,
                              height: 60,
                              text: '',
                              fontFamily: 'sans',
                              fontSize: 15,
                              bold: false,
                              italic: false,
                              underline: false,
                              color: darkPaper ? '#f5f3ee' : '#141413',
                            },
                          ],
                        },
                        { undoable: true },
                      );
                    }}
                    className="flex items-center gap-2 rounded-full px-2.5 py-2 text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft)]"
                  >
                    <Type className="h-3.5 w-3.5 text-[var(--sn-muted)]" /> Text Box
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInsertOpen(false);
                      const center = stageRef.current?.getViewportCenterWorld() ?? { x: 246, y: 180 };
                      mutatePage(
                        {
                          ...page,
                          textBoxes: [
                            ...page.textBoxes,
                            {
                              id: `tb_chk_${Date.now().toString(36)}`,
                              x: Math.max(32, Math.round(center.x - 150)),
                              y: Math.max(32, Math.round(center.y - 22)),
                              width: 300,
                              height: 44,
                              text: 'To Do item',
                              fontFamily: 'sans',
                              fontSize: 15,
                              bold: false,
                              italic: false,
                              underline: false,
                              color: darkPaper ? '#f5f3ee' : '#141413',
                              isChecklist: true,
                              checked: false,
                              tag: 'todo',
                            },
                          ],
                        },
                        { undoable: true },
                      );
                    }}
                    className="flex items-center gap-2 rounded-full px-2.5 py-2 text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft)]"
                  >
                    <CheckSquare className="h-3.5 w-3.5 text-[var(--sn-muted)]" /> Checklist
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInsertOpen(false);
                      const center = stageRef.current?.getViewportCenterWorld() ?? { x: 300, y: 200 };
                      mutatePage(
                        {
                          ...page,
                          tables: [
                            ...page.tables,
                            {
                              id: `tbl_${Date.now().toString(36)}`,
                              x: Math.max(32, Math.round(center.x - 220)),
                              y: Math.max(32, Math.round(center.y - 45)),
                              width: 440,
                              colWidths: [145, 145, 145],
                              rows: [
                                ['Concept', 'Rule', 'Example'],
                                ['', '', ''],
                              ],
                            },
                          ],
                        },
                        { undoable: true },
                      );
                    }}
                    className="flex items-center gap-2 rounded-full px-2.5 py-2 text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft)]"
                  >
                    <Table2 className="h-3.5 w-3.5 text-[var(--sn-muted)]" /> Table
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInsertOpen(false);
                      onOpenClipper();
                    }}
                    className="flex items-center gap-2 rounded-full px-2.5 py-2 text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft)]"
                  >
                    <Globe className="h-3.5 w-3.5 text-[var(--sn-muted)]" /> Web Clip
                  </button>
                </div>

                <div className="my-2.5 h-px bg-[var(--sn-glass-border)]" />
                <div className="mb-1.5 flex items-center justify-between px-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                    Pin Tag
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setInsertOpen(false);
                      onOpenFindTags();
                    }}
                    className="text-[11px] font-medium text-[var(--sn-accent)] hover:underline"
                  >
                    Find Tags
                  </button>
                </div>
                <div className="flex flex-wrap gap-1 px-1">
                  {(['todo', 'important', 'question', 'definition'] as TagKind[]).map((tk) => (
                    <button
                      key={tk}
                      type="button"
                      onClick={() => {
                        setInsertOpen(false);
                        const center = stageRef.current?.getViewportCenterWorld() ?? { x: 200, y: 120 };
                        mutatePage(
                          {
                            ...page,
                            tags: [
                              ...page.tags,
                              {
                                id: `tag_${Date.now().toString(36)}`,
                                kind: tk,
                                label: tk === 'todo' ? 'Action item' : tk,
                                x: Math.max(32, Math.round(center.x - 60)),
                                y: Math.max(32, Math.round(center.y - 16 + (page.tags.length % 5) * 36)),
                              },
                            ],
                          },
                          { undoable: true },
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-1 text-[11px] capitalize text-[var(--sn-ink)] hover:bg-[var(--sn-accent-soft)] hover:text-[var(--sn-accent)]"
                    >
                      <Tag className="h-3 w-3 text-[var(--sn-accent)]" /> {tk}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Studio / Paper Inspector Liquid Glass Popover */}
            {studioOpen && (
              <div
                data-testid="editor-studio-popover"
                className="lg-surface-strong absolute right-0 top-12 z-50 max-h-[80dvh] w-80 overflow-y-auto rounded-[28px] p-4 text-xs sn-scrollbar-thin"
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="sn-serif text-base font-medium">Page Studio</span>
                  <NotesThemePicker
                    buttonClassName="lg-orb h-8 w-8"
                    testId="btn-editor-theme-picker"
                  />
                </div>

                {/* Paper Ruling */}
                <div className="mb-3 space-y-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                    Paper Ruling
                  </span>
                  <div className="grid grid-cols-4 gap-1 rounded-full bg-[var(--sn-surface-soft)] p-1">
                    {(['blank', 'lined', 'grid', 'dotted'] as PaperTemplate[]).map((tpl) => (
                      <button
                        key={tpl}
                        type="button"
                        onClick={() => mutatePage({ ...page, paperTemplate: tpl })}
                        className={`rounded-full py-1.5 text-[11px] font-medium capitalize transition ${
                          page.paperTemplate === tpl
                            ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                            : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                        }`}
                      >
                        {tpl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Paper Tone Swatches */}
                <div className="mb-3 space-y-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                    Paper Tone
                  </span>
                  <div className="flex items-center gap-2.5">
                    {PAPER_TONES.map((tone) => {
                      const active =
                        tone.dark === darkPaper &&
                        (tone.dark || page.paperColor === tone.color);
                      return (
                        <button
                          key={tone.label}
                          type="button"
                          data-testid={
                            tone.dark
                              ? 'toggle-dark-paper'
                              : `paper-tone-${tone.label.toLowerCase()}`
                          }
                          onClick={() => {
                            setDarkPaper(tone.dark);
                            if (!tone.dark) {
                              mutatePage({ ...page, paperColor: tone.color });
                            }
                          }}
                          title={tone.label}
                          className={`h-8 w-8 rounded-full border-2 transition ${
                            active
                              ? 'scale-110 border-[var(--sn-accent)] ring-2 ring-[var(--sn-accent)]/30'
                              : 'border-[var(--sn-glass-border-strong)]'
                          }`}
                          style={{
                            backgroundColor: tone.dark
                              ? '#1A1A19'
                              : tone.color ?? '#FDFCF9',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>

                {/* Page Size */}
                <div className="mb-3 space-y-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                    Page Format
                  </span>
                  <div className="grid grid-cols-4 gap-1 rounded-full bg-[var(--sn-surface-soft)] p-1">
                    {(['continuous', 'a4', 'a5', 'a6'] as PaperSize[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => mutatePage({ ...page, paperSize: sz })}
                        className={`rounded-full py-1.5 text-[11px] font-medium uppercase transition ${
                          page.paperSize === sz
                            ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                            : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                        }`}
                      >
                        {sz === 'continuous' ? 'Inf' : sz}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dedicated printout extension control */}
                <div className="mb-3 space-y-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                    Annotation space
                  </span>
                  <div className="grid grid-cols-4 gap-1 rounded-md bg-[var(--sn-surface-soft)] p-1">
                    {[
                      { label: 'None', value: 0 },
                      { label: 'S', value: 120 },
                      { label: 'M', value: 240 },
                      { label: 'L', value: 360 },
                    ].map((option) => {
                      const active =
                        page.printouts.length > 0 &&
                        page.printouts.every(
                          (pr) => (pr.annotationExtensionPt ?? 0) === option.value,
                        );
                      return (
                        <button
                          key={option.value}
                          type="button"
                          data-testid={`printout-extension-${option.value}`}
                          disabled={page.printouts.length === 0}
                          title="Extend the printout with matching notebook paper and ruling"
                          onClick={() =>
                            mutatePage({
                              ...page,
                              printouts: page.printouts.map((pr) => ({
                                ...pr,
                                annotationExtensionPt: option.value,
                              })),
                            })
                          }
                          className={`rounded-md py-1.5 text-[11px] font-medium transition disabled:opacity-40 ${
                            active
                              ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                              : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Compact Whiteboard Toggles */}
                <div className="mb-3 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShapeSnapEnabled((v) => !v)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-medium ${
                      shapeSnapEnabled
                        ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                        : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]'
                    }`}
                  >
                    Shape Snap: {shapeSnapEnabled ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-highlighter-straighten"
                    title="Hold the highlighter still to straighten it into a line"
                    onClick={() => setHighlighterStraighten((v) => !v)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-medium ${
                      highlighterStraighten
                        ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                        : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]'
                    }`}
                  >
                    Straight Highlight: {highlighterStraighten ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-auto-fade-chrome"
                    title="Fade the toolbars while you write"
                    onClick={() => setAutoFadeChrome((v) => !v)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-medium ${
                      autoFadeChrome
                        ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                        : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]'
                    }`}
                  >
                    Fade Toolbars: {autoFadeChrome ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setScribbleEraseEnabled((v) => !v)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-medium ${
                      scribbleEraseEnabled
                        ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                        : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]'
                    }`}
                  >
                    Scribble Erase: {scribbleEraseEnabled ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setHandwritingCleanup((v) => !v)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-medium ${
                      handwritingCleanup
                        ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                        : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]'
                    }`}
                  >
                    Cleanup: {handwritingCleanup ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFingerDrawing((f) => !f)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-medium ${
                      fingerDrawing
                        ? 'bg-[var(--sn-accent)] text-white'
                        : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]'
                    }`}
                  >
                    {fingerDrawing ? 'Finger Draw' : 'Palm Reject'}
                  </button>
                  <button
                    type="button"
                    onClick={toggleRuler}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-medium ${
                      ruler.visible
                        ? 'bg-[var(--sn-accent)] text-white'
                        : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]'
                    }`}
                  >
                    Ruler
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioOpen(false);
                      onOpenTodos();
                    }}
                    className="rounded-full bg-[var(--sn-surface-soft)] px-3 py-1.5 text-[11px] font-medium text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
                  >
                    To-Do List
                  </button>
                </div>

                <div className="my-2.5 h-px bg-[var(--sn-glass-border)]" />

                {/* Document & Study Actions */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="btn-relink-original-pdf"
                    disabled={page.printouts.length === 0}
                    onClick={() => {
                      setStudioOpen(false);
                      setRelinkModalOpen(true);
                    }}
                    className="col-span-2 flex items-center justify-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] px-3 py-2 font-medium text-[var(--sn-ink)] hover:bg-[var(--sn-accent-soft)] hover:text-[var(--sn-accent)] disabled:opacity-40"
                  >
                    <Link2 className="h-3.5 w-3.5 text-[var(--sn-accent)]" /> Relink / Replace Original PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioOpen(false);
                      setReaderOpen(true);
                    }}
                    className="flex items-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] px-3 py-2 hover:bg-[var(--sn-surface-soft-hover)]"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-[var(--sn-accent)]" /> Reading Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioOpen(false);
                      setExportModalTab('flashcards');
                      setExportModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 rounded-full bg-[var(--sn-accent-soft)] px-3 py-2 font-medium text-[var(--sn-accent)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> To SlopCards
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioOpen(false);
                      setExportModalTab('tasks');
                      setExportModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] px-3 py-2 hover:bg-[var(--sn-surface-soft-hover)]"
                  >
                    <CheckSquare className="h-3.5 w-3.5" /> To Tasks
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioOpen(false);
                      setVersionModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] px-3 py-2 hover:bg-[var(--sn-surface-soft-hover)]"
                  >
                    <History className="h-3.5 w-3.5" /> Versions
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioOpen(false);
                      setLockModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] px-3 py-2 hover:bg-[var(--sn-surface-soft-hover)]"
                  >
                    <Lock className="h-3.5 w-3.5" /> Lock Section
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void savePageAsTemplate(page, `${page.title} Template`);
                      setStudioOpen(false);
                      setStatusBanner('Saved page as custom template.');
                      setTimeout(() => setStatusBanner(null), 2000);
                    }}
                    className="flex items-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] px-3 py-2 hover:bg-[var(--sn-surface-soft-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Save Template
                  </button>
                </div>

                <div className="mt-3 text-center font-mono text-[10px] text-[var(--sn-subtle)]">
                  SlopNotes v{SLOPNOTES_APP_VERSION}
                </div>
              </div>
            )}
          </div>
        </header>
      )}

      {/* Exit Zen Fullscreen Orb */}
      {fullscreen && (
        <button
          type="button"
          onClick={() => setFullscreen(false)}
          className="lg-orb fixed right-4 z-50 h-10 w-10 text-[var(--sn-ink)] sn-float-top"
          aria-label="Exit Fullscreen"
          title="Exit Fullscreen"
        >
          <Minimize2 className="h-4 w-4" />
        </button>
      )}

      {/* Floating Contextual Pills (Status / Audio / Lasso / Paste) */}
      <div className="pointer-events-none fixed inset-x-0 z-40 flex flex-col items-center gap-2 px-3 sn-float-below-top">
        {(statusBanner || audioStatus) && (
          <div className="lg-surface-strong pointer-events-auto flex items-center gap-3 rounded-full px-4 py-1.5 text-xs text-[var(--sn-ink)]">
            {recordingClipId && (
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500" />
            )}
            <span>{statusBanner ?? audioStatus}</span>
            {fallbackPrintout && !retryingConversion && (
              <button
                type="button"
                onClick={() => void handleRetryServerConversion()}
                className="rounded-full border border-[var(--sn-glass-border-strong)] px-2 py-0.5 text-[11px] font-semibold text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft-hover)]"
              >
                Retry server conversion
              </button>
            )}
            {fallbackPrintout && retryingConversion && (
              <span className="text-[11px] text-[var(--sn-muted)]">Retrying...</span>
            )}
            {recordingClipId && (
              <button
                type="button"
                onClick={() => void handleToggleAudioRecord()}
                className="rounded-full bg-rose-500 px-2.5 py-0.5 text-[11px] font-semibold text-white"
              >
                Stop
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setStatusBanner(null);
                setAudioStatus(null);
              }}
              className="text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
            >
              Dismiss
            </button>
          </div>
        )}

        {(validSelectedStrokeIds.length > 0 || validSelectedTextBoxIds.length > 0) && (
          <div
            data-testid="lasso-action-bar"
            className="lg-surface-strong pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs"
          >
            <span
              data-testid="lasso-selection-count"
              className="sn-tabular px-2 font-mono text-[11px] font-semibold text-[var(--sn-accent)]"
            >
              {validSelectedStrokeIds.length + validSelectedTextBoxIds.length} selected
            </span>
            {CURATED_INK_SWATCHES.slice(0, 5).map((s) => (
              <button
                key={`recolor_${s.hex}`}
                type="button"
                data-testid={`lasso-recolor-${s.label.toLowerCase()}`}
                title={`Recolour selection to ${s.label}`}
                onClick={() => {
                  setActiveColor(s.hex);
                  const set = new Set(validSelectedStrokeIds);
                  mutatePage(
                    { ...page, strokes: recolorSelectedStrokes(page.strokes, set, s.hex) },
                    { undoable: true },
                  );
                }}
                className="h-4 w-4 rounded-full border border-white/60 transition hover:scale-110"
                style={{ backgroundColor: s.hex }}
              />
            ))}
            <button
              type="button"
              title={`Duplicate selection (${formatShortcut('D')})`}
              onClick={() => {
                const set = new Set(validSelectedStrokeIds);
                const { all, newIds } = duplicateSelectedStrokes(page.strokes, set);
                mutatePage({ ...page, strokes: all }, { undoable: true });
                setSelectedStrokeIds(newIds);
              }}
              className="rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-1 hover:bg-[var(--sn-surface-soft-hover)]"
            >
              Duplicate
            </button>
            <button
              type="button"
              title={`Copy selection (${formatShortcut('C')})`}
              onClick={() => {
                const sSet = new Set(validSelectedStrokeIds);
                const tSet = new Set(validSelectedTextBoxIds);
                setClipboardStrokes(page.strokes.filter((s) => sSet.has(s.id)));
                setClipboardTextBoxes(page.textBoxes.filter((tb) => tSet.has(tb.id)));
                setStatusBanner('Copied selection to clipboard.');
              }}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-1 hover:bg-[var(--sn-surface-soft-hover)]"
            >
              <Copy className="h-3 w-3" /> Copy
            </button>
            <button
              type="button"
              data-testid="lasso-recolor-btn"
              onClick={() => {
                const set = new Set(validSelectedStrokeIds);
                mutatePage(
                  { ...page, strokes: recolorSelectedStrokes(page.strokes, set, activeColor) },
                  { undoable: true },
                );
              }}
              className="rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-1 hover:bg-[var(--sn-surface-soft-hover)]"
            >
              Recolour
            </button>
            {validSelectedStrokeIds.length > 0 && (
              <button
                type="button"
                data-testid="lasso-tidy-btn"
                title="Tidy handwriting: smooth tremor, straighten lines and trim Pencil hooks"
                onClick={() => {
                  const set = new Set(validSelectedStrokeIds);
                  const rects = stageRef.current?.getPlacedPages() ?? [];
                  let changed = 0;
                  const strokes = page.strokes.map((st) => {
                    if (!set.has(st.id)) return st;
                    const next = tidyStroke(st, rects, zoom);
                    if (next !== st) changed++;
                    return next;
                  });
                  if (changed === 0) {
                    setStatusBanner('Nothing to tidy: highlighter and snapped shapes are left as drawn.');
                    return;
                  }
                  mutatePage({ ...page, strokes }, { undoable: true });
                  setStatusBanner(`Tidied ${changed} stroke${changed === 1 ? '' : 's'}.`);
                  window.setTimeout(() => setStatusBanner(null), 2000);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--sn-accent-soft)] px-2.5 py-1 font-semibold text-[var(--sn-accent)] hover:brightness-95"
              >
                <Wand2 className="h-3 w-3" /> Tidy
              </button>
            )}
            <button
              type="button"
              disabled={ocrBusy}
              onClick={() => void handleHandwritingConvert('text')}
              className="rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-1 hover:bg-[var(--sn-surface-soft-hover)]"
            >
              {ocrBusy ? '...' : '→Text'}
            </button>
            <button
              type="button"
              disabled={ocrBusy}
              onClick={() => void handleHandwritingConvert('math')}
              className="rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-1 hover:bg-[var(--sn-surface-soft-hover)]"
            >
              {ocrBusy ? '...' : '→Math'}
            </button>
            <button
              type="button"
              data-testid="lasso-delete-btn"
              title="Delete selection (Del / Backspace)"
              onClick={() => {
                const sSet = new Set(validSelectedStrokeIds);
                const tSet = new Set(validSelectedTextBoxIds);
                mutatePage(
                  {
                    ...page,
                    strokes: page.strokes.filter((s) => !sSet.has(s.id)),
                    textBoxes: page.textBoxes.filter((tb) => !tSet.has(tb.id)),
                  },
                  { undoable: true },
                );
                setSelectedStrokeIds([]);
                setSelectedTextBoxIds([]);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-rose-500 hover:bg-rose-500/25"
            >
              <Trash2 className="h-3 w-3" /> Delete
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedStrokeIds([]);
                setSelectedTextBoxIds([]);
              }}
              className="rounded-full px-2.5 py-1 text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
            >
              Done
            </button>
          </div>
        )}

        {(clipboardStrokes.length > 0 || clipboardTextBoxes.length > 0) &&
          validSelectedStrokeIds.length === 0 &&
          validSelectedTextBoxIds.length === 0 && (
            <button
              type="button"
              data-testid="btn-paste-selection"
              onClick={() => {
                const pasted = translateStrokes(
                  clipboardStrokes,
                  new Set(clipboardStrokes.map((s) => s.id)),
                  24,
                  24,
                ).map((s) => ({
                  ...s,
                  id: `${s.id}_p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                }));
                const pastedBoxes = clipboardTextBoxes.map((tb) => ({
                  ...tb,
                  id: `tb_p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                  x: tb.x + 24,
                  y: tb.y + 24,
                }));
                mutatePage(
                  {
                    ...page,
                    strokes: [...page.strokes, ...pasted],
                    textBoxes: [...page.textBoxes, ...pastedBoxes],
                  },
                  { undoable: true },
                );
                setSelectedStrokeIds(pasted.map((s) => s.id));
                setSelectedTextBoxIds(pastedBoxes.map((b) => b.id));
              }}
              className="pointer-events-auto rounded-full bg-[var(--sn-active-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--sn-active-ink)] shadow-lg"
            >
              Paste {clipboardStrokes.length + clipboardTextBoxes.length} Item(s) Here
            </button>
          )}
      </div>

      {/* Subtle edge tab to reveal the Overview drawer (click only: no hover-open, so Pencil hover never pops it) */}
      {!sidebarOpen && !fullscreen && (
        <button
          type="button"
          data-testid="sidebar-edge-tab"
          onClick={() => setSidebarOpen(true)}
          title="Page overview"
          aria-label="Open page overview"
          className="lg-pill fixed left-1.5 top-1/2 z-30 flex h-14 w-[18px] -translate-y-1/2 items-center justify-center text-[var(--sn-muted)] opacity-60 transition hover:w-6 hover:opacity-100"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Page Overview drawer: a visual map of the section, not a second copy of the top-bar switchers */}
      {sidebarOpen && !fullscreen && !sidebarPinned && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-20"
          aria-hidden="true"
        />
      )}
      {!fullscreen && (
        <aside
          data-testid="editor-pages-drawer"
          data-popover-root="true"
          data-no-canvas-touch="true"
          onPointerDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          aria-hidden={!sidebarOpen}
          style={{ touchAction: 'pan-y', overscrollBehavior: 'contain' }}
          className={`lg-surface-strong fixed bottom-24 left-3 z-30 flex w-[300px] flex-col overflow-hidden rounded-[32px] p-3 text-xs transition-all duration-200 ease-out sn-float-drawer ${
            sidebarOpen
              ? 'visible translate-x-0 opacity-100'
              : 'pointer-events-none invisible -translate-x-[330px] opacity-0'
          }`}
        >
          {/* Header: Pages | Contents segmented pill + pin + close */}
          <div className="mb-3 flex items-center gap-1.5">
            <div className="lg-input flex flex-1 items-center gap-0.5 rounded-full p-0.5">
              <button
                type="button"
                className="flex-1 rounded-full bg-[var(--sn-active-bg)] px-3 py-1.5 text-[11px] font-semibold text-[var(--sn-active-ink)]"
              >
                Pages
              </button>
              <button
                type="button"
                data-testid="sidebar-open-contents"
                onClick={() => {
                  setSidebarOpen(false);
                  setOutlineOpen(true);
                }}
                className="flex-1 rounded-full px-3 py-1.5 text-[11px] font-medium text-[var(--sn-muted)] transition hover:text-[var(--sn-ink)]"
              >
                Contents
              </button>
            </div>
            <button
              type="button"
              data-testid="btn-pin-sidebar"
              onClick={() => setSidebarPinned((p) => !p)}
              title={sidebarPinned ? 'Unpin (hide while writing)' : 'Keep open'}
              aria-label={sidebarPinned ? 'Unpin overview' : 'Pin overview'}
              className={`lg-orb h-8 w-8 shrink-0 ${
                sidebarPinned ? 'lg-orb-active' : 'text-[var(--sn-muted)]'
              }`}
            >
              {sidebarPinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              title="Close overview"
              aria-label="Close overview"
              className="lg-orb h-8 w-8 shrink-0 text-[var(--sn-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Section chips (scrollable) */}
          <div className="-mx-1 mb-2.5 flex items-center gap-1.5 overflow-x-auto px-1 pb-1 sn-scrollbar-thin">
            {nbSections.map((s) => {
              const active = s.id === page.sectionId;
              if (renamingTarget?.kind === 'section' && renamingTarget.id === s.id) {
                return (
                  <input
                    key={s.id}
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => {
                      if (renameDraft.trim()) void renameSection(s.id, renameDraft);
                      setRenamingTarget(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (renameDraft.trim()) void renameSection(s.id, renameDraft);
                        setRenamingTarget(null);
                      } else if (e.key === 'Escape') {
                        setRenamingTarget(null);
                      }
                    }}
                    autoFocus
                    className="lg-input w-28 shrink-0 rounded-full px-2.5 py-1 text-[11px]"
                  />
                );
              }
              return (
                <button
                  key={s.id}
                  type="button"
                  data-testid={`sidebar-section-chip-${s.id}`}
                  title="Tap to open · double-tap to rename"
                  onClick={() => {
                    if (active) return;
                    const firstPage = pages.find((p) => p.sectionId === s.id && !p.deleted);
                    if (firstPage) onSelectPage(firstPage.id);
                    else void createPage(page.notebookId, s.id).then((np) => onSelectPage(np.id));
                  }}
                  onDoubleClick={() => {
                    setRenamingTarget({ kind: 'section', id: s.id });
                    setRenameDraft(s.title);
                  }}
                  className={`inline-flex max-w-[150px] shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] transition ${
                    active
                      ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                      : 'bg-[var(--sn-surface-soft)] font-medium text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft-hover)]'
                  }`}
                >
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                  <span className="truncate">{s.title}</span>
                  {s.passwordHash && <Lock className="h-2.5 w-2.5 shrink-0 opacity-70" />}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="sidebar-add-section"
              title="New section"
              aria-label="New section"
              onClick={() => {
                void createSection(page.notebookId, `Section ${nbSections.length + 1}`).then((ns) => {
                  void createPage(page.notebookId, ns.id).then((np) => onSelectPage(np.id));
                });
              }}
              className="lg-orb h-7 w-7 shrink-0 text-[var(--sn-accent)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mb-1.5 flex items-baseline justify-between px-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
              {secPages.length} {secPages.length === 1 ? 'page' : 'pages'}
            </span>
            <span className="text-[10px] text-[var(--sn-subtle)]">Double-tap a title to rename</span>
          </div>

          {/* Visual thumbnail grid (mounted only while open so thumbnails cost nothing while writing) */}
          <div className="-mx-1 flex-1 overflow-y-auto px-1 py-0.5 sn-scrollbar-thin">
            <div className="grid grid-cols-2 gap-2">
              {sidebarOpen &&
                secPages.map((p) => {
                  const isRenaming = renamingTarget?.kind === 'page' && renamingTarget.id === p.id;
                  const active = p.id === page.id;
                  return (
                    <div
                      key={p.id}
                      className={`group relative flex flex-col gap-1.5 rounded-[22px] p-1.5 transition ${
                        active
                          ? 'bg-[var(--sn-accent-soft)] ring-1 ring-[var(--sn-accent)]/50'
                          : 'hover:bg-[var(--sn-surface-soft)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectPage(p.id)}
                        aria-label={`Open ${p.title}`}
                        className="block w-full overflow-hidden rounded-[16px]"
                      >
                        <PageThumbnail
                          page={p}
                          darkMode={darkPaper}
                          className="aspect-[3/4] w-full rounded-[16px]"
                        />
                      </button>
                      {isRenaming ? (
                        <input
                          data-testid={`sidebar-rename-input-${p.id}`}
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => {
                            if (renameDraft.trim()) void renamePage(p.id, renameDraft);
                            setRenamingTarget(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              if (renameDraft.trim()) void renamePage(p.id, renameDraft);
                              setRenamingTarget(null);
                            } else if (e.key === 'Escape') {
                              setRenamingTarget(null);
                            }
                          }}
                          autoFocus
                          className="lg-input w-full rounded-full px-2.5 py-1 text-[11px]"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSelectPage(p.id)}
                          onDoubleClick={() => {
                            setRenamingTarget({ kind: 'page', id: p.id });
                            setRenameDraft(p.title);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setRenamingTarget({ kind: 'page', id: p.id });
                            setRenameDraft(p.title);
                          }}
                          className={`truncate px-1 text-left text-[11px] text-[var(--sn-ink)] ${
                            p.parentPageId ? 'pl-3' : ''
                          } ${active ? 'font-semibold' : 'font-medium'}`}
                        >
                          {p.title}
                        </button>
                      )}
                      <div className="absolute right-2.5 top-2.5 flex gap-1 opacity-0 transition group-hover:opacity-100 sn-touch-visible">
                        <button
                          type="button"
                          data-testid={`sidebar-rename-page-${p.id}`}
                          title="Rename page"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenamingTarget({ kind: 'page', id: p.id });
                            setRenameDraft(p.title);
                          }}
                          className="lg-orb h-6 w-6 text-[var(--sn-muted)]"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                        <button
                          type="button"
                          title="Move page to Recycle Bin"
                          aria-label="Move page to Recycle Bin"
                          onClick={(e) => {
                            e.stopPropagation();
                            const fallback =
                              secPages.find((sp) => sp.id !== p.id) ??
                              activePages.find(
                                (ap) => ap.notebookId === page.notebookId && ap.id !== p.id,
                              );
                            void deletePage(p.id);
                            if (p.id === page.id) {
                              if (fallback) handleSelectPage(fallback.id);
                              else handleBackDashboard();
                            }
                          }}
                          className="lg-orb h-6 w-6 text-[var(--sn-muted)] hover:text-rose-500"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          <button
            type="button"
            data-testid="sidebar-add-page"
            onClick={() =>
              void createPage(page.notebookId, page.sectionId, `Page ${secPages.length + 1}`).then(
                (np) => onSelectPage(np.id),
              )
            }
            className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--sn-active-bg)] py-2.5 text-xs font-semibold text-[var(--sn-active-ink)] transition hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" /> New Page
          </button>
        </aside>
      )}

      {/* Contents Outline Drawer */}
      {outlineOpen && !fullscreen && (
        <Suspense fallback={null}>
          <ContentsOutlineDrawer
            open={outlineOpen && !fullscreen}
            pinned={outlinePinned}
            onTogglePin={() => setOutlinePinned((p) => !p)}
            outline={page.outline ?? []}
            activeEntryId={activeOutlineEntryId}
            hasSlides={hasSlides}
            onJumpToEntry={(entry) => {
              setActiveOutlineEntryId(entry.id);
              jumpToWorldY(
                Math.max(0, resolveOutlineEntryWorldY(entry, stageRef.current?.getPlacedPages() ?? placedPages) - 8),
              );
            }}
            onUpdateOutline={(nextOutline) =>
              mutatePage({ ...page, outline: nextOutline }, { undoable: true })
            }
            onAddEntryAtCurrent={() => {
              const curY = stageRef.current?.getCurrentWorldY() ?? 0;
              const matchingPage = placedPages.find(
                (p) => curY >= p.y - 40 && curY <= p.y + p.height + 40,
              );
              const pageNum = matchingPage ? matchingPage.pageIndex + 1 : 1;
              const newEntry: OutlineEntry = {
                id: `ol_bm_${Date.now().toString(36)}`,
                title: `Bookmark (p.${pageNum})`,
                level: 1,
                pageNumber: pageNum,
                yOffset: Math.round(curY),
                printoutId: matchingPage?.printoutId,
                source: 'manual',
              };
              mutatePage(
                {
                  ...page,
                  outline: [...(page.outline ?? []), newEntry].sort((a, b) => a.yOffset - b.yOffset),
                },
                { undoable: true },
              );
              setActiveOutlineEntryId(newEntry.id);
            }}
            onClose={() => setOutlineOpen(false)}
          />
        </Suspense>
      )}

      {/* Bottom-Center Floating Liquid Glass Creative Dock */}
      {!fullscreen && (
        <div
          data-popover-root="true"
          data-no-canvas-touch="true"
          onPointerDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          style={{ touchAction: 'none', overscrollBehavior: 'none' }}
          className="sn-editor-chrome pointer-events-none fixed inset-x-0 bottom-3 z-40 flex flex-col items-center gap-2 px-3 sn-safe-bottom"
        >
          {/* Sub-pills above dock (Eraser / Lasso / Shapes & Accounting / Thickness) */}
          {!dockCollapsed && (toolSubmenu === 'eraser' || isEraser) && (
            <div
              ref={eraserModeRowRef}
              className="sn-liquid-group lg-surface-strong pointer-events-auto relative flex items-center gap-1 rounded-full p-1 text-xs"
            >
              <LiquidIndicator containerRef={eraserModeRowRef} activeKey={activeTool} />
              <button
                type="button"
                onPointerDown={(e) =>
                  activateOnPointerDown(e, () => {
                    setLastEraserMode('eraser-stroke');
                    setActiveTool('eraser-stroke');
                  })
                }
                onClick={() => {
                  if (shouldIgnoreClickAfterPointer()) return;
                  setLastEraserMode('eraser-stroke');
                  setActiveTool('eraser-stroke');
                }}
                data-seg-active={activeTool === 'eraser-stroke' ? 'true' : undefined}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  activeTool === 'eraser-stroke'
                    ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                    : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                Stroke
              </button>
              <button
                type="button"
                data-testid="tool-eraser-pixel"
                onPointerDown={(e) =>
                  activateOnPointerDown(e, () => {
                    setLastEraserMode('eraser-pixel');
                    setActiveTool('eraser-pixel');
                  })
                }
                onClick={() => {
                  if (shouldIgnoreClickAfterPointer()) return;
                  setLastEraserMode('eraser-pixel');
                  setActiveTool('eraser-pixel');
                }}
                data-seg-active={activeTool === 'eraser-pixel' ? 'true' : undefined}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  activeTool === 'eraser-pixel'
                    ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                    : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                Pixel
              </button>
            </div>
          )}

          {!dockCollapsed && (toolSubmenu === 'lasso' || isLasso) && (
            <div
              ref={lassoModeRowRef}
              className="sn-liquid-group lg-surface-strong pointer-events-auto relative flex items-center gap-1 rounded-full p-1 text-xs"
            >
              <LiquidIndicator containerRef={lassoModeRowRef} activeKey={activeTool} />
              <button
                type="button"
                onPointerDown={(e) =>
                  activateOnPointerDown(e, () => {
                    setLastLassoMode('lasso-freeform');
                    setActiveTool('lasso-freeform');
                  })
                }
                onClick={() => {
                  if (shouldIgnoreClickAfterPointer()) return;
                  setLastLassoMode('lasso-freeform');
                  setActiveTool('lasso-freeform');
                }}
                data-seg-active={activeTool === 'lasso-freeform' ? 'true' : undefined}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  activeTool === 'lasso-freeform'
                    ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                    : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                Freeform
              </button>
              <button
                type="button"
                data-testid="tool-lasso-rect"
                onPointerDown={(e) =>
                  activateOnPointerDown(e, () => {
                    setLastLassoMode('lasso-rect');
                    setActiveTool('lasso-rect');
                  })
                }
                onClick={() => {
                  if (shouldIgnoreClickAfterPointer()) return;
                  setLastLassoMode('lasso-rect');
                  setActiveTool('lasso-rect');
                }}
                data-seg-active={activeTool === 'lasso-rect' ? 'true' : undefined}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium transition ${
                  activeTool === 'lasso-rect'
                    ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                    : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                <Square className="h-3 w-3" /> Rect
              </button>
              <div className="mx-0.5 h-3.5 w-px bg-[var(--sn-glass-border)]" />
              <button
                type="button"
                disabled={ocrBusy}
                onClick={() => void handleHandwritingConvert('text')}
                className="rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft)]"
              >
                {ocrBusy ? '...' : '→Text'}
              </button>
              <button
                type="button"
                disabled={ocrBusy}
                onClick={() => void handleHandwritingConvert('math')}
                className="rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft)]"
              >
                {ocrBusy ? '...' : '→Math'}
              </button>
            </div>
          )}

          {!dockCollapsed && toolSubmenu === 'shapes' && (
            <div
              data-testid="shapes-accounting-popover"
              className="lg-surface-strong pointer-events-auto flex w-[min(94vw,440px)] flex-col gap-2.5 rounded-[26px] p-3 text-xs"
            >
              <div className="flex items-center justify-between px-1">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                  Vector Shapes
                </span>
                <button
                  type="button"
                  data-testid="toggle-hold-to-snap"
                  onClick={() => setShapeSnapEnabled((v) => !v)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                    shapeSnapEnabled
                      ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                      : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]'
                  }`}
                >
                  Hold-to-Snap: {shapeSnapEnabled ? 'On' : 'Off'}
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {VECTOR_SHAPE_OPTIONS.map(({ kind, label }) => (
                  <button
                    key={kind}
                    type="button"
                    data-testid={`insert-shape-${kind}`}
                    onClick={() => handleInsertVectorShape(kind)}
                    title={`Add ${label.toLowerCase()}`}
                    className="flex flex-col items-center gap-0.5 rounded-2xl px-1 py-1.5 text-[10.5px] font-medium text-[var(--sn-muted)] transition hover:bg-[var(--sn-accent-soft)] hover:text-[var(--sn-accent)] active:scale-95"
                  >
                    <span className="text-[var(--sn-ink)]">
                      <ShapeKindPreview kind={kind} />
                    </span>
                    {label}
                  </button>
                ))}
              </div>

              <div className="h-px bg-[var(--sn-glass-border)]" />
              <div className="flex items-baseline justify-between px-1">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                  Accounting templates
                </span>
                <span className="text-[10px] text-[var(--sn-subtle)]">Tap or drag onto the page</span>
              </div>
              <TemplateTray onPlace={handleInsertAccountingShape} />
            </div>
          )}

          {!dockCollapsed && thicknessOpen && (
            <div className="lg-surface-strong pointer-events-auto flex items-center gap-2.5 rounded-full px-3.5 py-2 text-xs">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                {isEraser ? 'Eraser' : activeTool === 'highlighter' ? 'Highlight' : 'Pen'}
              </span>
              {(isEraser ? [8, 16, 28] : activeTool === 'highlighter' ? [12, 20, 32] : [2, 4, 8]).map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => updateActiveThickness(preset)}
                    title={`${preset}px`}
                    className={`lg-orb h-8 w-8 ${
                      activeSize === preset ? 'ring-2 ring-[var(--sn-accent)]' : ''
                    }`}
                  >
                    <span
                      className="rounded-full bg-[var(--sn-ink)]"
                      style={{
                        width: `${Math.min(18, Math.max(4, preset * (isEraser ? 0.55 : activeTool === 'highlighter' ? 0.5 : 1.8)))}px`,
                        height: `${Math.min(18, Math.max(4, preset * (isEraser ? 0.55 : activeTool === 'highlighter' ? 0.5 : 1.8)))}px`,
                      }}
                    />
                  </button>
                ),
              )}
              <input
                type="range"
                data-testid="thickness-slider"
                min={isEraser ? 6 : activeTool === 'highlighter' ? 10 : 1}
                max={isEraser ? 48 : activeTool === 'highlighter' ? 40 : 16}
                step={1}
                value={activeSize}
                onChange={(e) => updateActiveThickness(Number(e.target.value))}
                aria-label="Stroke thickness"
                className="h-1.5 w-24 accent-[var(--sn-accent)]"
              />
              <span className="sn-tabular w-9 font-mono text-[11px] text-[var(--sn-muted)]">
                {activeSize}px
              </span>
            </div>
          )}

          {dockCollapsed ? (
            <button
              type="button"
              onClick={() => setDockCollapsed(false)}
              title="Show Drawing Dock"
              aria-label="Show Drawing Dock"
              className="lg-orb pointer-events-auto h-12 w-12 text-[var(--sn-accent)]"
            >
              <Palette className="h-5 w-5" />
            </button>
          ) : (
            <div
              ref={dockRowRef}
              data-testid="editor-creative-dock"
              className="sn-liquid-group lg-surface-strong pointer-events-auto relative flex max-w-[calc(100vw-24px)] items-center gap-1 overflow-x-auto rounded-full px-2 py-1.5 sn-scrollbar-thin sm:py-2 min-[900px]:gap-1.5 min-[900px]:px-2.5"
            >
              <LiquidIndicator containerRef={dockRowRef} activeKey={`${activeTool}:${dockCollapsed}`} />
              {/* Undo / Redo */}
              <button
                type="button"
                data-testid="btn-undo"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                title={`Undo (${formatShortcut('Z')})`}
                aria-label="Undo"
                className="lg-orb h-9 w-9 shrink-0 text-[var(--sn-ink)] disabled:opacity-35 sm:h-10 sm:w-10"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                data-testid="btn-redo"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                title={`Redo (${isApple ? formatShortcut('Z', { shift: true }) : formatShortcut('Y')})`}
                aria-label="Redo"
                className="lg-orb h-9 w-9 shrink-0 text-[var(--sn-ink)] disabled:opacity-35 sm:h-10 sm:w-10"
              >
                <Redo2 className="h-4 w-4" />
              </button>

              <div className="mx-0.5 h-6 w-px shrink-0 bg-[var(--sn-glass-border)]" />

              {/* Pan / View Hand Tool (V) */}
              <button
                type="button"
                data-testid="tool-pan"
                data-seg-active={activeTool === 'pan' ? 'true' : undefined}
                title="Pan / View Mode (V) — Drag without drawing"
                aria-label="Pan / View"
                onPointerDown={(e) =>
                  activateOnPointerDown(e, () => {
                    setActiveTool('pan');
                    setToolSubmenu('none');
                  })
                }
                onClick={() => {
                  if (shouldIgnoreClickAfterPointer()) return;
                  setActiveTool('pan');
                  setToolSubmenu('none');
                }}
                className={`lg-orb h-9 w-9 shrink-0 sm:h-10 sm:w-10 ${
                  activeTool === 'pan' ? 'lg-orb-active' : 'text-[var(--sn-ink)]'
                }`}
              >
                <Hand className="h-4 w-4" />
              </button>

              {/* Pen (B) */}
              <button
                type="button"
                data-testid="tool-pen"
                data-seg-active={activeTool === 'pen' ? 'true' : undefined}
                title="Pen (B)"
                aria-label="Pen"
                onPointerDown={(e) =>
                  activateOnPointerDown(e, () => {
                    setActiveTool('pen');
                    setToolSubmenu('none');
                  })
                }
                onClick={() => {
                  if (shouldIgnoreClickAfterPointer()) return;
                  setActiveTool('pen');
                  setToolSubmenu('none');
                }}
                className={`lg-orb relative h-9 w-9 shrink-0 sm:h-10 sm:w-10 ${
                  activeTool === 'pen' ? 'lg-orb-active' : 'text-[var(--sn-ink)]'
                }`}
              >
                <PenIcon className="h-4 w-4" />
                <span
                  className="absolute bottom-1.5 right-1.5 h-2 w-2 rounded-full ring-1 ring-white/70"
                  style={{ backgroundColor: penColor }}
                />
              </button>

              {/* Highlighter (H) */}
              <button
                type="button"
                data-testid="tool-highlighter"
                data-seg-active={activeTool === 'highlighter' ? 'true' : undefined}
                title="Highlighter (H)"
                aria-label="Highlighter"
                onPointerDown={(e) =>
                  activateOnPointerDown(e, () => {
                    setActiveTool('highlighter');
                    setToolSubmenu('none');
                  })
                }
                onClick={() => {
                  if (shouldIgnoreClickAfterPointer()) return;
                  setActiveTool('highlighter');
                  setToolSubmenu('none');
                }}
                style={
                  activeTool === 'highlighter'
                    ? { backgroundColor: highlighterColor, color: '#141413' }
                    : undefined
                }
                className="lg-orb h-9 w-9 shrink-0 text-[var(--sn-ink)] sm:h-10 sm:w-10"
              >
                <Highlighter className="h-4 w-4" />
              </button>

              {/* Eraser (E) */}
              <button
                type="button"
                data-testid="tool-eraser-stroke"
                data-seg-active={isEraser ? 'true' : undefined}
                title="Eraser (E) — Stroke or Pixel"
                aria-label="Eraser"
                onPointerDown={(e) =>
                  activateOnPointerDown(e, () => {
                    if (!isEraser) {
                      setActiveTool(lastEraserMode);
                      setToolSubmenu('none');
                    } else {
                      setToolSubmenu((m) => (m === 'eraser' ? 'none' : 'eraser'));
                    }
                  })
                }
                onClick={() => {
                  if (shouldIgnoreClickAfterPointer()) return;
                  if (!isEraser) {
                    setActiveTool(lastEraserMode);
                    setToolSubmenu('none');
                  } else {
                    setToolSubmenu((m) => (m === 'eraser' ? 'none' : 'eraser'));
                  }
                }}
                className={`lg-orb h-9 w-9 shrink-0 sm:h-10 sm:w-10 ${
                  isEraser ? 'lg-orb-accent' : 'text-[var(--sn-ink)]'
                }`}
              >
                <Eraser className="h-4 w-4" />
              </button>

              {/* Lasso (L) */}
              <button
                type="button"
                data-testid="tool-lasso-freeform"
                data-seg-active={isLasso ? 'true' : undefined}
                title="Lasso Selection (L)"
                aria-label="Lasso"
                onPointerDown={(e) =>
                  activateOnPointerDown(e, () => {
                    if (!isLasso) {
                      setActiveTool(lastLassoMode);
                      setToolSubmenu('none');
                    } else {
                      setToolSubmenu((m) => (m === 'lasso' ? 'none' : 'lasso'));
                    }
                  })
                }
                onClick={() => {
                  if (shouldIgnoreClickAfterPointer()) return;
                  if (!isLasso) {
                    setActiveTool(lastLassoMode);
                    setToolSubmenu('none');
                  } else {
                    setToolSubmenu((m) => (m === 'lasso' ? 'none' : 'lasso'));
                  }
                }}
                className={`lg-orb h-9 w-9 shrink-0 sm:h-10 sm:w-10 ${
                  isLasso ? 'lg-orb-active' : 'text-[var(--sn-ink)]'
                }`}
              >
                <Lasso className="h-4 w-4" />
              </button>

              {/* Text Box (T) */}
              <button
                type="button"
                data-testid="tool-text"
                data-seg-active={activeTool === 'text' ? 'true' : undefined}
                title="Insert Text Box (T)"
                aria-label="Text Box"
                onPointerDown={(e) =>
                  activateOnPointerDown(e, () => {
                    setActiveTool('text');
                    setToolSubmenu('none');
                  })
                }
                onClick={() => {
                  if (shouldIgnoreClickAfterPointer()) return;
                  setActiveTool('text');
                  setToolSubmenu('none');
                }}
                className={`lg-orb h-9 w-9 shrink-0 sm:h-10 sm:w-10 ${
                  activeTool === 'text' ? 'lg-orb-active' : 'text-[var(--sn-ink)]'
                }`}
              >
                <Type className="h-4 w-4" />
              </button>

              {/* Laser pointer: a fading trail for presenting; nothing is saved */}
              <button
                type="button"
                data-testid="tool-laser"
                aria-pressed={laserOn}
                title={laserOn ? 'Laser pointer on (Esc to stop)' : 'Laser pointer'}
                aria-label="Laser pointer"
                onClick={() => setLaserOn((v) => !v)}
                className={`lg-orb h-9 w-9 shrink-0 sm:h-10 sm:w-10 ${laserOn ? 'lg-orb-active' : 'text-[var(--sn-ink)]'}`}
              >
                <span
                  aria-hidden
                  className="block h-2.5 w-2.5 rounded-full bg-[#FF3B30]"
                  style={{ boxShadow: laserOn ? '0 0 8px 2px rgba(255,59,48,0.75)' : '0 0 4px rgba(255,59,48,0.5)' }}
                />
              </button>

              <div className="mx-0.5 h-6 w-px shrink-0 bg-[var(--sn-glass-border)]" />

              {/* Circular Colour Swatches (All 6 vibrant highlighters or curated ink swatches) */}
              <div
                data-testid="color-selector"
                className="flex shrink-0 items-center gap-1.5 px-1"
                title="Colour selector"
              >
                {inkOrHighlighterSwatches.map((s) => (
                  <button
                    key={s.hex}
                    type="button"
                    data-testid={`swatch-${s.label.toLowerCase()}`}
                    onPointerDown={(e) =>
                      activateOnPointerDown(e, () => {
                        setActiveColor(s.hex);
                        if (selectedStrokeIds.length > 0) {
                          const set = new Set(selectedStrokeIds);
                          mutatePage(
                            { ...page, strokes: recolorSelectedStrokes(page.strokes, set, s.hex) },
                            { undoable: true },
                          );
                        }
                      })
                    }
                    onClick={() => {
                      if (shouldIgnoreClickAfterPointer()) return;
                      setActiveColor(s.hex);
                      if (selectedStrokeIds.length > 0) {
                        const set = new Set(selectedStrokeIds);
                        mutatePage(
                          { ...page, strokes: recolorSelectedStrokes(page.strokes, set, s.hex) },
                          { undoable: true },
                        );
                      }
                    }}
                    title={`${s.label} (${s.hex})`}
                    aria-label={s.label}
                    className={`h-6 w-6 rounded-full border-2 transition ${
                      activeColor.toLowerCase() === s.hex.toLowerCase()
                        ? 'scale-110 border-[var(--sn-ink)] ring-2 ring-[var(--sn-accent)]/40'
                        : 'border-white/60 hover:scale-105'
                    }`}
                    style={{ backgroundColor: s.hex }}
                  />
                ))}
                <label
                  title="Custom colour"
                  className="lg-orb relative h-6 w-6 cursor-pointer overflow-hidden"
                  style={{
                    background:
                      'conic-gradient(#D97757, #eab308, #22c55e, #3b82f6, #8b5cf6, #D97757)',
                  }}
                >
                  <input
                    type="color"
                    data-testid="color-picker-custom"
                    value={activeColor}
                    onChange={(e) => {
                      const hex = e.target.value;
                      setActiveColor(hex);
                      if (selectedStrokeIds.length > 0) {
                        const set = new Set(selectedStrokeIds);
                        mutatePage(
                          { ...page, strokes: recolorSelectedStrokes(page.strokes, set, hex) },
                          { undoable: true },
                        );
                      }
                    }}
                    aria-label="Custom colour"
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>
              </div>

              {/* Circular Thickness Orb */}
              <button
                type="button"
                data-testid="thickness-control"
                onClick={() => setThicknessOpen((o) => !o)}
                title={`Stroke thickness (${activeSize}px)`}
                aria-label="Stroke thickness"
                className={`lg-orb h-9 w-9 shrink-0 sm:h-10 sm:w-10 ${
                  thicknessOpen ? 'ring-2 ring-[var(--sn-accent)]' : ''
                }`}
              >
                <span
                  className="rounded-full bg-[var(--sn-ink)]"
                  style={{
                    width: `${Math.min(18, Math.max(4, activeSize * (isEraser ? 0.45 : activeTool === 'highlighter' ? 0.45 : 1.5)))}px`,
                    height: `${Math.min(18, Math.max(4, activeSize * (isEraser ? 0.45 : activeTool === 'highlighter' ? 0.45 : 1.5)))}px`,
                  }}
                />
              </button>

              <div className="mx-0.5 hidden h-6 w-px shrink-0 bg-[var(--sn-glass-border)] min-[900px]:block" />

              {/* Shapes & Accounting Popover */}
              <button
                type="button"
                data-testid="tool-shapes"
                onClick={() =>
                  setToolSubmenu((m) => (m === 'shapes' ? 'none' : 'shapes'))
                }
                title="Shapes, Hold-to-Snap & Accounting Templates (T-Account, SPL, SOFP)"
                aria-label="Shapes and Accounting"
                className={`lg-orb h-9 w-9 shrink-0 sm:h-10 sm:w-10 ${
                  toolSubmenu === 'shapes'
                    ? 'lg-orb-accent'
                    : shapeSnapEnabled
                      ? 'lg-orb-active'
                      : 'text-[var(--sn-muted)]'
                }`}
              >
                <Shapes className="h-4 w-4" />
              </button>

              {/* Handwriting Cleanup Toggle */}
              <button
                type="button"
                data-testid="btn-handwriting-cleanup"
                onClick={() => setHandwritingCleanup((v) => !v)}
                title={
                  handwritingCleanup
                    ? 'Live handwriting cleanup on: smooths tremor, trims Pencil hooks, keeps corners crisp. Lasso + Tidy cleans earlier ink.'
                    : 'Live handwriting cleanup off (Lasso + Tidy still cleans selected ink)'
                }
                aria-label="Toggle handwriting cleanup"
                className={`lg-orb hidden h-9 w-9 shrink-0 min-[900px]:inline-flex min-[900px]:h-10 min-[900px]:w-10 ${
                  handwritingCleanup ? 'lg-orb-active' : 'text-[var(--sn-muted)]'
                }`}
              >
                <Wand2 className="h-4 w-4" />
              </button>

              {/* Ruler */}
              <button
                type="button"
                data-testid="tool-ruler"
                onClick={toggleRuler}
                title="Toggle straightedge Ruler"
                aria-label="Ruler"
                className={`lg-orb hidden h-9 w-9 shrink-0 min-[900px]:inline-flex min-[900px]:h-10 min-[900px]:w-10 ${
                  ruler.visible ? 'lg-orb-accent' : 'text-[var(--sn-muted)]'
                }`}
              >
                <Ruler className="h-4 w-4" />
              </button>

              {/* To-Do List Shortcut */}
              <button
                type="button"
                data-testid="btn-editor-todos"
                onClick={onOpenTodos}
                title="Open To-Do List"
                aria-label="Open To-Do List"
                className="lg-orb relative inline-flex h-9 w-9 shrink-0 text-[var(--sn-ink)] sm:h-10 sm:w-10"
              >
                <CheckSquare className="h-4 w-4" />
                {openTodos > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--sn-accent)] px-1 font-mono text-[9px] font-bold text-white">
                    {openTodos > 99 ? '99+' : openTodos}
                  </span>
                )}
              </button>

              {/* Collapse Dock */}
              <button
                type="button"
                onClick={() => {
                  setThicknessOpen(false);
                  setToolSubmenu('none');
                  setDockCollapsed(true);
                }}
                title="Minimize Dock"
                aria-label="Minimize Dock"
                className="lg-orb h-8 w-8 shrink-0 text-[var(--sn-subtle)]"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Bottom-right stack: scroll-to-top orb above the zoom pill, both clear of the
          home indicator and the stage scrollbar. */}
      {!fullscreen && (
        <div
          className={`sn-editor-br-stack sn-editor-chrome pointer-events-none fixed z-30 flex flex-col items-end gap-2 transition-[margin] duration-200 ease-out ${
            outlineOpen ? 'max-sm:hidden sm:mr-[316px] xl:mr-[356px] min-[1800px]:mr-[396px]' : ''
          }`}
        >
          {jumpBack && (
            <button
              type="button"
              data-testid="btn-jump-back"
              data-popover-root="true"
              data-no-canvas-touch="true"
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onClick={() => {
                const target = jumpBack;
                jumpToWorldY(target.y);
              }}
              title="Go back to where you were"
              className="lg-pill pointer-events-auto inline-flex h-10 items-center gap-1.5 px-3.5 text-xs font-medium text-[var(--sn-ink)] shadow-lg"
            >
              <CornerUpLeft className="h-3.5 w-3.5 text-[var(--sn-accent)]" />
              Back to {jumpBack.label}
            </button>
          )}

          {/* Page selector and scroll-to-top share one row. */}
          {((visiblePage && visiblePage.pageCount > 1) || scrolledDown) && (
          <div data-testid="editor-page-row" className="flex items-center gap-2">
          {visiblePage && visiblePage.pageCount > 1 && (
            <div
              data-popover-root="true"
              data-no-canvas-touch="true"
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              className="pointer-events-auto relative"
            >
              <button
                type="button"
                data-testid="btn-page-indicator"
                onClick={() => {
                  const next = !goToOpen;
                  closeAllPopovers();
                  setGoToDraft('');
                  setGoToOpen(next);
                }}
                title={`Go to page (${formatShortcut('G')})`}
                aria-label={`Page ${visiblePage.pageNumber} of ${visiblePage.pageCount}. Go to page`}
                className="lg-pill sn-tabular inline-flex h-10 items-center gap-1 px-3.5 font-mono text-[11px] text-[var(--sn-muted)]"
              >
                <span className="font-semibold text-[var(--sn-ink)]">p. {visiblePage.pageNumber}</span>
                <span>/ {visiblePage.pageCount}</span>
              </button>
              {goToOpen && (
                <form
                  data-testid="editor-goto-popover"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const n = Math.round(Number(goToDraft));
                    if (!Number.isFinite(n) || n < 1) return;
                    const idx = Math.min(visiblePage.pageCount, n) - 1;
                    setGoToOpen(false);
                    jumpToPrintoutPage(visiblePage.printoutId, idx);
                  }}
                  className="lg-surface-strong absolute bottom-12 right-0 z-50 flex w-56 items-center gap-2 rounded-[22px] p-2"
                >
                  <input
                    autoFocus
                    inputMode="numeric"
                    enterKeyHint="go"
                    value={goToDraft}
                    onChange={(e) => setGoToDraft(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder={`Page 1–${visiblePage.pageCount}`}
                    aria-label="Page number"
                    className="lg-input h-9 min-w-0 flex-1 rounded-full px-3 text-[16px] [@media(hover:hover)_and_(pointer:fine)]:text-sm"
                  />
                  <button type="submit" className="sn-btn-primary h-9 shrink-0 px-3.5 text-xs">
                    Go
                  </button>
                </form>
              )}
            </div>
          )}

          {scrolledDown && (
            <button
              type="button"
              data-testid="btn-scroll-to-top"
              data-popover-root="true"
              data-no-canvas-touch="true"
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onClick={() => stageRef.current?.scrollToTop()}
              title="Scroll to top"
              aria-label="Scroll to top"
              className="lg-orb pointer-events-auto h-10 w-10 text-[var(--sn-ink)] shadow-lg"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
          </div>
          )}

          <div
            data-popover-root="true"
            data-no-canvas-touch="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            style={{ touchAction: 'none', overscrollBehavior: 'none' }}
            className="lg-pill pointer-events-auto hidden items-center gap-0.5 px-1.5 py-1 font-mono text-[11px] lg:flex"
          >
            <button
              type="button"
              data-testid="btn-zoom-out"
              title="Zoom out 10%"
              aria-label="Zoom out"
              onClick={() => stageRef.current?.stepZoom(-0.1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--sn-muted)] hover:bg-[var(--sn-surface-soft)] hover:text-[var(--sn-ink)] [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="btn-zoom-reset"
              title="Zoom to 100% (keeps your place)"
              onClick={() => stageRef.current?.resetZoom()}
              className="sn-tabular min-w-[3.25rem] rounded-full px-2 py-1 text-center font-medium text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft)]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              data-testid="btn-zoom-in"
              title="Zoom in 10%"
              aria-label="Zoom in"
              onClick={() => stageRef.current?.stepZoom(0.1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--sn-muted)] hover:bg-[var(--sn-surface-soft)] hover:text-[var(--sn-ink)] [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="btn-zoom-fit"
              title="Fit content width"
              onClick={() => stageRef.current?.fitToWidth()}
              className="rounded-full px-2 py-1 text-[var(--sn-accent)] hover:bg-[var(--sn-accent-soft)]"
            >
              Fit
            </button>
          </div>
        </div>
      )}

      {touchLogOn && <TouchLogPanel />}

      {/* Narrow screens: search opens as a full-width sheet under the status bar */}
      {searchOverlayOpen && !fullscreen && (
        <EditorSearchField
          variant="overlay"
          page={page}
          inputRef={searchOverlayInputRef}
          autoFocus
          getPlacedPages={getSearchPlacedPages}
          getDocument={getSearchDocument}
          getViewportWorldY={getSearchViewportWorldY}
          outline={getVisibleChapters(page.outline ?? [])}
          onJumpToOutline={(entry) => {
            setSearchOverlayOpen(false);
            jumpToWorldY(resolveOutlineEntryWorldY(entry, stageRef.current?.getPlacedPages() ?? placedPages));
          }}
          commands={searchCommands}
          onHitsChange={handleSearchHits}
          onJump={handleSearchJump}
          onOpenPage={(id) => {
            setSearchOverlayOpen(false);
            onSelectPage(id);
          }}
          onRequestClose={() => setSearchOverlayOpen(false)}
        />
      )}

      {/* Hidden File Inputs */}
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.pptx,.docx,.xlsx"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleInsertPrintout(f);
          e.target.value = '';
        }}
      />
      <input
        ref={imgInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleInsertImage(f);
          e.target.value = '';
        }}
      />

      {/* Modals */}
      {exportModalOpen && (
        <Suspense fallback={null}>
          <ExportAndSlopcardsModal
            open={exportModalOpen}
            initialTab={exportModalTab}
            page={page}
            notebook={notebook}
            section={section}
            onClose={() => setExportModalOpen(false)}
          />
        </Suspense>
      )}
      {lockModalOpen && (
        <Suspense fallback={null}>
          <PasswordLockModal
            open={lockModalOpen}
            section={section ?? null}
            isLocked={isSectionLocked}
            onClose={() => setLockModalOpen(false)}
          />
        </Suspense>
      )}
      {versionModalOpen && (
        <Suspense fallback={null}>
          <VersionHistoryModal
            open={versionModalOpen}
            page={page}
            onClose={() => setVersionModalOpen(false)}
          />
        </Suspense>
      )}
      {relinkModalOpen && (
        <Suspense fallback={null}>
          <RelinkPdfModal
            open={relinkModalOpen}
            page={page}
            section={section}
            sectionPages={secPages}
            onClose={() => setRelinkModalOpen(false)}
            onConfirmRelink={(updatedPage) => {
              mutatePage(updatedPage, { undoable: true });
              setRelinkModalOpen(false);
              setStatusBanner('Relinked original PDF with calibrated per-page alignment & preserved ink.');
              setTimeout(() => setStatusBanner(null), 2800);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
