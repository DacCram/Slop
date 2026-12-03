import { adjustRecognizedShape, type RecognizedShape } from '../ink/shapeRecognizer';
import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { AccountingShapeLayer } from '../components/AccountingShapeLayer';
import { duplicateVectorShape, VectorShapeLayer } from '../components/VectorShapeLayer';
import { loadBlobRecord, readPageViewport, writePageViewport } from '../data/idbStore';
import type {
  NotePage,
  NoteTableItem,
  PageImageItem,
  PageTagItem,
  TextBoxItem,
} from '../data/types';
import { loadDocxDocument, loadXlsxDocument } from '../docs/officeAndImageDocuments';
import { loadPdfFromBuffer } from '../docs/pdfDocument';
import { loadPptxFromBuffer } from '../docs/pptxDocument';
import { setQueuedRendersPaused } from '../docs/renderPause';
import type { PrintoutDocument, PrintoutPageInfo } from '../docs/types';
import { cleanupHandwritingStroke } from '../ink/cleanup';
import {
  attachNormalizedCoordinates,
  computeExpandedCanvasMetrics,

  resolveStrokeToPageRect,
  type PlacedPageRect,
} from '../ink/coordinates';
import { StrokePointSmoother, type RawPointerSample } from '../ink/filter';
import {
  computeStrokeBBox,
  hitTestStroke,
  resolveStrokeRenderColor,
  splitStrokeByEraser,
} from '../ink/geometry';
import {
  computeGroupBBox,
  rotateStrokesAroundCenter,
  scaleStrokesAroundCenter,
  selectStrokeOrTextAtPoint,
  selectStrokesByFreeformWithTolerance,
  selectStrokesByRect,
  selectTextBoxesByPolygon,
  selectTextBoxesByRect,
  translateStrokes,
  type Point2D,
} from '../ink/lasso';
import { drawStroke } from '../ink/renderer';
import {
  detectAndSnapShape,
  recognizedShapeToInk,
  detectScribbleToErase,
  snapPointToRuler,
} from '../ink/shapes';
import type {
  InkPoint,
  InkStroke,
  PaperTemplate,
  PenTool,
  RulerState,
  ToolKind,
  ViewportTransform,
} from '../ink/types';
import { CanvasRuler } from './CanvasRuler';

type SafariGestureEvent = Event & { clientX: number; clientY: number; scale: number };

export interface ContinuousPageStageHandle {
  fitToWidth: () => void;
  setZoom: (zoom: number) => void;
  stepZoom: (delta: number) => void;
  resetZoom: () => void;
  scrollToWorldY: (y: number) => void;
  scrollToTop: () => void;
  getCurrentWorldY: () => number;
  /** The committed-or-live viewport transform right now. */
  getViewport: () => ViewportTransform;
  getViewportCenterWorld: () => { x: number; y: number };
  clientToWorld: (clientX: number, clientY: number) => { x: number; y: number };
  /** Apply a tool/brush change to the input pipeline at once, before React re-renders. */
  primeBrush: (next: Partial<StageBrush>) => void;
  getPlacedPages: () => PlacedPageRect[];
  captureViewportPreview: () => string | null;
  /** Put the top of a printout page just under the floating header. */
  scrollToPage: (printoutId: string, pageIndex: number) => void;
  /** World-space find-in-document highlights; activeIndex gets the stronger outline. */
  setSearchHits: (hits: StageWorldRect[], activeIndex: number) => void;
  /** Bring a world rect on screen (keeping the zoom) only when it is not already visible. */
  scrollToWorldRect: (rect: StageWorldRect) => void;
  getPrintoutDocument: (printoutId: string) => PrintoutDocument | null;
}

export interface StageWorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StageVisiblePage {
  printoutId: string;
  pageIndex: number;
  pageNumber: number;
  pageCount: number;
}

export interface StageBrush {
  tool: ToolKind;
  color: string;
  size: number;
  opacity: number;
}

interface ContinuousPageStageProps {
  page: NotePage;
  activeTool: ToolKind;
  activeColor: string;
  activeSize: number;
  activeOpacity: number;
  darkPaper: boolean;
  fingerDrawing: boolean;
  shapeSnapEnabled: boolean;
  /** Hold the highlighter still for ~0.4s to straighten it into a line (default on). */
  highlighterStraighten?: boolean;
  /** Fade the floating toolbars while ink is being written (sets html[data-sn-inking]). */
  autoFadeChrome?: boolean;
  scribbleEraseEnabled: boolean;
  handwritingCleanup?: boolean;
  ruler: RulerState;
  onRulerChange: (next: RulerState) => void;
  activeAudioClipId?: string | null;
  activeAudioStartedAt?: number | null;
  onTapAudioStroke?: (clipId: string, offsetMs: number) => void;
  selectedStrokeIds: string[];
  selectedTextBoxIds?: string[];
  onSelectionChange: (ids: string[], textBoxIds?: string[]) => void;
  selectedVectorShapeId?: string | null;
  onSelectVectorShape?: (id: string | null) => void;
  selectedAccountingShapeId?: string | null;
  onSelectAccountingShape?: (id: string | null) => void;
  onPageMutate: (next: NotePage, opts?: { undoable?: boolean }) => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomChange: (zoom: number) => void;
  onTogglePenEraser?: () => void;
  onShapeSnapped?: (shape: string) => void;
  onExitTextTool?: () => void;
  onAutoAdvanceZoomTarget?: () => void;
  onCanvasInteractionStart?: () => void;
  onPlacedPagesChange?: (placedPages: PlacedPageRect[]) => void;
  onViewportSettled?: () => void;
  /** Another device's newer place on this page, applied when the page opens. */
  resumeViewport?: StageResumeViewport | null;
  onScrolledDownChange?: (scrolledDown: boolean) => void;
  /** Fires when the printout page at 40% of the viewport height changes (no React state). */
  onVisiblePageChange?: (page: StageVisiblePage | null) => void;
  zoomTarget?: { x: number; y: number } | null;
}

interface PlacedPrintoutPage {
  key: string;
  printoutId: string;
  doc: PrintoutDocument;
  pageIdx: number;
  x: number;
  y: number;
  width: number;
  height: number;
  contentX: number;
  contentY: number;
  contentWidth: number;
  contentHeight: number;
  rawWidthPt?: number;
  rawHeightPt?: number;
  isOriginalBase?: boolean;
  lockedAnnotationUrl?: string;
  lockedAnnotationDoc?: PrintoutDocument;
  lockedAnnotationPdfPageIndex?: number;
  lockedAnnotationBoundsUV?: { uMin: number; vMin: number; uMax: number; vMax: number };
  label: string;
}

interface ActiveTouch {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  isStylus: boolean;
}

/**
 * Where the pen lifted, from pointerup / touchend. endInkSession maps it like a move and lets
 * the smoother finish the stroke exactly there instead of trailing behind the tip.
 */
export interface InkLiftSample {
  clientX: number;
  clientY: number;
  /** PointerEvent.pressure or Touch.force. Usually 0 at lift; the last move's value is used then. */
  pressure: number;
  tiltX: number;
  tiltY: number;
  t: number;
  pointerType: string;
}

// StrokePointSmoother.finish (contract C6) is being added in ink/filter.ts; call it only if present.
type FinishingSmoother = StrokePointSmoother & {
  finish?: (sample?: RawPointerSample) => InkPoint | null;
};

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3.0;
const PRINTOUT_LEFT_GUTTER = 240;
/** After the pen lifts, finger contacts that land within this window are still treated as palms. */
export const PEN_GRACE_MS = 400;
/** With Finger Draw on, a finger stroke that began this soon before the pen landed was the palm. */
export const PALM_LEAD_MS = 500;
/** A pen pointer with no events for this long is treated as lifted (lost pointerup). */
const PEN_POINTER_STALE_MS = 5000;
/**
 * Margin (CSS px) painted around the paper/ink canvases on every side. A pan within it just
 * slides the existing bitmap on the GPU instead of repainting three retina-size canvases
 * every frame (the main scroll cost on iPad); the canvases repaint once the pan settles.
 */
const CANVAS_OVERSCAN_PX = 128;
/** After the last pan frame, repaint at device-pixel alignment this much later. */
const PAN_SETTLE_REPAINT_MS = 140;
/** The settle-driven preview capture waits until the viewport has been still this long. */
const PREVIEW_CAPTURE_IDLE_MS = 700;
/** Gesture state is ignored after this long, so a lost touchend never blocks the preview. */
const PREVIEW_CAPTURE_MAX_DEFER_MS = 8000;
/**
 * Past the zoom limits a pinch stretches on a rubber band: it follows the fingers at this
 * fraction at first, and can never go more than about 20% past the limit.
 */
const ZOOM_RUBBER_BAND_RESISTANCE = 0.55;
const ZOOM_RUBBER_BAND_LIMIT = 0.2;
/** Released past a limit, the zoom eases back to it over this long. */
const ZOOM_SPRING_BACK_MS = 260;
/**
 * When a zoom-out uncovers the edge of the painted canvases, they are repainted further out
 * than the live zoom (by this factor, about the screen centre), so one repaint covers the
 * rest of a fast pinch instead of ink and paper lines vanishing at the edges until release.
 */
const ZOOM_OUT_PREPAINT_FACTOR = 0.62;
/** A zoom with no end event (Ctrl+wheel) commits this long after its last step. */
const SCALE_COMMIT_IDLE_MS = 110;
/** With the fingers or a trackpad pinch still down, a paused zoom commits after this long. */
const SCALE_COMMIT_HELD_MS = 420;

function rubberBandStretch(over: number): number {
  const limit = ZOOM_RUBBER_BAND_LIMIT;
  return limit * (1 - 1 / (1 + (ZOOM_RUBBER_BAND_RESISTANCE * over) / limit));
}

/**
 * The scale a pinch shows for the scale its fingers ask for: the same inside the zoom limits,
 * and past them a rubber band that resists more the further it is pulled.
 */
export function rubberBandZoomScale(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return MIN_ZOOM;
  if (raw < MIN_ZOOM) return MIN_ZOOM * Math.exp(-rubberBandStretch(Math.log(MIN_ZOOM / raw)));
  if (raw > MAX_ZOOM) return MAX_ZOOM * Math.exp(rubberBandStretch(Math.log(raw / MAX_ZOOM)));
  return raw;
}

/** Mark a scale gesture as running or finished; page rasterising holds while it runs. */
function setScaleGestureActive(ref: { current: boolean }, active: boolean): void {
  if (ref.current === active) return;
  ref.current = active;
  setQueuedRendersPaused(active);
}
function isIpadDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouchPoints = navigator.maxTouchPoints || 0;
  return /iPad/i.test(ua) || ((platform === 'MacIntel' || /Macintosh/i.test(ua)) && maxTouchPoints > 1);
}

/**
 * Zoom factor for a Ctrl/Cmd + wheel event. A mouse-wheel notch (deltaY ~100, or line mode)
 * steps ~10%, like browsers and Office apps; trackpad pinch (small fractional deltas) maps
 * continuously so it still tracks the fingers.
 */
export function wheelZoomFactor(e: Pick<WheelEvent, 'deltaY' | 'deltaMode'>): number {
  const dy = e.deltaY;
  if (!Number.isFinite(dy) || dy === 0) return 1;
  const isNotch = e.deltaMode === 1 || e.deltaMode === 2 || (Math.abs(dy) >= 50 && Number.isInteger(dy));
  if (isNotch) {
    const notches = e.deltaMode === 0 ? Math.min(3, Math.max(1, Math.round(Math.abs(dy) / 100))) : Math.min(3, Math.max(1, Math.abs(dy)));
    return Math.pow(dy < 0 ? 1.1 : 1 / 1.1, notches);
  }
  const clamped = Math.max(-30, Math.min(30, dy));
  return Math.exp(-clamped * 0.01);
}

function getSupersampledDpr(viewportW: number, viewportH: number): number {
  const native = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const cap = Math.min(3, Math.max(2, native));
  const area = Math.max(1, viewportW * viewportH);
  return Math.max(1, Math.min(cap, Math.sqrt(12_000_000 / area)));
}

/**
 * The overscan for a viewport, or 0 (no overscan, repaint every pan frame as before) when
 * the padded canvases would pass ~16M px, iOS Safari's per-canvas limit.
 */
function getCanvasOverscan(viewportW: number, viewportH: number): number {
  const dpr = getSupersampledDpr(viewportW, viewportH);
  const ov = CANVAS_OVERSCAN_PX;
  const area = (viewportW + 2 * ov) * dpr * ((viewportH + 2 * ov) * dpr);
  return area <= 16_000_000 ? ov : 0;
}

function defaultTransform(): ViewportTransform {
  return {
    tx: typeof window !== 'undefined' && window.innerWidth >= 1100 ? 304 : 24,
    ty: 76,
    scale: 1.0,
  };
}

/** Where another device last read this page (the notebook's synced last visit). */
export interface StageResumeViewport {
  pageId: string;
  worldY: number;
  scale: number;
  at: number;
}

function readPersistedViewport(page: NotePage, resume?: StageResumeViewport | null): ViewportTransform | null {
  const local = readPageViewport(page.id);
  const remote = page.lastViewport;
  let chosen: { tx: number; ty: number; scale: number; updatedAt?: number } | null = null;
  if (local && remote) {
    const localTs = local.updatedAt ?? 0;
    const remoteTs = remote.updatedAt ?? 0;
    chosen = remoteTs > localTs ? remote : local;
  } else {
    chosen = local ?? remote ?? null;
  }
  // Read further on another device since: keep this screen's zoom and horizontal position
  // (screens differ), but scroll to the same place on the page.
  if (
    resume &&
    resume.pageId === page.id &&
    Number.isFinite(resume.worldY) &&
    resume.at > (chosen?.updatedAt ?? 0)
  ) {
    const base = chosen ?? defaultTransform();
    const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, chosen ? base.scale : resume.scale || 1));
    chosen = { tx: base.tx, ty: 76 - Math.max(0, resume.worldY) * scale, scale };
  }
  if (chosen) {
    return {
      tx: chosen.tx,
      ty: chosen.ty,
      scale: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, chosen.scale)),
    };
  }
  if (page.strokes.length > 0) {
    const last = page.strokes[page.strokes.length - 1];
    const base = defaultTransform();
    const minY = last?.bbox?.minY ?? last?.points?.[0]?.y;
    if (typeof minY === 'number' && Number.isFinite(minY)) {
      const targetWorldY = Math.max(0, minY - 180);
      return {
        ...base,
        ty: Math.round(76 - targetWorldY * base.scale),
      };
    }
  }
  return null;
}

function drawViewportPaper(
  ctx: CanvasRenderingContext2D,
  viewportW: number,
  viewportH: number,
  tx: number,
  ty: number,
  scale: number,
  worldWidth: number,
  worldHeight: number,
  template: PaperTemplate,
  darkPaper: boolean,
  dpr: number,
  options?: {
    paperColor?: string;
    lineColor?: string;
  },
): void {
  const pxW = Math.max(1, Math.round(viewportW * dpr));
  const pxH = Math.max(1, Math.round(viewportH * dpr));

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pxW, pxH);
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, tx * dpr, ty * dpr);
  ctx.beginPath();
  ctx.rect(0, 0, worldWidth, worldHeight);
  ctx.clip();

  const bg = options?.paperColor ?? (darkPaper ? '#1A1A19' : '#FDFCF9');
  ctx.fillStyle = darkPaper ? '#1A1A19' : bg;
  ctx.fillRect(0, 0, worldWidth, worldHeight);

  const visLeft = Math.max(0, -tx / scale);
  const visRight = Math.min(worldWidth, (viewportW - tx) / scale);
  const visTop = Math.max(0, -ty / scale);
  const visBottom = Math.min(worldHeight, (viewportH - ty) / scale);

  const lineColor =
    options?.lineColor ??
    (darkPaper ? 'rgba(245, 243, 238, 0.08)' : 'rgba(28, 27, 25, 0.085)');
  const marginColor = darkPaper ? 'rgba(224, 130, 98, 0.24)' : 'rgba(217, 119, 87, 0.22)';

  if (template === 'lined') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    const firstY = visTop <= 76 ? 76 : 76 + Math.ceil((visTop - 76) / 28) * 28;
    for (let wy = firstY; wy <= visBottom; wy += 28) {
      ctx.moveTo(visLeft, wy);
      ctx.lineTo(visRight, wy);
    }
    ctx.stroke();

    if (visLeft <= 73 && visRight >= 72) {
      ctx.strokeStyle = marginColor;
      ctx.beginPath();
      ctx.moveTo(72.5, visTop);
      ctx.lineTo(72.5, visBottom);
      ctx.stroke();
    }
  } else if (template === 'grid') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    const firstX = Math.max(24, Math.ceil(visLeft / 24) * 24);
    for (let x = firstX; x <= visRight; x += 24) {
      ctx.moveTo(x, visTop);
      ctx.lineTo(x, visBottom);
    }
    const firstY = Math.max(24, Math.ceil(visTop / 24) * 24);
    for (let wy = firstY; wy <= visBottom; wy += 24) {
      ctx.moveTo(visLeft, wy);
      ctx.lineTo(visRight, wy);
    }
    ctx.stroke();
  } else if (template === 'dotted') {
    ctx.fillStyle = darkPaper ? 'rgba(245, 243, 238, 0.2)' : 'rgba(28, 27, 25, 0.2)';
    const firstX = Math.max(24, Math.ceil(visLeft / 24) * 24);
    const firstY = Math.max(24, Math.ceil(visTop / 24) * 24);
    const radius = 1.15;
    // One path for every dot (they never overlap), so one fill per repaint, not one per dot.
    ctx.beginPath();
    for (let wy = firstY; wy <= visBottom; wy += 24) {
      for (let x = firstX; x < Math.min(worldWidth - 16, visRight); x += 24) {
        ctx.moveTo(x + radius, wy);
        ctx.arc(x, wy, radius, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  ctx.restore();
}

const AutoGrowTextBox = React.memo(function AutoGrowTextBox({
  tb,
  darkPaper,
  isSelected,
  activeTool,
  tx,
  ty,
  scale,
  onChangeText,
  onUpdateTextBox,
  onMove,
  onResize,
  onDelete,
}: {
  tb: TextBoxItem;
  darkPaper: boolean;
  isSelected: boolean;
  activeTool: ToolKind;
  tx: number;
  ty: number;
  scale: number;
  onChangeText: (text: string) => void;
  onUpdateTextBox: (patch: Partial<TextBoxItem>) => void;
  onMove: (dx: number, dy: number, commit: boolean) => void;
  onResize: (width: number) => void;
  onDelete: () => void;
}) {
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number } | null>(null);
  const wasEditedRef = useRef<boolean>(tb.text.trim().length > 0);
  const isTextMode = activeTool === 'text';
  const isDrawingOrErasing =
    activeTool === 'pen' ||
    activeTool === 'highlighter' ||
    activeTool === 'eraser-stroke' ||
    activeTool === 'eraser-pixel';

  useEffect(() => {
    if (tb.text === '' && isTextMode) {
      const raf = window.requestAnimationFrame(() => {
        areaRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [isTextMode]);

  const fontStyle: React.CSSProperties = {
    fontSize: `${tb.fontSize * scale}px`,
    lineHeight: `${tb.fontSize * 1.45 * scale}px`,
    fontWeight: tb.bold ? 700 : 400,
    fontStyle: tb.italic ? 'italic' : 'normal',
    textDecoration: tb.underline ? 'underline' : 'none',
    color: darkPaper ? '#f5f3ee' : tb.color || '#141413',
    fontFamily:
      tb.fontFamily === 'serif'
        ? 'var(--font-card)'
        : tb.fontFamily === 'mono'
          ? 'var(--font-mono)'
          : 'var(--font-ui)',
  };

  const nextFont =
    tb.fontFamily === 'sans' ? 'serif' : tb.fontFamily === 'serif' ? 'mono' : 'sans';

  return (
    <div
      data-testid={`text-box-${tb.id}`}
      data-no-canvas-touch={isDrawingOrErasing ? undefined : 'true'}
      onPointerDown={(e) => {
        if (!isDrawingOrErasing) e.stopPropagation();
      }}
      onTouchStart={(e) => {
        if (!isDrawingOrErasing) e.stopPropagation();
      }}
      style={{
        left: 0,
        top: 0,
        transform: `translate3d(${tx + tb.x * scale}px, ${ty + tb.y * scale}px, 0)`,
        width: tb.width * scale,
        padding: `${6 * scale}px`,
        willChange: 'transform',
      }}
      className={`group/tb absolute z-30 rounded-[18px] border transition-colors ${
        isDrawingOrErasing ? 'pointer-events-none' : 'pointer-events-auto'
      } ${
        isSelected
          ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)]'
          : isTextMode
            ? 'border-transparent hover:border-[var(--sn-accent)]/40 focus-within:border-[var(--sn-accent)]/60'
            : 'border-transparent'
      }`}
    >
      {/* Floating Liquid Glass Formatting Bar — ONLY visible in Text mode */}
      {isTextMode && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ bottom: 'calc(100% + 6px)', left: 0 }}
          className="lg-surface-strong absolute z-40 flex items-center justify-between gap-1 whitespace-nowrap rounded-full px-2 py-1 opacity-0 transition-opacity group-hover/tb:opacity-100 group-focus-within/tb:opacity-100"
        >
        <div
          data-testid={`text-box-drag-${tb.id}`}
          onPointerDown={(e) => {
            e.stopPropagation();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* ignore */
            }
            dragRef.current = { startX: e.clientX, startY: e.clientY };
          }}
          onPointerMove={(e) => {
            if (!dragRef.current) return;
            e.stopPropagation();
            onMove(
              (e.clientX - dragRef.current.startX) / scale,
              (e.clientY - dragRef.current.startY) / scale,
              false,
            );
            dragRef.current = { startX: e.clientX, startY: e.clientY };
          }}
          onPointerUp={(e) => {
            if (!dragRef.current) return;
            e.stopPropagation();
            dragRef.current = null;
            onMove(0, 0, true);
          }}
          title="Drag text box"
          className="flex h-5 cursor-grab items-center px-1 active:cursor-grabbing"
        >
          <span className="h-1 w-6 rounded-full bg-[var(--sn-accent)]/70" />
        </div>

        <div className="flex items-center gap-0.5 text-[11px] text-[var(--sn-ink)]">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onUpdateTextBox({ bold: !tb.bold })}
            title="Bold"
            className={`h-5 w-5 rounded-full font-bold transition ${
              tb.bold ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]' : 'hover:bg-[var(--sn-surface-soft)]'
            }`}
          >
            B
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onUpdateTextBox({ italic: !tb.italic })}
            title="Italic"
            className={`h-5 w-5 rounded-full italic transition ${
              tb.italic ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]' : 'hover:bg-[var(--sn-surface-soft)]'
            }`}
          >
            I
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onUpdateTextBox({ underline: !tb.underline })}
            title="Underline"
            className={`h-5 w-5 rounded-full underline transition ${
              tb.underline ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]' : 'hover:bg-[var(--sn-surface-soft)]'
            }`}
          >
            U
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onUpdateTextBox({ fontFamily: nextFont })}
            title="Cycle font (Sans / Serif / Mono)"
            className="rounded-full px-1.5 py-0.5 font-mono text-[10px] uppercase hover:bg-[var(--sn-surface-soft)]"
          >
            {tb.fontFamily}
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onUpdateTextBox({ fontSize: Math.max(11, tb.fontSize - 2) })}
            title="Smaller text"
            className="h-5 w-5 rounded-full text-[10px] hover:bg-[var(--sn-surface-soft)]"
          >
            A-
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onUpdateTextBox({ fontSize: Math.min(36, tb.fontSize + 2) })}
            title="Larger text"
            className="h-5 w-5 rounded-full text-[10px] hover:bg-[var(--sn-surface-soft)]"
          >
            A+
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onUpdateTextBox({ isChecklist: !tb.isChecklist })}
            title="Toggle checklist"
            className={`rounded-full px-1.5 py-0.5 text-[10px] ${
              tb.isChecklist ? 'bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]' : 'hover:bg-[var(--sn-surface-soft)]'
            }`}
          >
            ☑
          </button>
        </div>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          aria-label="Delete text box"
          className="inline-flex h-5 w-5 items-center justify-center rounded-full text-xs text-rose-500 hover:bg-rose-500/15"
        >
          ×
        </button>
      </div>
      )}

      <div className="flex items-start gap-2 px-1">
        {tb.isChecklist && (
          <input
            type="checkbox"
            checked={!!tb.checked}
            onChange={(e) => {
              e.stopPropagation();
              onUpdateTextBox({ checked: e.target.checked });
            }}
            className="mt-1.5 h-4 w-4 accent-[var(--sn-accent)]"
          />
        )}
        {/* CSS Grid auto-grow mirror ensures zero clipping while typing AND after blur */}
        <div className="grid w-full">
          <div
            aria-hidden="true"
            style={fontStyle}
            className="invisible col-start-1 row-start-1 min-h-[28px] whitespace-pre-wrap break-words"
          >
            {`${tb.text || ' '} `}
          </div>
          <textarea
            ref={areaRef}
            value={tb.text}
            readOnly={isDrawingOrErasing}
            tabIndex={isDrawingOrErasing ? -1 : undefined}
            placeholder=""
            autoFocus={tb.text === '' && isTextMode}
            onChange={(e) => {
              if (e.target.value.trim().length > 0) {
                wasEditedRef.current = true;
              }
              onChangeText(e.target.value);
            }}
            onBlur={(e) => {
              const related = e.relatedTarget as Node | null;
              const wrapper = e.currentTarget.closest('[data-testid^="text-box-"]');
              if (related && wrapper?.contains(related)) return;
              // Only auto-delete if user explicitly edited and cleared to empty; preserve newly created boxes
              if (wasEditedRef.current && !tb.text.trim()) {
                onDelete();
              }
            }}
            style={fontStyle}
            className={`col-start-1 row-start-1 w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-[var(--sn-subtle)] ${
              tb.isChecklist && tb.checked ? 'line-through opacity-60' : ''
            }`}
            rows={1}
          />
        </div>
      </div>

      {/* Right-edge resize handle */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          const startX = e.clientX;
          const origW = tb.width;
          const onMoveW = (me: PointerEvent) => {
            onResize(Math.max(140, Math.round(origW + (me.clientX - startX) / scale)));
          };
          const onUpW = () => {
            window.removeEventListener('pointermove', onMoveW);
            window.removeEventListener('pointerup', onUpW);
          };
          window.addEventListener('pointermove', onMoveW);
          window.addEventListener('pointerup', onUpW);
        }}
        className="absolute bottom-2 right-0 top-8 w-2 cursor-ew-resize opacity-0 group-hover/tb:opacity-100"
      />
    </div>
  );
});

/**
 * Pan bounds for fling momentum and wheel scrolling. The page may move until
 * its far edge sits 120px inside the viewport (plus a small overscroll at the
 * start). Bounds come from the document's world size; the viewport is only a
 * floor so short pages behave as before.
 */
export function clampStagePan(
  tx: number,
  ty: number,
  scale: number,
  world: { width: number; height: number },
  viewport: { width: number; height: number },
): { tx: number; ty: number } {
  const spanW = Math.max(world.width * scale, viewport.width * scale);
  const spanH = Math.max(world.height * scale, viewport.height * scale);
  return {
    tx: Math.min(240, Math.max(-(spanW - 120), tx)),
    ty: Math.min(180, Math.max(-(spanH - 120), ty)),
  };
}

/**
 * Zoom to `nextScale` so the world point under stage-local point (ax, ay) stays put.
 * Same maths as Ctrl+wheel and pinch; used by the zoom buttons and keyboard shortcuts.
 */
export function zoomTransformAround(
  prev: ViewportTransform,
  nextScale: number,
  ax: number,
  ay: number,
): ViewportTransform {
  return scaleTransformAround(prev, Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextScale)), ax, ay);
}

/** zoomTransformAround without the zoom limits (rubber band, spring-back, prepaint). */
function scaleTransformAround(
  prev: ViewportTransform,
  scale: number,
  ax: number,
  ay: number,
): ViewportTransform {
  const ratio = scale / Math.max(0.0001, prev.scale);
  return { tx: ax - (ax - prev.tx) * ratio, ty: ay - (ay - prev.ty) * ratio, scale };
}

const VirtualizedPrintoutTile = React.memo(function VirtualizedPrintoutTile({
  item,
  darkPaper,
  backingScale,
  onRendered,
}: {
  item: PlacedPrintoutPage;
  darkPaper: boolean;
  backingScale: number;
  onRendered?: (key: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const annCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onRenderedRef = useRef(onRendered);
  onRenderedRef.current = onRendered;
  const docRef = useRef(item.doc);
  docRef.current = item.doc;

  // When the tile leaves the window, stop its render and hand its bitmap back right away;
  // otherwise pages flung past keep rasterising and holding memory until GC.
  useEffect(() => {
    const canvas = canvasRef.current;
    return () => {
      if (!canvas) return;
      docRef.current.cancelRender?.(canvas);
      canvas.width = 0;
      canvas.height = 0;
    };
  }, []);

  // What the canvas last finished rendering. A small zoom-out keeps that sharper bitmap
  // (the GPU scales it down) instead of re-rasterising the page right after the gesture.
  const renderedRef = useRef<{
    doc: PrintoutDocument;
    pageIdx: number;
    darkPaper: boolean;
    scale: number;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const last = renderedRef.current;
    if (
      last &&
      last.doc === item.doc &&
      last.pageIdx === item.pageIdx &&
      last.darkPaper === darkPaper &&
      backingScale < last.scale &&
      backingScale >= last.scale * 0.6 &&
      canvas.width > 0
    ) {
      return;
    }
    let cancelled = false;
    void item.doc
      .renderPage(item.pageIdx, canvas, backingScale, { darkPaper, queued: true })
      .then(() => {
        if (cancelled) return;
        renderedRef.current = { doc: item.doc, pageIdx: item.pageIdx, darkPaper, scale: backingScale };
        onRenderedRef.current?.(item.key);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [item.doc, item.pageIdx, item.key, darkPaper, backingScale]);

  const relContentX = item.contentX - item.x;
  const relContentY = item.contentY - item.y;
  const bounds = item.lockedAnnotationBoundsUV;
  const boundsKey = bounds
    ? `${bounds.uMin}:${bounds.vMin}:${bounds.uMax}:${bounds.vMax}`
    : '';
  const annDoc = item.lockedAnnotationDoc;
  const annPageIdx = item.lockedAnnotationPdfPageIndex;
  const annDocRef = useRef(annDoc);
  annDocRef.current = annDoc;
  const hasAnnCanvas = Boolean(annDoc && annPageIdx !== undefined && bounds);

  // Same release for the locked-annotation canvas, only when it leaves (not on re-render).
  useEffect(() => {
    if (!hasAnnCanvas) return;
    const annCanvas = annCanvasRef.current;
    return () => {
      if (!annCanvas) return;
      annDocRef.current?.cancelRender?.(annCanvas);
      annCanvas.width = 0;
      annCanvas.height = 0;
    };
  }, [hasAnnCanvas]);

  useEffect(() => {
    const annCanvas = annCanvasRef.current;
    if (!annCanvas || !annDoc || annPageIdx === undefined || !bounds) return;
    const annInfo = annDoc.getPageInfo(annPageIdx);
    const annDisplayW = Math.max(2, (bounds.uMax - bounds.uMin) * item.contentWidth);
    const annBackingScale = Math.min(
      6,
      Math.max(2, backingScale * (annDisplayW / Math.max(1, annInfo.width))),
    );
    void annDoc
      .renderPage(annPageIdx, annCanvas, annBackingScale, {
        darkPaper,
        transparentBackground: true,
        queued: true,
      })
      .catch(() => {});
  }, [annDoc, annPageIdx, bounds, boundsKey, item.contentWidth, darkPaper, backingScale]);

  return (
    <div
      data-testid={`printout-tile-${item.pageIdx + 1}`}
      data-expanded-width={item.width}
      data-content-width={item.contentWidth}
      data-content-x={item.contentX}
      style={{
        left: `${item.x}px`,
        top: `${item.y}px`,
        width: `${item.width}px`,
        height: `${item.height}px`,
      }}
      className="pointer-events-none absolute z-[1] bg-transparent"
    >
      <canvas
        ref={canvasRef}
        data-testid={`printout-canvas-${item.pageIdx + 1}`}
        data-preview-layer="printout"
        style={{
          left: `${relContentX}px`,
          top: `${relContentY}px`,
          width: `${item.contentWidth}px`,
          height: `${item.contentHeight}px`,
          filter: darkPaper ? 'invert(0.92) hue-rotate(180deg)' : undefined,
        }}
        className="absolute block rounded-sm bg-white shadow-sm ring-1 ring-black/10"
      />
      {annDoc && annPageIdx !== undefined && bounds ? (
        <canvas
          ref={annCanvasRef}
          data-testid={`locked-annotation-layer-${item.pageIdx + 1}`}
          data-layer-kind="vector-pdf"
          data-preview-layer="annotation"
          style={{
            left: `${relContentX + bounds.uMin * item.contentWidth}px`,
            top: `${relContentY + bounds.vMin * item.contentHeight}px`,
            width: `${Math.max(2, (bounds.uMax - bounds.uMin) * item.contentWidth)}px`,
            height: `${Math.max(2, (bounds.vMax - bounds.vMin) * item.contentHeight)}px`,
            filter: darkPaper ? 'invert(0.92) hue-rotate(180deg)' : undefined,
          }}
          className="pointer-events-none absolute z-[2] block select-none"
        />
      ) : (
        item.lockedAnnotationUrl &&
        bounds && (
          <img
            src={item.lockedAnnotationUrl}
            alt={`Locked OneNote annotations page ${item.pageIdx + 1}`}
            data-testid={`locked-annotation-layer-${item.pageIdx + 1}`}
            data-layer-kind="raster-png"
            data-preview-layer="annotation"
            style={{
              left: `${relContentX + bounds.uMin * item.contentWidth}px`,
              top: `${relContentY + bounds.vMin * item.contentHeight}px`,
              width: `${Math.max(2, (bounds.uMax - bounds.uMin) * item.contentWidth)}px`,
              height: `${Math.max(2, (bounds.vMax - bounds.vMin) * item.contentHeight)}px`,
            }}
            className="pointer-events-none absolute z-[2] select-none"
          />
        )
      )}
      <span
        style={{
          left: `${relContentX + item.contentWidth - 8}px`,
          top: `${relContentY + 8}px`,
          transform: 'translateX(-100%)',
          writingMode: 'horizontal-tb',
        }}
        className="sn-tabular absolute z-[3] w-max whitespace-nowrap rounded bg-black/55 px-1.5 py-0.5 font-mono text-[10px] leading-none text-white/90"
      >
        {item.label}
      </span>
    </div>
  );
});

// Memoised: the editor re-renders on save/sync status; the stage only needs its own props.
export const ContinuousPageStage = React.memo(React.forwardRef<
  ContinuousPageStageHandle,
  ContinuousPageStageProps
>(function ContinuousPageStage(
  {
    page,
    activeTool,
    activeColor,
    activeSize,
    activeOpacity,
    darkPaper,
    fingerDrawing,
    shapeSnapEnabled,
    highlighterStraighten = true,
    autoFadeChrome = false,
    scribbleEraseEnabled,
    handwritingCleanup = true,
    ruler,
    onRulerChange,
    activeAudioClipId,
    activeAudioStartedAt,
    onTapAudioStroke,
    selectedStrokeIds,
    selectedTextBoxIds = [],
    onSelectionChange,
    selectedVectorShapeId = null,
    onSelectVectorShape,
    selectedAccountingShapeId = null,
    onSelectAccountingShape,
    onPageMutate,
    onUndo,
    onRedo,
    onZoomChange,
    onTogglePenEraser,
    onShapeSnapped,
    onExitTextTool: _onExitTextTool,
    onAutoAdvanceZoomTarget,
    onCanvasInteractionStart,
    onPlacedPagesChange,
    onViewportSettled,
    resumeViewport,
    onScrolledDownChange,
    onVisiblePageChange,
    zoomTarget,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageWorldRef = useRef<HTMLDivElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const paperCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const highlighterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverCursorRef = useRef<HTMLDivElement | null>(null);
  // Container rect shared by all coalesced samples of one pointer event (one layout read).
  const pointerRectRef = useRef<DOMRect | null>(null);
  const trackHeightRef = useRef(0);
  const autoFadeChromeRef = useRef(autoFadeChrome);
  autoFadeChromeRef.current = autoFadeChrome;
  const inkingClearTimerRef = useRef<number | null>(null);
  const markInking = (on: boolean) => {
    if (typeof document === 'undefined') return;
    if (inkingClearTimerRef.current !== null) {
      window.clearTimeout(inkingClearTimerRef.current);
      inkingClearTimerRef.current = null;
    }
    if (on) {
      if (autoFadeChromeRef.current) document.documentElement.dataset.snInking = '1';
      return;
    }
    if (!document.documentElement.dataset.snInking) return;
    inkingClearTimerRef.current = window.setTimeout(() => {
      inkingClearTimerRef.current = null;
      delete document.documentElement.dataset.snInking;
    }, 450);
  };
  const hideHoverCursor = () => {
    const el = hoverCursorRef.current;
    if (el && el.style.display !== 'none') el.style.display = 'none';
  };

  const [viewportSize, setViewportSize] = useState({ width: 1180, height: 740 });
  const viewportSizeRef = useRef(viewportSize);
  viewportSizeRef.current = viewportSize;
  const resumeViewportRef = useRef(resumeViewport);
  resumeViewportRef.current = resumeViewport;
  const [transform, setTransform] = useState<ViewportTransform>(
    () => readPersistedViewport(page, resumeViewport) ?? defaultTransform(),
  );
  const loadedPageIdRef = useRef<string>(page.id);
  const transformRef = useRef(transform);
  const committedTransformRef = useRef(transform);
  committedTransformRef.current = transform;
  const restoredWorldYRef = useRef<number>(
    Math.max(0, (76 - transform.ty) / Math.max(0.1, transform.scale)),
  );
  if (typeof window !== 'undefined' && textLayerRef.current) {
    textLayerRef.current.style.transform = '';
  }
  const renderedPrintoutTileKeysRef = useRef<Set<string>>(new Set());
  const settledTimerRef = useRef<number | null>(null);
  const settledDeferredSinceRef = useRef<number | null>(null);
  /** True while fingers, momentum, a zoom or a pointer gesture are live. Assigned below. */
  const isViewportBusyRef = useRef<() => boolean>(() => false);
  const lastViewportMoveTsRef = useRef(0);
  const onViewportSettledRef = useRef(onViewportSettled);
  onViewportSettledRef.current = onViewportSettled;
  const onScrolledDownChangeRef = useRef(onScrolledDownChange);
  onScrolledDownChangeRef.current = onScrolledDownChange;
  const onVisiblePageChangeRef = useRef(onVisiblePageChange);
  onVisiblePageChangeRef.current = onVisiblePageChange;
  const lastVisiblePageKeyRef = useRef<string>('');
  const scrolledDownRef = useRef(false);

  // Live brush used by the input pipeline. Tool buttons prime it synchronously so the next
  // Pencil touch uses the new tool even while the editor is still re-rendering.
  const brushRef = useRef<StageBrush>({
    tool: activeTool,
    color: activeColor,
    size: activeSize,
    opacity: activeOpacity,
  });
  const lastBrushPropsRef = useRef<StageBrush>(brushRef.current);
  {
    const last = lastBrushPropsRef.current;
    if (
      last.tool !== activeTool ||
      last.color !== activeColor ||
      last.size !== activeSize ||
      last.opacity !== activeOpacity
    ) {
      const next = { tool: activeTool, color: activeColor, size: activeSize, opacity: activeOpacity };
      lastBrushPropsRef.current = next;
      brushRef.current = next;
    }
  }

  // Hoisted core page, ink, spatial-index, and overlay refs (declared before any useMemo/useEffect)
  const pageRef = useRef(page);
  const lastPropPageRef = useRef(page);
  if (page !== lastPropPageRef.current) {
    lastPropPageRef.current = page;
    pageRef.current = page;
  }
  const resolvedStrokesRef = useRef<InkStroke[]>([]);
  const erasingWorkingStrokesRef = useRef<InkStroke[] | null>(null);
  const erasingDirtyRef = useRef(false);
  const eraserModeRef = useRef<'eraser-stroke' | 'eraser-pixel'>('eraser-stroke');
  const liveOverlayRafRef = useRef<number | null>(null);
  const liveCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const lastStylusTouchTsRef = useRef(0);
  const lastPointerClientRef = useRef<{ x: number; y: number } | null>(null);
  const canvasRenderedTransformRef = useRef<ViewportTransform>(transform);
  /** Viewport size and overscan the canvases were last painted with. */
  const canvasPaintedSizeRef = useRef({ w: 0, h: 0, ov: 0 });
  /** A content/size change is waiting: the next frame must repaint, not slide the bitmap. */
  const fullPaintPendingRef = useRef(true);
  const panSettleTimerRef = useRef<number | null>(null);
  const activeScaleTransformRef = useRef(false);
  const scaleCommitTimerRef = useRef<number | null>(null);
  /** The ease back inside the zoom limits after a rubber-band pinch. */
  const zoomSpringRef = useRef<{ raf: number; finish: () => void } | null>(null);
  /** Stage-local midpoint of the last pinch frame: the spring-back zooms about it. */
  const lastPinchAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const lastInterimPaintTsRef = useRef(0);
  /**
   * World Y range of page tiles kept mounted for a zoom-out still in progress (the usual
   * range follows the committed zoom, which only updates when the gesture ends).
   */
  const [liveTileRange, setLiveTileRange] = useState<{ top: number; bottom: number } | null>(null);
  const requestedTileRangeRef = useRef<{ top: number; bottom: number } | null>(null);
  const mountedTileRangeRef = useRef({ top: 0, bottom: Number.POSITIVE_INFINITY });
  // The one "ink touch" slot. It is held by the Pencil (stylus touch) or, with Finger Draw on,
  // by a finger; inkTouchIsStylusRef says which.
  const stylusTouchIdRef = useRef<number | null>(null);
  const inkTouchIsStylusRef = useRef(false);
  const inkTouchStartTsRef = useRef(0);
  // Pen-wins state. A pen driven by PointerEvents (PC / Android pens; on iPad only until the
  // stylus touchstart takes the stroke over), when it last lifted, and the finger contacts
  // (palm, knuckle, wrist) rejected because a pen was engaged: those stay ignored until they lift.
  const penPointerIdRef = useRef<number | null>(null);
  const penPointerSeenTsRef = useRef(0);
  const penLiftTsRef = useRef(-Infinity);
  const palmTouchIdsRef = useRef<Set<number>>(new Set());
  const penActiveTimerRef = useRef<number | null>(null);
  const lastInkPressureRef = useRef(0.5);
  /** `raw` is the scale the fingers ask for; past the limits the page shows less (rubber band). */
  const pinchStateRef = useRef<{ dist: number; cx: number; cy: number; raw: number } | null>(null);
  const lastWheelZoomTsRef = useRef(0);
  const gestureAnchorRef = useRef<{
    startScale: number;
    startTx: number;
    startTy: number;
    mx: number;
    my: number;
  } | null>(null);
  const scrollTrackRef = useRef<HTMLDivElement | null>(null);
  const scrollThumbRef = useRef<HTMLDivElement | null>(null);
  const scrollBarFadeTimerRef = useRef<number | null>(null);
  const scrollBarDraggingRef = useRef(false);
  const momentumRafRef = useRef<number | null>(null);
  const scrollAnimRafRef = useRef<number | null>(null);
  const renderRafRef = useRef<number | null>(null);
  const commitThrottleTimerRef = useRef<number | null>(null);
  const lastCommitTsRef = useRef(0);
  const panVelocityRef = useRef<{ vx: number; vy: number; lastTime: number }>({
    vx: 0,
    vy: 0,
    lastTime: 0,
  });

  const scheduleViewportSettled = useCallback((delayMs = 450) => {
    if (settledTimerRef.current) window.clearTimeout(settledTimerRef.current);
    // The capture is a long main-thread job (canvas readback and image encode). Fired mid-
    // gesture it showed up on iPad as a hitch, so wait until the viewport is still.
    const fire = () => {
      settledTimerRef.current = null;
      const now = performance.now();
      const since = settledDeferredSinceRef.current ?? now;
      const busy = now - since < PREVIEW_CAPTURE_MAX_DEFER_MS && isViewportBusyRef.current();
      const idleFor = now - lastViewportMoveTsRef.current;
      if (busy || idleFor < PREVIEW_CAPTURE_IDLE_MS) {
        settledDeferredSinceRef.current = since;
        settledTimerRef.current = window.setTimeout(
          fire,
          Math.max(150, PREVIEW_CAPTURE_IDLE_MS - idleFor),
        );
        return;
      }
      settledDeferredSinceRef.current = null;
      onViewportSettledRef.current?.();
    };
    settledTimerRef.current = window.setTimeout(fire, delayMs);
  }, []);

  const flushViewportNow = useCallback((targetPageId: string, vp: ViewportTransform) => {
    const safeScale = Math.max(0.1, vp.scale);
    writePageViewport(targetPageId, {
      tx: vp.tx,
      ty: vp.ty,
      scale: vp.scale,
      worldX: Math.max(0, -vp.tx / safeScale),
      worldY: Math.max(0, (76 - vp.ty) / safeScale),
      updatedAt: Date.now(),
    });
  }, []);

  const [isPanning, setIsPanning] = useState(false);
  const [continuousExtra, setContinuousExtra] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });
  /** Bumped on page switch so the placement memo re-reads the restored scroll position. */
  const [worldLayoutNonce, setWorldLayoutNonce] = useState(0);
  const [lastShapeLabel, setLastShapeLabel] = useState<string>('');
  const [selectionPreview, setSelectionPreview] = useState<{
    dx: number;
    dy: number;
    sx: number;
    sy: number;
    angleRad: number;
    cx: number;
    cy: number;
  } | null>(null);

  const [loadedDocs, setLoadedDocs] = useState<Map<string, PrintoutDocument>>(() => new Map());
  const loadedDocsRef = useRef(loadedDocs);
  loadedDocsRef.current = loadedDocs;
  const [searchHits, setSearchHits] = useState<{ hits: StageWorldRect[]; activeIndex: number }>({
    hits: [],
    activeIndex: -1,
  });
  const [loadedLockedAnnotationDocs, setLoadedLockedAnnotationDocs] = useState<
    Map<string, PrintoutDocument>
  >(() => new Map());
  const [imageUrls, setImageUrls] = useState<Map<string, string>>(() => new Map());
  const [lockedAnnotationUrls, setLockedAnnotationUrls] = useState<Map<string, string>>(
    () => new Map(),
  );

  const clearLiveOverlay = useCallback(() => {
    if (liveOverlayRafRef.current !== null) {
      window.cancelAnimationFrame(liveOverlayRafRef.current);
      liveOverlayRafRef.current = null;
    }
    const c = liveCanvasRef.current;
    if (!c) return;
    const ctx = liveCtxRef.current ?? c.getContext('2d');
    if (!ctx) return;
    liveCtxRef.current = ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
  }, []);

  /** A pen is touching the screen right now (Pencil touch or pen pointer). Reads refs only. */
  const isPenDown = useCallback((): boolean => {
    if (stylusTouchIdRef.current !== null && inkTouchIsStylusRef.current) return true;
    if (penPointerIdRef.current === null) return false;
    if (performance.now() - penPointerSeenTsRef.current > PEN_POINTER_STALE_MS) {
      // Lost pointerup: don't let a vanished pen turn every finger into a palm, or keep
      // templates locked against finger drags.
      penPointerIdRef.current = null;
      containerRef.current?.removeAttribute('data-pen-active');
      return false;
    }
    return true;
  }, []);

  /** Pen down, or lifted less than PEN_GRACE_MS ago: fingers are palms, not gestures. */
  const isPenEngaged = useCallback(
    (): boolean => isPenDown() || performance.now() - penLiftTsRef.current < PEN_GRACE_MS,
    [isPenDown],
  );

  // data-pen-active on the stage container mirrors pen engagement for child layers (accounting
  // templates ignore touch drags while it is set). Imperative DOM only: no React state.
  const markPenDown = useCallback(() => {
    if (penActiveTimerRef.current !== null) {
      window.clearTimeout(penActiveTimerRef.current);
      penActiveTimerRef.current = null;
    }
    containerRef.current?.setAttribute('data-pen-active', 'true');
  }, []);

  const markPenLift = useCallback(() => {
    penLiftTsRef.current = performance.now();
    if (penActiveTimerRef.current !== null) window.clearTimeout(penActiveTimerRef.current);
    penActiveTimerRef.current = window.setTimeout(() => {
      penActiveTimerRef.current = null;
      if (!isPenDown()) containerRef.current?.removeAttribute('data-pen-active');
    }, PEN_GRACE_MS);
  }, [isPenDown]);

  const resetAllPointerLocks = useCallback(() => {
    const penWasDown = isPenDown();
    activePointerIdRef.current = null;
    stylusTouchIdRef.current = null;
    inkTouchIsStylusRef.current = false;
    penPointerIdRef.current = null;
    palmTouchIdsRef.current.clear();
    activeModeRef.current = 'none';
    erasingWorkingStrokesRef.current = null;
    erasingDirtyRef.current = false;
    if (penWasDown) markPenLift();
    clearLiveOverlay();
  }, [clearLiveOverlay, isPenDown, markPenLift]);

  // Never leave the grace timer running, or the attribute set, after unmount.
  useEffect(() => {
    const el = containerRef.current;
    return () => {
      if (penActiveTimerRef.current !== null) window.clearTimeout(penActiveTimerRef.current);
      penActiveTimerRef.current = null;
      el?.removeAttribute('data-pen-active');
    };
  }, []);

  const handleTileRendered = useCallback(
    (tileKey: string) => {
      renderedPrintoutTileKeysRef.current.add(tileKey);
      scheduleViewportSettled(260);
    },
    [scheduleViewportSettled],
  );
  useEffect(() => {
      const prevPageId = loadedPageIdRef.current;
    if (prevPageId && prevPageId !== page.id) {
      flushViewportNow(prevPageId, transformRef.current);
    }
    loadedPageIdRef.current = page.id;
    renderedPrintoutTileKeysRef.current.clear();
    setContinuousExtra({ w: 0, h: 0 });
    setWorldLayoutNonce((n) => n + 1);
    const saved = readPersistedViewport(pageRef.current, resumeViewportRef.current);
    const nextT = saved ?? defaultTransform();
    restoredWorldYRef.current = Math.max(0, (76 - nextT.ty) / Math.max(0.1, nextT.scale));
    transformRef.current = nextT;
    setTransform(nextT);
    clearLiveOverlay();
  }, [page.id, clearLiveOverlay, flushViewportNow]);

  // Persist viewport progress per page.id (never triggers heavy preview capture on every scroll)
  useEffect(() => {
    if (loadedPageIdRef.current !== page.id) return;
    const timer = window.setTimeout(() => {
      flushViewportNow(page.id, transform);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [transform, page.id, flushViewportNow]);

  // Flush viewport immediately on pagehide / visibilitychange / unmount
  useEffect(() => {
    const onFlush = () => flushViewportNow(loadedPageIdRef.current, transformRef.current);
    const onVis = () => {
      if (document.visibilityState === 'hidden') onFlush();
    };
    window.addEventListener('pagehide', onFlush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', onFlush);
      document.removeEventListener('visibilitychange', onVis);
      onFlush();
      if (settledTimerRef.current) window.clearTimeout(settledTimerRef.current);
      if (scaleCommitTimerRef.current) window.clearTimeout(scaleCommitTimerRef.current);
      if (panSettleTimerRef.current) window.clearTimeout(panSettleTimerRef.current);
      if (scrollBarFadeTimerRef.current) window.clearTimeout(scrollBarFadeTimerRef.current);
      if (momentumRafRef.current) window.cancelAnimationFrame(momentumRafRef.current);
      if (scrollAnimRafRef.current) window.cancelAnimationFrame(scrollAnimRafRef.current);
      if (zoomSpringRef.current) {
        window.cancelAnimationFrame(zoomSpringRef.current.raf);
        zoomSpringRef.current = null;
      }
      setScaleGestureActive(activeScaleTransformRef, false);
      if (renderRafRef.current !== null) {
        window.cancelAnimationFrame(renderRafRef.current);
        renderRafRef.current = null;
      }
      if (liveOverlayRafRef.current !== null) {
        window.cancelAnimationFrame(liveOverlayRafRef.current);
        liveOverlayRafRef.current = null;
      }
      if (commitThrottleTimerRef.current) window.clearTimeout(commitThrottleTimerRef.current);
    };
  }, [flushViewportNow]);

  const printoutsKey = useMemo(
    () =>
      page.printouts
        .map(
          (pr) =>
            `${pr.id}:${pr.canonicalPdfBlobId ?? pr.blobId}:${pr.pageRange?.join('-') ?? ''}:${pr.lockedAnnotationPdfBlobId ?? ''}:${pr.isOriginalBase ? '1' : '0'}`,
        )
        .join('|'),
    [page.printouts],
  );

  // Load primary printout documents immediately; load separated vector OneNote annotation PDFs non-blocking in background
  useEffect(() => {
    let cancelled = false;
    const docsMap = new Map<string, PrintoutDocument>();
    const annDocsMap = new Map<string, PrintoutDocument>();

    (async () => {
      await Promise.all(
        page.printouts.map(async (pr) => {
          const targetBlobId = pr.canonicalPdfBlobId ?? pr.blobId;
          const blob = await loadBlobRecord(targetBlobId);
          if (cancelled || !blob) return;
          try {
            let doc: PrintoutDocument | null = null;
            if (pr.canonicalPdfBlobId || pr.kind === 'pdf') {
              doc = await loadPdfFromBuffer(blob.bytes, pr.fileName, pr.pageRange, {
                cacheKey: targetBlobId,
                knownTransforms: pr.pageTransforms,
                fast: true,
              });
            } else if (pr.kind === 'pptx') {
              doc = await loadPptxFromBuffer(blob.bytes, pr.fileName);
            } else if (pr.kind === 'docx') {
              doc = await loadDocxDocument(blob.bytes, pr.fileName);
            } else if (pr.kind === 'xlsx') {
              doc = await loadXlsxDocument(blob.bytes, pr.fileName);
            }
            if (doc) {
              if (cancelled) doc.dispose?.();
              else docsMap.set(pr.id, doc);
            }
          } catch {
            // ignore malformed doc
          }
        }),
      );
      if (cancelled) {
        docsMap.forEach((d) => d.dispose?.());
        return;
      }
      setLoadedDocs(docsMap);

      const annPrintouts = page.printouts.filter((pr) => Boolean(pr.lockedAnnotationPdfBlobId));
      if (annPrintouts.length === 0) {
        setLoadedLockedAnnotationDocs(annDocsMap);
        return;
      }
      await Promise.all(
        annPrintouts.map(async (pr) => {
          const annBlob = await loadBlobRecord(pr.lockedAnnotationPdfBlobId!);
          if (!annBlob || cancelled) return;
          try {
            const annDoc = await loadPdfFromBuffer(
              annBlob.bytes,
              `${pr.fileName}:annotations`,
              undefined,
              { cacheKey: pr.lockedAnnotationPdfBlobId, fast: true },
            );
            if (cancelled) annDoc.dispose?.();
            else annDocsMap.set(pr.id, annDoc);
          } catch {
            // ignore malformed annotation PDF
          }
        }),
      );
      if (!cancelled) {
        setLoadedLockedAnnotationDocs(annDocsMap);
      } else {
        annDocsMap.forEach((d) => d.dispose?.());
      }
    })();

    return () => {
      cancelled = true;
      docsMap.forEach((d) => d.dispose?.());
      annDocsMap.forEach((d) => d.dispose?.());
    };
  }, [printoutsKey]);

  // Load image blob URLs & legacy locked OneNote annotation layer PNG URLs in parallel (skipped if vector annotation PDF exists)
  useEffect(() => {
    let cancelled = false;
    const urls = new Map<string, string>();
    const lockedUrls = new Map<string, string>();
    (async () => {
      await Promise.all(
        page.images.map(async (img) => {
          const blob = await loadBlobRecord(img.blobId);
          if (!blob || cancelled) return;
          urls.set(img.id, URL.createObjectURL(new Blob([blob.bytes], { type: blob.mimeType })));
        }),
      );
      const legacyPngIds: string[] = [];
      for (const pr of page.printouts) {
        if (pr.lockedAnnotationPdfBlobId) continue;
        for (const tf of pr.pageTransforms ?? []) {
          if (tf.lockedAnnotationBlobId) legacyPngIds.push(tf.lockedAnnotationBlobId);
        }
      }
      await Promise.all(
        legacyPngIds.map(async (blobId) => {
          const blob = await loadBlobRecord(blobId);
          if (!blob || cancelled) return;
          lockedUrls.set(
            blobId,
            URL.createObjectURL(new Blob([blob.bytes], { type: blob.mimeType || 'image/png' })),
          );
        }),
      );
      if (!cancelled) {
        setImageUrls(urls);
        setLockedAnnotationUrls(lockedUrls);
      } else {
        urls.forEach((u) => URL.revokeObjectURL(u));
        lockedUrls.forEach((u) => URL.revokeObjectURL(u));
      }
    })();
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
      lockedUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [page.images, page.printouts]);

  const hasOriginalBasePrintout = useMemo(
    () => page.printouts.some((pr) => Boolean(pr.isOriginalBase)),
    [page.printouts],
  );
  const originalBaseStrokeSignature = useMemo(() => {
    if (!hasOriginalBasePrintout) return '';
    let maxMarginKey = '';
    for (const s of page.strokes) {
      if (s.coordSpace === 'normalized-page' && s.normalizedPoints?.length) {
        for (const np of s.normalizedPoints) {
          if (np.nx < 0 || np.nx > 1 || np.ny < 0 || np.ny > 1) {
            maxMarginKey += `${s.printoutId ?? ''}:${s.printoutPageIndex ?? 0}:${np.nx.toFixed(2)},${np.ny.toFixed(2)};`;
            break;
          }
        }
      }
    }
    return maxMarginKey;
  }, [hasOriginalBasePrintout, page.strokes]);

  const strokesExtent = useMemo(() => {
    let maxX = 0;
    let maxY = 0;
    for (const s of page.strokes) {
      if (s.bbox) {
        if (s.bbox.maxX > maxX) maxX = s.bbox.maxX;
        if (s.bbox.maxY > maxY) maxY = s.bbox.maxY;
      }
    }
    return { maxX, maxY };
  }, [page.strokes]);

  // Compute continuous printout placements & dynamic world dimensions (+700 right, +900 bottom)
  // Decoupled from page.strokes unless an original-base printout has margin strokes.
  const {
    placedPages,
    placedPageRects,
    worldWidth: baseWorldWidth,
    worldHeight: baseWorldHeight,
  } = useMemo(() => {
    const items: PlacedPrintoutPage[] = [];
    const rects: PlacedPageRect[] = [];
    let maxW =
      page.paperSize === 'a4'
        ? 794
        : page.paperSize === 'a5'
          ? 560
          : page.paperSize === 'a6'
            ? 420
            : 1480;
    let maxY = page.paperSize === 'a4' ? 1123 : 1400;

    const normalizedStrokesByPage = new Map<string, InkStroke[]>();
    const normalizedStrokesByIdxFallback = new Map<number, InkStroke[]>();
    if (hasOriginalBasePrintout) {
      for (const s of pageRef.current.strokes) {
        if (s.coordSpace !== 'normalized-page') continue;
        const pIdx = s.printoutPageIndex ?? 0;
        if (s.printoutId) {
          const key = `${s.printoutId}::${pIdx}`;
          const list = normalizedStrokesByPage.get(key);
          if (list) list.push(s);
          else normalizedStrokesByPage.set(key, [s]);
        } else {
          const list = normalizedStrokesByIdxFallback.get(pIdx);
          if (list) list.push(s);
          else normalizedStrokesByIdxFallback.set(pIdx, [s]);
        }
      }
    }

    let runningY = 0;
    for (const pr of page.printouts) {
      const doc = loadedDocs.get(pr.id);
      if (!doc) {
        const estimatedPages = pr.pageTransforms?.length
          ? pr.pageTransforms.length
          : pr.pageRange
            ? Math.max(1, pr.pageRange[1] - pr.pageRange[0] + 1)
            : 1;
        runningY = Math.max(runningY, pr.y) + estimatedPages * 1000;
        maxW = Math.max(maxW, pr.x + pr.width + 700);
        maxY = Math.max(maxY, runningY + 900);
        continue;
      }
      let curY = Math.max(pr.y, runningY) + (pr.offsetY ?? 0);
      const drawX = pr.x + (pr.offsetX ?? 0);
      for (let i = 0; i < doc.pageCount; i++) {
        const info = doc.getPageInfo(i) as PrintoutPageInfo & {
          rawWidthPt?: number;
          rawHeightPt?: number;
        };
        const tf = pr.pageTransforms?.[i];

        if (pr.isOriginalBase) {
          const origW = info.rawWidthPt ?? tf?.originalPageSizePt.width ?? info.width;
          const origH = info.rawHeightPt ?? tf?.originalPageSizePt.height ?? info.height;
          const worldPerPt = pr.width / Math.max(1, origW);

          const specificStrokes = normalizedStrokesByPage.get(`${pr.id}::${i}`);
          const fallbackStrokes = normalizedStrokesByIdxFallback.get(i);
          const strokesForPage =
            specificStrokes && fallbackStrokes
              ? [...specificStrokes, ...fallbackStrokes]
              : specificStrokes ?? fallbackStrokes ?? [];
          const lockedBoundsUV = tf?.lockedAnnotationBoundsUV;
          const metrics = computeExpandedCanvasMetrics({
            originalWidthPt: origW,
            originalHeightPt: origH,
            rectPt: tf?.rectPt,
            strokesForPage,
            lockedAnnotationBoundsUV: lockedBoundsUV,
            extensionPt: pr.annotationExtensionPt,
          });

          const tileW = Math.round(metrics.expandedWidthPt * worldPerPt);
          const tileH = Math.round(metrics.expandedHeightPt * worldPerPt);
          // Anchor the original PDF canvas at its previous world position so
          // changing extension (or adding margin ink) never shifts page ink.
          const contentX = drawX;
          const contentY = curY;
          const tileX = contentX - metrics.origOffsetXPt * worldPerPt;
          const tileY = contentY - metrics.origOffsetYPt * worldPerPt;
          const contentWidth = Math.round(origW * worldPerPt);
          const contentHeight = Math.round(origH * worldPerPt);
          const lockedUrl = tf?.lockedAnnotationBlobId
            ? lockedAnnotationUrls.get(tf.lockedAnnotationBlobId)
            : undefined;
          const lockedAnnDoc = loadedLockedAnnotationDocs.get(pr.id);

          items.push({
            key: `${pr.id}_${i}`,
            printoutId: pr.id,
            doc,
            pageIdx: i,
            x: tileX,
            y: tileY,
            width: tileW,
            height: tileH,
            contentX,
            contentY,
            contentWidth,
            contentHeight,
            rawWidthPt: origW,
            rawHeightPt: origH,
            isOriginalBase: true,
            lockedAnnotationUrl: lockedUrl,
            lockedAnnotationDoc: lockedAnnDoc,
            lockedAnnotationPdfPageIndex: tf?.lockedAnnotationPdfPageIndex,
            lockedAnnotationBoundsUV: lockedBoundsUV,
            label: `${info.label ?? `Page ${i + 1}`} / ${doc.pageCount}`,
          });
          rects.push({
            printoutId: pr.id,
            pageIndex: i,
            x: tileX,
            y: tileY,
            width: tileW,
            height: tileH,
            contentX,
            contentY,
            contentWidth,
            contentHeight,
            rawWidthPt: origW,
            rawHeightPt: origH,
            sourceWidthPt: tf?.sourcePageSizePt.width,
            sourceHeightPt: tf?.sourcePageSizePt.height,
            rectPt: tf?.rectPt,
            expandedMinXPt: metrics.minXPt,
            expandedMinYPt: metrics.minYPt,
            expandedWidthPt: metrics.expandedWidthPt,
            expandedHeightPt: metrics.expandedHeightPt,
            isOriginalBase: true,
          });
          maxW = Math.max(maxW, tileX + tileW + 700);
          curY = tileY + tileH + 36;
        } else {
          const ratio = pr.width / Math.max(1, info.width);
          const drawH = Math.round(info.height * ratio);
          const rawW = info.rawWidthPt ?? tf?.sourcePageSizePt.width ?? info.width;
          const rawH = info.rawHeightPt ?? tf?.sourcePageSizePt.height ?? info.height;
          const rectPt = tf?.rectPt ??
            info.detectedPrintoutRectPt ?? { x: 0, y: 0, width: rawW, height: rawH };
          const wPerPtX = pr.width / Math.max(1, rawW);
          const wPerPtY = drawH / Math.max(1, rawH);
          const extensionPt = Math.max(0, pr.annotationExtensionPt ?? 0);
          const extX = extensionPt * wPerPtX;
          const extY = extensionPt * wPerPtY;
          const tileX = drawX - extX;
          const tileY = curY - extY;
          const tileW = pr.width + extX * 2;
          const tileH = drawH + extY * 2;
          const contentX = drawX + rectPt.x * wPerPtX;
          const contentY = curY + rectPt.y * wPerPtY;
          const contentWidth = rectPt.width * wPerPtX;
          const contentHeight = rectPt.height * wPerPtY;

          items.push({
            key: `${pr.id}_${i}`,
            printoutId: pr.id,
            doc,
            pageIdx: i,
            x: tileX,
            y: tileY,
            width: tileW,
            height: tileH,
            contentX,
            contentY,
            contentWidth,
            contentHeight,
            rawWidthPt: tf?.originalPageSizePt.width ?? rectPt.width,
            rawHeightPt: tf?.originalPageSizePt.height ?? rectPt.height,
            isOriginalBase: false,
            label: `${info.label ?? `Page ${i + 1}`} / ${doc.pageCount}`,
          });
          rects.push({
            printoutId: pr.id,
            pageIndex: i,
            x: tileX,
            y: tileY,
            width: tileW,
            height: tileH,
            contentX,
            contentY,
            contentWidth,
            contentHeight,
            rawWidthPt: tf?.originalPageSizePt.width ?? rectPt.width,
            rawHeightPt: tf?.originalPageSizePt.height ?? rectPt.height,
            sourceWidthPt: rawW,
            sourceHeightPt: rawH,
            rectPt,
            isOriginalBase: false,
          });
          maxW = Math.max(maxW, tileX + tileW + 700);
          curY = tileY + tileH + 36;
        }
      }
      runningY = curY + 24;
      maxY = Math.max(maxY, runningY + 900);
    }

    maxW = Math.max(maxW, strokesExtent.maxX + 700);
    maxY = Math.max(maxY, strokesExtent.maxY + 900);
    for (const tb of page.textBoxes) {
      maxW = Math.max(maxW, tb.x + tb.width + 700);
      maxY = Math.max(maxY, tb.y + tb.height + 900);
    }
    for (const sh of page.shapes ?? []) {
      maxW = Math.max(maxW, sh.x + sh.width + 700);
      maxY = Math.max(maxY, sh.y + sh.height + 900);
    }
    for (const ac of page.accountingShapes ?? []) {
      maxW = Math.max(maxW, ac.x + ac.width + 700);
      maxY = Math.max(maxY, ac.y + (ac.height ?? 360) + 900);
    }
    for (const img of page.images) {
      maxW = Math.max(maxW, img.x + img.width + 700);
      maxY = Math.max(maxY, img.y + img.height + 900);
    }
    for (const tbl of page.tables) {
      maxW = Math.max(maxW, tbl.x + tbl.width + 700);
      maxY = Math.max(maxY, tbl.y + tbl.rows.length * 44 + 900);
    }

    if (restoredWorldYRef.current > 0) {
      maxY = Math.max(maxY, restoredWorldYRef.current + viewportSizeRef.current.height + 900);
    }

    return {
      placedPages: items,
      placedPageRects: rects,
      worldWidth: Math.ceil(maxW),
      worldHeight: Math.ceil(maxY),
    };
  }, [
    page.printouts,
    hasOriginalBasePrintout,
    originalBaseStrokeSignature,
    strokesExtent,
    page.textBoxes,
    page.shapes,
    page.accountingShapes,
    page.images,
    page.tables,
    page.paperSize,
    loadedDocs,
    loadedLockedAnnotationDocs,
    lockedAnnotationUrls,
    worldLayoutNonce,
  ]);
  // The endless canvas grows outside the memo, so growing it while scrolling keeps the
  // placements (and every resolved stroke) as they are.
  const worldWidth =
    page.paperSize === 'continuous'
      ? Math.max(baseWorldWidth, Math.ceil(continuousExtra.w))
      : baseWorldWidth;
  const worldHeight =
    page.paperSize === 'continuous'
      ? Math.max(baseWorldHeight, Math.ceil(continuousExtra.h))
      : baseWorldHeight;

  const placedPageRectsRef = useRef<PlacedPageRect[]>(placedPageRects);
  placedPageRectsRef.current = placedPageRects;
  const placedPagesRef = useRef<PlacedPrintoutPage[]>(placedPages);
  placedPagesRef.current = placedPages;
  const visibleTileKeysRef = useRef<string>('');
  const worldDimsRef = useRef({ width: worldWidth, height: worldHeight });
  worldDimsRef.current = { width: worldWidth, height: worldHeight };

  const updateVerticalScrollbar = useCallback((t: ViewportTransform, showActive: boolean) => {
    const track = scrollTrackRef.current;
    const thumb = scrollThumbRef.current;
    if (!track || !thumb) return;
    const vs = viewportSizeRef.current;
    const wd = worldDimsRef.current;
    const contentSpanPx = Math.max(vs.height, wd.height * t.scale);
    const maxScrollPx = Math.max(0, contentSpanPx - vs.height);
    if (maxScrollPx < 40) {
      track.style.opacity = '0';
      track.style.pointerEvents = 'none';
      return;
    }
    if (track.style.pointerEvents !== 'auto') track.style.pointerEvents = 'auto';
    const scrollPos = Math.max(0, Math.min(maxScrollPx, 76 - t.ty));
    // Height from a ResizeObserver, so the per-frame update never forces a layout flush.
    const trackH = trackHeightRef.current || track.clientHeight || Math.max(120, vs.height - 160);
    const thumbH = Math.max(32, Math.min(trackH * 0.65, (vs.height / contentSpanPx) * trackH));
    const progress = maxScrollPx > 0 ? scrollPos / maxScrollPx : 0;
    const thumbY = progress * Math.max(0, trackH - thumbH);
    thumb.style.height = `${thumbH}px`;
    thumb.style.transform = `translate3d(0, ${thumbY}px, 0)`;

    if (showActive) {
      track.style.opacity = '1';
      if (scrollBarFadeTimerRef.current) window.clearTimeout(scrollBarFadeTimerRef.current);
      if (!scrollBarDraggingRef.current) {
        scrollBarFadeTimerRef.current = window.setTimeout(() => {
          if (scrollTrackRef.current && !scrollBarDraggingRef.current) {
            scrollTrackRef.current.style.opacity = '0.24';
          }
        }, 1100);
      }
    }
  }, []);

  /**
   * Repaint the paper, highlighter and ink canvases, at the live transform or at `at` (a
   * zoomed-out transform mid-pinch, which the CSS shift then scales up to the live one).
   */
  const paintCanvasesNow = useCallback((at?: ViewportTransform) => {
    const t = at ?? transformRef.current;
    const vs = viewportSizeRef.current;
    const wd = worldDimsRef.current;
    const curPage = pageRef.current;
    const dpr = getSupersampledDpr(vs.width, vs.height);
    const ov = getCanvasOverscan(vs.width, vs.height);
    const pw = Math.max(1, Math.round((vs.width + 2 * ov) * dpr));
    const ph = Math.max(1, Math.round((vs.height + 2 * ov) * dpr));

    canvasRenderedTransformRef.current = { ...t };
    canvasPaintedSizeRef.current = { w: vs.width, h: vs.height, ov };
    fullPaintPendingRef.current = false;
    if (panSettleTimerRef.current !== null) {
      window.clearTimeout(panSettleTimerRef.current);
      panSettleTimerRef.current = null;
    }
    if (paperCanvasRef.current) paperCanvasRef.current.style.transform = '';
    if (highlighterCanvasRef.current) highlighterCanvasRef.current.style.transform = '';
    if (inkCanvasRef.current) inkCanvasRef.current.style.transform = '';

    const paperC = paperCanvasRef.current;
    if (paperC) {
      if (paperC.width !== pw) paperC.width = pw;
      if (paperC.height !== ph) paperC.height = ph;
      const pCtx = paperC.getContext('2d');
      if (pCtx) {
        drawViewportPaper(
          pCtx,
          vs.width + 2 * ov,
          vs.height + 2 * ov,
          t.tx + ov,
          t.ty + ov,
          t.scale,
          wd.width,
          wd.height,
          curPage.paperTemplate,
          darkPaper,
          dpr,
          {
            paperColor: curPage.paperColor,
            lineColor: curPage.lineColor,
          },
        );
      }
    }

    const activeStrokes = erasingWorkingStrokesRef.current ?? resolvedStrokesRef.current;
    const visMinX = -(t.tx + ov) / Math.max(0.01, t.scale) - 40;
    const visMaxX = (vs.width + ov - t.tx) / Math.max(0.01, t.scale) + 40;
    const visMinY = -(t.ty + ov) / Math.max(0.01, t.scale) - 40;
    const visMaxY = (vs.height + ov - t.ty) / Math.max(0.01, t.scale) + 40;

    const paintLayer = (canvas: HTMLCanvasElement | null, isHl: boolean) => {
      if (!canvas) return;
      if (canvas.width !== pw) canvas.width = pw;
      if (canvas.height !== ph) canvas.height = ph;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      ctx.setTransform(dpr * t.scale, 0, 0, dpr * t.scale, (t.tx + ov) * dpr, (t.ty + ov) * dpr);
      let drawn = 0;
      for (const stroke of activeStrokes) {
        if (isHl ? stroke.tool !== 'highlighter' : stroke.tool === 'highlighter') continue;
        if (
          stroke.bbox.maxX < visMinX ||
          stroke.bbox.minX > visMaxX ||
          stroke.bbox.maxY < visMinY ||
          stroke.bbox.minY > visMaxY
        ) {
          continue;
        }
        drawStroke(ctx, stroke, { darkPaper, cacheOutline: true });
        drawn += 1;
      }
      ctx.restore();
      if (isHl) {
        // The highlighter layer blends (multiply/screen) with everything under it on every
        // composited frame; with nothing on it, take it out of the page entirely.
        const display = drawn > 0 ? '' : 'none';
        if (canvas.style.display !== display) canvas.style.display = display;
      }
    };

    paintLayer(highlighterCanvasRef.current, true);
    paintLayer(inkCanvasRef.current, false);
  }, [darkPaper]);

  const renderViewportNow = useCallback(() => {
    const t = transformRef.current;
    if (stageWorldRef.current) {
      stageWorldRef.current.style.transform = `translate3d(${t.tx}px, ${t.ty}px, 0) scale(${t.scale})`;
    }
    if (textLayerRef.current) {
      const ct = committedTransformRef.current;
      const sRatio = t.scale / Math.max(0.01, ct.scale);
      const dx = t.tx - ct.tx * sRatio;
      const dy = t.ty - ct.ty * sRatio;
      if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05 || Math.abs(sRatio - 1) > 0.0005) {
        textLayerRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sRatio})`;
      } else {
        textLayerRef.current.style.transform = '';
      }
    }
    if (containerRef.current) {
      const z = t.scale.toFixed(2);
      if (containerRef.current.dataset.zoom !== z) containerRef.current.dataset.zoom = z;
    }
    const worldY = Math.max(0, (76 - t.ty) / Math.max(0.1, t.scale));
    const isScrolled = worldY > 360;
    if (isScrolled !== scrolledDownRef.current) {
      scrolledDownRef.current = isScrolled;
      onScrolledDownChangeRef.current?.(isScrolled);
    }
    if (onVisiblePageChangeRef.current) {
      const rects = placedPageRectsRef.current;
      const anchorY = (viewportSizeRef.current.height * 0.4 - t.ty) / Math.max(0.1, t.scale);
      // Rects are laid out top to bottom: binary search for the last one starting above the anchor.
      let lo = 0;
      let hi = rects.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (rects[mid].y <= anchorY) {
          found = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      const r = found >= 0 ? rects[found] : rects[0];
      const key = r ? r.printoutId + ':' + r.pageIndex + ':' + rects.length : '';
      if (key !== lastVisiblePageKeyRef.current) {
        lastVisiblePageKeyRef.current = key;
        if (!r) {
          onVisiblePageChangeRef.current(null);
        } else {
          let count = 0;
          for (const x of rects) if (x.printoutId === r.printoutId) count++;
          onVisiblePageChangeRef.current({
            printoutId: r.printoutId,
            pageIndex: r.pageIndex,
            pageNumber: r.pageIndex + 1,
            pageCount: count,
          });
        }
      }
    }
    updateVerticalScrollbar(t, activeScaleTransformRef.current);

    const rt = canvasRenderedTransformRef.current;
    const painted = canvasPaintedSizeRef.current;
    const setCanvasShift = (shift: string) => {
      for (const c of [paperCanvasRef.current, highlighterCanvasRef.current, inkCanvasRef.current]) {
        if (c && c.style.transform !== shift) c.style.transform = shift;
      }
    };

    if (activeScaleTransformRef.current) {
      const vsz = viewportSizeRef.current;
      // The canvases sit at (-ov, -ov) with their transform origin there, so scaling about
      // that corner needs ov * (1 - sRatio) added back to keep the zoom anchored.
      const shiftFor = (r: ViewportTransform, p: { w: number; h: number; ov: number }) => {
        const sRatio = t.scale / Math.max(0.01, r.scale);
        const dx = t.tx - r.tx * sRatio + p.ov * (1 - sRatio);
        const dy = t.ty - r.ty * sRatio + p.ov * (1 - sRatio);
        const left = -p.ov + dx;
        const top = -p.ov + dy;
        const covered =
          left <= 0.5 &&
          top <= 0.5 &&
          left + (p.w + 2 * p.ov) * sRatio >= vsz.width - 0.5 &&
          top + (p.h + 2 * p.ov) * sRatio >= vsz.height - 0.5;
        return { sRatio, dx, dy, covered };
      };
      // How far further out than the live zoom to prepare for (tiles and the interim repaint).
      const zoomOutAhead = (sRatio: number) =>
        sRatio < 1
          ? Math.min(1, Math.max(ZOOM_OUT_PREPAINT_FACTOR, (MIN_ZOOM * 0.8) / Math.max(0.01, t.scale)))
          : 1;
      let shift = shiftFor(rt, painted);
      const nowTs = performance.now();
      if (!shift.covered && nowTs - lastInterimPaintTsRef.current > 40) {
        // The bitmap no longer reaches the screen edges (a zoom-out, or a pinch that moved far):
        // repaint once, zoomed further out than the live view, and keep scaling that.
        lastInterimPaintTsRef.current = nowTs;
        const k = zoomOutAhead(shift.sRatio);
        paintCanvasesNow(
          k < 1 ? scaleTransformAround(t, t.scale * k, vsz.width / 2, vsz.height / 2) : { ...t },
        );
        shift = shiftFor(canvasRenderedTransformRef.current, canvasPaintedSizeRef.current);
      }
      setCanvasShift(
        Math.abs(shift.sRatio - 1) > 0.0005
          ? `translate3d(${shift.dx}px, ${shift.dy}px, 0) scale(${shift.sRatio})`
          : `translate3d(${shift.dx}px, ${shift.dy}px, 0)`,
      );

      // Page tiles follow the committed zoom; mount the ones a zoom-out is bringing into view
      // now (they show as blank pages and rasterise once the gesture ends).
      const liveTop = -t.ty / Math.max(0.01, t.scale);
      const liveBottom = (vsz.height - t.ty) / Math.max(0.01, t.scale);
      const mounted = mountedTileRangeRef.current;
      const requested = requestedTileRangeRef.current;
      if (
        (liveTop < mounted.top || liveBottom > mounted.bottom) &&
        (!requested || liveTop < requested.top || liveBottom > requested.bottom)
      ) {
        const k = zoomOutAhead(t.scale / Math.max(0.01, committedTransformRef.current.scale));
        const extra = ((liveBottom - liveTop) * (1 / k - 1)) / 2 + vsz.height * 0.35;
        const next = { top: Math.max(0, liveTop - extra), bottom: liveBottom + extra };
        requestedTileRangeRef.current = next;
        setLiveTileRange(next);
      }
      return;
    }

    // A pure pan that stays inside the painted margin: slide the bitmap, repaint on settle.
    const vs = viewportSizeRef.current;
    const pdx = t.tx - rt.tx;
    const pdy = t.ty - rt.ty;
    if (
      !fullPaintPendingRef.current &&
      painted.ov > 0 &&
      painted.w === vs.width &&
      painted.h === vs.height &&
      t.scale === rt.scale &&
      Math.abs(pdx) <= painted.ov &&
      Math.abs(pdy) <= painted.ov
    ) {
      if (pdx === 0 && pdy === 0) {
        setCanvasShift('');
        return;
      }
      setCanvasShift(`translate3d(${pdx}px, ${pdy}px, 0)`);
      if (panSettleTimerRef.current !== null) window.clearTimeout(panSettleTimerRef.current);
      panSettleTimerRef.current = window.setTimeout(() => {
        panSettleTimerRef.current = null;
        if (activeScaleTransformRef.current) {
          fullPaintPendingRef.current = true;
          return;
        }
        paintCanvasesNow();
      }, PAN_SETTLE_REPAINT_MS);
      return;
    }

    paintCanvasesNow();
  }, [paintCanvasesNow, updateVerticalScrollbar]);

  /**
   * Render on the next frame. A `panOnly` request (the view moved, nothing else changed) may
   * slide the existing bitmap; any other request repaints the canvases.
   */
  const scheduleRenderFrame = useCallback((opts?: { panOnly?: boolean }) => {
    if (opts?.panOnly !== true) fullPaintPendingRef.current = true;
    if (renderRafRef.current !== null) return;
    renderRafRef.current = window.requestAnimationFrame(() => {
      renderRafRef.current = null;
      renderViewportNow();
    });
  }, [renderViewportNow]);

  const applyLiveTransform = useCallback(
    (
      updater: ViewportTransform | ((prev: ViewportTransform) => ViewportTransform),
      opts?: { immediateCommit?: boolean },
    ) => {
      const prev = transformRef.current;
      const next = typeof updater === 'function' ? updater(prev) : updater;
      const scaleChanged = Math.abs(next.scale - prev.scale) > 0.0001;
      transformRef.current = next;
      lastViewportMoveTsRef.current = performance.now();

      if (scaleChanged && !opts?.immediateCommit) {
        setScaleGestureActive(activeScaleTransformRef, true);
        if (scaleCommitTimerRef.current !== null) window.clearTimeout(scaleCommitTimerRef.current);
        // Fingers (or a trackpad pinch) still down: the gesture commits when it ends, so only
        // a longer pause commits early. That keeps the commit's repaint out of the pinch.
        const held = pinchStateRef.current !== null || gestureAnchorRef.current !== null;
        scaleCommitTimerRef.current = window.setTimeout(() => {
          scaleCommitTimerRef.current = null;
          setScaleGestureActive(activeScaleTransformRef, false);
          paintCanvasesNow();
          lastCommitTsRef.current = performance.now();
          setTransform(transformRef.current);
        }, held ? SCALE_COMMIT_HELD_MS : SCALE_COMMIT_IDLE_MS);
        scheduleRenderFrame();
        return;
      }

      if (opts?.immediateCommit) {
        setScaleGestureActive(activeScaleTransformRef, false);
        if (scaleCommitTimerRef.current !== null) {
          window.clearTimeout(scaleCommitTimerRef.current);
          scaleCommitTimerRef.current = null;
        }
        if (commitThrottleTimerRef.current !== null) {
          window.clearTimeout(commitThrottleTimerRef.current);
          commitThrottleTimerRef.current = null;
        }
        scheduleRenderFrame();
        lastCommitTsRef.current = performance.now();
        setTransform(next);
        return;
      }

      scheduleRenderFrame({ panOnly: true });
      const now = performance.now();
      if (now - lastCommitTsRef.current >= 100) {
        lastCommitTsRef.current = now;
        setTransform(next);
      }
      if (commitThrottleTimerRef.current !== null) window.clearTimeout(commitThrottleTimerRef.current);
      commitThrottleTimerRef.current = window.setTimeout(() => {
        commitThrottleTimerRef.current = null;
        lastCommitTsRef.current = performance.now();
        setTransform(transformRef.current);
      }, 90);
    },
    [scheduleRenderFrame, paintCanvasesNow],
  );

  /**
   * Ease a rubber-banded zoom back inside the limits about (anchor), then commit. Returns
   * false (and does nothing) when the zoom is already inside them.
   */
  const startZoomSpringBack = useCallback(
    (anchor: { x: number; y: number } | null): boolean => {
      const from = transformRef.current.scale;
      const to = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, from));
      if (!(Math.abs(to - from) > 0.0005)) return false;
      if (zoomSpringRef.current) return true;
      const vs = viewportSizeRef.current;
      const ax = anchor?.x ?? vs.width / 2;
      const ay = anchor?.y ?? vs.height / 2;
      const startTs = performance.now();
      const stepTo = (scale: number, final: boolean) =>
        applyLiveTransform(
          (prev) => scaleTransformAround(prev, scale, ax, ay),
          final ? { immediateCommit: true } : undefined,
        );
      const frame = () => {
        const spring = zoomSpringRef.current;
        if (!spring) return;
        const p = Math.min(1, Math.max(0, (performance.now() - startTs) / ZOOM_SPRING_BACK_MS));
        if (p >= 1) {
          zoomSpringRef.current = null;
          stepTo(to, true);
          return;
        }
        stepTo(from + (to - from) * (1 - Math.pow(1 - p, 3)), false);
        spring.raf = window.requestAnimationFrame(frame);
      };
      const finish = () => {
        const spring = zoomSpringRef.current;
        if (!spring) return;
        window.cancelAnimationFrame(spring.raf);
        zoomSpringRef.current = null;
        stepTo(to, true);
      };
      zoomSpringRef.current = { raf: window.requestAnimationFrame(frame), finish };
      return true;
    },
    [applyLiveTransform],
  );

  const cancelMomentum = useCallback(() => {
    // A new touch, wheel or jump lands the spring-back at its end at once.
    zoomSpringRef.current?.finish();
    if (momentumRafRef.current !== null) {
      window.cancelAnimationFrame(momentumRafRef.current);
      momentumRafRef.current = null;
    }
    if (scrollAnimRafRef.current !== null) {
      window.cancelAnimationFrame(scrollAnimRafRef.current);
      scrollAnimRafRef.current = null;
    }
  }, []);

  const startMomentum = useCallback(
    (initVx: number, initVy: number) => {
      cancelMomentum();
      let vx = Math.max(-5, Math.min(5, initVx));
      let vy = Math.max(-5, Math.min(5, initVy));
      let lastTs = performance.now();
      const step = (now: number) => {
        const dt = Math.min(32, Math.max(1, now - lastTs));
        lastTs = now;
        const decay = Math.pow(0.95, dt / 16.67);
        vx *= decay;
        vy *= decay;
        if (Math.hypot(vx, vy) < 0.025) {
          momentumRafRef.current = null;
          setTransform(transformRef.current);
          return;
        }
        const cur = transformRef.current;
        // Bound by the document (world) size, not the screen: a fast swipe on a
        // long printout must be able to travel past the first screenful.
        const { tx: nextTx, ty: nextTy } = clampStagePan(
          cur.tx + vx * dt,
          cur.ty + vy * dt,
          cur.scale,
          worldDimsRef.current,
          viewportSizeRef.current,
        );
        if (nextTx === cur.tx) vx = 0;
        if (nextTy === cur.ty) vy = 0;
        applyLiveTransform({ ...cur, tx: nextTx, ty: nextTy });
        momentumRafRef.current = window.requestAnimationFrame(step);
      };
      momentumRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelMomentum, applyLiveTransform],
  );

  useEffect(() => {
    onPlacedPagesChange?.(placedPageRects);
  }, [placedPageRects, onPlacedPagesChange]);

  // Expand endless canvas dynamically when panning near edge on continuous pages
  useEffect(() => {
    if (page.paperSize !== 'continuous') return;
    const viewRightWorld = (-transform.tx + viewportSize.width) / transform.scale;
    const viewBottomWorld = (-transform.ty + viewportSize.height) / transform.scale;
    if (viewRightWorld > worldWidth - 360 || viewBottomWorld > worldHeight - 420) {
      setContinuousExtra((prev) => {
        const w = viewRightWorld > worldWidth - 360 ? Math.max(prev.w, Math.ceil(viewRightWorld + 900)) : prev.w;
        const h = viewBottomWorld > worldHeight - 420 ? Math.max(prev.h, Math.ceil(viewBottomWorld + 1100)) : prev.h;
        return w === prev.w && h === prev.h ? prev : { w, h };
      });
    }
  }, [transform, viewportSize, worldWidth, worldHeight, page.paperSize]);

  const fitToWidth = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    cancelMomentum();
    const rect = el.getBoundingClientRect();
    const contentWidth =
      page.printouts.length > 0
        ? Math.max(
            ...page.printouts.map((p) => p.x + p.width + 48),
            ...placedPageRects.map((r) => r.x + r.width + 48),
            840,
          )
        : Math.min(920, worldWidth);
    const s = Math.min(1.0, Math.max(MIN_ZOOM, (rect.width - 48) / contentWidth));
    const nextScale = Number(s.toFixed(2));
    const centeredTx = Math.max(16, Math.round((rect.width - contentWidth * nextScale) * 0.5));
    applyLiveTransform(
      (prev) => {
        const worldY = Math.max(0, (76 - prev.ty) / Math.max(0.1, prev.scale));
        return {
          tx: centeredTx,
          ty: Math.round(76 - worldY * nextScale),
          scale: nextScale,
        };
      },
      { immediateCommit: true },
    );
  }, [page.printouts, placedPageRects, worldWidth, cancelMomentum, applyLiveTransform]);

  // Buttons and shortcuts zoom around the middle of the visible stage, like pinch and
  // Ctrl+wheel zoom around the fingers/cursor, so the reading position never jumps.
  const zoomAroundViewportCentre = useCallback(
    (pick: (scale: number) => number) => {
      cancelMomentum();
      const el = containerRef.current;
      const w = el && el.clientWidth > 0 ? el.clientWidth : viewportSizeRef.current.width;
      const h = el && el.clientHeight > 0 ? el.clientHeight : viewportSizeRef.current.height;
      applyLiveTransform((prev) => zoomTransformAround(prev, pick(prev.scale), w / 2, h / 2), {
        immediateCommit: true,
      });
    },
    [cancelMomentum, applyLiveTransform],
  );

  useImperativeHandle(
    ref,
    () => ({
      fitToWidth,
      setZoom: (z: number) => {
        zoomAroundViewportCentre(() => Number(z.toFixed(2)));
      },
      stepZoom: (delta: number) => {
        // Snap to the 10% grid so 206% steps to 220% / 200%, and 100% -> 110% -> 100% stays exact.
        zoomAroundViewportCentre((s) => Math.round((s + delta) * 10) / 10);
      },
      resetZoom: () => {
        zoomAroundViewportCentre(() => 1);
      },
      scrollToWorldY: (y: number) => {
        cancelMomentum();
        applyLiveTransform(
          (prev) => ({
            ...prev,
            ty: Math.round(96 - y * prev.scale),
          }),
          { immediateCommit: true },
        );
      },
      scrollToTop: () => {
        cancelMomentum();
        const startTy = transformRef.current.ty;
        const targetTy = 76;
        if (Math.abs(startTy - targetTy) < 2) {
          applyLiveTransform({ ...transformRef.current, ty: targetTy }, { immediateCommit: true });
          return;
        }
        const startTime = performance.now();
        const duration = 260;
        const step = (now: number) => {
          const p = Math.min(1, (now - startTime) / duration);
          const eased = 1 - Math.pow(1 - p, 3);
          const cur = transformRef.current;
          applyLiveTransform(
            { ...cur, ty: startTy + (targetTy - startTy) * eased },
            { immediateCommit: p >= 1 },
          );
          if (p < 1) {
            scrollAnimRafRef.current = window.requestAnimationFrame(step);
          } else {
            scrollAnimRafRef.current = null;
          }
        };
        scrollAnimRafRef.current = window.requestAnimationFrame(step);
      },
      getViewport: () => ({ ...transformRef.current }),
      getCurrentWorldY: () => {
        const { ty, scale } = transformRef.current;
        return Math.max(0, (96 - ty) / Math.max(0.1, scale));
      },
      getViewportCenterWorld: () => {
        const el = containerRef.current;
        const w = el ? el.clientWidth : viewportSize.width;
        const h = el ? el.clientHeight : viewportSize.height;
        const { tx, ty, scale } = transformRef.current;
        const s = Math.max(0.1, scale);
        return {
          x: Math.max(40, Math.round((w * 0.5 - tx) / s)),
          y: Math.max(40, Math.round((h * 0.5 - ty) / s)),
        };
      },
      clientToWorld: (clientX: number, clientY: number) => {
        const rect = containerRef.current?.getBoundingClientRect();
        const { tx, ty, scale } = transformRef.current;
        const s = Math.max(0.1, scale);
        return {
          x: (clientX - (rect?.left ?? 0) - tx) / s,
          y: (clientY - (rect?.top ?? 0) - ty) / s,
        };
      },
      primeBrush: (next: Partial<StageBrush>) => {
        brushRef.current = { ...brushRef.current, ...next };
      },
      getPlacedPages: () => placedPageRectsRef.current,
      scrollToPage: (printoutId: string, pageIndex: number) => {
        const rect = placedPageRectsRef.current.find(
          (r) => r.printoutId === printoutId && r.pageIndex === pageIndex,
        );
        if (!rect) return;
        cancelMomentum();
        applyLiveTransform(
          (prev) => ({ ...prev, ty: Math.round(96 - (rect.y - 12) * prev.scale) }),
          { immediateCommit: true },
        );
      },
      setSearchHits: (hits: StageWorldRect[], activeIndex: number) => {
        setSearchHits({ hits, activeIndex });
      },
      scrollToWorldRect: (rect: StageWorldRect) => {
        const el = containerRef.current;
        const vw = el && el.clientWidth > 0 ? el.clientWidth : viewportSizeRef.current.width;
        const vh = el && el.clientHeight > 0 ? el.clientHeight : viewportSizeRef.current.height;
        const cur = transformRef.current;
        const left = rect.x * cur.scale + cur.tx;
        const top = rect.y * cur.scale + cur.ty;
        const right = left + rect.width * cur.scale;
        const bottom = top + rect.height * cur.scale;
        const horizontallyVisible = left >= 8 && right <= vw - 8;
        if (horizontallyVisible && top >= 96 && bottom <= vh - 96) return;
        cancelMomentum();
        applyLiveTransform(
          (prev) => ({
            ...prev,
            tx: horizontallyVisible ? prev.tx : Math.round(vw / 2 - (rect.x + rect.width / 2) * prev.scale),
            ty: Math.round(vh * 0.4 - (rect.y + rect.height / 2) * prev.scale),
          }),
          { immediateCommit: true },
        );
      },
      getPrintoutDocument: (printoutId: string) => loadedDocsRef.current.get(printoutId) ?? null,
      captureViewportPreview: () => {
        if (activeModeRef.current !== 'none') {
          return null;
        }
        const el = containerRef.current;
        if (!el || typeof document === 'undefined') return null;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;

        const { tx, ty, scale } = transformRef.current;
        const paperLeft = rect.left + tx;
        const paperTop = rect.top + ty;
        const paperRight = paperLeft + worldWidth * scale;
        const paperBottom = paperTop + worldHeight * scale;

        const interLeft = Math.max(rect.left, paperLeft);
        const interTop = Math.max(rect.top, paperTop);
        const interRight = Math.min(rect.right, paperRight);
        const interBottom = Math.min(rect.bottom, paperBottom);
        const useCrop = interRight - interLeft >= 120 && interBottom - interTop >= 80;
        const baseLeft = useCrop ? interLeft : rect.left;
        const baseTop = useCrop ? interTop : rect.top;
        const baseRight = useCrop ? interRight : rect.right;
        const baseBottom = useCrop ? interBottom : rect.bottom;
        const baseW = Math.max(1, baseRight - baseLeft);
        const baseH = Math.max(1, baseBottom - baseTop);

        // Measure visible content bounding box in screen space to avoid empty paper margins & distortion
        let cLeft = Infinity;
        let cTop = Infinity;
        let cRight = -Infinity;
        let cBottom = -Infinity;
        const expandContentBox = (l: number, t: number, r: number, b: number) => {
          const cl = Math.max(baseLeft, l);
          const ct = Math.max(baseTop, t);
          const cr = Math.min(baseRight, r);
          const cb = Math.min(baseBottom, b);
          if (cr - cl <= 1 || cb - ct <= 1) return;
          cLeft = Math.min(cLeft, cl);
          cTop = Math.min(cTop, ct);
          cRight = Math.max(cRight, cr);
          cBottom = Math.max(cBottom, cb);
        };

        const printoutNodes = el.querySelectorAll<HTMLCanvasElement>('canvas[data-preview-layer="printout"]');
        const annotationNodes = el.querySelectorAll<HTMLCanvasElement | HTMLImageElement>(
          '[data-preview-layer="annotation"]',
        );
        const imageNodes = el.querySelectorAll<HTMLImageElement>('img[data-preview-layer="image"]');

        printoutNodes.forEach((c) => {
          if (c.width > 0 && c.height > 0) {
            const cr = c.getBoundingClientRect();
            expandContentBox(cr.left, cr.top, cr.right, cr.bottom);
          }
        });
        annotationNodes.forEach((n) => {
          const ready =
            n instanceof HTMLCanvasElement
              ? n.width > 0 && n.height > 0
              : n.complete && n.naturalWidth > 0;
          if (ready) {
            const cr = n.getBoundingClientRect();
            expandContentBox(cr.left, cr.top, cr.right, cr.bottom);
          }
        });
        imageNodes.forEach((img) => {
          if (img.complete && img.naturalWidth > 0) {
            const cr = img.getBoundingClientRect();
            expandContentBox(cr.left, cr.top, cr.right, cr.bottom);
          }
        });

        const baseVisMinX = (baseLeft - paperLeft) / scale;
        const baseVisMaxX = (baseRight - paperLeft) / scale;
        const baseVisMinY = (baseTop - paperTop) / scale;
        const baseVisMaxY = (baseBottom - paperTop) / scale;
        const worldToScreenX = (wx: number) => wx * scale + paperLeft;
        const worldToScreenY = (wy: number) => wy * scale + paperTop;
        const curPage = pageRef.current;

        for (const s of resolvedStrokesRef.current) {
          if (
            s.bbox.maxX >= baseVisMinX &&
            s.bbox.minX <= baseVisMaxX &&
            s.bbox.maxY >= baseVisMinY &&
            s.bbox.minY <= baseVisMaxY
          ) {
            expandContentBox(
              worldToScreenX(s.bbox.minX),
              worldToScreenY(s.bbox.minY),
              worldToScreenX(s.bbox.maxX),
              worldToScreenY(s.bbox.maxY),
            );
          }
        }
        for (const sh of curPage.shapes ?? []) {
          if (
            sh.x + sh.width >= baseVisMinX &&
            sh.x <= baseVisMaxX &&
            sh.y + sh.height >= baseVisMinY &&
            sh.y <= baseVisMaxY
          ) {
            expandContentBox(
              worldToScreenX(sh.x),
              worldToScreenY(sh.y),
              worldToScreenX(sh.x + sh.width),
              worldToScreenY(sh.y + sh.height),
            );
          }
        }
        for (const tb of curPage.textBoxes) {
          if (!tb.text.trim()) continue;
          const tbH = Math.max(36, tb.height || 44);
          if (
            tb.x + tb.width >= baseVisMinX &&
            tb.x <= baseVisMaxX &&
            tb.y + tbH >= baseVisMinY &&
            tb.y <= baseVisMaxY
          ) {
            expandContentBox(
              worldToScreenX(tb.x),
              worldToScreenY(tb.y),
              worldToScreenX(tb.x + tb.width),
              worldToScreenY(tb.y + tbH),
            );
          }
        }
        for (const tbl of curPage.tables ?? []) {
          const tblH = Math.max(40, (tbl.rows?.length || 2) * 32);
          if (
            tbl.x + tbl.width >= baseVisMinX &&
            tbl.x <= baseVisMaxX &&
            tbl.y + tblH >= baseVisMinY &&
            tbl.y <= baseVisMaxY
          ) {
            expandContentBox(
              worldToScreenX(tbl.x),
              worldToScreenY(tbl.y),
              worldToScreenX(tbl.x + tbl.width),
              worldToScreenY(tbl.y + tblH),
            );
          }
        }
        for (const ac of curPage.accountingShapes ?? []) {
          const acH = ac.height ?? 260;
          if (
            ac.x + ac.width >= baseVisMinX &&
            ac.x <= baseVisMaxX &&
            ac.y + acH >= baseVisMinY &&
            ac.y <= baseVisMaxY
          ) {
            expandContentBox(
              worldToScreenX(ac.x),
              worldToScreenY(ac.y),
              worldToScreenX(ac.x + ac.width),
              worldToScreenY(ac.y + acH),
            );
          }
        }

        if (!Number.isFinite(cLeft)) return null;

        const thumbW = 960;
        const thumbH = 568;
        const targetAspect = thumbW / thumbH;

        const pad = 18;
        let srcLeft = Math.max(baseLeft, cLeft - pad);
        let srcTop = Math.max(baseTop, cTop - pad);
        let srcRight = Math.min(baseRight, cRight + pad);
        let srcBottom = Math.min(baseBottom, cBottom + pad);
        let srcW = Math.max(80, srcRight - srcLeft);
        let srcH = Math.max(48, srcBottom - srcTop);

        // Fit source rect to exact 960:568 aspect ratio so uniformScale prevents any stretching
        if (srcW / srcH > targetAspect) {
          const desiredH = srcW / targetAspect;
          if (desiredH <= baseH) {
            srcH = desiredH;
            srcTop = Math.max(baseTop, Math.min(baseBottom - srcH, srcTop));
          } else {
            srcH = baseH;
            srcTop = baseTop;
            srcW = Math.min(baseW, srcH * targetAspect);
            srcLeft = Math.max(baseLeft, Math.min(baseRight - srcW, srcLeft));
          }
        } else {
          const desiredW = srcH * targetAspect;
          if (desiredW <= baseW) {
            srcW = desiredW;
            srcLeft = Math.max(baseLeft, Math.min(baseRight - srcW, srcLeft));
          } else {
            srcW = baseW;
            srcLeft = baseLeft;
            srcH = Math.min(baseH, srcW / targetAspect);
          }
        }

        const out = document.createElement('canvas');
        out.width = thumbW;
        out.height = thumbH;
        const ctx = out.getContext('2d');
        if (!ctx) return null;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = darkPaper ? '#1A1A19' : (curPage.paperColor ?? '#FDFCF9');
        ctx.fillRect(0, 0, thumbW, thumbH);

        const uniformScale = thumbW / Math.max(1, srcW);
        const cropLeft = srcLeft;
        const cropTop = srcTop;
        const cropW = srcW;
        const cropH = srcH;

        const drawDomElement = (domEl: HTMLCanvasElement | HTMLImageElement): boolean => {
          if (domEl instanceof HTMLCanvasElement && (domEl.width <= 0 || domEl.height <= 0)) {
            return false;
          }
          if (domEl instanceof HTMLImageElement && (!domEl.complete || domEl.naturalWidth <= 0)) {
            return false;
          }
          const cr = domEl.getBoundingClientRect();
          if (
            cr.width <= 0 ||
            cr.height <= 0 ||
            cr.right < cropLeft ||
            cr.left > cropLeft + cropW ||
            cr.bottom < cropTop ||
            cr.top > cropTop + cropH
          ) {
            return false;
          }
          try {
            const dx = (cr.left - cropLeft) * uniformScale;
            const dy = (cr.top - cropTop) * uniformScale;
            const dw = cr.width * uniformScale;
            const dh = cr.height * uniformScale;
            ctx.drawImage(domEl, dx, dy, dw, dh);
            return true;
          } catch {
            return false;
          }
        };

        el.querySelectorAll<HTMLCanvasElement>('canvas[data-preview-layer="paper"]').forEach((c) => {
          drawDomElement(c);
        });

        let drewPrintout = false;
        printoutNodes.forEach((c) => {
          if (drawDomElement(c)) drewPrintout = true;
        });

        let drewAnnotation = false;
        annotationNodes.forEach((node) => {
          if (drawDomElement(node)) drewAnnotation = true;
        });

        let drewImage = false;
        imageNodes.forEach((img) => {
          if (drawDomElement(img)) drewImage = true;
        });

        const worldToCropX = (wx: number) => (wx * scale + paperLeft - cropLeft) * uniformScale;
        const worldToCropY = (wy: number) => (wy * scale + paperTop - cropTop) * uniformScale;
        const visMinX = (cropLeft - paperLeft) / scale;
        const visMaxX = (cropLeft + cropW - paperLeft) / scale;
        const visMinY = (cropTop - paperTop) / scale;
        const visMaxY = (cropTop + cropH - paperTop) / scale;

        let drewVectorOrText = false;

        for (const sh of curPage.shapes ?? []) {
          if (
            sh.x + sh.width < visMinX ||
            sh.x > visMaxX ||
            sh.y + sh.height < visMinY ||
            sh.y > visMaxY
          ) {
            continue;
          }
          drewVectorOrText = true;
          ctx.save();
          ctx.strokeStyle = resolveStrokeRenderColor(sh.strokeColor, 'pen', darkPaper);
          ctx.lineWidth = Math.max(1.4, sh.strokeWidth * scale * uniformScale);
          if (sh.fillColor) ctx.fillStyle = sh.fillColor;
          const sx = worldToCropX(sh.x);
          const sy = worldToCropY(sh.y);
          const sw = Math.max(2, sh.width * scale * uniformScale);
          const shh = Math.max(2, sh.height * scale * uniformScale);
          if (sh.kind === 'ellipse') {
            ctx.beginPath();
            ctx.ellipse(sx + sw / 2, sy + shh / 2, sw / 2, shh / 2, 0, 0, Math.PI * 2);
            if (sh.fillColor) ctx.fill();
            ctx.stroke();
          } else {
            if (sh.fillColor) ctx.fillRect(sx, sy, sw, shh);
            ctx.strokeRect(sx, sy, sw, shh);
          }
          ctx.restore();
        }

        for (const tb of curPage.textBoxes) {
          if (!tb.text.trim()) continue;
          const tbH = Math.max(36, tb.height || 44);
          if (
            tb.x + tb.width < visMinX ||
            tb.x > visMaxX ||
            tb.y + tbH < visMinY ||
            tb.y > visMaxY
          ) {
            continue;
          }
          drewVectorOrText = true;
          ctx.save();
          const fontSizePx = Math.max(12, Math.min(38, tb.fontSize * scale * uniformScale));
          ctx.font = `${tb.bold ? '600 ' : ''}${fontSizePx}px system-ui, -apple-system, sans-serif`;
          ctx.fillStyle = darkPaper ? '#F5F3EE' : (tb.color || '#141413');
          const lines = tb.text.split(/\r?\n/).slice(0, 8);
          const tx0 = worldToCropX(tb.x + 6);
          const ty0 = worldToCropY(tb.y + 8) + fontSizePx;
          lines.forEach((line, idx) => {
            ctx.fillText(line.slice(0, 64), tx0, ty0 + idx * (fontSizePx * 1.35));
          });
          ctx.restore();
        }

        for (const tbl of curPage.tables ?? []) {
          const tblH = Math.max(40, (tbl.rows?.length || 2) * 32);
          if (
            tbl.x + tbl.width < visMinX ||
            tbl.x > visMaxX ||
            tbl.y + tblH < visMinY ||
            tbl.y > visMaxY
          ) {
            continue;
          }
          drewVectorOrText = true;
          ctx.save();
          ctx.strokeStyle = darkPaper ? 'rgba(245,243,238,0.28)' : 'rgba(20,20,19,0.28)';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(
            worldToCropX(tbl.x),
            worldToCropY(tbl.y),
            tbl.width * scale * uniformScale,
            tblH * scale * uniformScale,
          );
          ctx.restore();
        }

        for (const ac of curPage.accountingShapes ?? []) {
          const acH = ac.height ?? 260;
          if (
            ac.x + ac.width < visMinX ||
            ac.x > visMaxX ||
            ac.y + acH < visMinY ||
            ac.y > visMaxY
          ) {
            continue;
          }
          drewVectorOrText = true;
          ctx.save();
          ctx.strokeStyle = darkPaper ? 'rgba(245,243,238,0.35)' : 'rgba(20,20,19,0.35)';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(
            worldToCropX(ac.x),
            worldToCropY(ac.y),
            ac.width * scale * uniformScale,
            acH * scale * uniformScale,
          );
          ctx.restore();
        }

        let drewInk = false;
        const hasVisibleStroke = resolvedStrokesRef.current.some(
          (s) =>
            s.bbox.maxX >= visMinX &&
            s.bbox.minX <= visMaxX &&
            s.bbox.maxY >= visMinY &&
            s.bbox.minY <= visMaxY,
        );
        el.querySelectorAll<HTMLCanvasElement>('canvas[data-preview-layer="highlighter"]').forEach(
          (c) => {
            ctx.save();
            ctx.globalAlpha = darkPaper ? 0.42 : 0.58;
            ctx.globalCompositeOperation = darkPaper ? 'screen' : 'multiply';
            if (drawDomElement(c) && hasVisibleStroke) drewInk = true;
            ctx.restore();
          },
        );
        el.querySelectorAll<HTMLCanvasElement>('canvas[data-preview-layer="ink"]').forEach((c) => {
          if (drawDomElement(c) && hasVisibleStroke) drewInk = true;
        });

        const hasAnyContent =
          drewPrintout || drewAnnotation || drewImage || drewVectorOrText || drewInk;
        if (!hasAnyContent) return null;
        if (
          curPage.printouts.length > 0 &&
          !drewPrintout &&
          !drewVectorOrText &&
          !drewInk &&
          !drewImage
        ) {
          return null;
        }

        try {
          return out.toDataURL('image/webp', 0.9);
        } catch {
          return null;
        }
      },
    }),
    [fitToWidth, zoomAroundViewportCentre, worldWidth, worldHeight, darkPaper],
  );

  // Scrollbar track height, kept current without a per-frame layout read.
  useEffect(() => {
    const track = scrollTrackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      trackHeightRef.current = track.clientHeight;
    });
    ro.observe(track);
    return () => ro.disconnect();
  }, []);

  // Never leave the toolbars faded after the stage goes away.
  useEffect(
    () => () => {
      if (inkingClearTimerRef.current !== null) window.clearTimeout(inkingClearTimerRef.current);
      if (typeof document !== 'undefined') delete document.documentElement.dataset.snInking;
    },
    [],
  );

  useEffect(() => {
    hideHoverCursor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool]);

  // Measure container immediately via ResizeObserver + visualViewport for crisp Split View / rotation
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let rafId = 0;
    const syncSize = (w: number, h: number) => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        setViewportSize((prev) => {
          const nw = Math.max(200, Math.round(w));
          const nh = Math.max(200, Math.round(h));
          return prev.width === nw && prev.height === nh ? prev : { width: nw, height: nh };
        });
      });
    };
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        syncSize(entry.contentRect.width, entry.contentRect.height);
      }
    });
    const onVvResize = () => {
      const r = el.getBoundingClientRect();
      syncSize(r.width, r.height);
    };
    ro.observe(el);
    window.visualViewport?.addEventListener('resize', onVvResize);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.visualViewport?.removeEventListener('resize', onVvResize);
    };
  }, []);

  useEffect(() => {
    onZoomChange(transform.scale);
  }, [transform.scale, onZoomChange]);

  const [pdfBackingScale, setPdfBackingScale] = useState(() =>
    Math.min(6, Math.max(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 2)),
  );
  useEffect(() => {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 2;
    // Rounded up to half steps (never below what the zoom needs), so small zoom changes
    // don't re-rasterise every visible page.
    const next = Math.min(6, Math.ceil(Math.max(2, dpr) * Math.max(1, transform.scale) * 2) / 2);
    let retries = 0;
    let timer = 0;
    const apply = () => {
      // Re-rasterising pages is main-thread work: hold it until the fingers, momentum and
      // zoom are done, so it never lands inside the next pinch or fling.
      if (retries < 20 && isViewportBusyRef.current()) {
        retries += 1;
        timer = window.setTimeout(apply, 180);
        return;
      }
      setPdfBackingScale(next);
    };
    timer = window.setTimeout(apply, 260);
    return () => window.clearTimeout(timer);
  }, [transform.scale]);

  // Visible world Y range for printout page virtualization
  const visTopWorld = Math.max(0, -transform.ty / transform.scale - viewportSize.height * 0.35);
  const visBottomWorld =
    (-transform.ty + viewportSize.height) / transform.scale + viewportSize.height * 0.35;
  const tileTopWorld = liveTileRange ? Math.min(visTopWorld, liveTileRange.top) : visTopWorld;
  const tileBottomWorld = liveTileRange
    ? Math.max(visBottomWorld, liveTileRange.bottom)
    : visBottomWorld;
  mountedTileRangeRef.current = { top: tileTopWorld, bottom: tileBottomWorld };
  const visiblePrintoutTiles = useMemo(() => {
    const filtered = placedPages.filter(
      (p) => p.y + p.height >= tileTopWorld && p.y <= tileBottomWorld,
    );
    visibleTileKeysRef.current = filtered.map((p) => p.key).join('|');
    return filtered;
  }, [placedPages, tileTopWorld, tileBottomWorld]);
  useEffect(() => {
    if (activeScaleTransformRef.current) return;
    requestedTileRangeRef.current = null;
    setLiveTileRange(null);
  }, [transform]);

  const resolvedStrokeCacheRef = useRef(
    new WeakMap<InkStroke, { rectsRef: PlacedPageRect[]; resolved: InkStroke }>(),
  );

  // Map normalized-page strokes back to current placed printout coordinates while preserving identity
  const resolvedStrokes = useMemo(
    () =>
      placedPageRects.length > 0
        ? page.strokes.map((s) => {
            if (s.coordSpace !== 'normalized-page') return s;
            const cached = resolvedStrokeCacheRef.current.get(s);
            if (cached && cached.rectsRef === placedPageRects) {
              return cached.resolved;
            }
            const resolved = resolveStrokeToPageRect(s, placedPageRects);
            resolvedStrokeCacheRef.current.set(s, { rectsRef: placedPageRects, resolved });
            return resolved;
          })
        : page.strokes,
    [page.strokes, placedPageRects],
  );

  resolvedStrokesRef.current = resolvedStrokes;

  useEffect(() => {
    scheduleRenderFrame();
  }, [
    scheduleRenderFrame,
    viewportSize,
    worldWidth,
    worldHeight,
    page.id,
    page.paperTemplate,
    page.paperColor,
    page.lineColor,
    resolvedStrokes,
    darkPaper,
  ]);

  // A transform commit re-syncs the text layer; the canvases repaint only if they don't
  // already show this view (the paths that commit a zoom paint just before committing).
  useEffect(() => {
    scheduleRenderFrame({ panOnly: true });
  }, [scheduleRenderFrame, transform]);

  // Live stroke / lasso / eraser refs
  const smootherRef = useRef(new StrokePointSmoother());
  const livePtsRef = useRef<InkPoint[]>([]);
  const lassoPtsRef = useRef<Point2D[]>([]);
  const activeModeRef = useRef<'none' | 'ink' | 'eraser' | 'lasso' | 'pan'>('none');
  const holdTimerRef = useRef<number | null>(null);
  // The held stroke's snapped shape. `base`/`grab` let the pen keep holding and drag to resize
  // or rotate it (adjustRecognizedShape) until it lifts.
  const snappedShapeRef = useRef<{
    shapeKind: InkStroke['shapeKind'];
    points: InkPoint[];
    base?: RecognizedShape;
    grab?: { x: number; y: number };
  } | null>(null);
  const lastSigPosRef = useRef<{ x: number; y: number } | null>(null);
  const rulerEdgeRef = useRef<-1 | 1 | undefined>(undefined);

  const commitPageMutation = useCallback(
    (updater: (cur: NotePage) => NotePage, opts?: { undoable?: boolean }) => {
      const vp = transformRef.current;
      const safeScale = Math.max(0.1, vp.scale);
      const next = updater(pageRef.current);
      const stamped: NotePage = {
        ...next,
        lastViewport: {
          tx: vp.tx,
          ty: vp.ty,
          scale: vp.scale,
          worldX: Math.max(0, -vp.tx / safeScale),
          worldY: Math.max(0, (76 - vp.ty) / safeScale),
          updatedAt: Date.now(),
        },
      };
      pageRef.current = stamped;
      flushViewportNow(stamped.id, vp);
      onPageMutate(stamped, opts);
    },
    [onPageMutate, flushViewportNow],
  );

  // Direct finger touch tracking for pan / 2-3 finger tap & exclusive pointer-pinch tracking
  const directTouchesRef = useRef<Map<number, ActiveTouch>>(new Map());
  isViewportBusyRef.current = () =>
    directTouchesRef.current.size > 0 ||
    momentumRafRef.current !== null ||
    scrollAnimRafRef.current !== null ||
    zoomSpringRef.current !== null ||
    activeScaleTransformRef.current ||
    gestureAnchorRef.current !== null ||
    activeModeRef.current !== 'none';
  const panStateRef = useRef<{ x: number; y: number } | null>(null);
  const gestureStartRef = useRef<{ time: number; maxCount: number; moved: boolean }>({
    time: 0,
    maxCount: 0,
    moved: false,
  });
  const spaceHeldRef = useRef(false);

  // Pen wins: the moment a pen lands, every finger already down becomes a palm and any finger
  // pan, pinch, Safari gesture, momentum or pending two/three-finger tap is dropped.
  const freezeFingerGestures = useCallback(() => {
    const touches = directTouchesRef.current;
    if (touches.size > 0) {
      for (const id of touches.keys()) palmTouchIdsRef.current.add(id);
      touches.clear();
      panStateRef.current = null;
      pinchStateRef.current = null;
      setIsPanning(false);
    }
    gestureStartRef.current = { time: 0, maxCount: 0, moved: true };
    gestureAnchorRef.current = null;
    cancelMomentum();
    if (activeScaleTransformRef.current) {
      if (scaleCommitTimerRef.current !== null) {
        window.clearTimeout(scaleCommitTimerRef.current);
        scaleCommitTimerRef.current = null;
      }
      setScaleGestureActive(activeScaleTransformRef, false);
      paintCanvasesNow();
      setTransform(transformRef.current);
    }
  }, [cancelMomentum, paintCanvasesNow]);

  // Clear live overlay whenever viewport transform changes while idle to prevent ghost unzoomed ink/lasso
  useEffect(() => {
    if (activeModeRef.current === 'none') {
      clearLiveOverlay();
    }
  }, [transform, clearLiveOverlay]);

  const clientToWorld = useCallback((clientX: number, clientY: number) => {
    const rect = pointerRectRef.current ?? containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const { tx, ty, scale } = transformRef.current;
    return {
      x: (clientX - rect.left - tx) / scale,
      y: (clientY - rect.top - ty) / scale,
    };
  }, []);

  // Clear any active live overlay / eraser / pointer locks when switching tools
  useEffect(() => {
    if (activeModeRef.current === 'eraser' || activeModeRef.current === 'lasso') {
      lassoPtsRef.current = [];
      resetAllPointerLocks();
    } else if (activeModeRef.current === 'none') {
      clearLiveOverlay();
    }
  }, [activeTool, clearLiveOverlay, resetAllPointerLocks]);

  const drawLiveOverlay = useCallback(
    (eraserCursor?: { x: number; y: number; r: number }) => {
      const c = liveCanvasRef.current;
      if (!c) return;
      const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
      const w = viewportSize.width;
      const h = viewportSize.height;
      const pw = Math.max(1, Math.round(w * dpr));
      const ph = Math.max(1, Math.round(h * dpr));
      if (c.width !== pw) c.width = pw;
      if (c.height !== ph) c.height = ph;
      const ctx = liveCtxRef.current ?? c.getContext('2d');
      if (!ctx) return;
      liveCtxRef.current = ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      if (activeModeRef.current === 'none') return;

      const dprX = pw / Math.max(1, w);
      const dprY = ph / Math.max(1, h);
      const { tx, ty, scale } = transformRef.current;
      ctx.setTransform(dprX * scale, 0, 0, dprY * scale, tx * dprX, ty * dprY);

      if (activeModeRef.current === 'ink' && livePtsRef.current.length > 0) {
        const pts = snappedShapeRef.current?.points ?? livePtsRef.current;
        const tool = (brushRef.current.tool === 'highlighter' ? 'highlighter' : 'pen') as PenTool;
        if (tool === 'highlighter') {
          ctx.save();
          ctx.globalAlpha = darkPaper ? 0.42 : 0.58;
          ctx.globalCompositeOperation = darkPaper ? 'screen' : 'multiply';
        }
        drawStroke(
          ctx,
          {
            id: 'live',
            tool,
            color: brushRef.current.color,
            size: brushRef.current.size,
            opacity: brushRef.current.opacity,
            points: pts,
            createdAt: 0,
            bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
          },
          { darkPaper },
        );
        if (tool === 'highlighter') ctx.restore();
      } else if (activeModeRef.current === 'lasso' && lassoPtsRef.current.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#D97757';
        ctx.lineWidth = 2 / scale;
        ctx.setLineDash([6 / scale, 4 / scale]);
        ctx.beginPath();
        if (brushRef.current.tool === 'lasso-rect') {
          const p0 = lassoPtsRef.current[0];
          const p1 = lassoPtsRef.current[lassoPtsRef.current.length - 1];
          ctx.rect(
            Math.min(p0.x, p1.x),
            Math.min(p0.y, p1.y),
            Math.abs(p1.x - p0.x),
            Math.abs(p1.y - p0.y),
          );
        } else {
          lassoPtsRef.current.forEach((pt, i) =>
            i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y),
          );
          ctx.closePath();
        }
        ctx.stroke();
        ctx.restore();
      } else if (
        activeModeRef.current === 'eraser' &&
        eraserModeRef.current === 'eraser-pixel' &&
        eraserCursor
      ) {
        ctx.save();
        ctx.strokeStyle = darkPaper ? 'rgba(237,233,225,0.75)' : 'rgba(17,21,30,0.7)';
        ctx.fillStyle = 'rgba(217,119,87,0.16)';
        ctx.lineWidth = 1.5 / scale;
        ctx.beginPath();
        ctx.arc(eraserCursor.x, eraserCursor.y, eraserCursor.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    },
    [viewportSize, darkPaper],
  );

  const scheduleLiveOverlayDraw = useCallback(
    (eraserCursor?: { x: number; y: number; r: number }) => {
      if (liveOverlayRafRef.current !== null) return;
      liveOverlayRafRef.current = window.requestAnimationFrame(() => {
        liveOverlayRafRef.current = null;
        drawLiveOverlay(eraserCursor);
      });
    },
    [drawLiveOverlay],
  );

  const eraseAtPoint = useCallback(
    (x: number, y: number, mode: 'eraser-stroke' | 'eraser-pixel') => {
      const r = Math.max(6, brushRef.current.size);
      const strokes = erasingWorkingStrokesRef.current ?? resolvedStrokesRef.current;
      const next: InkStroke[] = [];
      let changed = false;
      for (const stroke of strokes) {
        if (!hitTestStroke(stroke, x, y, r)) {
          next.push(stroke);
          continue;
        }
        changed = true;
        if (mode === 'eraser-pixel') {
          next.push(...splitStrokeByEraser(stroke, x, y, r).slice(0, 16));
        }
      }
      if (changed) {
        erasingWorkingStrokesRef.current = next;
        erasingDirtyRef.current = true;
        scheduleRenderFrame();
      }
      if (mode === 'eraser-pixel') scheduleLiveOverlayDraw({ x, y, r });
    },
    [scheduleRenderFrame, scheduleLiveOverlayDraw],
  );

  const beginInkSession = useCallback(
    (
      clientX: number,
      clientY: number,
      pressure: number,
      tiltX: number,
      tiltY: number,
      pointerType: string,
      t: number,
    ): boolean => {
      const effectiveTool = brushRef.current.tool;
      const rawPt = clientToWorld(clientX, clientY);
      rulerEdgeRef.current = undefined;
      const snapped = snapPointToRuler(rawPt.x, rawPt.y, ruler);
      if (snapped.snapped && snapped.edge) rulerEdgeRef.current = snapped.edge;

      // Check if tapping an audio-linked stroke while not actively writing with pen
      if (onTapAudioStroke && effectiveTool === 'text') {
        const hit = resolvedStrokesRef.current.find(
          (s) => s.audioClipId && hitTestStroke(s, rawPt.x, rawPt.y, 10),
        );
        if (hit?.audioClipId) {
          onTapAudioStroke(hit.audioClipId, hit.audioOffsetMs ?? 0);
          return false;
        }
      }

      if (effectiveTool === 'text') {
        const minWritableX = pageRef.current.printouts.length > 0 ? -PRINTOUT_LEFT_GUTTER : 0;
        const id = `tb_${Date.now().toString(36)}`;
        const newBox: TextBoxItem = {
          id,
          x: Math.max(minWritableX, rawPt.x - 8),
          y: Math.max(0, rawPt.y - 12),
          width: 300,
          height: 44,
          text: '',
          fontFamily: 'sans',
          fontSize: 15,
          bold: false,
          italic: false,
          underline: false,
          color: darkPaper ? '#f5f5f3' : '#16191f',
        };
        const keptBoxes = pageRef.current.textBoxes.filter((tb) => tb.text.trim().length > 0);
        const hadEmpty = keptBoxes.length < pageRef.current.textBoxes.length;
        commitPageMutation((cur) => ({ ...cur, textBoxes: [...keptBoxes, newBox] }), {
          undoable: !hadEmpty,
        });
        return false;
      }

      if (effectiveTool === 'eraser-stroke' || effectiveTool === 'eraser-pixel') {
        const isNativeEraserTool =
          brushRef.current.tool === 'eraser-stroke' || brushRef.current.tool === 'eraser-pixel';
        const effectiveRadius = isNativeEraserTool
          ? Math.max(8, brushRef.current.size)
          : Math.max(14, brushRef.current.size * 3);
        eraserModeRef.current = effectiveTool;
        activeModeRef.current = 'eraser';
        erasingWorkingStrokesRef.current = [...resolvedStrokesRef.current];
        erasingDirtyRef.current = false;
        eraseAtPoint(rawPt.x, rawPt.y, effectiveTool);
        if (effectiveTool === 'eraser-pixel') {
          drawLiveOverlay({ x: rawPt.x, y: rawPt.y, r: effectiveRadius });
        } else {
          clearLiveOverlay();
        }
        return true;
      }

      if (effectiveTool === 'lasso-freeform' || effectiveTool === 'lasso-rect') {
        activeModeRef.current = 'lasso';
        lassoPtsRef.current = [{ x: rawPt.x, y: rawPt.y }];
        drawLiveOverlay();
        return true;
      }

      const minWritableX = pageRef.current.printouts.length > 0 ? -PRINTOUT_LEFT_GUTTER : 0;
      if (rawPt.x < minWritableX || rawPt.y < 0) {
        activeModeRef.current = 'none';
        return false;
      }

      activeModeRef.current = 'ink';
      markInking(true);
      smootherRef.current.reset();
      livePtsRef.current = [];
      snappedShapeRef.current = null;
      const clampedStartX = Math.max(minWritableX, snapped.x);
      const clampedStartY = Math.max(0, snapped.y);
      lastSigPosRef.current = { x: clampedStartX, y: clampedStartY };
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
      lastInkPressureRef.current = pressure > 0 ? pressure : 0.5;

      const pt = smootherRef.current.push(
        { x: clampedStartX, y: clampedStartY, pressure, tiltX, tiltY, t, pointerType },
        true,
      );
      if (pt) livePtsRef.current.push(pt);
      drawLiveOverlay();
      return true;
    },
    [
      activeTool,
      activeSize,
      ruler,
      darkPaper,
      clientToWorld,
      eraseAtPoint,
      drawLiveOverlay,
      commitPageMutation,
      onTapAudioStroke,
    ],
  );

  const endInkSession = useCallback(
    (cancelled = false, final?: InkLiftSample) => {
      if (holdTimerRef.current) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      if (liveOverlayRafRef.current !== null) {
        window.cancelAnimationFrame(liveOverlayRafRef.current);
        liveOverlayRafRef.current = null;
      }
      const mode = activeModeRef.current;
      markInking(false);

      // Reach the actual lift-off point: map the pointerup / touchend sample exactly like a
      // move (world coords, ruler snap, writable clamp) and let the smoother end the stroke there.
      if (!cancelled && final && mode === 'ink' && !snappedShapeRef.current && livePtsRef.current.length > 0) {
        const smoother = smootherRef.current as FinishingSmoother;
        if (typeof smoother.finish === 'function') {
          const rawPt = clientToWorld(final.clientX, final.clientY);
          if (Number.isFinite(rawPt.x) && Number.isFinite(rawPt.y)) {
            const snapped = snapPointToRuler(rawPt.x, rawPt.y, ruler, 26, rulerEdgeRef.current);
            const minWritableX = pageRef.current.printouts.length > 0 ? -PRINTOUT_LEFT_GUTTER : 0;
            const finished = smoother.finish({
              x: Math.max(minWritableX, snapped.x),
              y: Math.max(0, snapped.y),
              pressure: final.pressure > 0 ? final.pressure : lastInkPressureRef.current,
              tiltX: final.tiltX,
              tiltY: final.tiltY,
              t: final.t,
              pointerType: final.pointerType,
            });
            if (finished) livePtsRef.current.push(finished);
          }
        }
      }

      activeModeRef.current = 'none';
      clearLiveOverlay();

      if (cancelled) {
        livePtsRef.current = [];
        lassoPtsRef.current = [];
        snappedShapeRef.current = null;
        erasingWorkingStrokesRef.current = null;
        erasingDirtyRef.current = false;
        scheduleRenderFrame();
        return;
      }

      if (mode === 'eraser') {
        const working = erasingWorkingStrokesRef.current;
        const dirty = erasingDirtyRef.current;
        erasingWorkingStrokesRef.current = null;
        erasingDirtyRef.current = false;
        if (dirty && working) {
          const origById = new Map(pageRef.current.strokes.map((s) => [s.id, s]));
          const committed = working.map((s) => {
            const orig = origById.get(s.id);
            return orig && orig.points.length === s.points.length ? orig : s;
          });
          resolvedStrokesRef.current = working;
          commitPageMutation((cur) => ({ ...cur, strokes: committed }), { undoable: true });
          scheduleRenderFrame();
        }
        return;
      }

      if (mode === 'lasso') {
        const pts = lassoPtsRef.current;
        lassoPtsRef.current = [];
        if (pts.length >= 1) {
          let maxDistFromStart = 0;
          for (let i = 1; i < pts.length; i++) {
            const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
            if (d > maxDistFromStart) maxDistFromStart = d;
          }
          if (pts.length < 3 || maxDistFromStart < 8) {
            const hit = selectStrokeOrTextAtPoint(
              resolvedStrokesRef.current,
              pageRef.current.textBoxes,
              pts[0].x,
              pts[0].y,
              10,
            );
            onSelectionChange(hit.strokeIds, hit.textBoxIds);
          } else if (brushRef.current.tool === 'lasso-rect') {
            const p0 = pts[0];
            const p1 = pts[pts.length - 1];
            const rect = {
              minX: Math.min(p0.x, p1.x),
              minY: Math.min(p0.y, p1.y),
              maxX: Math.max(p0.x, p1.x),
              maxY: Math.max(p0.y, p1.y),
            };
            const ids = selectStrokesByRect(resolvedStrokesRef.current, rect);
            const tbIds = selectTextBoxesByRect(pageRef.current.textBoxes, rect);
            onSelectionChange(ids, tbIds);
          } else {
            const ids = selectStrokesByFreeformWithTolerance(resolvedStrokesRef.current, pts, 8);
            const tbIds = selectTextBoxesByPolygon(pageRef.current.textBoxes, pts);
            onSelectionChange(ids, tbIds);
          }
        }
        return;
      }

      if (mode === 'ink') {
        const rawPts = snappedShapeRef.current?.points ?? livePtsRef.current;
        const shapeKind = snappedShapeRef.current?.shapeKind;
        livePtsRef.current = [];
        snappedShapeRef.current = null;
        if (rawPts.length === 0) return;

        if (scribbleEraseEnabled && !shapeKind && brushRef.current.tool !== 'highlighter') {
          const erasedIds = detectScribbleToErase(rawPts, resolvedStrokesRef.current);
          if (erasedIds.length > 0) {
            const removeSet = new Set(erasedIds);
            commitPageMutation(
              (cur) => ({
                ...cur,
                strokes: cur.strokes.filter((s) => !removeSet.has(s.id)),
              }),
              { undoable: true },
            );
            return;
          }
        }

        const finalPts =
          handwritingCleanup && !shapeKind && brushRef.current.tool !== 'highlighter'
            ? cleanupHandwritingStroke(rawPts, { scale: transformRef.current.scale })
            : rawPts;
        const tool = (brushRef.current.tool === 'highlighter' ? 'highlighter' : 'pen') as PenTool;
        const baseStroke: InkStroke = {
          id: `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          tool,
          color: brushRef.current.color,
          size: brushRef.current.size,
          opacity: brushRef.current.opacity,
          points: finalPts,
          createdAt: Date.now(),
          bbox: computeStrokeBBox(finalPts, Math.max(4, brushRef.current.size)),
          shapeKind,
          audioClipId: activeAudioClipId ?? undefined,
          audioOffsetMs: activeAudioStartedAt ? Date.now() - activeAudioStartedAt : undefined,
        };
        const stroke = attachNormalizedCoordinates(baseStroke, placedPageRectsRef.current);
        const resolved =
          placedPageRectsRef.current.length > 0
            ? resolveStrokeToPageRect(stroke, placedPageRectsRef.current)
            : stroke;
        const nextResolved = [...resolvedStrokesRef.current, resolved];
        resolvedStrokesRef.current = nextResolved;
        scheduleRenderFrame();
        commitPageMutation(
          (cur) => ({ ...cur, strokes: [...cur.strokes, stroke] }),
          { undoable: true },
        );
        if (
          zoomTarget &&
          onAutoAdvanceZoomTarget &&
          stroke.bbox.maxX > zoomTarget.x + 300 * 0.78 &&
          stroke.bbox.minY <= zoomTarget.y + 64 &&
          stroke.bbox.maxY >= zoomTarget.y
        ) {
          onAutoAdvanceZoomTarget();
        }
      }
    },
    [
      activeTool,
      activeColor,
      activeSize,
      activeOpacity,
      ruler,
      clientToWorld,
      scribbleEraseEnabled,
      handwritingCleanup,
      activeAudioClipId,
      activeAudioStartedAt,
      clearLiveOverlay,
      commitPageMutation,
      onSelectionChange,
      zoomTarget,
      onAutoAdvanceZoomTarget,
      scheduleRenderFrame,
    ],
  );

  const moveInkSession = useCallback(
    (
      clientX: number,
      clientY: number,
      pressure: number,
      tiltX: number,
      tiltY: number,
      pointerType: string,
      t: number,
    ) => {
      const rawPt = clientToWorld(clientX, clientY);
      if (activeModeRef.current === 'eraser') {
        eraseAtPoint(rawPt.x, rawPt.y, eraserModeRef.current);
        return;
      }
      if (activeModeRef.current === 'lasso') {
        lassoPtsRef.current.push({ x: rawPt.x, y: rawPt.y });
        scheduleLiveOverlayDraw();
        return;
      }
      if (activeModeRef.current !== 'ink') return;

      const snapped = snapPointToRuler(rawPt.x, rawPt.y, ruler, 26, rulerEdgeRef.current);
      if (snapped.snapped && snapped.edge) rulerEdgeRef.current = snapped.edge;
      const minWritableX = pageRef.current.printouts.length > 0 ? -PRINTOUT_LEFT_GUTTER : 0;
      const targetX = Math.max(minWritableX, snapped.x);
      const targetY = Math.max(0, snapped.y);
      if (pressure > 0) lastInkPressureRef.current = pressure;

      const pt = smootherRef.current.push({
        x: targetX,
        y: targetY,
        pressure,
        tiltX,
        tiltY,
        t,
        pointerType,
      });
      if (pt) {
        livePtsRef.current.push(pt);
        const held = snappedShapeRef.current;
        if (held?.base && held.grab) {
          // Snapped: the pen now shapes the snapped geometry instead of drawing more ink.
          const adjusted = adjustRecognizedShape(held.base, held.grab, pt);
          snappedShapeRef.current = {
            ...held,
            points: recognizedShapeToInk(adjusted, livePtsRef.current[0] ?? pt),
          };
          scheduleLiveOverlayDraw();
          return;
        }
        const lastSig = lastSigPosRef.current;
        const movedDist = lastSig ? Math.hypot(pt.x - lastSig.x, pt.y - lastSig.y) : 999;
        if (movedDist > 5) {
          lastSigPosRef.current = { x: pt.x, y: pt.y };
          snappedShapeRef.current = null;
          if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
          const isHighlighter = brushRef.current.tool === 'highlighter';
          if (isHighlighter ? highlighterStraighten : shapeSnapEnabled) {
            holdTimerRef.current = window.setTimeout(() => {
              const recognized = detectAndSnapShape(
                livePtsRef.current,
                isHighlighter ? { lineOnly: true, horizontalSnapDeg: 10 } : undefined,
              );
              if (recognized) {
                const pts = livePtsRef.current;
                const tip = pts[pts.length - 1];
                snappedShapeRef.current = {
                  shapeKind: recognized.shapeKind,
                  points: recognized.points,
                  base: recognized.recognized,
                  grab: tip ? { x: tip.x, y: tip.y } : undefined,
                };
                // A straightened highlight is not a 'shape': no banner, no shape callback.
                if (recognized.shapeKind && !isHighlighter) {
                  setLastShapeLabel(recognized.shapeKind);
                  onShapeSnapped?.(recognized.recognized.label);
                }
                drawLiveOverlay();
              }
            }, 400);
          }
        }
        scheduleLiveOverlayDraw();
      }
    },
    [
      activeTool,
      ruler,
      shapeSnapEnabled,
      highlighterStraighten,
      clientToWorld,
      eraseAtPoint,
      beginInkSession,
      endInkSession,
      drawLiveOverlay,
      scheduleLiveOverlayDraw,
      onShapeSnapped,
    ],
  );

  // Stable refs for single-mount native DOM pointer, TouchEvent & GestureEvent listeners (zero listener teardown)
  const interactionRefs = useRef({
    activeTool,
    fingerDrawing,
    beginInkSession,
    moveInkSession,
    endInkSession,
    clientToWorld,
    drawLiveOverlay,
    clearLiveOverlay,
    onUndo,
    onRedo,
    onTogglePenEraser,
    onCanvasInteractionStart,
    onSelectVectorShape,
    onSelectAccountingShape,
  });
  interactionRefs.current = {
    activeTool,
    fingerDrawing,
    beginInkSession,
    moveInkSession,
    endInkSession,
    clientToWorld,
    drawLiveOverlay,
    clearLiveOverlay,
    onUndo,
    onRedo,
    onTogglePenEraser,
    onCanvasInteractionStart,
    onSelectVectorShape,
    onSelectAccountingShape,
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const current = () => interactionRefs.current;
    const getTouchType = (t: Touch): 'stylus' | 'direct' =>
      (t as Touch & { touchType?: string }).touchType === 'stylus' ? 'stylus' : 'direct';
    const toTilt = (t: Touch): { tx: number; ty: number } => {
      const ext = t as Touch & { altitudeAngle?: number; azimuthAngle?: number };
      if (typeof ext.altitudeAngle === 'number' && typeof ext.azimuthAngle === 'number') {
        const tiltDeg = 90 - (ext.altitudeAngle * 180) / Math.PI;
        return {
          tx: Math.cos(ext.azimuthAngle) * tiltDeg,
          ty: Math.sin(ext.azimuthAngle) * tiltDeg,
        };
      }
      return { tx: 0, ty: 0 };
    };
    const isInteractiveTarget = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      !!target.closest(
        'textarea, input, button, select, [data-no-canvas-touch="true"], [data-popover-root="true"], [data-modal-backdrop="true"]',
      );
    const stagePoint = (clientX: number, clientY: number) => {
      const rect = el.getBoundingClientRect();
      return { mx: clientX - rect.left, my: clientY - rect.top };
    };

    // A finger on an accounting template drags the template (its own pointer handlers); the
    // Pencil still writes over it, so only direct touches are handed off.
    const isTemplateFingerTouch = (target: EventTarget | null, touches: TouchList): boolean => {
      if (
        !(target instanceof Element) ||
        !target.closest('[data-accounting-shape="true"], [data-vector-hit="true"]')
      ) {
        return false;
      }
      for (let i = 0; i < touches.length; i++) {
        if (getTouchType(touches[i]) === 'stylus') return false;
      }
      if (isPenEngaged()) return false;
      return directTouchesRef.current.size === 0 && stylusTouchIdRef.current === null;
    };

    // Text fields on the page itself (template cells, text boxes); not the ruler or any chrome.
    const isPageTextField = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      !!target.closest('input, textarea') &&
      !!target.closest('[data-stage-world="true"]');

    const onTouchStart = (e: TouchEvent) => {
      const changed = Array.from(e.changedTouches);
      const allDirect = changed.every((t) => getTouchType(t) === 'direct');
      // A palm landing on a page text field while the pen writes must not focus it (keyboard).
      const palmOnPageField = allDirect && isPenEngaged() && isPageTextField(e.target);
      if (isInteractiveTarget(e.target) && !palmOnPageField) return;
      // A touchstart is always a new contact, so a palm id left over from a lost touchend
      // (Android reuses small identifiers) is stale.
      for (const t of changed) palmTouchIdsRef.current.delete(t.identifier);
      // Pen wins: fingers (palm, knuckle, wrist) landing while the pen is engaged are palms,
      // ignored until they lift. They never pan, pinch, tap-undo, drag a template or deselect.
      if (allDirect && isPenEngaged()) {
        e.preventDefault();
        for (const t of changed) palmTouchIdsRef.current.add(t.identifier);
        return;
      }
      if (isTemplateFingerTouch(e.target, e.changedTouches)) return;
      e.preventDefault();
      cancelMomentum();
      const ir = current();
      ir.onCanvasInteractionStart?.();
      ir.onSelectVectorShape?.(null);
      ir.onSelectAccountingShape?.(null);
      for (const touch of changed) {
        const type = getTouchType(touch);
        if (type === 'stylus') lastStylusTouchTsRef.current = performance.now();
        if (type === 'stylus' && brushRef.current.tool !== 'pan') {
          freezeFingerGestures();
          if (stylusTouchIdRef.current !== null) {
            if (inkTouchIsStylusRef.current) {
              // A second Pencil contact: the first one's touchend was lost. Keep its stroke.
              ir.endInkSession(false);
            } else {
              // Finger Draw: a finger holds the ink slot. A smear that began just before the
              // Pencil landed was the palm, so drop it; an older finger stroke is kept.
              const palmLead = performance.now() - inkTouchStartTsRef.current < PALM_LEAD_MS;
              palmTouchIdsRef.current.add(stylusTouchIdRef.current);
              stylusTouchIdRef.current = null;
              ir.endInkSession(palmLead);
            }
          }
          stylusTouchIdRef.current = touch.identifier;
          inkTouchIsStylusRef.current = true;
          inkTouchStartTsRef.current = performance.now();
          // iPad: the pen pointerdown came first; from here the touch path owns the stroke.
          penPointerIdRef.current = null;
          markPenDown();
          const tilt = toTilt(touch);
          ir.beginInkSession(
            touch.clientX,
            touch.clientY,
            touch.force || 0.5,
            tilt.tx,
            tilt.ty,
            'pen',
            e.timeStamp || performance.now(),
          );
          continue;
        }
        if (type === 'direct' && isPenEngaged()) {
          // Arrived together with the Pencil, or in the grace period after it.
          palmTouchIdsRef.current.add(touch.identifier);
          continue;
        }
        if (brushRef.current.tool !== 'pan' && ir.fingerDrawing && directTouchesRef.current.size === 0) {
          // Finger Draw (no pen engaged, so this can never take ink away from the Pencil).
          if (stylusTouchIdRef.current !== null) ir.endInkSession(false);
          stylusTouchIdRef.current = touch.identifier;
          inkTouchIsStylusRef.current = false;
          inkTouchStartTsRef.current = performance.now();
          const tilt = toTilt(touch);
          ir.beginInkSession(
            touch.clientX,
            touch.clientY,
            touch.force || 0.5,
            tilt.tx,
            tilt.ty,
            'touch',
            e.timeStamp || performance.now(),
          );
        } else {
          if (directTouchesRef.current.size === 0) {
            gestureStartRef.current = { time: performance.now(), maxCount: 1, moved: false };
            panStateRef.current = { x: touch.clientX, y: touch.clientY };
            panVelocityRef.current = { vx: 0, vy: 0, lastTime: performance.now() };
            pinchStateRef.current = null;
            if (brushRef.current.tool === 'pan') setIsPanning(true);
          }
          directTouchesRef.current.set(touch.identifier, {
            id: touch.identifier,
            x: touch.clientX,
            y: touch.clientY,
            startX: touch.clientX,
            startY: touch.clientY,
            isStylus: false,
          });
          gestureStartRef.current.maxCount = Math.max(
            gestureStartRef.current.maxCount,
            directTouchesRef.current.size,
          );
          if (directTouchesRef.current.size === 2) {
            const touches = Array.from(directTouchesRef.current.values());
            pinchStateRef.current = {
              dist: Math.hypot(touches[1].x - touches[0].x, touches[1].y - touches[0].y),
              cx: (touches[0].x + touches[1].x) * 0.5,
              cy: (touches[0].y + touches[1].y) * 0.5,
              raw: transformRef.current.scale,
            };
            panStateRef.current = null;
          }
        }
      }
    };

    const onlyPalms = (touches: TouchList | undefined): boolean => {
      if (!touches || touches.length === 0) return false;
      for (let i = 0; i < touches.length; i++) {
        if (!palmTouchIdsRef.current.has(touches[i].identifier)) return false;
      }
      return true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (onlyPalms(e.changedTouches)) {
        e.preventDefault();
        return;
      }
      if (stylusTouchIdRef.current === null && directTouchesRef.current.size === 0 && isInteractiveTarget(e.target)) {
        return;
      }
      e.preventDefault();
      const ir = current();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const touch = e.changedTouches[i];
        if (palmTouchIdsRef.current.has(touch.identifier)) continue;
        if (stylusTouchIdRef.current === touch.identifier) {
          const type = getTouchType(touch);
          if (type === 'stylus') lastStylusTouchTsRef.current = performance.now();
          const tilt = toTilt(touch);
          ir.moveInkSession(
            touch.clientX,
            touch.clientY,
            touch.force || 0.5,
            tilt.tx,
            tilt.ty,
            type === 'stylus' ? 'pen' : 'touch',
            e.timeStamp || performance.now(),
          );
        } else if (directTouchesRef.current.has(touch.identifier)) {
          const tracked = directTouchesRef.current.get(touch.identifier)!;
          tracked.x = touch.clientX;
          tracked.y = touch.clientY;
          if (Math.hypot(tracked.x - tracked.startX, tracked.y - tracked.startY) > 14) {
            gestureStartRef.current.moved = true;
          }
          // No finger pan or pinch, at any finger count, while an ink touch is active.
          if (stylusTouchIdRef.current !== null) continue;
          if (directTouchesRef.current.size === 1 && panStateRef.current) {
            const now = performance.now();
            const dx = touch.clientX - panStateRef.current.x;
            const dy = touch.clientY - panStateRef.current.y;
            const dt = Math.max(1, now - panVelocityRef.current.lastTime);
            panVelocityRef.current = {
              vx: panVelocityRef.current.vx * 0.45 + (dx / dt) * 0.55,
              vy: panVelocityRef.current.vy * 0.45 + (dy / dt) * 0.55,
              lastTime: now,
            };
            panStateRef.current = { x: touch.clientX, y: touch.clientY };
            applyLiveTransform((prev) => ({ ...prev, tx: prev.tx + dx, ty: prev.ty + dy }));
          } else if (directTouchesRef.current.size === 2 && pinchStateRef.current) {
            const touches = Array.from(directTouchesRef.current.values());
            const dist = Math.hypot(touches[1].x - touches[0].x, touches[1].y - touches[0].y);
            const cx = (touches[0].x + touches[1].x) * 0.5;
            const cy = (touches[0].y + touches[1].y) * 0.5;
            const prevPinch = pinchStateRef.current;
            const rect = el.getBoundingClientRect();
            const mx = cx - rect.left;
            const my = cy - rect.top;
            const dxMid = cx - prevPinch.cx;
            const dyMid = cy - prevPinch.cy;
            const ratio = prevPinch.dist > 5 ? dist / prevPinch.dist : 1;
            // The fingers set a raw scale; past the zoom limits the page follows it on a rubber band.
            const raw = Math.min(MAX_ZOOM * 4, Math.max(MIN_ZOOM / 4, prevPinch.raw * ratio));
            pinchStateRef.current = { dist, cx, cy, raw };
            lastPinchAnchorRef.current = { x: mx, y: my };
            applyLiveTransform((prev) => {
              const scale = rubberBandZoomScale(raw);
              const factor = scale / prev.scale;
              return {
                tx: mx - (mx - prev.tx) * factor + dxMid,
                ty: my - (my - prev.ty) * factor + dyMid,
                scale,
              };
            });
          }
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (onlyPalms(e.changedTouches)) {
        // A palm lifting does nothing: no tap-undo/redo, no momentum, no synthesized click.
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          palmTouchIdsRef.current.delete(e.changedTouches[i].identifier);
        }
        if (e.touches && e.touches.length === 0) palmTouchIdsRef.current.clear();
        return;
      }
      if (stylusTouchIdRef.current === null && directTouchesRef.current.size === 0 && isInteractiveTarget(e.target)) {
        return;
      }
      e.preventDefault();
      const ir = current();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const touch = e.changedTouches[i];
        if (palmTouchIdsRef.current.delete(touch.identifier)) continue;
        if (stylusTouchIdRef.current === touch.identifier) {
          const wasStylus = inkTouchIsStylusRef.current;
          stylusTouchIdRef.current = null;
          inkTouchIsStylusRef.current = false;
          if (getTouchType(touch) === 'stylus') lastStylusTouchTsRef.current = performance.now();
          if (wasStylus) markPenLift();
          if (e.type === 'touchcancel') {
            // iPadOS can cancel every touch once it classifies a resting palm. Keep a Pencil
            // stroke that already has a shape; a finger stroke or a dot is still discarded.
            const keepInk = wasStylus && activeModeRef.current === 'ink' && livePtsRef.current.length >= 2;
            ir.endInkSession(!keepInk);
          } else {
            const tilt = toTilt(touch);
            ir.endInkSession(false, {
              clientX: touch.clientX,
              clientY: touch.clientY,
              pressure: touch.force || 0,
              tiltX: tilt.tx,
              tiltY: tilt.ty,
              t: e.timeStamp || performance.now(),
              pointerType: wasStylus ? 'pen' : 'touch',
            });
          }
        } else if (directTouchesRef.current.has(touch.identifier)) {
          directTouchesRef.current.delete(touch.identifier);
          if (directTouchesRef.current.size === 1) {
            const remaining = Array.from(directTouchesRef.current.values())[0];
            panStateRef.current = { x: remaining.x, y: remaining.y };
            panVelocityRef.current = { vx: 0, vy: 0, lastTime: performance.now() };
            pinchStateRef.current = null;
            if (activeScaleTransformRef.current) startZoomSpringBack(lastPinchAnchorRef.current);
          } else if (directTouchesRef.current.size === 0) {
            const elapsed = performance.now() - gestureStartRef.current.time;
            if (!gestureStartRef.current.moved && e.type !== 'touchcancel') {
              if (gestureStartRef.current.maxCount === 2 && elapsed < 280) ir.onUndo?.();
              else if (gestureStartRef.current.maxCount >= 3 && elapsed < 320) ir.onRedo?.();
            } else if (
              e.type !== 'touchcancel' &&
              gestureStartRef.current.maxCount === 1 &&
              performance.now() - panVelocityRef.current.lastTime < 90 &&
              Math.hypot(panVelocityRef.current.vx, panVelocityRef.current.vy) > 0.14
            ) {
              startMomentum(panVelocityRef.current.vx, panVelocityRef.current.vy);
            }
            panStateRef.current = null;
            pinchStateRef.current = null;
            setIsPanning(false);
            if (
              activeScaleTransformRef.current &&
              zoomSpringRef.current === null &&
              !startZoomSpringBack(lastPinchAnchorRef.current)
            ) {
              if (scaleCommitTimerRef.current !== null) {
                window.clearTimeout(scaleCommitTimerRef.current);
                scaleCommitTimerRef.current = null;
              }
              setScaleGestureActive(activeScaleTransformRef, false);
              paintCanvasesNow();
              setTransform(transformRef.current);
            }
          }
        }
      }
      // Safety net for a lost palm touchend: nothing is on the glass any more.
      if (e.touches && e.touches.length === 0) palmTouchIdsRef.current.clear();
    };

    // WebKit builds GestureEvents from any two touches, the Pencil included, so a palm plus the
    // Pencil would zoom the page mid-stroke. Touch pinch runs on the TouchEvent path; the gesture
    // path is only for trackpads (macOS, iPad Magic Keyboard), which send no touches.
    const touchOrPenInvolved = (): boolean =>
      directTouchesRef.current.size > 0 ||
      stylusTouchIdRef.current !== null ||
      palmTouchIdsRef.current.size > 0 ||
      isPenEngaged();

    const onGestureStart = (e: Event) => {
      const ge = e as SafariGestureEvent;
      ge.preventDefault();
      ge.stopPropagation();
      if (touchOrPenInvolved()) {
        gestureAnchorRef.current = null;
        return;
      }
      cancelMomentum();
      const { mx, my } = stagePoint(ge.clientX, ge.clientY);
      const t = transformRef.current;
      gestureAnchorRef.current = { startScale: t.scale, startTx: t.tx, startTy: t.ty, mx, my };
    };
    const onGestureChange = (e: Event) => {
      const ge = e as SafariGestureEvent;
      ge.preventDefault();
      ge.stopPropagation();
      if (touchOrPenInvolved()) {
        gestureAnchorRef.current = null;
        return;
      }
      if (performance.now() - lastWheelZoomTsRef.current < 80) return;
      const scaleFactor = typeof ge.scale === 'number' && ge.scale > 0 ? ge.scale : 1;
      if (!gestureAnchorRef.current) {
        const { mx, my } = stagePoint(ge.clientX, ge.clientY);
        const t = transformRef.current;
        gestureAnchorRef.current = { startScale: t.scale, startTx: t.tx, startTy: t.ty, mx, my };
      }
      const anchor = gestureAnchorRef.current;
      applyLiveTransform(() => {
        const scale = rubberBandZoomScale(anchor.startScale * scaleFactor);
        const factor = scale / anchor.startScale;
        return {
          tx: anchor.mx - (anchor.mx - anchor.startTx) * factor,
          ty: anchor.my - (anchor.my - anchor.startTy) * factor,
          scale,
        };
      });
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      // A touch-built gesture was ignored, so there is nothing to commit (and no repaint mid-stroke).
      if (gestureAnchorRef.current === null && touchOrPenInvolved()) return;
      const anchor = gestureAnchorRef.current;
      gestureAnchorRef.current = null;
      // Already easing back (the touch path started it), or about to: that commits at its end.
      if (zoomSpringRef.current !== null) return;
      if (anchor && startZoomSpringBack({ x: anchor.mx, y: anchor.my })) return;
      if (scaleCommitTimerRef.current !== null) {
        window.clearTimeout(scaleCommitTimerRef.current);
        scaleCommitTimerRef.current = null;
      }
      setScaleGestureActive(activeScaleTransformRef, false);
      paintCanvasesNow();
      setTransform(transformRef.current);
    };
    const onDocumentTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2) e.preventDefault();
    };
    const onTrackPointer = (e: PointerEvent) => {
      if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        lastPointerClientRef.current = { x: e.clientX, y: e.clientY };
      }
      if (e.pointerType === 'pen' && e.pointerId === penPointerIdRef.current) {
        penPointerSeenTsRef.current = performance.now();
      }
    };
    // Safety net: a pen pointerup that never reaches the stage (released over a child that
    // stops propagation, or outside the stage) still ends pen engagement.
    const onWindowPenUp = (e: PointerEvent) => {
      if (e.pointerType === 'pen' && e.pointerId === penPointerIdRef.current) {
        penPointerIdRef.current = null;
        markPenLift();
      }
    };
    // Same reference for add and remove, so re-running this effect doesn't stack handlers.
    const onTouchForceChange = (e: Event) => onTouchMove(e as TouchEvent);

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchEnd, { passive: false });
    el.addEventListener('touchforcechange', onTouchForceChange, { passive: false });
    document.addEventListener('touchmove', onDocumentTouchMove, { passive: false, capture: true });
    document.addEventListener('gesturestart', onGestureStart, { passive: false, capture: true });
    document.addEventListener('gesturechange', onGestureChange, { passive: false, capture: true });
    document.addEventListener('gestureend', onGestureEnd, { passive: false, capture: true });
    window.addEventListener('pointermove', onTrackPointer, { passive: true });
    window.addEventListener('pointerup', onWindowPenUp, { passive: true, capture: true });
    window.addEventListener('pointercancel', onWindowPenUp, { passive: true, capture: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('touchforcechange', onTouchForceChange);
      document.removeEventListener('touchmove', onDocumentTouchMove, { capture: true });
      document.removeEventListener('gesturestart', onGestureStart, { capture: true });
      document.removeEventListener('gesturechange', onGestureChange, { capture: true });
      document.removeEventListener('gestureend', onGestureEnd, { capture: true });
      window.removeEventListener('pointermove', onTrackPointer);
      window.removeEventListener('pointerup', onWindowPenUp, { capture: true });
      window.removeEventListener('pointercancel', onWindowPenUp, { capture: true });
    };
  }, [
    applyLiveTransform,
    cancelMomentum,
    startMomentum,
    startZoomSpringBack,
    paintCanvasesNow,
    freezeFingerGestures,
    isPenEngaged,
    markPenDown,
    markPenLift,
  ]);

  // iPad sends the Pencil as both PointerEvents and stylus TouchEvents; while (or just after) the
  // stylus touch owns the stroke, the duplicate pen PointerEvents are ignored. A Finger Draw finger
  // holding the ink slot does not count: it must never block the pen.
  const stylusTouchOwnsPen = (): boolean =>
    (stylusTouchIdRef.current !== null && inkTouchIsStylusRef.current) ||
    performance.now() - lastStylusTouchTsRef.current < 300;

  const handlePointerDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (
      e.pointerType === 'touch' ||
      (e.pointerType === 'pen' && stylusTouchOwnsPen()) ||
      (e.target instanceof Element &&
        e.target.closest(
          '[data-popover-root="true"], [data-no-canvas-touch="true"], [data-modal-backdrop="true"]',
        ))
    ) {
      return;
    }
    if (e.pointerType === 'pen' && brushRef.current.tool !== 'pan') {
      // Pen wins (PC / Android pens, and iPad until the stylus touchstart takes over).
      freezeFingerGestures();
      if (stylusTouchIdRef.current !== null && !inkTouchIsStylusRef.current) {
        // Finger Draw: a resting finger holds the ink slot. Drop it if it only just started.
        palmTouchIdsRef.current.add(stylusTouchIdRef.current);
        stylusTouchIdRef.current = null;
        endInkSession(performance.now() - inkTouchStartTsRef.current < PALM_LEAD_MS);
      }
      penPointerIdRef.current = e.pointerId;
      penPointerSeenTsRef.current = performance.now();
      markPenDown();
    }
    cancelMomentum();
    onCanvasInteractionStart?.();
    onSelectVectorShape?.(null);
    onSelectAccountingShape?.(null);

    const ipadTrackpadPan =
      isIpadDevice() &&
      e.pointerType === 'mouse' &&
      (brushRef.current.tool === 'pen' ||
        brushRef.current.tool === 'highlighter' ||
        brushRef.current.tool === 'eraser-stroke' ||
        brushRef.current.tool === 'eraser-pixel');
    if (
      e.button === 1 ||
      spaceHeldRef.current ||
      ipadTrackpadPan ||
      (brushRef.current.tool === 'pan' && e.button === 0)
    ) {
      activeModeRef.current = 'pan';
      activePointerIdRef.current = e.pointerId;
      panStateRef.current = { x: e.clientX, y: e.clientY };
      panVelocityRef.current = { vx: 0, vy: 0, lastTime: performance.now() };
      if (brushRef.current.tool === 'pan') setIsPanning(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      return;
    }

    if (e.button === 0 || e.button === 5) {
      if (e.pointerType === 'pen' && (e.buttons === 32 || e.button === 5)) {
        onTogglePenEraser?.();
      }
      activePointerIdRef.current = e.pointerId;
      if (brushRef.current.tool !== 'text') {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
      beginInkSession(
        e.clientX,
        e.clientY,
        e.pressure ?? 0.5,
        e.tiltX ?? 0,
        e.tiltY ?? 0,
        e.pointerType,
        e.timeStamp || performance.now(),
      );
    }
  };

  const updateHoverCursor = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = hoverCursorRef.current;
    const container = containerRef.current;
    if (!el || !container) return;
    const tool = brushRef.current.tool;
    const scale = transformRef.current.scale;
    let d = 0;
    let ring = false;
    if (tool === 'eraser-stroke' || tool === 'eraser-pixel') {
      d = 2 * Math.max(8, brushRef.current.size) * scale;
      ring = true;
    } else if ((tool === 'pen' || tool === 'highlighter') && e.pointerType === 'pen') {
      d = Math.max(3, brushRef.current.size * scale);
    }
    if (d <= 0) {
      hideHoverCursor();
      return;
    }
    const rect = container.getBoundingClientRect();
    const x = e.clientX - rect.left - d / 2;
    const y = e.clientY - rect.top - d / 2;
    el.style.display = 'block';
    el.style.width = `${d}px`;
    el.style.height = `${d}px`;
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    el.style.border = ring ? '1.5px solid rgba(120, 113, 108, 0.85)' : 'none';
    el.style.background = ring ? 'rgba(255, 255, 255, 0.18)' : brushRef.current.color;
    el.style.opacity = ring ? '1' : tool === 'highlighter' ? '0.35' : '0.55';
  };

  const handlePointerMove: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (activePointerIdRef.current === null && e.pointerType !== 'touch') {
      updateHoverCursor(e);
    }
    if (
      e.pointerType === 'touch' ||
      (e.pointerType === 'pen' && stylusTouchOwnsPen()) ||
      activePointerIdRef.current !== e.pointerId
    ) {
      return;
    }
    if (activeModeRef.current === 'pan' && panStateRef.current) {
      const now = performance.now();
      const dx = e.clientX - panStateRef.current.x;
      const dy = e.clientY - panStateRef.current.y;
      const dt = Math.max(1, now - panVelocityRef.current.lastTime);
      panVelocityRef.current = {
        vx: panVelocityRef.current.vx * 0.45 + (dx / dt) * 0.55,
        vy: panVelocityRef.current.vy * 0.45 + (dy / dt) * 0.55,
        lastTime: now,
      };
      panStateRef.current = { x: e.clientX, y: e.clientY };
      applyLiveTransform((prev) => ({ ...prev, tx: prev.tx + dx, ty: prev.ty + dy }));
      return;
    }
    const native = e.nativeEvent;
    const coalesced =
      e.pointerType === 'pen' && typeof native.getCoalescedEvents === 'function'
        ? native.getCoalescedEvents()
        : null;
    const events = coalesced && coalesced.length > 0 ? coalesced : [native];
    // The container cannot move between the coalesced samples of one event.
    pointerRectRef.current = containerRef.current?.getBoundingClientRect() ?? null;
    try {
      for (const event of events) {
        moveInkSession(
          event.clientX,
          event.clientY,
          event.pressure ?? e.pressure ?? 0.5,
          event.tiltX ?? e.tiltX ?? 0,
          event.tiltY ?? e.tiltY ?? 0,
          e.pointerType,
          event.timeStamp || performance.now(),
        );
      }
    } finally {
      pointerRectRef.current = null;
    }
  };

  const handlePointerUp: React.PointerEventHandler<HTMLDivElement> = (e) => {
    // Before the guard: on iPad the stylus touch owns the stroke and the guard drops this event,
    // but the pen has still lifted.
    if (e.pointerType === 'pen' && penPointerIdRef.current === e.pointerId) {
      penPointerIdRef.current = null;
      markPenLift();
    }
    if (
      e.pointerType === 'touch' ||
      (e.pointerType === 'pen' && stylusTouchOwnsPen()) ||
      activePointerIdRef.current !== e.pointerId
    ) {
      return;
    }
    activePointerIdRef.current = null;
    if (activeModeRef.current === 'pan') {
      activeModeRef.current = 'none';
      panStateRef.current = null;
      setIsPanning(false);
      if (
        e.type !== 'pointercancel' &&
        performance.now() - panVelocityRef.current.lastTime < 90 &&
        Math.hypot(panVelocityRef.current.vx, panVelocityRef.current.vy) > 0.14
      ) {
        startMomentum(panVelocityRef.current.vx, panVelocityRef.current.vy);
      }
      return;
    }
    if (e.type === 'pointercancel') {
      endInkSession(true);
      return;
    }
    endInkSession(false, {
      clientX: e.clientX,
      clientY: e.clientY,
      pressure: e.pressure ?? 0,
      tiltX: e.tiltX ?? 0,
      tiltY: e.tiltY ?? 0,
      t: e.timeStamp || performance.now(),
      pointerType: e.pointerType,
    });
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const zoomAt = (e: WheelEvent) => {
      const rect = el.getBoundingClientRect();
      const factor = wheelZoomFactor(e);
      if (factor === 1) return;
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      lastWheelZoomTsRef.current = performance.now();
      cancelMomentum();
      applyLiveTransform((prev) => {
        const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.scale * factor));
        const ratio = scale / prev.scale;
        return {
          tx: mx - (mx - prev.tx) * ratio,
          ty: my - (my - prev.ty) * ratio,
          scale,
        };
      });
    };
    const onStageWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey) zoomAt(e);
      else {
        cancelMomentum();
        applyLiveTransform((prev) => ({
          ...prev,
          ...clampStagePan(
            prev.tx - e.deltaX,
            prev.ty - e.deltaY,
            prev.scale,
            worldDimsRef.current,
            viewportSizeRef.current,
          ),
        }));
      }
    };
    const onDocumentWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      if (e.target instanceof Element && e.target.closest('[data-modal-backdrop="true"]')) return;
      e.preventDefault();
      if (!el.contains(e.target as Node)) zoomAt(e);
    };
    el.addEventListener('wheel', onStageWheel, { passive: false });
    document.addEventListener('wheel', onDocumentWheel, { passive: false, capture: true });
    return () => {
      el.removeEventListener('wheel', onStageWheel);
      document.removeEventListener('wheel', onDocumentWheel, { capture: true });
    };
  }, [applyLiveTransform, cancelMomentum]);

  // Keyboard pan (Space + drag). Keyboard undo/redo (Ctrl/Cmd+Z, Shift+Z, Ctrl+Y) belongs to
  // EditorView alone; handling it here as well undid two steps per press. The stage keeps
  // onUndo/onRedo for the two- and three-finger taps.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') spaceHeldRef.current = true;
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeldRef.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Wheel/gesture/multi-touch are consolidated in the capture effects above.

  // Selected lasso group bbox (strokes + text boxes)
  const selectionBBox = useMemo(() => {
    if (selectedStrokeIds.length === 0 && selectedTextBoxIds.length === 0) return null;
    const sSet = new Set(selectedStrokeIds);
    const tSet = new Set(selectedTextBoxIds);
    const sBox = computeGroupBBox(resolvedStrokes.filter((s) => sSet.has(s.id)));
    let minX = sBox?.minX ?? Infinity;
    let minY = sBox?.minY ?? Infinity;
    let maxX = sBox?.maxX ?? -Infinity;
    let maxY = sBox?.maxY ?? -Infinity;
    for (const tb of page.textBoxes) {
      if (!tSet.has(tb.id)) continue;
      minX = Math.min(minX, tb.x);
      minY = Math.min(minY, tb.y);
      maxX = Math.max(maxX, tb.x + tb.width);
      maxY = Math.max(maxY, tb.y + tb.height);
    }
    if (!Number.isFinite(minX)) return null;
    return { minX, minY, maxX, maxY };
  }, [selectedStrokeIds, selectedTextBoxIds, resolvedStrokes, page.textBoxes]);

  const canvasOverscan = getCanvasOverscan(viewportSize.width, viewportSize.height);
  const cursorClass =
    activeTool === 'pan'
      ? isPanning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : activeTool === 'text'
        ? 'cursor-text'
        : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      data-testid="continuous-page-stage"
      data-stroke-count={page.strokes.length}
      data-last-shape={lastShapeLabel}
      data-zoom={transform.scale.toFixed(2)}
      onPointerDown={(e) => {
        hideHoverCursor();
        handlePointerDown(e);
      }}
      onPointerMove={handlePointerMove}
      onPointerLeave={hideHoverCursor}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onContextMenu={(e) => e.preventDefault()}
      className={`lg-canvas-bg relative h-full w-full flex-1 overflow-hidden ${cursorClass}`}
      style={{
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
        overscrollBehavior: 'none',
        overscrollBehaviorX: 'none',
        backgroundColor: darkPaper ? '#1A1A19' : (page.paperColor ?? '#FDFCF9'),
      }}
    >
      {/* Full-Retina Overscanned Endless Paper Canvas (z-0) */}
      <canvas
        ref={paperCanvasRef}
        data-preview-layer="paper"
        style={{
          left: `${-canvasOverscan}px`,
          top: `${-canvasOverscan}px`,
          width: `${viewportSize.width + 2 * canvasOverscan}px`,
          height: `${viewportSize.height + 2 * canvasOverscan}px`,
          transformOrigin: '0 0',
          willChange: 'transform',
        }}
        className="pointer-events-none absolute z-0 block"
      />

      <div
        ref={stageWorldRef}
        data-stage-world="true"
        style={{
          width: `${worldWidth}px`,
          height: `${worldHeight}px`,
          transform: `translate3d(${transform.tx}px, ${transform.ty}px, 0) scale(${transform.scale})`,
          transformOrigin: '0 0',
          willChange: 'transform',
        }}
        className="relative z-[5] overflow-visible"
      >

        {/* Continuous Printout Pages */}
        {visiblePrintoutTiles.map((item) => (
          <VirtualizedPrintoutTile
            key={item.key}
            item={item}
            darkPaper={darkPaper}
            backingScale={pdfBackingScale}
            onRendered={handleTileRendered}
          />
        ))}

        {/* Find-in-document highlights */}
        {searchHits.hits.length > 0 && (
          <div data-testid="stage-search-hits" className="pointer-events-none absolute inset-0 z-[2]">
            {searchHits.hits.map((h, i) => (
              <div
                key={i + ':' + h.x + ':' + h.y}
                data-active={i === searchHits.activeIndex ? 'true' : undefined}
                className="absolute rounded-[2px]"
                style={{
                  left: h.x - 1,
                  top: h.y - 1,
                  width: h.width + 2,
                  height: h.height + 2,
                  background: darkPaper ? 'rgba(255, 214, 102, 0.35)' : 'rgba(255, 221, 87, 0.55)',
                  mixBlendMode: darkPaper ? 'screen' : 'multiply',
                  boxShadow:
                    i === searchHits.activeIndex ? '0 0 0 2px rgba(217, 119, 87, 0.95)' : undefined,
                }}
              />
            ))}
          </div>
        )}

        {/* Images */}
        {page.images.map((img: PageImageItem) => {
          const url = imageUrls.get(img.id);
          if (!url) return null;
          return (
            <img
              key={img.id}
              src={url}
              alt={img.fileName}
              data-preview-layer="image"
              style={{ left: img.x, top: img.y, width: img.width, height: img.height }}
              className="absolute z-[5] rounded border border-white/10 object-contain shadow"
            />
          );
        })}

        {/* Vector Geometric Shapes Layer */}
        <VectorShapeLayer
          shapes={page.shapes ?? []}
          darkPaper={darkPaper}
          scale={transform.scale}
          selectedShapeId={selectedVectorShapeId}
          onSelectShape={(id) => {
            onSelectVectorShape?.(id);
            if (id) onSelectAccountingShape?.(null);
          }}
          onChangeShape={(updated, opts) => {
            commitPageMutation(
              (cur) => ({
                ...cur,
                shapes: (cur.shapes ?? []).map((sh) => (sh.id === updated.id ? updated : sh)),
              }),
              opts,
            );
          }}
          onDeleteShape={(id) => {
            commitPageMutation(
              (cur) => ({
                ...cur,
                shapes: (cur.shapes ?? []).filter((sh) => sh.id !== id),
              }),
              { undoable: true },
            );
            if (selectedVectorShapeId === id) onSelectVectorShape?.(null);
          }}
          onDuplicateShape={(id) => {
            const source = (pageRef.current.shapes ?? []).find((sh) => sh.id === id);
            if (!source) return;
            const copy = duplicateVectorShape(source);
            commitPageMutation((cur) => ({ ...cur, shapes: [...(cur.shapes ?? []), copy] }), {
              undoable: true,
            });
            onSelectVectorShape?.(copy.id);
          }}
          onReorderShape={(id, where) => {
            commitPageMutation(
              (cur) => {
                const list = cur.shapes ?? [];
                const target = list.find((sh) => sh.id === id);
                if (!target) return cur;
                const rest = list.filter((sh) => sh.id !== id);
                return { ...cur, shapes: where === 'front' ? [...rest, target] : [target, ...rest] };
              },
              { undoable: true },
            );
          }}
          penPassThrough={
            activeTool === 'pen' ||
            activeTool === 'highlighter' ||
            activeTool === 'eraser-stroke' ||
            activeTool === 'eraser-pixel'
          }
        />

        {/* Vector Accounting Shapes Layer (T-Account, SPL, SOFP) */}
        <AccountingShapeLayer
          shapes={page.accountingShapes ?? []}
          darkPaper={darkPaper}
          scale={transform.scale}
          selectedShapeId={selectedAccountingShapeId}
          onSelectShape={(id) => {
            onSelectAccountingShape?.(id);
            if (id) onSelectVectorShape?.(null);
          }}
          onChangeShape={(updated, opts) => {
            commitPageMutation(
              (cur) => ({
                ...cur,
                accountingShapes: (cur.accountingShapes ?? []).map((ac) =>
                  ac.id === updated.id ? updated : ac,
                ),
              }),
              opts,
            );
          }}
          onDuplicateShape={(id) => {
            const source = (pageRef.current.accountingShapes ?? []).find((ac) => ac.id === id);
            if (!source) return;
            const newId = `${source.kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            const cloned = {
              ...source,
              id: newId,
              x: source.x + 28,
              y: source.y + 28,
            };
            commitPageMutation(
              (cur) => ({
                ...cur,
                accountingShapes: [...(cur.accountingShapes ?? []), cloned],
              }),
              { undoable: true },
            );
            onSelectAccountingShape?.(newId);
          }}
          onDeleteShape={(id) => {
            commitPageMutation(
              (cur) => ({
                ...cur,
                accountingShapes: (cur.accountingShapes ?? []).filter((ac) => ac.id !== id),
              }),
              { undoable: true },
            );
            if (selectedAccountingShapeId === id) onSelectAccountingShape?.(null);
          }}
        />

        {/* Editable Comparison Tables */}
        {page.tables.map((tbl: NoteTableItem) => (
          <div
            key={tbl.id}
            data-no-canvas-touch="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            style={{ left: tbl.x, top: tbl.y, width: tbl.width }}
            className={`group/tbl absolute z-30 overflow-hidden rounded-[20px] border shadow-lg backdrop-blur-md ${
              darkPaper
                ? 'border-white/15 bg-[#1e1e1c]/90 text-[#f5f3ee]'
                : 'border-black/10 bg-white/85 text-[#141413]'
            }`}
          >
            <table className="w-full border-collapse text-xs">
              <tbody>
                {tbl.rows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    className={
                      rIdx === 0
                        ? darkPaper
                          ? 'bg-white/10 font-semibold'
                          : 'bg-black/[0.04] font-semibold'
                        : ''
                    }
                  >
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`border p-1.5 ${
                          darkPaper ? 'border-white/10' : 'border-black/[0.08]'
                        }`}
                      >
                        <input
                          value={cell}
                          onChange={(e) => {
                            const nextRows = tbl.rows.map((r, ri) =>
                              ri === rIdx
                                ? r.map((cv, ci) => (ci === cIdx ? e.target.value : cv))
                                : r,
                            );
                            commitPageMutation((cur) => ({
                              ...cur,
                              tables: cur.tables.map((t) =>
                                t.id === tbl.id ? { ...t, rows: nextRows } : t,
                              ),
                            }));
                          }}
                          className="w-full bg-transparent px-1 py-0.5 outline-none"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-end gap-1.5 border-t border-black/[0.06] px-2 py-1 opacity-0 transition-opacity group-hover/tbl:opacity-100">
              <button
                type="button"
                onClick={() => {
                  const cols = tbl.rows[0]?.length ?? 3;
                  commitPageMutation(
                    (cur) => ({
                      ...cur,
                      tables: cur.tables.map((t) =>
                        t.id === tbl.id
                          ? { ...t, rows: [...t.rows, Array(cols).fill('')] }
                          : t,
                      ),
                    }),
                    { undoable: true },
                  );
                }}
                className="rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-0.5 text-[10px] font-medium hover:bg-[var(--sn-accent-soft)] hover:text-[var(--sn-accent)]"
              >
                + Row
              </button>
              <button
                type="button"
                onClick={() =>
                  commitPageMutation(
                    (cur) => ({
                      ...cur,
                      tables: cur.tables.filter((t) => t.id !== tbl.id),
                    }),
                    { undoable: true },
                  )
                }
                className="rounded-full px-2 py-0.5 text-[10px] text-rose-500 hover:bg-rose-500/15"
              >
                Remove
              </button>
            </div>
          </div>
        ))}

        {/* Page Tag Pins */}
        {page.tags.map((tag: PageTagItem) => (
          <button
            key={tag.id}
            type="button"
            data-no-canvas-touch="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={() =>
              commitPageMutation(
                (cur) => ({
                  ...cur,
                  tags: cur.tags.map((t) =>
                    t.id === tag.id ? { ...t, done: !t.done } : t,
                  ),
                }),
                { undoable: true },
              )
            }
            style={{ left: tag.x, top: tag.y }}
            className={`lg-surface-strong absolute z-30 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] text-[var(--sn-ink)] transition ${
              tag.done ? 'opacity-55 line-through' : ''
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-[var(--sn-accent)]" />
            <span className="font-mono text-[10px] uppercase text-[var(--sn-accent)]">
              {tag.kind}
            </span>
            <span>{tag.label}</span>
          </button>
        ))}

        {/* Lasso Selection Box with Smooth Preview, Corner Resize Handles & Rotate Handle */}
        {selectionBBox && (() => {
          const bw = Math.max(28, selectionBBox.maxX - selectionBBox.minX);
          const bh = Math.max(28, selectionBBox.maxY - selectionBBox.minY);
          const cx = selectionBBox.minX + bw * 0.5;
          const cy = selectionBBox.minY + bh * 0.5;
          const pv = selectionPreview;
          const previewTransform = pv
            ? `translate(${pv.dx}px, ${pv.dy}px) rotate(${pv.angleRad}rad) scale(${pv.sx}, ${pv.sy})`
            : undefined;

          const startTransformOp = (
            op: 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'rotate',
            e: React.PointerEvent,
          ) => {
            e.stopPropagation();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* ignore */
            }
            const startClientX = e.clientX;
            const startClientY = e.clientY;
            const sSet = new Set(selectedStrokeIds);
            const tSet = new Set(selectedTextBoxIds);
            const startAngle = Math.atan2(
              clientToWorld(startClientX, startClientY).y - cy,
              clientToWorld(startClientX, startClientY).x - cx,
            );
            let latest = { dx: 0, dy: 0, sx: 1, sy: 1, angleRad: 0, cx, cy };

            const onMove = (me: PointerEvent) => {
              const dxW = (me.clientX - startClientX) / transformRef.current.scale;
              const dyW = (me.clientY - startClientY) / transformRef.current.scale;
              if (op === 'move') {
                latest = { dx: dxW, dy: dyW, sx: 1, sy: 1, angleRad: 0, cx, cy };
              } else if (op === 'rotate') {
                const wp = clientToWorld(me.clientX, me.clientY);
                const curAng = Math.atan2(wp.y - cy, wp.x - cx);
                latest = {
                  dx: 0,
                  dy: 0,
                  sx: 1,
                  sy: 1,
                  angleRad: curAng - startAngle,
                  cx,
                  cy,
                };
              } else {
                const signX = op === 'ne' || op === 'se' ? 1 : -1;
                const signY = op === 'sw' || op === 'se' ? 1 : -1;
                const sx = Math.max(0.25, (bw + signX * dxW * 2) / bw);
                const sy = Math.max(0.25, (bh + signY * dyW * 2) / bh);
                latest = { dx: 0, dy: 0, sx, sy, angleRad: 0, cx, cy };
              }
              setSelectionPreview(latest);
            };

            const onUp = () => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
              setSelectionPreview(null);

              let nextStrokes = resolvedStrokesRef.current;
              let nextBoxes = pageRef.current.textBoxes;

              if (latest.dx !== 0 || latest.dy !== 0) {
                nextStrokes = translateStrokes(nextStrokes, sSet, latest.dx, latest.dy);
                nextBoxes = nextBoxes.map((tb) =>
                  tSet.has(tb.id) ? { ...tb, x: tb.x + latest.dx, y: tb.y + latest.dy } : tb,
                );
              }
              if (latest.sx !== 1 || latest.sy !== 1) {
                nextStrokes = scaleStrokesAroundCenter(
                  nextStrokes,
                  sSet,
                  cx,
                  cy,
                  latest.sx,
                  latest.sy,
                );
                nextBoxes = nextBoxes.map((tb) =>
                  tSet.has(tb.id)
                    ? {
                        ...tb,
                        x: cx + (tb.x - cx) * latest.sx,
                        y: cy + (tb.y - cy) * latest.sy,
                        width: Math.max(100, tb.width * latest.sx),
                      }
                    : tb,
                );
              }
              if (latest.angleRad !== 0) {
                nextStrokes = rotateStrokesAroundCenter(
                  nextStrokes,
                  sSet,
                  cx,
                  cy,
                  latest.angleRad,
                );
              }

              if (
                latest.dx !== 0 ||
                latest.dy !== 0 ||
                latest.sx !== 1 ||
                latest.sy !== 1 ||
                latest.angleRad !== 0
              ) {
                const reattached = nextStrokes.map((s) =>
                  sSet.has(s.id)
                    ? attachNormalizedCoordinates(s, placedPageRectsRef.current)
                    : pageRef.current.strokes.find((o) => o.id === s.id) ?? s,
                );
                commitPageMutation(
                  (cur) => ({ ...cur, strokes: reattached, textBoxes: nextBoxes }),
                  { undoable: true },
                );
              }
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
          };

          return (
            <div
              data-testid="lasso-selection-box"
              data-no-canvas-touch="true"
              onPointerDown={(e) => startTransformOp('move', e)}
              onTouchStart={(e) => e.stopPropagation()}
              style={{
                left: selectionBBox.minX,
                top: selectionBBox.minY,
                width: bw,
                height: bh,
                transform: previewTransform,
                transformOrigin: 'center center',
              }}
              className="absolute z-40 cursor-move rounded-[16px] border-2 border-dashed border-[#D97757] bg-[#D97757]/10"
            >
              {/* Rotate Handle */}
              <button
                type="button"
                data-testid="lasso-handle-rotate"
                aria-label="Rotate selection"
                title="Drag to rotate selection"
                onPointerDown={(e) => startTransformOp('rotate', e)}
                className="absolute -top-8 left-1/2 flex h-6 w-6 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border border-white/80 bg-[#D97757] text-[11px] font-bold text-white shadow-md"
              >
                ↻
              </button>
              {/* 4 Corner Resize Handles */}
              {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                <button
                  key={corner}
                  type="button"
                  data-testid={`lasso-handle-${corner}`}
                  aria-label={`Resize ${corner}`}
                  title="Drag corner to resize"
                  onPointerDown={(e) => startTransformOp(corner, e)}
                  className={`absolute h-4 w-4 rounded-full border-2 border-[#D97757] bg-white shadow-md ${
                    corner === 'nw'
                      ? '-left-2 -top-2 cursor-nwse-resize'
                      : corner === 'ne'
                        ? '-right-2 -top-2 cursor-nesw-resize'
                        : corner === 'sw'
                          ? '-bottom-2 -left-2 cursor-nesw-resize'
                          : '-bottom-2 -right-2 cursor-nwse-resize'
                  }`}
                />
              ))}
            </div>
          );
        })()}

        {/* Zoom Window Target Indicator */}
        {zoomTarget && (
          <div
            style={{ left: zoomTarget.x, top: zoomTarget.y, width: 300, height: 64 }}
            className="pointer-events-none absolute z-30 rounded-[14px] border border-[#D97757]/80 bg-[#D97757]/10"
          />
        )}

        {/* Interactive Ruler */}
        <CanvasRuler ruler={ruler} scale={transform.scale} onChange={onRulerChange} />
      </div>

      {/* Full-Retina Overscanned Highlighter Layer */}
      <canvas
        ref={highlighterCanvasRef}
        data-preview-layer="highlighter"
        style={{
          left: `${-canvasOverscan}px`,
          top: `${-canvasOverscan}px`,
          width: `${viewportSize.width + 2 * canvasOverscan}px`,
          height: `${viewportSize.height + 2 * canvasOverscan}px`,
          opacity: darkPaper ? 0.42 : 0.58,
          mixBlendMode: darkPaper ? 'screen' : 'multiply',
          transformOrigin: '0 0',
          willChange: 'transform',
        }}
        className="pointer-events-none absolute z-[12] block"
      />

      {/* Full-Retina Overscanned Ink Layer */}
      <canvas
        ref={inkCanvasRef}
        data-preview-layer="ink"
        style={{
          left: `${-canvasOverscan}px`,
          top: `${-canvasOverscan}px`,
          width: `${viewportSize.width + 2 * canvasOverscan}px`,
          height: `${viewportSize.height + 2 * canvasOverscan}px`,
          transformOrigin: '0 0',
          willChange: 'transform',
        }}
        className="pointer-events-none absolute z-[18] block"
      />

      {/* Crisp Screen-Space Text Boxes Layer (never GPU-blurred on zoom) */}
      <div
        ref={textLayerRef}
        style={{ transformOrigin: '0 0', willChange: 'transform' }}
        className="pointer-events-none absolute inset-0 z-[24] overflow-hidden"
      >
        {page.textBoxes.map((tb: TextBoxItem) => (
          <AutoGrowTextBox
            key={tb.id}
            tb={tb}
            darkPaper={darkPaper}
            isSelected={selectedTextBoxIds.includes(tb.id)}
            activeTool={activeTool}
            tx={transform.tx}
            ty={transform.ty}
            scale={transform.scale}
            onChangeText={(val) =>
              commitPageMutation((cur) => ({
                ...cur,
                textBoxes: cur.textBoxes.map((x) =>
                  x.id === tb.id ? { ...x, text: val } : x,
                ),
              }))
            }
            onUpdateTextBox={(patch) =>
              commitPageMutation(
                (cur) => ({
                  ...cur,
                  textBoxes: cur.textBoxes.map((x) =>
                    x.id === tb.id ? { ...x, ...patch } : x,
                  ),
                }),
                { undoable: true },
              )
            }
            onMove={(dx, dy, commit) => {
              if (dx === 0 && dy === 0 && commit) {
                commitPageMutation((cur) => ({ ...cur }), { undoable: true });
                return;
              }
              commitPageMutation((cur) => ({
                ...cur,
                textBoxes: cur.textBoxes.map((x) =>
                  x.id === tb.id ? { ...x, x: x.x + dx, y: x.y + dy } : x,
                ),
              }));
            }}
            onResize={(w) =>
              commitPageMutation((cur) => ({
                ...cur,
                textBoxes: cur.textBoxes.map((x) =>
                  x.id === tb.id ? { ...x, width: w } : x,
                ),
              }))
            }
            onDelete={() =>
              commitPageMutation(
                (cur) => ({
                  ...cur,
                  textBoxes: cur.textBoxes.filter((x) => x.id !== tb.id),
                }),
                { undoable: true },
              )
            }
          />
        ))}
      </div>

      {/* Pencil hover / eraser preview (DOM writes only) */}
      <div
        ref={hoverCursorRef}
        aria-hidden
        data-testid="stage-hover-cursor"
        className="pointer-events-none absolute left-0 top-0 z-[36] rounded-full"
        style={{ display: 'none' }}
      />

      {/* Viewport-aligned O(1) Live Stroke Canvas */}
      <canvas
        ref={liveCanvasRef}
        style={{
          width: `${viewportSize.width}px`,
          height: `${viewportSize.height}px`,
          mixBlendMode:
            activeTool === 'highlighter' ? (darkPaper ? 'screen' : 'multiply') : 'normal',
          touchAction: 'none',
          overscrollBehavior: 'none',
        }}
        className={`pointer-events-none absolute inset-0 block ${
          activeTool === 'highlighter' ? 'z-[13]' : 'z-[35]'
        }`}
      />

      {/* iOS-style Slim Vertical Scrollbar */}
      <div
        ref={scrollTrackRef}
        data-testid="stage-vertical-scrollbar"
        data-no-canvas-touch="true"
        data-popover-root="true"
        onPointerDown={(e) => {
          e.stopPropagation();
          const track = scrollTrackRef.current;
          if (!track) return;
          scrollBarDraggingRef.current = true;
          track.style.opacity = '1';
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          const jumpToClientY = (clientY: number) => {
            const rect = track.getBoundingClientRect();
            const vs = viewportSizeRef.current;
            const wd = worldDimsRef.current;
            const cur = transformRef.current;
            const contentSpanPx = Math.max(vs.height, wd.height * cur.scale);
            const maxScrollPx = Math.max(0, contentSpanPx - vs.height);
            if (maxScrollPx <= 0 || rect.height <= 0) return;
            const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
            const nextTy = 76 - ratio * maxScrollPx;
            applyLiveTransform({ ...cur, ty: nextTy });
          };
          jumpToClientY(e.clientY);
          const onMove = (me: PointerEvent) => jumpToClientY(me.clientY);
          const onUp = () => {
            scrollBarDraggingRef.current = false;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            updateVerticalScrollbar(transformRef.current, true);
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', onUp);
        }}
        onTouchStart={(e) => e.stopPropagation()}
        style={{ opacity: 0.24 }}
        className="group absolute bottom-[84px] right-1.5 top-[72px] z-[32] flex w-3.5 cursor-pointer justify-end pr-0.5 transition-opacity duration-300"
      >
        <div
          ref={scrollThumbRef}
          className={`w-[4px] rounded-full transition-[width] duration-150 group-hover:w-[6px] ${
            darkPaper ? 'bg-white/45' : 'bg-black/35'
          }`}
          style={{ height: '48px', transform: 'translate3d(0, 0px, 0)', willChange: 'transform' }}
        />
      </div>

    </div>
  );
}));
