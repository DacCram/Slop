import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccountingShapeLayer } from '../components/AccountingShapeLayer';
import { VectorShapeLayer } from '../components/VectorShapeLayer';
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
import {
  PRINTOUT_TILE_SIZE,
  enqueueTileRender,
  printoutTileCache,
} from '../docs/printoutTileCache';
import {
  configureNativePencilKit,
  isNativePencilKitAvailable,
  subscribeNativePencilKitStrokes,
  syncNativePencilKitTool,
  syncNativePencilKitViewport,
} from '../native/pencilKitBridge';
import type { PrintoutDocument, PrintoutPageInfo } from '../docs/types';
import { cleanupHandwritingStroke } from '../ink/cleanup';
import {
  attachNormalizedCoordinates,
  computeExpandedCanvasMetrics,
  resolveStrokeToPageRect,
  type PlacedPageRect,
} from '../ink/coordinates';
import { StrokePointSmoother } from '../ink/filter';
import {
  computeStrokeBBox,
  hitTestStroke,
  hitTestStrokeSegment,
  resolveStrokeRenderColor,
  splitStrokeByEraserSegment,
} from '../ink/geometry';
import { StrokeSpatialIndex } from '../ink/spatialIndex';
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
import { PinchDebugOverlay } from './PinchDebugOverlay';
import {
  createWheelGestureState,
  detectPinchEngine,
  isIpadDevice,
  recordWheelGestureSample,
  shouldTriggerWheelMomentum,
  shouldShowPinchDebugOverlay,
  type PinchDebugEntry,
  type PinchEngineKind,
  type WheelGestureState,
} from './pinchEngine';

export { detectPinchEngine, type PinchEngineKind } from './pinchEngine';

export interface ContinuousPageStageHandle {
  fitToWidth: () => void;
  setZoom: (zoom: number) => void;
  stepZoom: (delta: number) => void;
  resetZoom: () => void;
  scrollToWorldY: (y: number) => void;
  scrollToTop: () => void;
  getCurrentWorldY: () => number;
  getViewportCenterWorld: () => { x: number; y: number };
  getPlacedPages: () => PlacedPageRect[];
  captureViewportPreview: () => string | null;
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
  onScrolledDownChange?: (scrolledDown: boolean) => void;
  zoomTarget?: { x: number; y: number } | null;
  pinchEngineOverride?: PinchEngineKind;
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

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3.0;
const PRINTOUT_LEFT_GUTTER = 240;
const CANVAS_OVERSCAN = 140;

function getPanBounds(
  scale: number,
  wd: { width: number; height: number },
  hasPrintouts: boolean,
) {
  const maxTx = hasPrintouts
    ? Math.round((PRINTOUT_LEFT_GUTTER + 48) * scale)
    : Math.round(120 * Math.max(1, scale));
  const minTx = -(wd.width * scale - 160);
  const maxTy = Math.round(120 * Math.max(1, scale));
  const minTy = -(wd.height * scale - 160);
  return { minTx, maxTx, minTy, maxTy };
}

function getSupersampledDpr(viewportW: number, viewportH: number): number {
  const native = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const target = Math.min(2, Math.max(1.25, native));
  const area = Math.max(1, (viewportW + CANVAS_OVERSCAN * 2) * (viewportH + CANVAS_OVERSCAN * 2));
  const maxSafe = Math.sqrt(6_000_000 / area);
  return Math.max(1, Math.min(target, maxSafe));
}

function defaultTransform(): ViewportTransform {
  return {
    tx: typeof window !== 'undefined' && window.innerWidth >= 1100 ? 304 : 24,
    ty: 76,
    scale: 1.0,
  };
}

function readPersistedViewport(page: NotePage): ViewportTransform | null {
  const local = readPageViewport(page.id);
  const remote = page.lastViewport;
  let chosen: { tx: number; ty: number; scale: number } | null = null;
  if (local && remote) {
    const localTs = local.updatedAt ?? 0;
    const remoteTs = remote.updatedAt ?? 0;
    chosen = remoteTs > localTs ? remote : local;
  } else {
    chosen = local ?? remote ?? null;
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
  _worldWidth: number,
  _worldHeight: number,
  template: PaperTemplate,
  darkPaper: boolean,
  dpr: number,
  options?: {
    paperColor?: string;
    lineColor?: string;
    overscan?: number;
    hasPrintouts?: boolean;
    leftBoundaryX?: number;
  },
): void {
  const overscan = options?.overscan ?? 0;
  const canvasW = viewportW + overscan * 2;
  const canvasH = viewportH + overscan * 2;
  const pxW = Math.max(1, Math.round(canvasW * dpr));
  const pxH = Math.max(1, Math.round(canvasH * dpr));
  const dprX = pxW / Math.max(1, canvasW);
  const dprY = pxH / Math.max(1, canvasH);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bg = options?.paperColor ?? (darkPaper ? '#1A1A19' : '#FDFCF9');
  ctx.fillStyle = darkPaper ? '#1A1A19' : bg;
  ctx.fillRect(0, 0, pxW, pxH);

  ctx.setTransform(
    dprX * scale,
    0,
    0,
    dprY * scale,
    (tx + overscan) * dprX,
    (ty + overscan) * dprY,
  );

  const visLeft = -(tx + overscan) / scale;
  const visRight = (canvasW - (tx + overscan)) / scale;
  const visTop = -(ty + overscan) / scale;
  const visBottom = (canvasH - (ty + overscan)) / scale;

  const lineColor =
    options?.lineColor ??
    (darkPaper ? 'rgba(245, 243, 238, 0.08)' : 'rgba(28, 27, 25, 0.085)');
  const marginColor = darkPaper ? 'rgba(224, 130, 98, 0.24)' : 'rgba(217, 119, 87, 0.22)';

  if (template === 'lined') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    const firstY = 76 + Math.floor((visTop - 76) / 28) * 28;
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
    const firstX = Math.floor(visLeft / 24) * 24;
    for (let x = firstX; x <= visRight; x += 24) {
      ctx.moveTo(x, visTop);
      ctx.lineTo(x, visBottom);
    }
    const firstY = Math.floor(visTop / 24) * 24;
    for (let wy = firstY; wy <= visBottom; wy += 24) {
      ctx.moveTo(visLeft, wy);
      ctx.lineTo(visRight, wy);
    }
    ctx.stroke();
  } else if (template === 'dotted') {
    ctx.fillStyle = darkPaper ? 'rgba(245, 243, 238, 0.2)' : 'rgba(28, 27, 25, 0.2)';
    const firstX = Math.floor(visLeft / 24) * 24;
    const firstY = Math.floor(visTop / 24) * 24;
    const radius = 1.15;
    ctx.beginPath();
    for (let wy = firstY; wy <= visBottom; wy += 24) {
      for (let x = firstX; x <= visRight; x += 24) {
        ctx.moveTo(x + radius, wy);
        ctx.arc(x, wy, radius, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  if (options?.hasPrintouts && typeof options.leftBoundaryX === 'number') {
    const bx = options.leftBoundaryX;
    if (bx >= visLeft && bx <= visRight) {
      ctx.strokeStyle = darkPaper ? 'rgba(245, 243, 238, 0.14)' : 'rgba(28, 27, 25, 0.11)';
      ctx.lineWidth = 1 / scale;
      ctx.setLineDash([4 / scale, 6 / scale]);
      ctx.beginPath();
      ctx.moveTo(bx, Math.max(0, visTop));
      ctx.lineTo(bx, visBottom);
      ctx.stroke();
    }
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

function computePrintoutTileDimensions(
  contentWidth: number,
  contentHeight: number,
  scaleFactor: number,
  maxDim: number,
): { fullW: number; fullH: number } {
  let fullW = Math.max(1, Math.round(contentWidth * scaleFactor));
  let fullH = Math.max(1, Math.round(contentHeight * scaleFactor));
  const cap = Math.min(maxDim / fullW, maxDim / fullH, 1);
  if (cap < 1) {
    fullW = Math.max(1, Math.round(fullW * cap));
    fullH = Math.max(1, Math.round(fullH * cap));
  }
  return { fullW, fullH };
}

const VirtualizedPrintoutTile = React.memo(function VirtualizedPrintoutTile({
  item,
  darkPaper,
  backingScale,
  viewportWorldRect,
  isPinching,
  onRendered,
}: {
  item: PlacedPrintoutPage;
  darkPaper: boolean;
  backingScale: number;
  viewportWorldRect: { minX: number; minY: number; maxX: number; maxY: number };
  isPinching: boolean;
  onRendered?: (key: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const annCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onRenderedRef = useRef(onRendered);
  onRenderedRef.current = onRendered;
  const lastRenderedSigRef = useRef<string | null>(null);
  const lastAnnRenderedSigRef = useRef<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cacheDocKey = item.doc.cacheKey ?? item.doc.id;
    const baseKey = `${cacheDocKey}:p${item.pageIdx}:base:${darkPaper ? 1 : 0}`;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 2;
    const baseScale = Math.max(1.5, dpr);
    const { fullW: baseW, fullH: baseH } = computePrintoutTileDimensions(
      item.contentWidth,
      item.contentHeight,
      baseScale,
      2048,
    );
    const tierScale = backingScale <= 2.15 ? 2 : Number(backingScale.toFixed(1));

    // Immediate cached blit on scroll-back or active pinch (<1ms, zero flash)
    const cachedBase = printoutTileCache.getTile(baseKey);
    if (cachedBase && lastRenderedSigRef.current === null) {
      if (canvas.width !== cachedBase.width) canvas.width = cachedBase.width;
      if (canvas.height !== cachedBase.height) canvas.height = cachedBase.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(cachedBase.source, 0, 0, cachedBase.width, cachedBase.height);
        ctx.restore();
      }
      if (tierScale <= 2) {
        lastRenderedSigRef.current = `${item.doc.id}:${item.pageIdx}:${darkPaper ? 1 : 0}:${tierScale}`;
        onRenderedRef.current?.(item.key);
        return;
      }
    }

    // Never trigger heavy PDF re-renders mid-pinch: keep scaling the existing bitmap smoothly
    if (isPinching && lastRenderedSigRef.current !== null) return;

    // Determine viewport-intersecting spatial tile keys if zoomed in and doc supports renderTile
    const useSpatialTiles = tierScale > 2.15 && typeof item.doc.renderTile === 'function';
    let visTileSig = '';
    const visTileCells: Array<{ row: number; col: number; x: number; y: number; w: number; h: number }> = [];
    let fullPixelW = baseW;
    let fullPixelH = baseH;

    if (useSpatialTiles) {
      const dims = computePrintoutTileDimensions(
        item.contentWidth,
        item.contentHeight,
        tierScale,
        3200,
      );
      fullPixelW = dims.fullW;
      fullPixelH = dims.fullH;

      const relMinX = Math.max(0, (viewportWorldRect.minX - item.contentX) / Math.max(1, item.contentWidth));
      const relMaxX = Math.min(1, (viewportWorldRect.maxX - item.contentX) / Math.max(1, item.contentWidth));
      const relMinY = Math.max(0, (viewportWorldRect.minY - item.contentY) / Math.max(1, item.contentHeight));
      const relMaxY = Math.min(1, (viewportWorldRect.maxY - item.contentY) / Math.max(1, item.contentHeight));

      if (relMaxX > relMinX && relMaxY > relMinY) {
        const maxColBound = Math.max(0, Math.floor((fullPixelW - 1) / PRINTOUT_TILE_SIZE));
        const maxRowBound = Math.max(0, Math.floor((fullPixelH - 1) / PRINTOUT_TILE_SIZE));
        const minCol = Math.max(0, Math.floor((relMinX * fullPixelW) / PRINTOUT_TILE_SIZE) - 1);
        const maxCol = Math.min(
          maxColBound,
          Math.floor((relMaxX * fullPixelW) / PRINTOUT_TILE_SIZE) + 1,
        );
        const minRow = Math.max(0, Math.floor((relMinY * fullPixelH) / PRINTOUT_TILE_SIZE) - 1);
        const maxRow = Math.min(
          maxRowBound,
          Math.floor((relMaxY * fullPixelH) / PRINTOUT_TILE_SIZE) + 1,
        );
        for (let r = minRow; r <= maxRow; r++) {
          for (let c = minCol; c <= maxCol; c++) {
            const x = c * PRINTOUT_TILE_SIZE;
            const y = r * PRINTOUT_TILE_SIZE;
            const w = Math.min(PRINTOUT_TILE_SIZE, fullPixelW - x);
            const h = Math.min(PRINTOUT_TILE_SIZE, fullPixelH - y);
            if (w > 0 && h > 0) {
              visTileCells.push({ row: r, col: c, x, y, w, h });
            }
          }
        }
        visTileSig = `${minRow}-${maxRow}:${minCol}-${maxCol}`;
      }
    }

    const sig = `${item.doc.id}:${item.pageIdx}:${darkPaper ? 1 : 0}:${tierScale}:${visTileSig}`;
    if (lastRenderedSigRef.current === sig) return;
    lastRenderedSigRef.current = sig;

    const controller = new AbortController();

    if (useSpatialTiles && visTileCells.length > 0 && item.doc.renderTile) {
      if (canvas.width !== fullPixelW) canvas.width = fullPixelW;
      if (canvas.height !== fullPixelH) canvas.height = fullPixelH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (cachedBase) {
          ctx.drawImage(cachedBase.source, 0, 0, fullPixelW, fullPixelH);
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, fullPixelW, fullPixelH);
        }
        ctx.restore();
      }
      if (!cachedBase) {
        // Ensure a full-page underlay is rendered and cached so panning never exposes blank areas
        void enqueueTileRender({
          key: baseKey,
          priority: 'visible',
          signal: controller.signal,
          task: async () => {
            if (controller.signal.aborted) return;
            const baseRes = await item.doc.renderTile!(item.pageIdx, baseW, baseH, undefined, {
              darkPaper,
            });
            if (!baseRes || controller.signal.aborted) {
              if (baseRes && typeof ImageBitmap !== 'undefined' && baseRes.source instanceof ImageBitmap) {
                baseRes.source.close();
              }
              return;
            }
            printoutTileCache.setTile(baseKey, baseRes.source, baseRes.width, baseRes.height);
          },
        });
      }
      for (const cell of visTileCells) {
        const tileKey = `${cacheDocKey}:p${item.pageIdx}:z${tierScale}:r${cell.row}c${cell.col}:${darkPaper ? 1 : 0}`;
        const cachedTile = printoutTileCache.getTile(tileKey);
        if (cachedTile && ctx) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(cachedTile.source, cell.x, cell.y, cell.w, cell.h);
          ctx.restore();
          continue;
        }
        void enqueueTileRender({
          key: tileKey,
          priority: 'visible',
          signal: controller.signal,
          task: async () => {
            if (controller.signal.aborted) return;
            const res = await item.doc.renderTile!(
              item.pageIdx,
              fullPixelW,
              fullPixelH,
              { x: cell.x, y: cell.y, width: cell.w, height: cell.h },
              { darkPaper },
            );
            if (!res || controller.signal.aborted) {
              if (res && typeof ImageBitmap !== 'undefined' && res.source instanceof ImageBitmap) {
                res.source.close();
              }
              return;
            }
            const stored = printoutTileCache.setTile(tileKey, res.source, res.width, res.height);
            const curCtx = canvasRef.current?.getContext('2d');
            if (curCtx && !controller.signal.aborted) {
              curCtx.save();
              curCtx.setTransform(1, 0, 0, 1, 0, 0);
              curCtx.drawImage(stored.source, cell.x, cell.y, cell.w, cell.h);
              curCtx.restore();
            }
          },
        }).then(() => {
          if (!controller.signal.aborted) onRenderedRef.current?.(item.key);
        });
      }
    } else if (typeof item.doc.renderTile === 'function') {
      void enqueueTileRender({
        key: baseKey,
        priority: 'visible',
        signal: controller.signal,
        task: async () => {
          if (controller.signal.aborted) return;
          const res = await item.doc.renderTile!(item.pageIdx, baseW, baseH, undefined, {
            darkPaper,
          });
          if (!res || controller.signal.aborted) {
            if (res && typeof ImageBitmap !== 'undefined' && res.source instanceof ImageBitmap) {
              res.source.close();
            }
            return;
          }
          const stored = printoutTileCache.setTile(baseKey, res.source, res.width, res.height);
          const curCanvas = canvasRef.current;
          if (!curCanvas || controller.signal.aborted) return;
          if (curCanvas.width !== res.width) curCanvas.width = res.width;
          if (curCanvas.height !== res.height) curCanvas.height = res.height;
          const ctx = curCanvas.getContext('2d');
          if (ctx) {
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(stored.source, 0, 0, res.width, res.height);
            ctx.restore();
          }
          onRenderedRef.current?.(item.key);
        },
      }).catch(() => {
        if (!controller.signal.aborted) {
          lastRenderedSigRef.current = null;
        }
      });
    } else {
      void item.doc
        .renderPage(item.pageIdx, canvas, tierScale, { darkPaper })
        .then(() => {
          if (!controller.signal.aborted) onRenderedRef.current?.(item.key);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            lastRenderedSigRef.current = null;
          }
        });
    }

    return () => {
      controller.abort();
    };
  }, [
    item.doc,
    item.pageIdx,
    item.key,
    item.contentX,
    item.contentY,
    item.contentWidth,
    item.contentHeight,
    darkPaper,
    backingScale,
    viewportWorldRect.minX,
    viewportWorldRect.minY,
    viewportWorldRect.maxX,
    viewportWorldRect.maxY,
    isPinching,
  ]);

  const relContentX = item.contentX - item.x;
  const relContentY = item.contentY - item.y;
  const bounds = item.lockedAnnotationBoundsUV;
  const boundsKey = bounds
    ? `${bounds.uMin}:${bounds.vMin}:${bounds.uMax}:${bounds.vMax}`
    : '';
  const annDoc = item.lockedAnnotationDoc;
  const annPageIdx = item.lockedAnnotationPdfPageIndex;

  useEffect(() => {
    const annCanvas = annCanvasRef.current;
    if (!annCanvas || !annDoc || annPageIdx === undefined || !bounds) return;
    const sig = `${annDoc.id}:${annPageIdx}:${boundsKey}:${item.contentWidth}:${darkPaper ? 1 : 0}:${backingScale}`;
    if (lastAnnRenderedSigRef.current === sig) return;
    lastAnnRenderedSigRef.current = sig;
    let cancelled = false;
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
      })
      .catch(() => {
        if (!cancelled) {
          lastAnnRenderedSigRef.current = null;
        }
      });
    return () => {
      cancelled = true;
    };
  }, [annDoc, annPageIdx, bounds, boundsKey, item.contentWidth, darkPaper, backingScale]);

  // Release WebKit GPU backing buffers immediately when tile virtualizes out of view
  useEffect(() => {
    const mainC = canvasRef.current;
    const annC = annCanvasRef.current;
    return () => {
      if (mainC) {
        mainC.width = 0;
        mainC.height = 0;
      }
      if (annC) {
        annC.width = 0;
        annC.height = 0;
      }
    };
  }, []);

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
        touchAction: 'none',
        overscrollBehavior: 'none',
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
          touchAction: 'none',
          overscrollBehavior: 'none',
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
            touchAction: 'none',
            overscrollBehavior: 'none',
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

export const ContinuousPageStage = React.forwardRef<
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
    onScrolledDownChange,
    zoomTarget,
    pinchEngineOverride,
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

  const [viewportSize, setViewportSize] = useState({ width: 1180, height: 740 });
  const viewportSizeRef = useRef(viewportSize);
  viewportSizeRef.current = viewportSize;
  const [transform, setTransform] = useState<ViewportTransform>(
    () => readPersistedViewport(page) ?? defaultTransform(),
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
  const onViewportSettledRef = useRef(onViewportSettled);
  onViewportSettledRef.current = onViewportSettled;
  const onScrolledDownChangeRef = useRef(onScrolledDownChange);
  onScrolledDownChangeRef.current = onScrolledDownChange;
  const scrolledDownRef = useRef(false);

  // Hoisted core page, ink, spatial-index, and overlay refs (declared before any useMemo/useEffect)
  const pageRef = useRef(page);
  const lastPropPageRef = useRef(page);
  if (page !== lastPropPageRef.current) {
    lastPropPageRef.current = page;
    pageRef.current = page;
  }
  const resolvedStrokesRef = useRef<InkStroke[]>([]);
  const prevResolvedStrokesMapRef = useRef<Map<string, InkStroke>>(new Map());
  const prevPlacedRectsForIndexRef = useRef<PlacedPageRect[] | null>(null);
  const spatialIndexRef = useRef<StrokeSpatialIndex>(new StrokeSpatialIndex());
  const erasingWorkingStrokesRef = useRef<InkStroke[] | null>(null);
  const erasingWorkingMapRef = useRef<Map<string, InkStroke> | null>(null);
  const lastEraserFlushTsRef = useRef<number>(0);
  const pendingDirtyDiffRef = useRef<{ rect: { minX: number; minY: number; maxX: number; maxY: number }; ink: boolean; hl: boolean; sig: string } | null>(null);
  const erasingDirtyRef = useRef(false);
  const lastPaintedSigRef = useRef<string>('');
  const dirtyErasedRectRef = useRef<{ minX: number; minY: number; maxX: number; maxY: number } | null>(null);
  const dirtyErasedLayersRef = useRef<{ ink: boolean; hl: boolean }>({ ink: false, hl: false });
  const eraserLastWorldPtRef = useRef<{ x: number; y: number } | null>(null);
  const pendingEraserPtsRef = useRef<Array<{ x: number; y: number }>>([]);
  const eraserModeRef = useRef<'eraser-stroke' | 'eraser-pixel'>('eraser-stroke');
  const eraserRadiusRef = useRef<number>(14);
  const eraserRafRef = useRef<number | null>(null);
  const liveOverlayRafRef = useRef<number | null>(null);
  const liveCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const liveOverlayDirtyRectRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const pendingEraserCursorRef = useRef<{ x: number; y: number; r: number } | undefined>(undefined);
  const predictedPtsRef = useRef<InkPoint[]>([]);
  const stylusTouchEndWatchdogRef = useRef<number | null>(null);
  const activeStylusTouchIdsRef = useRef<Set<number>>(new Set());
  const isPinchGestureActiveRef = useRef(false);
  const wheelPinchSettleTimerRef = useRef<number | null>(null);
  const pinchEngine = useMemo<PinchEngineKind>(
    () => pinchEngineOverride ?? detectPinchEngine(),
    [pinchEngineOverride],
  );
  const showPinchDebug = useMemo(() => shouldShowPinchDebugOverlay(), []);
  const [pinchDebugEntries, setPinchDebugEntries] = useState<PinchDebugEntry[]>([]);
  const [pinchDebugVvScale, setPinchDebugVvScale] = useState<number>(() =>
    typeof window !== 'undefined' ? window.visualViewport?.scale ?? 1 : 1,
  );
  const [pinchDebugPointers, setPinchDebugPointers] = useState(0);
  const pinchDebugBufferRef = useRef<PinchDebugEntry[]>([]);
  const pinchDebugSeqRef = useRef(0);
  const pinchDebugRafRef = useRef<number | null>(null);
  const pinchDebugLastTypeTsRef = useRef<Record<string, number>>({});
  const isPenDownRef = useRef(false);
  const lastStylusActivityTsRef = useRef(0);
  const lastPointerClientRef = useRef<{ x: number; y: number } | null>(null);
  const canvasRenderedTransformRef = useRef<ViewportTransform>(transform);
  const isZoomingRef = useRef(false);
  const isViewportMovingRef = useRef(false);
  const zoomSettleTimerRef = useRef<number | null>(null);
  const viewportSettleTimerRef = useRef<number | null>(null);
  const scrollTrackRef = useRef<HTMLDivElement | null>(null);
  const scrollThumbRef = useRef<HTMLDivElement | null>(null);
  const scrollBarFadeTimerRef = useRef<number | null>(null);
  const scrollBarDraggingRef = useRef(false);
  const momentumRafRef = useRef<number | null>(null);
  const wheelMomentumTimerRef = useRef<number | null>(null);
  const wheelVelocityRef = useRef<{ vx: number; vy: number; lastTime: number }>({
    vx: 0,
    vy: 0,
    lastTime: 0,
  });
  const wheelGestureRef = useRef<WheelGestureState>(createWheelGestureState());
  const paperPaintSigRef = useRef<string>('');
  const strokesOnlyRepaintRef = useRef<boolean>(false);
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
    settledTimerRef.current = window.setTimeout(() => {
      onViewportSettledRef.current?.();
    }, delayMs);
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
    pendingEraserCursorRef.current = undefined;
    predictedPtsRef.current = [];
    const c = liveCanvasRef.current;
    if (!c) {
      liveOverlayDirtyRectRef.current = null;
      return;
    }
    const ctx = liveCtxRef.current ?? c.getContext('2d');
    if (!ctx) return;
    liveCtxRef.current = ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    liveOverlayDirtyRectRef.current = null;
  }, []);

  const resetAllPointerLocks = useCallback(() => {
    isPenDownRef.current = false;
    activePointerIdRef.current = null;
    activePenSourceRef.current = 'none';
    activeStylusFallbackTouchIdRef.current = null;
    activeFingerDrawTouchIdRef.current = null;
    activeStylusTouchIdsRef.current.clear();
    activeModeRef.current = 'none';
    erasingWorkingMapRef.current = null;
    erasingWorkingStrokesRef.current = null;
    erasingDirtyRef.current = false;
    pendingEraserPtsRef.current = [];
    eraserLastWorldPtRef.current = null;
    dirtyErasedRectRef.current = null;
    dirtyErasedLayersRef.current = { ink: false, hl: false };
    lastLivePointMetaRef.current = null;
    if (eraserRafRef.current !== null) {
      window.cancelAnimationFrame(eraserRafRef.current);
      eraserRafRef.current = null;
    }
    clearLiveOverlay();
  }, [clearLiveOverlay]);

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
    const saved = readPersistedViewport(pageRef.current);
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
      if (zoomSettleTimerRef.current) window.clearTimeout(zoomSettleTimerRef.current);
      if (viewportSettleTimerRef.current) window.clearTimeout(viewportSettleTimerRef.current);
      if (scrollBarFadeTimerRef.current) window.clearTimeout(scrollBarFadeTimerRef.current);
      if (momentumRafRef.current) window.cancelAnimationFrame(momentumRafRef.current);
      if (scrollAnimRafRef.current) window.cancelAnimationFrame(scrollAnimRafRef.current);
      if (renderRafRef.current) window.cancelAnimationFrame(renderRafRef.current);
      if (eraserRafRef.current) window.cancelAnimationFrame(eraserRafRef.current);
      if (liveOverlayRafRef.current) window.cancelAnimationFrame(liveOverlayRafRef.current);
      if (stylusTouchEndWatchdogRef.current) window.clearTimeout(stylusTouchEndWatchdogRef.current);
      if (wheelPinchSettleTimerRef.current) window.clearTimeout(wheelPinchSettleTimerRef.current);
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
  const { placedPages, placedPageRects, worldWidth, worldHeight } = useMemo(() => {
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
          const metrics = computeExpandedCanvasMetrics({
            originalWidthPt: origW,
            originalHeightPt: origH,
            rectPt: tf?.rectPt,
            strokesForPage,
            lockedAnnotationBoundsUV: tf?.lockedAnnotationBoundsUV,
          });

          const tileW = Math.round(metrics.expandedWidthPt * worldPerPt);
          const tileH = Math.round(metrics.expandedHeightPt * worldPerPt);
          const contentX = drawX;
          const tileX = contentX - metrics.origOffsetXPt * worldPerPt;
          const contentY = curY + metrics.origOffsetYPt * worldPerPt;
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
            y: curY,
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
            lockedAnnotationBoundsUV: tf?.lockedAnnotationBoundsUV,
            label: `${info.label ?? `Page ${i + 1}`} / ${doc.pageCount}`,
          });
          rects.push({
            printoutId: pr.id,
            pageIndex: i,
            x: tileX,
            y: curY,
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
          curY += tileH + 36;
        } else {
          const ratio = pr.width / Math.max(1, info.width);
          const drawH = Math.round(info.height * ratio);
          const rawW = info.rawWidthPt ?? tf?.sourcePageSizePt.width ?? info.width;
          const rawH = info.rawHeightPt ?? tf?.sourcePageSizePt.height ?? info.height;
          const rectPt = tf?.rectPt ??
            info.detectedPrintoutRectPt ?? { x: 0, y: 0, width: rawW, height: rawH };
          const wPerPtX = pr.width / Math.max(1, rawW);
          const wPerPtY = drawH / Math.max(1, rawH);
          const contentX = drawX + rectPt.x * wPerPtX;
          const contentY = curY + rectPt.y * wPerPtY;
          const contentWidth = rectPt.width * wPerPtX;
          const contentHeight = rectPt.height * wPerPtY;

          items.push({
            key: `${pr.id}_${i}`,
            printoutId: pr.id,
            doc,
            pageIdx: i,
            x: drawX,
            y: curY,
            width: pr.width,
            height: drawH,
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
            x: drawX,
            y: curY,
            width: pr.width,
            height: drawH,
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
          maxW = Math.max(maxW, drawX + pr.width + 700);
          curY += drawH + 36;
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

    if (page.paperSize === 'continuous') {
      maxW = Math.max(maxW, continuousExtra.w);
      maxY = Math.max(maxY, continuousExtra.h);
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
    continuousExtra,
  ]);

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
    track.style.pointerEvents = 'auto';
    const scrollPos = Math.max(0, Math.min(maxScrollPx, 76 - t.ty));
    const trackH = track.clientHeight || Math.max(120, vs.height - 160);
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

  const paintStrokesDirtyRect = useCallback(
    (
      rect: { minX: number; minY: number; maxX: number; maxY: number },
      layers: { ink: boolean; hl: boolean },
      activeIds?: ReadonlySet<string> | ReadonlyMap<string, InkStroke>,
    ) => {
      const rt = canvasRenderedTransformRef.current;
      const vs = viewportSizeRef.current;
      const cw = vs.width + CANVAS_OVERSCAN * 2;
      const ch = vs.height + CANVAS_OVERSCAN * 2;
      const candidates = spatialIndexRef.current.queryRectOrdered(
        rect.minX,
        rect.minY,
        rect.maxX,
        rect.maxY,
      );

      const repaintLayer = (canvas: HTMLCanvasElement | null, isHl: boolean) => {
        if (!canvas || canvas.width <= 0 || canvas.height <= 0) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const dprX = canvas.width / Math.max(1, cw);
        const dprY = canvas.height / Math.max(1, ch);
        ctx.save();
        ctx.setTransform(
          dprX * rt.scale,
          0,
          0,
          dprY * rt.scale,
          (rt.tx + CANVAS_OVERSCAN) * dprX,
          (rt.ty + CANVAS_OVERSCAN) * dprY,
        );
        ctx.beginPath();
        ctx.rect(rect.minX, rect.minY, rect.maxX - rect.minX, rect.maxY - rect.minY);
        ctx.clip();
        ctx.clearRect(rect.minX, rect.minY, rect.maxX - rect.minX, rect.maxY - rect.minY);
        for (const s of candidates) {
          if (activeIds && !activeIds.has(s.id)) continue;
          if (isHl ? s.tool !== 'highlighter' : s.tool === 'highlighter') continue;
          drawStroke(ctx, s, { darkPaper });
        }
        ctx.restore();
      };

      if (layers.hl) repaintLayer(highlighterCanvasRef.current, true);
      if (layers.ink) repaintLayer(inkCanvasRef.current, false);
    },
    [darkPaper],
  );

  const paintCanvasesNow = useCallback(() => {
    const t = transformRef.current;
    const vs = viewportSizeRef.current;
    const wd = worldDimsRef.current;
    const curPage = pageRef.current;
    const dpr = getSupersampledDpr(vs.width, vs.height);
    const cw = vs.width + CANVAS_OVERSCAN * 2;
    const ch = vs.height + CANVAS_OVERSCAN * 2;
    const pw = Math.max(1, Math.round(cw * dpr));
    const ph = Math.max(1, Math.round(ch * dpr));
    const dprX = pw / Math.max(1, cw);
    const dprY = ph / Math.max(1, ch);

    const strokesOnly = strokesOnlyRepaintRef.current;
    strokesOnlyRepaintRef.current = false;

    const activeStrokes = erasingWorkingStrokesRef.current ?? resolvedStrokesRef.current;
    const lastStrokeId = activeStrokes.length > 0 ? activeStrokes[activeStrokes.length - 1].id : '';
    const strokeSig = `${t.tx.toFixed(2)}:${t.ty.toFixed(2)}:${t.scale.toFixed(4)}:${pw}x${ph}:${darkPaper ? 1 : 0}:${activeStrokes.length}:${lastStrokeId}:${erasingWorkingStrokesRef.current ? 'e' : 'n'}`;

    canvasRenderedTransformRef.current = { ...t };
    if (paperCanvasRef.current) paperCanvasRef.current.style.transform = 'translate3d(0px, 0px, 0px)';
    if (highlighterCanvasRef.current) highlighterCanvasRef.current.style.transform = 'translate3d(0px, 0px, 0px)';
    if (inkCanvasRef.current) inkCanvasRef.current.style.transform = 'translate3d(0px, 0px, 0px)';

    const paperSig = `${t.tx.toFixed(2)}:${t.ty.toFixed(2)}:${t.scale.toFixed(4)}:${vs.width}x${vs.height}:${curPage.paperTemplate}:${curPage.paperColor ?? ''}:${curPage.lineColor ?? ''}:${darkPaper ? 1 : 0}:${curPage.printouts.length > 0 ? 1 : 0}`;
    const paperC = paperCanvasRef.current;
    if (paperC && !strokesOnly && paperPaintSigRef.current !== paperSig) {
      paperPaintSigRef.current = paperSig;
      if (paperC.width !== pw) paperC.width = pw;
      if (paperC.height !== ph) paperC.height = ph;
      const pCtx = paperC.getContext('2d');
      if (pCtx) {
        drawViewportPaper(
          pCtx,
          vs.width,
          vs.height,
          t.tx,
          t.ty,
          t.scale,
          wd.width,
          wd.height,
          curPage.paperTemplate,
          darkPaper,
          dpr,
          {
            paperColor: curPage.paperColor,
            lineColor: curPage.lineColor,
            overscan: CANVAS_OVERSCAN,
            hasPrintouts: curPage.printouts.length > 0,
            leftBoundaryX: -PRINTOUT_LEFT_GUTTER,
          },
        );
      }
    }

    if (lastPaintedSigRef.current === strokeSig) {
      return;
    }
    lastPaintedSigRef.current = strokeSig;

    const visMinX = -(t.tx + CANVAS_OVERSCAN) / t.scale - 40;
    const visMaxX = (cw - (t.tx + CANVAS_OVERSCAN)) / t.scale + 40;
    const visMinY = -(t.ty + CANVAS_OVERSCAN) / t.scale - 40;
    const visMaxY = (ch - (t.ty + CANVAS_OVERSCAN)) / t.scale + 40;
    const visibleStrokes = erasingWorkingStrokesRef.current
      ? activeStrokes
      : spatialIndexRef.current.queryRectOrdered(visMinX, visMinY, visMaxX, visMaxY);

    const paintStrokeCanvas = (canvas: HTMLCanvasElement | null, isHl: boolean) => {
      if (!canvas) return;
      if (canvas.width !== pw) canvas.width = pw;
      if (canvas.height !== ph) canvas.height = ph;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      ctx.setTransform(
        dprX * t.scale,
        0,
        0,
        dprY * t.scale,
        (t.tx + CANVAS_OVERSCAN) * dprX,
        (t.ty + CANVAS_OVERSCAN) * dprY,
      );
      for (const s of visibleStrokes) {
        if (isHl ? s.tool !== 'highlighter' : s.tool === 'highlighter') continue;
        if (
          s.bbox.maxX < visMinX ||
          s.bbox.minX > visMaxX ||
          s.bbox.maxY < visMinY ||
          s.bbox.minY > visMaxY
        ) {
          continue;
        }
        drawStroke(ctx, s, { darkPaper });
      }
      ctx.restore();
    };

    paintStrokeCanvas(highlighterCanvasRef.current, true);
    paintStrokeCanvas(inkCanvasRef.current, false);
  }, [darkPaper]);

  const paintSingleStrokeImmediately = useCallback(
    (stroke: InkStroke, nextCount: number) => {
      const targetCanvas =
        stroke.tool === 'highlighter' ? highlighterCanvasRef.current : inkCanvasRef.current;
      if (!targetCanvas) return;
      const ctx = targetCanvas.getContext('2d');
      if (!ctx) return;
      const vs = viewportSizeRef.current;
      const cw = vs.width + CANVAS_OVERSCAN * 2;
      const ch = vs.height + CANVAS_OVERSCAN * 2;
      if (targetCanvas.width <= 0 || targetCanvas.height <= 0) return;
      const dprX = targetCanvas.width / Math.max(1, cw);
      const dprY = targetCanvas.height / Math.max(1, ch);
      const rt = canvasRenderedTransformRef.current;
      ctx.save();
      ctx.setTransform(
        dprX * rt.scale,
        0,
        0,
        dprY * rt.scale,
        (rt.tx + CANVAS_OVERSCAN) * dprX,
        (rt.ty + CANVAS_OVERSCAN) * dprY,
      );
      drawStroke(ctx, stroke, { darkPaper });
      ctx.restore();

      const pw = targetCanvas.width;
      const ph = targetCanvas.height;
      lastPaintedSigRef.current = `${rt.tx.toFixed(2)}:${rt.ty.toFixed(2)}:${rt.scale.toFixed(4)}:${pw}x${ph}:${darkPaper ? 1 : 0}:${nextCount}:${stroke.id}:n`;
    },
    [darkPaper],
  );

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
      containerRef.current.dataset.zoom = t.scale.toFixed(2);
    }

    const worldY = Math.max(0, (76 - t.ty) / Math.max(0.1, t.scale));
    const isScrolled = worldY > 360;
    if (isScrolled !== scrolledDownRef.current) {
      scrolledDownRef.current = isScrolled;
      onScrolledDownChangeRef.current?.(isScrolled);
    }

    updateVerticalScrollbar(t, isViewportMovingRef.current || isZoomingRef.current);

    if (isPinchGestureActiveRef.current || isZoomingRef.current || isViewportMovingRef.current) {
      const rt = canvasRenderedTransformRef.current;
      const sRatio = t.scale / Math.max(0.01, rt.scale);
      const dx = t.tx - rt.tx * sRatio;
      const dy = t.ty - rt.ty * sRatio;
      // During an active pinch gesture, NEVER repaint full canvases mid-pinch: scale existing GPU layer smoothly first.
      if (
        !isPinchGestureActiveRef.current &&
        !isZoomingRef.current &&
        (Math.abs(dx) > CANVAS_OVERSCAN * 0.72 || Math.abs(dy) > CANVAS_OVERSCAN * 0.72)
      ) {
        paintCanvasesNow();
        return;
      }
      const gpuDelta =
        Math.abs(sRatio - 1) > 0.0005
          ? `translate3d(${dx}px, ${dy}px, 0) scale(${sRatio})`
          : `translate3d(${dx}px, ${dy}px, 0)`;
      if (paperCanvasRef.current) paperCanvasRef.current.style.transform = gpuDelta;
      if (highlighterCanvasRef.current) highlighterCanvasRef.current.style.transform = gpuDelta;
      if (inkCanvasRef.current) inkCanvasRef.current.style.transform = gpuDelta;
      return;
    }

    paintCanvasesNow();
  }, [paintCanvasesNow, updateVerticalScrollbar]);

  const scheduleRenderFrame = useCallback(() => {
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

      if (opts?.immediateCommit) {
        isZoomingRef.current = false;
        isViewportMovingRef.current = false;
        if (zoomSettleTimerRef.current) {
          window.clearTimeout(zoomSettleTimerRef.current);
          zoomSettleTimerRef.current = null;
        }
        if (viewportSettleTimerRef.current) {
          window.clearTimeout(viewportSettleTimerRef.current);
          viewportSettleTimerRef.current = null;
        }
        if (commitThrottleTimerRef.current) {
          window.clearTimeout(commitThrottleTimerRef.current);
          commitThrottleTimerRef.current = null;
        }
        scheduleRenderFrame();
        lastCommitTsRef.current = performance.now();
        setTransform(next);
        return;
      }

      isViewportMovingRef.current = true;
      if (scaleChanged) {
        isZoomingRef.current = true;
        if (zoomSettleTimerRef.current) window.clearTimeout(zoomSettleTimerRef.current);
        if (!isPinchGestureActiveRef.current) {
          zoomSettleTimerRef.current = window.setTimeout(() => {
            zoomSettleTimerRef.current = null;
            if (isPinchGestureActiveRef.current) return;
            isZoomingRef.current = false;
            isViewportMovingRef.current = false;
            paintCanvasesNow();
            lastCommitTsRef.current = performance.now();
            setTransform(transformRef.current);
          }, 95);
        }
      }

      if (viewportSettleTimerRef.current) window.clearTimeout(viewportSettleTimerRef.current);
      if (!isPinchGestureActiveRef.current) {
        viewportSettleTimerRef.current = window.setTimeout(() => {
          viewportSettleTimerRef.current = null;
          if (isPinchGestureActiveRef.current) return;
          isViewportMovingRef.current = false;
          if (!isZoomingRef.current) {
            paintCanvasesNow();
            lastCommitTsRef.current = performance.now();
            setTransform(transformRef.current);
          }
        }, 110);
      }

      scheduleRenderFrame();

      if (!scaleChanged && placedPagesRef.current.length > 0) {
        const vsH = viewportSizeRef.current.height;
        const visTop = Math.max(0, -next.ty / next.scale - vsH * 0.65);
        const visBot = (-next.ty + vsH) / next.scale + vsH * 0.65;
        let nextKeys = '';
        for (const p of placedPagesRef.current) {
          if (p.y + p.height >= visTop && p.y <= visBot) {
            nextKeys += p.key + '|';
          }
        }
        if (nextKeys !== visibleTileKeysRef.current) {
          visibleTileKeysRef.current = nextKeys;
          lastCommitTsRef.current = performance.now();
          setTransform(next);
        }
      }
    },
    [scheduleRenderFrame, paintCanvasesNow],
  );

  const cancelMomentum = useCallback(() => {
    if (wheelMomentumTimerRef.current !== null) {
      window.clearTimeout(wheelMomentumTimerRef.current);
      wheelMomentumTimerRef.current = null;
    }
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
      const speed = Math.hypot(initVx, initVy);
      const boost = speed > 0.55 ? Math.min(1.5, 1 + (speed - 0.55) * 0.28) : 1.0;
      let vx = Math.max(-9.5, Math.min(9.5, initVx * boost));
      let vy = Math.max(-9.5, Math.min(9.5, initVy * boost));
      let lastTs = performance.now();

      const step = (now: number) => {
        const dt = Math.min(32, Math.max(1, now - lastTs));
        lastTs = now;
        const decay = Math.pow(0.972, dt / 16.67);
        vx *= decay;
        vy *= decay;

        if (Math.hypot(vx, vy) < 0.018) {
          momentumRafRef.current = null;
          isViewportMovingRef.current = false;
          paintCanvasesNow();
          setTransform(transformRef.current);
          return;
        }

        const wd = worldDimsRef.current;
        const cur = transformRef.current;
        const bounds = getPanBounds(cur.scale, wd, pageRef.current.printouts.length > 0);
        const nextTx = Math.min(bounds.maxTx, Math.max(bounds.minTx, cur.tx + vx * dt));
        const nextTy = Math.min(bounds.maxTy, Math.max(bounds.minTy, cur.ty + vy * dt));
        if (nextTx === cur.tx) vx = 0;
        if (nextTy === cur.ty) vy = 0;
        applyLiveTransform({ ...cur, tx: nextTx, ty: nextTy });
        momentumRafRef.current = window.requestAnimationFrame(step);
      };

      momentumRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelMomentum, applyLiveTransform, paintCanvasesNow],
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
      setContinuousExtra((prev) => ({
        w: viewRightWorld > worldWidth - 360 ? Math.max(prev.w, Math.ceil(viewRightWorld + 900)) : prev.w,
        h: viewBottomWorld > worldHeight - 420 ? Math.max(prev.h, Math.ceil(viewBottomWorld + 1100)) : prev.h,
      }));
    }
  }, [transform, viewportSize, worldWidth, worldHeight, page.paperSize]);

  const fitToWidth = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    cancelMomentum();
    const rect = el.getBoundingClientRect();
    const contentWidth =
      page.printouts.length > 0
        ? Math.max(...page.printouts.map((p) => p.x + p.width + 48), 840)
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
  }, [page.printouts, worldWidth, cancelMomentum, applyLiveTransform]);

  useImperativeHandle(
    ref,
    () => ({
      fitToWidth,
      setZoom: (z: number) => {
        cancelMomentum();
        applyLiveTransform(
          (prev) => ({
            ...prev,
            scale: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(z.toFixed(2)))),
          }),
          { immediateCommit: true },
        );
      },
      stepZoom: (delta: number) => {
        cancelMomentum();
        applyLiveTransform(
          (prev) => {
            const next = Math.min(
              MAX_ZOOM,
              Math.max(MIN_ZOOM, Number((prev.scale + delta).toFixed(2))),
            );
            const bounds = getPanBounds(
              next,
              worldDimsRef.current,
              pageRef.current.printouts.length > 0,
            );
            return {
              tx: Math.max(bounds.minTx, Math.min(bounds.maxTx, prev.tx)),
              ty: Math.max(bounds.minTy, Math.min(bounds.maxTy, prev.ty)),
              scale: next,
            };
          },
          { immediateCommit: true },
        );
      },
      resetZoom: () => {
        cancelMomentum();
        applyLiveTransform(defaultTransform(), { immediateCommit: true });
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
      getPlacedPages: () => placedPageRectsRef.current,
      captureViewportPreview: () => {
        if (isPenDownRef.current || activeModeRef.current !== 'none' || isViewportMovingRef.current) {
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
    [fitToWidth, worldWidth, worldHeight, darkPaper],
  );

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

  const [pdfBackingScale, setPdfBackingScale] = useState(() => {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 2;
    return Math.min(4, Math.max(3, Math.ceil(dpr * 1.5)));
  });
  useEffect(() => {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 2;
    const lowTier = Math.min(4, Math.max(3, Math.ceil(dpr * 1.5)));
    const highTier = Math.min(4.5, Math.max(4, dpr * 2));
    const t = window.setTimeout(() => {
      if (isZoomingRef.current) return;
      setPdfBackingScale((prev) => {
        if (transform.scale > 1.85 && prev < highTier) return highTier;
        if (transform.scale < 1.55 && prev > lowTier) return lowTier;
        return prev;
      });
    }, 220);
    return () => window.clearTimeout(t);
  }, [transform.scale]);

  // Visible world Y range for printout tile virtualization + nearby idle preload
  const visTopWorld = Math.max(0, -transform.ty / transform.scale - viewportSize.height * 0.35);
  const visBottomWorld =
    (-transform.ty + viewportSize.height) / transform.scale + viewportSize.height * 0.35;
  const viewportWorldRect = useMemo(
    () => ({
      minX: -transform.tx / Math.max(0.1, transform.scale),
      minY: -transform.ty / Math.max(0.1, transform.scale),
      maxX: (-transform.tx + viewportSize.width) / Math.max(0.1, transform.scale),
      maxY: (-transform.ty + viewportSize.height) / Math.max(0.1, transform.scale),
    }),
    [transform.tx, transform.ty, transform.scale, viewportSize.width, viewportSize.height],
  );

  const visiblePrintoutTiles = useMemo(() => {
    const filtered = placedPages.filter(
      (p) => p.y + p.height >= visTopWorld && p.y <= visBottomWorld,
    );
    visibleTileKeysRef.current = filtered.map((p) => p.key).join('|');
    return filtered;
  }, [placedPages, visTopWorld, visBottomWorld]);

  // Preload 1-2 nearby pages at idle & release distant page proxies + distant tiles
  useEffect(() => {
    if (placedPages.length === 0 || visiblePrintoutTiles.length === 0) return;
    const firstVisIdx = placedPages.findIndex((p) => p.key === visiblePrintoutTiles[0].key);
    const lastVisIdx = placedPages.findIndex(
      (p) => p.key === visiblePrintoutTiles[visiblePrintoutTiles.length - 1].key,
    );
    if (firstVisIdx < 0 || lastVisIdx < 0) return;

    const controller = new AbortController();
    const preloadIndices: number[] = [];
    for (let offset = 1; offset <= 2; offset++) {
      if (lastVisIdx + offset < placedPages.length) preloadIndices.push(lastVisIdx + offset);
      if (firstVisIdx - offset >= 0) preloadIndices.push(firstVisIdx - offset);
    }

    for (const idx of preloadIndices) {
      const target = placedPages[idx];
      if (!target || typeof target.doc.renderTile !== 'function') continue;
      const cacheDocKey = target.doc.cacheKey ?? target.doc.id;
      const baseKey = `${cacheDocKey}:p${target.pageIdx}:base:${darkPaper ? 1 : 0}`;
      if (printoutTileCache.hasTile(baseKey)) continue;
      const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 2;
      const { fullW: baseW, fullH: baseH } = computePrintoutTileDimensions(
        target.contentWidth,
        target.contentHeight,
        Math.max(1.5, dpr),
        2048,
      );
      void enqueueTileRender({
        key: baseKey,
        priority: 'preload',
        signal: controller.signal,
        task: async () => {
          if (controller.signal.aborted) return;
          const res = await target.doc.renderTile!(target.pageIdx, baseW, baseH, undefined, {
            darkPaper,
          });
          if (!res || controller.signal.aborted) {
            if (res && typeof ImageBitmap !== 'undefined' && res.source instanceof ImageBitmap) {
              res.source.close();
            }
            return;
          }
          printoutTileCache.setTile(baseKey, res.source, res.width, res.height);
        },
      });
    }

    // Release distant PDFPageProxy instances (> ±3 pages from visible range)
    const keepMin = Math.max(0, firstVisIdx - 3);
    const keepMax = Math.min(placedPages.length - 1, lastVisIdx + 3);
    for (let i = 0; i < placedPages.length; i++) {
      if (i < keepMin || i > keepMax) {
        placedPages[i].doc.releasePage?.(placedPages[i].pageIdx);
      }
    }

    return () => {
      controller.abort();
    };
  }, [placedPages, visiblePrintoutTiles, darkPaper]);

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
  useMemo(() => {
    const prevMap = prevResolvedStrokesMapRef.current;
    const rectsChanged = prevPlacedRectsForIndexRef.current !== placedPageRects;
    const nextMap = new Map<string, InkStroke>();
    for (const s of resolvedStrokes) nextMap.set(s.id, s);

    if (rectsChanged || prevMap.size === 0) {
      spatialIndexRef.current.build(resolvedStrokes);
      prevPlacedRectsForIndexRef.current = placedPageRects;
      prevResolvedStrokesMapRef.current = nextMap;
      return;
    }

    const removed: InkStroke[] = [];
    const added: InkStroke[] = [];
    for (const [id, oldS] of prevMap) {
      const curS = nextMap.get(id);
      if (!curS) {
        removed.push(oldS);
        spatialIndexRef.current.remove(oldS);
      } else if (curS !== oldS) {
        removed.push(oldS);
        added.push(curS);
        spatialIndexRef.current.remove(oldS);
        spatialIndexRef.current.add(curS);
      }
    }
    for (const [id, curS] of nextMap) {
      if (!prevMap.has(id)) {
        added.push(curS);
        spatialIndexRef.current.add(curS);
      }
    }
    prevResolvedStrokesMapRef.current = nextMap;

    // If only a small set of strokes changed (undo/redo/delete/recolor) at the same rendered transform,
    // repaint just the dirty union bbox instead of the entire viewport canvas.
    const diffCount = removed.length + added.length;
    if (
      diffCount > 0 &&
      diffCount <= 25 &&
      lastPaintedSigRef.current !== '' &&
      !erasingWorkingStrokesRef.current
    ) {
      const rt = canvasRenderedTransformRef.current;
      const t = transformRef.current;
      if (
        Math.abs(rt.tx - t.tx) < 0.01 &&
        Math.abs(rt.ty - t.ty) < 0.01 &&
        Math.abs(rt.scale - t.scale) < 0.0001
      ) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let ink = false;
        let hl = false;
        for (const s of [...removed, ...added]) {
          const pad = Math.max(8, (s.size || 2) * 2 + 6);
          if (s.bbox) {
            minX = Math.min(minX, s.bbox.minX - pad);
            minY = Math.min(minY, s.bbox.minY - pad);
            maxX = Math.max(maxX, s.bbox.maxX + pad);
            maxY = Math.max(maxY, s.bbox.maxY + pad);
          }
          if (s.tool === 'highlighter') hl = true;
          else ink = true;
        }
        if (Number.isFinite(minX)) {
          const pw = inkCanvasRef.current?.width ?? 0;
          const ph = inkCanvasRef.current?.height ?? 0;
          const lastStrokeId =
            resolvedStrokes.length > 0 ? resolvedStrokes[resolvedStrokes.length - 1].id : '';
          pendingDirtyDiffRef.current = {
            rect: { minX, minY, maxX, maxY },
            ink,
            hl,
            sig: `${t.tx.toFixed(2)}:${t.ty.toFixed(2)}:${t.scale.toFixed(4)}:${pw}x${ph}:${darkPaper ? 1 : 0}:${resolvedStrokes.length}:${lastStrokeId}:n`,
          };
        }
      }
    }
  }, [resolvedStrokes, placedPageRects, darkPaper]);

  useLayoutEffect(() => {
    const diff = pendingDirtyDiffRef.current;
    if (!diff) return;
    pendingDirtyDiffRef.current = null;
    paintStrokesDirtyRect(diff.rect, { ink: diff.ink, hl: diff.hl });
    lastPaintedSigRef.current = diff.sig;
  }, [resolvedStrokes, paintStrokesDirtyRect]);

  useEffect(() => {
    scheduleRenderFrame();
  }, [
    scheduleRenderFrame,
    viewportSize,
    transform,
    worldWidth,
    worldHeight,
    page.paperTemplate,
    page.paperColor,
    page.lineColor,
    resolvedStrokes,
    darkPaper,
  ]);

  // Live stroke / lasso / eraser refs
  const smootherRef = useRef(new StrokePointSmoother());
  const livePtsRef = useRef<InkPoint[]>([]);
  const lassoPtsRef = useRef<Point2D[]>([]);
  const activeModeRef = useRef<'none' | 'ink' | 'eraser' | 'lasso' | 'pan'>('none');
  const activePenSourceRef = useRef<'none' | 'pointer' | 'touch'>('none');
  const activeStylusFallbackTouchIdRef = useRef<number | null>(null);
  const activeFingerDrawTouchIdRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const lastLivePointMetaRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const snappedShapeRef = useRef<{ shapeKind: InkStroke['shapeKind']; points: InkPoint[] } | null>(null);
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
  const activePinchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pointerPinchStateRef = useRef<{ dist: number; cx: number; cy: number } | null>(null);
  const panStateRef = useRef<{ x: number; y: number } | null>(null);
  const gestureStartRef = useRef<{ time: number; maxCount: number; moved: boolean }>({
    time: 0,
    maxCount: 0,
    moved: false,
  });
  const spaceHeldRef = useRef(false);

  // Clear live overlay whenever viewport transform changes while idle to prevent ghost unzoomed ink/lasso
  useEffect(() => {
    if (activeModeRef.current === 'none') {
      clearLiveOverlay();
    }
  }, [transform, clearLiveOverlay]);

  const clientToWorld = useCallback((clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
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

  // Native iPadOS Capacitor PKCanvasView bridge (no-op on web/PWA/desktop)
  useEffect(() => {
    if (!isNativePencilKitAvailable()) return;
    const rect = containerRef.current?.getBoundingClientRect();
    void configureNativePencilKit({
      enabled: true,
      fingerDrawing,
      stageRect: {
        x: rect?.left ?? 0,
        y: rect?.top ?? 0,
        width: rect?.width ?? viewportSizeRef.current.width,
        height: rect?.height ?? viewportSizeRef.current.height,
      },
    });
    const unsub = subscribeNativePencilKitStrokes((incoming) => {
      const baseStroke: InkStroke = {
        id: `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        tool: incoming.tool,
        color: incoming.color,
        size: incoming.size,
        opacity: incoming.opacity,
        points: incoming.points,
        createdAt: Date.now(),
        bbox: computeStrokeBBox(incoming.points, Math.max(4, incoming.size)),
      };
      const stroke = attachNormalizedCoordinates(baseStroke, placedPageRectsRef.current);
      const resolved =
        placedPageRectsRef.current.length > 0
          ? resolveStrokeToPageRect(stroke, placedPageRectsRef.current)
          : stroke;
      const nextResolved = [...resolvedStrokesRef.current, resolved];
      resolvedStrokesRef.current = nextResolved;
      prevResolvedStrokesMapRef.current.set(resolved.id, resolved);
      spatialIndexRef.current.add(resolved);
      paintSingleStrokeImmediately(resolved, nextResolved.length);
      strokesOnlyRepaintRef.current = true;
      commitPageMutation(
        (cur) => ({ ...cur, strokes: [...cur.strokes, stroke] }),
        { undoable: true },
      );
    });
    return () => {
      unsub();
      void configureNativePencilKit({
        enabled: false,
        fingerDrawing: false,
        stageRect: { x: 0, y: 0, width: 0, height: 0 },
      });
    };
  }, [fingerDrawing, commitPageMutation, paintSingleStrokeImmediately]);

  useEffect(() => {
    if (!isNativePencilKitAvailable()) return;
    void syncNativePencilKitTool({
      tool: activeTool,
      color: activeColor,
      size: activeSize,
      opacity: activeOpacity,
    });
  }, [activeTool, activeColor, activeSize, activeOpacity]);

  useEffect(() => {
    if (!isNativePencilKitAvailable()) return;
    const rect = containerRef.current?.getBoundingClientRect();
    void syncNativePencilKitViewport({
      tx: transform.tx,
      ty: transform.ty,
      scale: transform.scale,
      stageRect: rect
        ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
        : undefined,
    });
  }, [transform.tx, transform.ty, transform.scale, viewportSize]);

  const drawLiveOverlay = useCallback(
    (eraserCursor?: { x: number; y: number; r: number }) => {
      const c = liveCanvasRef.current;
      if (!c) return;
      const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
      const w = viewportSize.width;
      const h = viewportSize.height;
      const pw = Math.max(1, Math.round(w * dpr));
      const ph = Math.max(1, Math.round(h * dpr));
      const dprX = pw / Math.max(1, w);
      const dprY = ph / Math.max(1, h);
      if (c.width !== pw) {
        c.width = pw;
        liveCtxRef.current = null;
        liveOverlayDirtyRectRef.current = null;
      }
      if (c.height !== ph) {
        c.height = ph;
        liveCtxRef.current = null;
        liveOverlayDirtyRectRef.current = null;
      }

      const ctx = liveCtxRef.current ?? c.getContext('2d');
      if (!ctx) return;
      liveCtxRef.current = ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      const prevDirty = liveOverlayDirtyRectRef.current;
      if (prevDirty && prevDirty.w > 0 && prevDirty.h > 0) {
        ctx.clearRect(prevDirty.x, prevDirty.y, prevDirty.w, prevDirty.h);
      } else {
        ctx.clearRect(0, 0, pw, ph);
      }

      if (activeModeRef.current === 'none') {
        liveOverlayDirtyRectRef.current = null;
        pendingEraserCursorRef.current = undefined;
        return;
      }

      const { tx, ty, scale } = transformRef.current;
      ctx.setTransform(dprX * scale, 0, 0, dprY * scale, tx * dprX, ty * dprY);

      if (activeModeRef.current === 'ink' && livePtsRef.current.length > 0) {
        const basePts = snappedShapeRef.current?.points ?? livePtsRef.current;
        const pred = !snappedShapeRef.current ? predictedPtsRef.current : [];
        const pts = pred.length > 0 ? [...basePts, ...pred] : basePts;
        const tool = (activeTool === 'highlighter' ? 'highlighter' : 'pen') as PenTool;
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
            color: activeColor,
            size: activeSize,
            opacity: activeOpacity,
            points: pts,
            createdAt: 0,
            bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
          },
          { darkPaper },
        );
        if (tool === 'highlighter') ctx.restore();

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const pt of pts) {
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
        const padW = Math.max(12, activeSize * 2 + 8);
        const sx0 = Math.max(0, Math.floor((minX - padW) * scale * dprX + tx * dprX));
        const sy0 = Math.max(0, Math.floor((minY - padW) * scale * dprY + ty * dprY));
        const sx1 = Math.min(pw, Math.ceil((maxX + padW) * scale * dprX + tx * dprX));
        const sy1 = Math.min(ph, Math.ceil((maxY + padW) * scale * dprY + ty * dprY));
        liveOverlayDirtyRectRef.current =
          sx1 > sx0 && sy1 > sy0 ? { x: sx0, y: sy0, w: sx1 - sx0, h: sy1 - sy0 } : null;
      } else if (activeModeRef.current === 'lasso' && lassoPtsRef.current.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#D97757';
        ctx.lineWidth = 2 / scale;
        ctx.setLineDash([6 / scale, 4 / scale]);
        ctx.beginPath();
        if (activeTool === 'lasso-rect') {
          const p0 = lassoPtsRef.current[0];
          const p1 = lassoPtsRef.current[lassoPtsRef.current.length - 1];
          ctx.rect(
            Math.min(p0.x, p1.x),
            Math.min(p0.y, p1.y),
            Math.abs(p1.x - p0.x),
            Math.abs(p1.y - p0.y),
          );
        } else {
          lassoPtsRef.current.forEach((pt, idx) =>
            idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y),
          );
          ctx.closePath();
        }
        ctx.stroke();
        ctx.restore();
        liveOverlayDirtyRectRef.current = null;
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
        const padPx = Math.ceil((eraserCursor.r * scale + 6) * Math.max(dprX, dprY));
        const cx = Math.round((eraserCursor.x * scale + tx) * dprX);
        const cy = Math.round((eraserCursor.y * scale + ty) * dprY);
        const sx0 = Math.max(0, cx - padPx);
        const sy0 = Math.max(0, cy - padPx);
        const sx1 = Math.min(pw, cx + padPx);
        const sy1 = Math.min(ph, cy + padPx);
        liveOverlayDirtyRectRef.current =
          sx1 > sx0 && sy1 > sy0 ? { x: sx0, y: sy0, w: sx1 - sx0, h: sy1 - sy0 } : null;
      } else {
        liveOverlayDirtyRectRef.current = null;
      }
    },
    [viewportSize, activeTool, activeColor, activeSize, activeOpacity, darkPaper],
  );

  const scheduleLiveOverlayDraw = useCallback(
    (eraserCursor?: { x: number; y: number; r: number }) => {
      pendingEraserCursorRef.current = eraserCursor;
      if (liveOverlayRafRef.current !== null) return;
      liveOverlayRafRef.current = window.requestAnimationFrame(() => {
        liveOverlayRafRef.current = null;
        drawLiveOverlay(pendingEraserCursorRef.current);
      });
    },
    [drawLiveOverlay],
  );

  const flushPendingEraserPoints = useCallback(
    (mode: 'eraser-stroke' | 'eraser-pixel') => {
      if (eraserRafRef.current !== null) {
        window.cancelAnimationFrame(eraserRafRef.current);
        eraserRafRef.current = null;
      }
      const pts = pendingEraserPtsRef.current;
      if (pts.length === 0) return;
      pendingEraserPtsRef.current = [];

      try {
        lastEraserFlushTsRef.current = performance.now();
        const r = eraserRadiusRef.current;
        let map = erasingWorkingMapRef.current;
        if (!map) {
          map = new Map<string, InkStroke>();
          for (const s of resolvedStrokesRef.current) {
            map.set(s.id, s);
          }
          erasingWorkingMapRef.current = map;
        }

        let dirty = false;
        let prevPt = eraserLastWorldPtRef.current ?? pts[0];

        // Compute union swept bounding box of all queued eraser points to query spatial index once
        let qMinX = prevPt.x;
        let qMaxX = prevPt.x;
        let qMinY = prevPt.y;
        let qMaxY = prevPt.y;
        for (const p of pts) {
          if (p.x < qMinX) qMinX = p.x;
          if (p.x > qMaxX) qMaxX = p.x;
          if (p.y < qMinY) qMinY = p.y;
          if (p.y > qMaxY) qMaxY = p.y;
        }
        const pad = r + 32;
        const candidates = spatialIndexRef.current.queryRect(
          qMinX - pad,
          qMinY - pad,
          qMaxX + pad,
          qMaxY + pad,
        );
        const candidateById = new Map<string, InkStroke>();
        for (const c of candidates) {
          if (map.has(c.id)) {
            candidateById.set(c.id, map.get(c.id)!);
          }
        }

        const expandDirty = (s: InkStroke) => {
          const b =
            s.bbox &&
            Number.isFinite(s.bbox.minX) &&
            Number.isFinite(s.bbox.minY) &&
            Number.isFinite(s.bbox.maxX) &&
            Number.isFinite(s.bbox.maxY)
              ? s.bbox
              : computeStrokeBBox(
                  Array.isArray(s.points) ? s.points : [],
                  Math.max(4, s.size || 2),
                );
          const m = r + (s.size || 2) + 8;
          const prevD = dirtyErasedRectRef.current;
          dirtyErasedRectRef.current = prevD
            ? {
                minX: Math.min(prevD.minX, b.minX - m),
                minY: Math.min(prevD.minY, b.minY - m),
                maxX: Math.max(prevD.maxX, b.maxX + m),
                maxY: Math.max(prevD.maxY, b.maxY + m),
              }
            : { minX: b.minX - m, minY: b.minY - m, maxX: b.maxX + m, maxY: b.maxY + m };
          if (s.tool === 'highlighter') dirtyErasedLayersRef.current.hl = true;
          else dirtyErasedLayersRef.current.ink = true;
        };

        // O(hits): only iterate over spatial-index candidates, never all strokes on page
        for (const currPt of pts) {
          if (candidateById.size === 0) {
            prevPt = currPt;
            continue;
          }
          const toCheck = Array.from(candidateById.values());
          for (const s of toCheck) {
            if (!map.has(s.id)) {
              candidateById.delete(s.id);
              continue;
            }
            if (hitTestStrokeSegment(s, prevPt.x, prevPt.y, currPt.x, currPt.y, r)) {
              dirty = true;
              expandDirty(s);
              map.delete(s.id);
              candidateById.delete(s.id);
              spatialIndexRef.current.removeById(s.id);
              if (mode === 'eraser-pixel') {
                const split = splitStrokeByEraserSegment(
                  s,
                  prevPt.x,
                  prevPt.y,
                  currPt.x,
                  currPt.y,
                  r,
                );
                for (const frag of split.slice(0, 16)) {
                  map.set(frag.id, frag);
                  spatialIndexRef.current.add(frag);
                  candidateById.set(frag.id, frag);
                }
              }
            }
          }
          prevPt = currPt;
        }

        eraserLastWorldPtRef.current = pts[pts.length - 1];
        if (dirty) {
          erasingDirtyRef.current = true;
          if (dirtyErasedRectRef.current) {
            paintStrokesDirtyRect(
              dirtyErasedRectRef.current,
              dirtyErasedLayersRef.current,
              map,
            );
            dirtyErasedRectRef.current = null;
            dirtyErasedLayersRef.current = { ink: false, hl: false };
            lastPaintedSigRef.current = '';
          } else {
            strokesOnlyRepaintRef.current = true;
            scheduleRenderFrame();
          }
        }
      } catch (err) {
        console.error('[SlopNotes] Eraser error recovered:', err);
        resetAllPointerLocks();
      }
    },
    [paintStrokesDirtyRect, scheduleRenderFrame, resetAllPointerLocks],
  );

  const enqueueEraserPoint = useCallback(
    (wx: number, wy: number, _mode: 'eraser-stroke' | 'eraser-pixel', skipDraw = false) => {
      pendingEraserPtsRef.current.push({ x: wx, y: wy });
      if (!skipDraw) {
        const now = performance.now();
        if (now - lastEraserFlushTsRef.current >= 12) {
          // Erase synchronously on pointermove (up to ~83Hz) so ink disappears immediately under pen while held
          flushPendingEraserPoints(eraserModeRef.current);
        } else if (eraserRafRef.current === null) {
          eraserRafRef.current = window.requestAnimationFrame(() => {
            eraserRafRef.current = null;
            flushPendingEraserPoints(eraserModeRef.current);
          });
        }
        if (eraserModeRef.current === 'eraser-pixel') {
          scheduleLiveOverlayDraw({ x: wx, y: wy, r: eraserRadiusRef.current });
        }
      }
    },
    [flushPendingEraserPoints, scheduleLiveOverlayDraw],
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
      toolOverride?: ToolKind,
    ): boolean => {
      const effectiveTool = toolOverride ?? activeTool;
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
          activeTool === 'eraser-stroke' || activeTool === 'eraser-pixel';
        const effectiveRadius = isNativeEraserTool
          ? Math.max(8, activeSize)
          : Math.max(14, activeSize * 3);
        eraserModeRef.current = effectiveTool;
        eraserRadiusRef.current = effectiveRadius;
        activeModeRef.current = 'eraser';
        const map = new Map<string, InkStroke>();
        for (const s of resolvedStrokesRef.current) map.set(s.id, s);
        erasingWorkingMapRef.current = map;
        erasingWorkingStrokesRef.current = null;
        erasingDirtyRef.current = false;
        eraserLastWorldPtRef.current = { x: rawPt.x, y: rawPt.y };
        pendingEraserPtsRef.current = [{ x: rawPt.x, y: rawPt.y }];
        dirtyErasedRectRef.current = null;
        dirtyErasedLayersRef.current = { ink: false, hl: false };
        flushPendingEraserPoints(effectiveTool);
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
      smootherRef.current.reset();
      livePtsRef.current = [];
      snappedShapeRef.current = null;
      const clampedStartX = Math.max(minWritableX, snapped.x);
      const clampedStartY = Math.max(0, snapped.y);
      lastSigPosRef.current = { x: clampedStartX, y: clampedStartY };
      lastLivePointMetaRef.current = { x: clampedStartX, y: clampedStartY, t: performance.now() };
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);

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
      flushPendingEraserPoints,
      drawLiveOverlay,
      commitPageMutation,
      onTapAudioStroke,
    ],
  );

  const endInkSession = useCallback(
    (cancelled = false) => {
      if (holdTimerRef.current) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      if (liveOverlayRafRef.current !== null) {
        window.cancelAnimationFrame(liveOverlayRafRef.current);
        liveOverlayRafRef.current = null;
      }
      if (stylusTouchEndWatchdogRef.current !== null) {
        window.clearTimeout(stylusTouchEndWatchdogRef.current);
        stylusTouchEndWatchdogRef.current = null;
      }
      const mode = activeModeRef.current;
      if (mode === 'eraser' && !cancelled) {
        flushPendingEraserPoints(eraserModeRef.current);
      } else if (eraserRafRef.current !== null) {
        window.cancelAnimationFrame(eraserRafRef.current);
        eraserRafRef.current = null;
      }
      pendingEraserPtsRef.current = [];
      pendingEraserCursorRef.current = undefined;
      predictedPtsRef.current = [];
      eraserLastWorldPtRef.current = null;
      dirtyErasedRectRef.current = null;
      dirtyErasedLayersRef.current = { ink: false, hl: false };
      lastLivePointMetaRef.current = null;

      activeStylusTouchIdsRef.current.clear();
      activeModeRef.current = 'none';
      clearLiveOverlay();

      if (cancelled) {
        livePtsRef.current = [];
        lassoPtsRef.current = [];
        snappedShapeRef.current = null;
        erasingWorkingStrokesRef.current = null;
        erasingDirtyRef.current = false;
        if (mode === 'eraser') {
          spatialIndexRef.current.build(resolvedStrokesRef.current);
        }
        lastPaintedSigRef.current = '';
        scheduleRenderFrame();
        return;
      }

      if (mode === 'eraser') {
        const finalMap = erasingWorkingMapRef.current;
        const dirty = erasingDirtyRef.current;
        try {
          if (dirty && finalMap) {
            const finalWorking = Array.from(finalMap.values());
            const origById = new Map(pageRef.current.strokes.map((o) => [o.id, o]));
            const committed = finalWorking.map((s) => {
              const orig = origById.get(s.id);
              if (orig && orig.points.length === s.points.length) return orig;
              return attachNormalizedCoordinates(s, placedPageRectsRef.current);
            });
            // Sync resolvedStrokesRef & prevResolvedStrokesMapRef so dirty-rect repaint is preserved without a redundant full repaint
            resolvedStrokesRef.current = finalWorking;
            const nextMap = new Map<string, InkStroke>();
            for (const s of finalWorking) nextMap.set(s.id, s);
            prevResolvedStrokesMapRef.current = nextMap;
            const rt = canvasRenderedTransformRef.current;
            const inkC = inkCanvasRef.current;
            if (inkC && inkC.width > 0 && inkC.height > 0) {
              const lastId = finalWorking.length > 0 ? finalWorking[finalWorking.length - 1].id : '';
              lastPaintedSigRef.current = `${rt.tx.toFixed(2)}:${rt.ty.toFixed(2)}:${rt.scale.toFixed(4)}:${inkC.width}x${inkC.height}:${darkPaper ? 1 : 0}:${finalWorking.length}:${lastId}:n`;
            } else {
              lastPaintedSigRef.current = '';
            }
            strokesOnlyRepaintRef.current = true;
            commitPageMutation((cur) => ({ ...cur, strokes: committed }), { undoable: true });
          }
        } finally {
          resetAllPointerLocks();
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
          } else if (activeTool === 'lasso-rect') {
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
            const ids = selectStrokesByFreeformWithTolerance(
              resolvedStrokesRef.current,
              pts,
              8,
            );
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

        // Scribble-to-erase check
        if (scribbleEraseEnabled && !shapeKind && activeTool !== 'highlighter') {
          const erasedIds = detectScribbleToErase(rawPts, resolvedStrokesRef.current);
          if (erasedIds.length > 0) {
            const removeSet = new Set(erasedIds);
            lastPaintedSigRef.current = '';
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
          handwritingCleanup && !shapeKind && activeTool !== 'highlighter'
            ? cleanupHandwritingStroke(rawPts)
            : rawPts;

        const tool = (activeTool === 'highlighter' ? 'highlighter' : 'pen') as PenTool;
        const baseStroke: InkStroke = {
          id: `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          tool,
          color: activeColor,
          size: activeSize,
          opacity: activeOpacity,
          points: finalPts,
          createdAt: Date.now(),
          bbox: computeStrokeBBox(finalPts, Math.max(4, activeSize)),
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
        prevResolvedStrokesMapRef.current.set(resolved.id, resolved);
        spatialIndexRef.current.add(resolved);
        paintSingleStrokeImmediately(resolved, nextResolved.length);
        strokesOnlyRepaintRef.current = true;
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
      darkPaper,
      scribbleEraseEnabled,
      handwritingCleanup,
      activeAudioClipId,
      activeAudioStartedAt,
      clearLiveOverlay,
      resetAllPointerLocks,
      flushPendingEraserPoints,
      commitPageMutation,
      onSelectionChange,
      zoomTarget,
      onAutoAdvanceZoomTarget,
      paintSingleStrokeImmediately,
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
      skipDraw = false,
    ) => {
      const rawPt = clientToWorld(clientX, clientY);
      if (activeModeRef.current === 'eraser') {
        enqueueEraserPoint(
          rawPt.x,
          rawPt.y,
          eraserModeRef.current,
          skipDraw,
        );
        return;
      }
      if (activeModeRef.current === 'lasso') {
        lassoPtsRef.current.push({ x: rawPt.x, y: rawPt.y });
        if (!skipDraw) scheduleLiveOverlayDraw();
        return;
      }
      if (activeModeRef.current !== 'ink') return;

      const snapped = snapPointToRuler(rawPt.x, rawPt.y, ruler, 26, rulerEdgeRef.current);
      if (snapped.snapped && snapped.edge) rulerEdgeRef.current = snapped.edge;
      const minWritableX = pageRef.current.printouts.length > 0 ? -PRINTOUT_LEFT_GUTTER : 0;
      const targetX = Math.max(minWritableX, snapped.x);
      const targetY = Math.max(0, snapped.y);

      // Discontinuity guard: never bridge a large time+space jump into one connected line
      const nowPerf = performance.now();
      const lastMeta = lastLivePointMetaRef.current;
      if (livePtsRef.current.length > 0 && lastMeta) {
        const dt = nowPerf - lastMeta.t;
        const dist = Math.hypot(targetX - lastMeta.x, targetY - lastMeta.y);
        if (dt > 250 && dist > 60) {
          endInkSession(false);
          beginInkSession(clientX, clientY, pressure, tiltX, tiltY, pointerType, t);
          return;
        }
      }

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
        lastLivePointMetaRef.current = { x: pt.x, y: pt.y, t: nowPerf };
        const lastSig = lastSigPosRef.current;
        const movedDist = lastSig ? Math.hypot(pt.x - lastSig.x, pt.y - lastSig.y) : 999;
        if (movedDist > 5) {
          lastSigPosRef.current = { x: pt.x, y: pt.y };
          snappedShapeRef.current = null;
          if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
          if (shapeSnapEnabled && activeTool !== 'highlighter') {
            holdTimerRef.current = window.setTimeout(() => {
              const recognized = detectAndSnapShape(livePtsRef.current);
              if (recognized) {
                snappedShapeRef.current = recognized;
                if (recognized.shapeKind) {
                  setLastShapeLabel(recognized.shapeKind);
                  onShapeSnapped?.(recognized.shapeKind);
                }
                drawLiveOverlay();
              }
            }, 400);
          }
        }
        if (!skipDraw) scheduleLiveOverlayDraw();
      }
    },
    [
      activeTool,
      ruler,
      shapeSnapEnabled,
      clientToWorld,
      enqueueEraserPoint,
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

  const pushPinchDebugEntry = useCallback(
    (
      entry: Omit<PinchDebugEntry, 'id' | 't' | 'vvScale' | 'pageZoom'>,
      throttleMs = 0,
    ) => {
      if (!showPinchDebug) return;
      const now = performance.now();
      if (throttleMs > 0) {
        const last = pinchDebugLastTypeTsRef.current[entry.type] ?? 0;
        if (now - last < throttleMs) return;
      }
      pinchDebugLastTypeTsRef.current[entry.type] = now;
      const vvScale =
        typeof window !== 'undefined' ? window.visualViewport?.scale ?? 1 : 1;
      const next: PinchDebugEntry = {
        ...entry,
        id: ++pinchDebugSeqRef.current,
        t: now,
        vvScale,
        pageZoom: transformRef.current.scale,
      };
      pinchDebugBufferRef.current = [next, ...pinchDebugBufferRef.current].slice(0, 24);
      if (pinchDebugRafRef.current === null) {
        pinchDebugRafRef.current = window.requestAnimationFrame(() => {
          pinchDebugRafRef.current = null;
          setPinchDebugEntries(pinchDebugBufferRef.current);
          setPinchDebugVvScale(
            typeof window !== 'undefined' ? window.visualViewport?.scale ?? 1 : 1,
          );
          setPinchDebugPointers(activePinchPointersRef.current.size);
        });
      }
    },
    [showPinchDebug],
  );

  // Monitor visualViewport.scale changes for the temporary iPad debug overlay
  useEffect(() => {
    if (!showPinchDebug || typeof window === 'undefined') return;
    const vv = window.visualViewport;
    if (!vv) return;
    let lastLoggedScale = vv.scale ?? 1;
    const onVvEvent = (ev: Event) => {
      const nextScale = vv.scale ?? 1;
      setPinchDebugVvScale(nextScale);
      if (Math.abs(nextScale - lastLoggedScale) > 0.001) {
        lastLoggedScale = nextScale;
        pushPinchDebugEntry({
          type: `vv:${ev.type}`,
          pointerCount: activePinchPointersRef.current.size,
          ctrlKey: false,
          metaKey: false,
          gestureScale: null,
          deltaY: null,
          prevented: false,
          appliedBy: 'none',
        });
      }
    };
    vv.addEventListener('resize', onVvEvent);
    vv.addEventListener('scroll', onVvEvent);
    return () => {
      vv.removeEventListener('resize', onVvEvent);
      vv.removeEventListener('scroll', onVvEvent);
      if (pinchDebugRafRef.current !== null) {
        window.cancelAnimationFrame(pinchDebugRafRef.current);
        pinchDebugRafRef.current = null;
      }
    };
  }, [showPinchDebug, pushPinchDebugEntry]);

  // Platform-exclusive pinch engine + TouchEvent pan/palm-rejection + wheel handler
  // Note: Apple Pencil / stylus ink is handled exclusively by PointerEvent (pointerType === 'pen')
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const engine = pinchEngine;
    const STYLUS_PALM_REJECT_MS = 450;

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

    const isStylusPalmRejectionActive = (): boolean => {
      const elapsed = performance.now() - lastStylusActivityTsRef.current;
      if (isPenDownRef.current && elapsed > 2000) {
        isPenDownRef.current = false;
      }
      return isPenDownRef.current || elapsed < STYLUS_PALM_REJECT_MS;
    };

    const isInteractiveChild = (target: EventTarget | null, isStylus = false): boolean => {
      if (!(target instanceof Element)) return false;
      if (
        isStylus &&
        target.closest('[data-accounting-shape="true"]') &&
        !target.closest('[data-accounting-toolbar="true"]')
      ) {
        return false;
      }
      return Boolean(
        target.closest(
          'textarea, input, button, select, [data-no-canvas-touch="true"], [data-popover-root="true"], [data-modal-backdrop="true"]',
        ),
      );
    };

    const isModalBackdrop = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      Boolean(target.closest('[data-modal-backdrop="true"], [data-pinch-debug-overlay="true"]'));

    const settlePinchZoom = () => {
      isPinchGestureActiveRef.current = false;
      if (wheelPinchSettleTimerRef.current) {
        window.clearTimeout(wheelPinchSettleTimerRef.current);
        wheelPinchSettleTimerRef.current = null;
      }
      if (isZoomingRef.current || isViewportMovingRef.current) {
        if (zoomSettleTimerRef.current) {
          window.clearTimeout(zoomSettleTimerRef.current);
          zoomSettleTimerRef.current = null;
        }
        if (viewportSettleTimerRef.current) {
          window.clearTimeout(viewportSettleTimerRef.current);
          viewportSettleTimerRef.current = null;
        }
        isZoomingRef.current = false;
        isViewportMovingRef.current = false;
        paintCanvasesNow();
        setTransform(transformRef.current);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      const hasStylus = Array.from(e.changedTouches).some((t) => getTouchType(t) === 'stylus');
      if (isInteractiveChild(e.target, hasStylus)) return;
      e.preventDefault();
      cancelMomentum();
      const ir = interactionRefs.current;
      let startedCanvasAction = false;

      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const tType = getTouchType(t);
        if (tType === 'stylus') {
          // Stylus strokes are handled exclusively by PointerEvent (pointerType === 'pen');
          // track active stylus contact IDs & cancel any resting-palm pan here.
          activeStylusTouchIdsRef.current.add(t.identifier);
          lastStylusActivityTsRef.current = performance.now();
          panStateRef.current = null;
          setIsPanning(false);
          continue;
        }

        const palmBlocked = isStylusPalmRejectionActive();
        const allowFingerDraw =
          !palmBlocked &&
          ir.fingerDrawing &&
          ir.activeTool !== 'pan' &&
          directTouchesRef.current.size === 0;

        if (allowFingerDraw) {
          if (!startedCanvasAction) {
            startedCanvasAction = true;
            ir.onCanvasInteractionStart?.();
            ir.onSelectVectorShape?.(null);
            ir.onSelectAccountingShape?.(null);
          }
          if (activeFingerDrawTouchIdRef.current !== null) {
            ir.endInkSession(false);
          }
          activeFingerDrawTouchIdRef.current = t.identifier;
          ir.beginInkSession(
            t.clientX,
            t.clientY,
            t.force || 0.5,
            0,
            0,
            'touch',
            e.timeStamp || performance.now(),
          );
        } else {
          if (directTouchesRef.current.size === 0) {
            gestureStartRef.current = {
              time: performance.now(),
              maxCount: 1,
              moved: false,
            };
            if (!palmBlocked) {
              if (!startedCanvasAction) {
                startedCanvasAction = true;
                ir.onCanvasInteractionStart?.();
                ir.onSelectVectorShape?.(null);
                ir.onSelectAccountingShape?.(null);
              }
              panStateRef.current = { x: t.clientX, y: t.clientY };
              panVelocityRef.current = { vx: 0, vy: 0, lastTime: performance.now() };
              setIsPanning(true);
            } else {
              panStateRef.current = null;
            }
          }
          directTouchesRef.current.set(t.identifier, {
            id: t.identifier,
            x: t.clientX,
            y: t.clientY,
            startX: t.clientX,
            startY: t.clientY,
            isStylus: false,
          });
          gestureStartRef.current.maxCount = Math.max(
            gestureStartRef.current.maxCount,
            directTouchesRef.current.size,
          );
          if (directTouchesRef.current.size >= 2) {
            panStateRef.current = null;
          }
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (
        activeStylusFallbackTouchIdRef.current === null &&
        activeFingerDrawTouchIdRef.current === null &&
        directTouchesRef.current.size === 0 &&
        isInteractiveChild(e.target)
      ) {
        return;
      }
      e.preventDefault();
      const ir = interactionRefs.current;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const tType = getTouchType(t);
        if (tType === 'stylus') {
          lastStylusActivityTsRef.current = performance.now();
          // Deduped fallback: if WebKit dropped PointerEvents for this stylus contact, drive ink via TouchEvent
          if (activePenSourceRef.current === 'pointer') {
            continue;
          }
          if (
            activePenSourceRef.current === 'none' &&
            activePointerIdRef.current === null &&
            ir.activeTool !== 'pan' &&
            ir.activeTool !== 'text'
          ) {
            isPenDownRef.current = true;
            activePenSourceRef.current = 'touch';
            activeStylusFallbackTouchIdRef.current = t.identifier;
            panStateRef.current = null;
            setIsPanning(false);
            activePinchPointersRef.current.clear();
            pointerPinchStateRef.current = null;
            cancelMomentum();
            ir.onCanvasInteractionStart?.();
            ir.onSelectVectorShape?.(null);
            ir.onSelectAccountingShape?.(null);
            const { tx, ty } = toTilt(t);
            ir.beginInkSession(
              t.clientX,
              t.clientY,
              t.force || 0.5,
              tx,
              ty,
              'pen',
              e.timeStamp || performance.now(),
            );
            continue;
          }
          if (
            activePenSourceRef.current === 'touch' &&
            activeStylusFallbackTouchIdRef.current === t.identifier
          ) {
            const { tx, ty } = toTilt(t);
            ir.moveInkSession(
              t.clientX,
              t.clientY,
              t.force || 0.5,
              tx,
              ty,
              'pen',
              e.timeStamp || performance.now(),
            );
          }
          continue;
        }
        if (activeFingerDrawTouchIdRef.current === t.identifier) {
          ir.moveInkSession(
            t.clientX,
            t.clientY,
            t.force || 0.5,
            0,
            0,
            'touch',
            e.timeStamp || performance.now(),
          );
        } else if (directTouchesRef.current.has(t.identifier)) {
          const info = directTouchesRef.current.get(t.identifier)!;
          info.x = t.clientX;
          info.y = t.clientY;
          if (Math.hypot(info.x - info.startX, info.y - info.startY) > 14) {
            gestureStartRef.current.moved = true;
          }

          if (isStylusPalmRejectionActive()) {
            // Hand/palm resting or sliding while Apple Pencil is writing — never pan or jitter
            panStateRef.current = null;
            continue;
          }

          if (
            directTouchesRef.current.size === 1 &&
            activePinchPointersRef.current.size < 2 &&
            panStateRef.current
          ) {
            const now = performance.now();
            const dx = t.clientX - panStateRef.current.x;
            const dy = t.clientY - panStateRef.current.y;
            const dt = Math.max(1, now - panVelocityRef.current.lastTime);
            const instVx = dx / dt;
            const instVy = dy / dt;
            panVelocityRef.current = {
              vx: panVelocityRef.current.vx * 0.35 + instVx * 0.65,
              vy: panVelocityRef.current.vy * 0.35 + instVy * 0.65,
              lastTime: now,
            };
            panStateRef.current = { x: t.clientX, y: t.clientY };
            applyLiveTransform((prev) => {
              const bounds = getPanBounds(
                prev.scale,
                worldDimsRef.current,
                pageRef.current.printouts.length > 0,
              );
              return {
                ...prev,
                tx: Math.min(bounds.maxTx, Math.max(bounds.minTx, prev.tx + dx)),
                ty: Math.min(bounds.maxTy, Math.max(bounds.minTy, prev.ty + dy)),
              };
            });
          }
        }
      }
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      if (
        activeStylusFallbackTouchIdRef.current === null &&
        activeFingerDrawTouchIdRef.current === null &&
        directTouchesRef.current.size === 0 &&
        isInteractiveChild(e.target)
      ) {
        return;
      }
      e.preventDefault();
      const ir = interactionRefs.current;
      if (e.touches.length === 0) {
        activeStylusTouchIdsRef.current.clear();
      }
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        activeStylusTouchIdsRef.current.delete(t.identifier);
        if (getTouchType(t) === 'stylus') {
          lastStylusActivityTsRef.current = performance.now();
          if (
            activePenSourceRef.current === 'touch' &&
            activeStylusFallbackTouchIdRef.current === t.identifier
          ) {
            isPenDownRef.current = false;
            activePenSourceRef.current = 'none';
            activeStylusFallbackTouchIdRef.current = null;
            const shouldDiscard =
              e.type === 'touchcancel' &&
              !(activeModeRef.current === 'ink' && livePtsRef.current.length >= 2);
            ir.endInkSession(shouldDiscard);
          } else if (
            activePenSourceRef.current === 'pointer' &&
            activeModeRef.current !== 'none'
          ) {
            // Watchdog: if WebKit drops pointerup after stylus touchend, commit cleanly within 50ms
            if (stylusTouchEndWatchdogRef.current !== null) {
              window.clearTimeout(stylusTouchEndWatchdogRef.current);
            }
            stylusTouchEndWatchdogRef.current = window.setTimeout(() => {
              stylusTouchEndWatchdogRef.current = null;
              if (activePenSourceRef.current === 'pointer' && activeModeRef.current !== 'none') {
                isPenDownRef.current = false;
                activePenSourceRef.current = 'none';
                activePointerIdRef.current = null;
                interactionRefs.current.endInkSession(false);
              }
            }, 50);
          }
          continue;
        }
        if (activeFingerDrawTouchIdRef.current === t.identifier) {
          activeFingerDrawTouchIdRef.current = null;
          ir.endInkSession(e.type === 'touchcancel' && livePtsRef.current.length < 2);
        } else if (directTouchesRef.current.has(t.identifier)) {
          directTouchesRef.current.delete(t.identifier);
          if (directTouchesRef.current.size === 1) {
            const rem = Array.from(directTouchesRef.current.values())[0];
            panStateRef.current = isStylusPalmRejectionActive() ? null : { x: rem.x, y: rem.y };
            panVelocityRef.current = { vx: 0, vy: 0, lastTime: performance.now() };
          } else if (directTouchesRef.current.size === 0) {
            const elapsed = performance.now() - gestureStartRef.current.time;
            if (!isStylusPalmRejectionActive()) {
              if (!gestureStartRef.current.moved && e.type !== 'touchcancel') {
                if (gestureStartRef.current.maxCount === 2 && elapsed < 280) ir.onUndo();
                else if (gestureStartRef.current.maxCount >= 3 && elapsed < 320) ir.onRedo();
              } else if (
                e.type !== 'touchcancel' &&
                gestureStartRef.current.maxCount === 1 &&
                performance.now() - panVelocityRef.current.lastTime < 90 &&
                Math.hypot(panVelocityRef.current.vx, panVelocityRef.current.vy) > 0.14
              ) {
                startMomentum(panVelocityRef.current.vx, panVelocityRef.current.vy);
              }
            }
            panStateRef.current = null;
            setIsPanning(false);
            settlePinchZoom();
          }
        }
      }
    };

    // Block native multi-touch browser zoom on Safari without applying duplicate TouchEvent pinch math
    const onDocumentMultiTouchPrevent = (e: TouchEvent) => {
      if (e.touches.length < 2) return;
      e.preventDefault();
      pushPinchDebugEntry(
        {
          type: e.type,
          pointerCount: e.touches.length,
          ctrlKey: false,
          metaKey: false,
          gestureScale: null,
          deltaY: null,
          prevented: true,
          appliedBy: 'none',
        },
        e.type === 'touchmove' ? 60 : 0,
      );
    };

    let gestureAnchor: {
      startScale: number;
      startTx: number;
      startTy: number;
      mx: number;
      my: number;
    } | null = null;
    let gestureRejectedForTouch = false;

    const canApplyGestureForEngine = (target: EventTarget | null): boolean => {
      if (isModalBackdrop(target)) return false;
      if (engine === 'macos-safari-gesture') return true;
      if (engine === 'ios-pointer') {
        return (
          !gestureRejectedForTouch &&
          activePinchPointersRef.current.size === 0 &&
          directTouchesRef.current.size === 0
        );
      }
      return false;
    };

    const resolveFocalPoint = (
      clientX?: number,
      clientY?: number,
      pageX?: number,
      pageY?: number,
    ) => {
      const rect = el.getBoundingClientRect();
      const ptr = lastPointerClientRef.current;
      const hasClient =
        typeof clientX === 'number' &&
        typeof clientY === 'number' &&
        Number.isFinite(clientX) &&
        Number.isFinite(clientY) &&
        (clientX !== 0 || clientY !== 0);
      const hasPage =
        typeof pageX === 'number' &&
        typeof pageY === 'number' &&
        Number.isFinite(pageX) &&
        Number.isFinite(pageY) &&
        (pageX !== 0 || pageY !== 0);
      const rawX = hasClient
        ? clientX
        : hasPage
          ? pageX - window.scrollX
          : ptr?.x;
      const rawY = hasClient
        ? clientY
        : hasPage
          ? pageY - window.scrollY
          : ptr?.y;
      const mx =
        typeof rawX === 'number' && Number.isFinite(rawX) ? rawX - rect.left : rect.width * 0.5;
      const my =
        typeof rawY === 'number' && Number.isFinite(rawY) ? rawY - rect.top : rect.height * 0.5;
      return { mx, my };
    };

    const onGestureStart = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & {
        scale?: number;
        clientX?: number;
        clientY?: number;
        pageX?: number;
        pageY?: number;
      };
      const gScale = typeof ge.scale === 'number' && ge.scale > 0 ? ge.scale : 1;
      if (
        engine === 'ios-pointer' &&
        (activePinchPointersRef.current.size > 0 || directTouchesRef.current.size > 0)
      ) {
        gestureRejectedForTouch = true;
        gestureAnchor = null;
      } else {
        gestureRejectedForTouch = false;
      }
      const canApply = canApplyGestureForEngine(e.target);
      if (canApply) {
        isPinchGestureActiveRef.current = true;
        cancelMomentum();
        const { mx, my } = resolveFocalPoint(ge.clientX, ge.clientY, ge.pageX, ge.pageY);
        const cur = transformRef.current;
        gestureAnchor = {
          startScale: cur.scale,
          startTx: cur.tx,
          startTy: cur.ty,
          mx,
          my,
        };
      }
      pushPinchDebugEntry({
        type: 'gesturestart',
        pointerCount: activePinchPointersRef.current.size,
        ctrlKey: false,
        metaKey: false,
        gestureScale: gScale,
        deltaY: null,
        prevented: true,
        appliedBy: canApply ? engine : 'none',
      });
    };

    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & {
        scale?: number;
        clientX?: number;
        clientY?: number;
        pageX?: number;
        pageY?: number;
      };
      const gScale = typeof ge.scale === 'number' && ge.scale > 0 ? ge.scale : 1;
      const canApply = canApplyGestureForEngine(e.target);
      if (canApply) {
        if (!gestureAnchor) {
          const { mx, my } = resolveFocalPoint(ge.clientX, ge.clientY, ge.pageX, ge.pageY);
          const cur = transformRef.current;
          gestureAnchor = { startScale: cur.scale, startTx: cur.tx, startTy: cur.ty, mx, my };
        }
        const nextScale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, gestureAnchor.startScale * gScale));
        const r = nextScale / gestureAnchor.startScale;
        applyLiveTransform({
          tx: gestureAnchor.mx - (gestureAnchor.mx - gestureAnchor.startTx) * r,
          ty: gestureAnchor.my - (gestureAnchor.my - gestureAnchor.startTy) * r,
          scale: nextScale,
        });
      }
      pushPinchDebugEntry(
        {
          type: 'gesturechange',
          pointerCount: activePinchPointersRef.current.size,
          ctrlKey: false,
          metaKey: false,
          gestureScale: gScale,
          deltaY: null,
          prevented: true,
          appliedBy: canApply ? engine : 'none',
        },
        50,
      );
    };

    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & { scale?: number };
      const gScale = typeof ge.scale === 'number' && ge.scale > 0 ? ge.scale : 1;
      const hadGesture = gestureAnchor !== null;
      gestureAnchor = null;
      gestureRejectedForTouch = false;
      if (hadGesture) {
        settlePinchZoom();
      }
      pushPinchDebugEntry({
        type: 'gestureend',
        pointerCount: activePinchPointersRef.current.size,
        ctrlKey: false,
        metaKey: false,
        gestureScale: gScale,
        deltaY: null,
        prevented: true,
        appliedBy: hadGesture ? engine : 'none',
      });
    };

    const pointerPinchEnabled = engine === 'ios-pointer' || engine === 'wheel-ctrl';

    const onDocumentPointerDown = (e: PointerEvent) => {
      if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        lastPointerClientRef.current = { x: e.clientX, y: e.clientY };
      }
      if (e.pointerType === 'pen') {
        lastStylusActivityTsRef.current = performance.now();
        return;
      }
      if (
        !pointerPinchEnabled ||
        e.pointerType !== 'touch' ||
        isStylusPalmRejectionActive() ||
        isModalBackdrop(e.target)
      ) {
        return;
      }
      activePinchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePinchPointersRef.current.size === 2) {
        isPinchGestureActiveRef.current = true;
        const pts = Array.from(activePinchPointersRef.current.values());
        pointerPinchStateRef.current = {
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
          cx: (pts[0].x + pts[1].x) * 0.5,
          cy: (pts[0].y + pts[1].y) * 0.5,
        };
        gestureAnchor = null;
        gestureRejectedForTouch = true;
        cancelMomentum();
        panStateRef.current = null;
      }
      pushPinchDebugEntry({
        type: 'pointerdown',
        pointerCount: activePinchPointersRef.current.size,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        gestureScale: null,
        deltaY: null,
        prevented: false,
        appliedBy: activePinchPointersRef.current.size === 2 ? engine : 'none',
      });
    };

    const onDocumentPointerMove = (e: PointerEvent) => {
      if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        lastPointerClientRef.current = { x: e.clientX, y: e.clientY };
      }
      if (e.pointerType === 'pen') {
        lastStylusActivityTsRef.current = performance.now();
        return;
      }
      if (
        !pointerPinchEnabled ||
        e.pointerType !== 'touch' ||
        isStylusPalmRejectionActive() ||
        !activePinchPointersRef.current.has(e.pointerId)
      ) {
        return;
      }
      activePinchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePinchPointersRef.current.size === 2 && pointerPinchStateRef.current) {
        const pts = Array.from(activePinchPointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const cx = (pts[0].x + pts[1].x) * 0.5;
        const cy = (pts[0].y + pts[1].y) * 0.5;
        const prevP = pointerPinchStateRef.current;
        const rect = el.getBoundingClientRect();
        const lcx = cx - rect.left;
        const lcy = cy - rect.top;
        const panDx = cx - prevP.cx;
        const panDy = cy - prevP.cy;
        const ratio = prevP.dist > 5 ? dist / prevP.dist : 1;
        pointerPinchStateRef.current = { dist, cx, cy };
        applyLiveTransform((prev) => {
          const nextScale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.scale * ratio));
          const actual = nextScale / prev.scale;
          return {
            tx: lcx - (lcx - prev.tx) * actual + panDx,
            ty: lcy - (lcy - prev.ty) * actual + panDy,
            scale: nextScale,
          };
        });
        pushPinchDebugEntry(
          {
            type: 'pointermove',
            pointerCount: activePinchPointersRef.current.size,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            gestureScale: ratio,
            deltaY: null,
            prevented: false,
            appliedBy: engine,
          },
          60,
        );
      }
    };

    const onDocumentPointerUpOrCancel = (e: PointerEvent) => {
      if (!activePinchPointersRef.current.has(e.pointerId)) return;
      activePinchPointersRef.current.delete(e.pointerId);
      if (activePinchPointersRef.current.size < 2 && pointerPinchStateRef.current) {
        pointerPinchStateRef.current = null;
        settlePinchZoom();
      }
      pushPinchDebugEntry({
        type: e.type,
        pointerCount: activePinchPointersRef.current.size,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        gestureScale: null,
        deltaY: null,
        prevented: false,
        appliedBy: 'none',
      });
    };

    const onWindowBlur = () => {
      activePinchPointersRef.current.clear();
      if (pointerPinchStateRef.current || isPinchGestureActiveRef.current) {
        pointerPinchStateRef.current = null;
        settlePinchZoom();
      }
      if (activeModeRef.current === 'ink') {
        interactionRefs.current.endInkSession(livePtsRef.current.length < 2);
      } else if (activeModeRef.current === 'eraser') {
        interactionRefs.current.endInkSession(false);
      } else if (activeModeRef.current === 'lasso') {
        interactionRefs.current.endInkSession(true);
      } else if (activeModeRef.current === 'pan') {
        panStateRef.current = null;
        setIsPanning(false);
      }
      resetAllPointerLocks();
    };

    // Native DOM PointerEvent engine for mouse & Apple Pencil (zero React synthetic delay, no iOS setPointerCapture drop)
    const onStagePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (isInteractiveChild(e.target, e.pointerType === 'pen')) return;
      const ir = interactionRefs.current;

      if (stylusTouchEndWatchdogRef.current !== null) {
        window.clearTimeout(stylusTouchEndWatchdogRef.current);
        stylusTouchEndWatchdogRef.current = null;
      }

      if (e.pointerType === 'pen') {
        lastStylusActivityTsRef.current = performance.now();
        panStateRef.current = null;
        setIsPanning(false);
        activePinchPointersRef.current.clear();
        pointerPinchStateRef.current = null;
        if (activePenSourceRef.current === 'touch') {
          const wPt = ir.clientToWorld(e.clientX, e.clientY);
          const lastMeta = lastLivePointMetaRef.current;
          const isContinuous =
            lastMeta !== null &&
            performance.now() - lastMeta.t < 80 &&
            Math.hypot(wPt.x - lastMeta.x, wPt.y - lastMeta.y) < 45;
          if (isContinuous && activeModeRef.current === 'ink') {
            // Promote active TouchEvent fallback stroke seamlessly to PointerEvents
            isPenDownRef.current = true;
            activePenSourceRef.current = 'pointer';
            activeStylusFallbackTouchIdRef.current = null;
            activePointerIdRef.current = e.pointerId;
            return;
          }
          activePenSourceRef.current = 'none';
          activeStylusFallbackTouchIdRef.current = null;
          ir.endInkSession(false);
        }
        if (activeModeRef.current !== 'none') {
          ir.endInkSession(false);
        }
        activePointerIdRef.current = null;
        activePenSourceRef.current = 'none';
      }

      cancelMomentum();
      ir.onCanvasInteractionStart?.();
      ir.onSelectVectorShape?.(null);
      ir.onSelectAccountingShape?.(null);

      const ipadTrackpadClick =
        isIpadDevice() &&
        e.pointerType === 'mouse' &&
        (ir.activeTool === 'pen' ||
          ir.activeTool === 'highlighter' ||
          ir.activeTool === 'eraser-stroke' ||
          ir.activeTool === 'eraser-pixel');

      if (
        e.button === 1 ||
        spaceHeldRef.current ||
        ipadTrackpadClick ||
        (ir.activeTool === 'pan' && e.button === 0)
      ) {
        activeModeRef.current = 'pan';
        activePointerIdRef.current = e.pointerId;
        panStateRef.current = { x: e.clientX, y: e.clientY };
        panVelocityRef.current = { vx: 0, vy: 0, lastTime: performance.now() };
        setIsPanning(true);
        return;
      }

      const isValidInkButton =
        e.button === 0 ||
        e.button === 5 ||
        (e.pointerType === 'pen' && e.button === -1 && (e.pressure ?? 0) > 0);
      if (!isValidInkButton) return;

      let toolOverride: ToolKind | undefined;
      if (e.pointerType === 'pen' && (e.buttons === 32 || e.button === 5)) {
        const currentlyEraser =
          ir.activeTool === 'eraser-stroke' || ir.activeTool === 'eraser-pixel';
        toolOverride = currentlyEraser ? 'pen' : 'eraser-stroke';
        ir.onTogglePenEraser?.();
      }

      if (e.pointerType === 'pen') {
        isPenDownRef.current = true;
        activePenSourceRef.current = 'pointer';
      }
      activePointerIdRef.current = e.pointerId;
      const started = ir.beginInkSession(
        e.clientX,
        e.clientY,
        e.pressure ?? 0.5,
        e.tiltX ?? 0,
        e.tiltY ?? 0,
        e.pointerType,
        e.timeStamp || performance.now(),
        toolOverride,
      );
      if (!started) {
        activePointerIdRef.current = null;
        if (e.pointerType === 'pen') {
          activePenSourceRef.current = 'none';
          isPenDownRef.current = false;
        }
      }
    };

    const onWindowPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const ir = interactionRefs.current;

      if (e.pointerType === 'pen') {
        lastStylusActivityTsRef.current = performance.now();
        const penTouching =
          (e.buttons & 1) !== 0 ||
          (e.buttons & 32) !== 0 ||
          (e.pressure ?? 0) > 0 ||
          activeStylusTouchIdsRef.current.size > 0;
        if (penTouching && stylusTouchEndWatchdogRef.current !== null) {
          window.clearTimeout(stylusTouchEndWatchdogRef.current);
          stylusTouchEndWatchdogRef.current = null;
        }
        // Hover / missed-pointerup lift detection: never drag ink/eraser/lasso while pen is hovering, even if pointerId changed
        if (
          !penTouching &&
          (activeModeRef.current === 'ink' ||
            activeModeRef.current === 'eraser' ||
            activeModeRef.current === 'lasso')
        ) {
          isPenDownRef.current = false;
          activePointerIdRef.current = null;
          activePenSourceRef.current = 'none';
          ir.endInkSession(false);
          return;
        }
        // Missed-pointerdown auto-recovery
        if (
          activePointerIdRef.current === null &&
          activePenSourceRef.current === 'none' &&
          penTouching &&
          e.target instanceof Node &&
          el.contains(e.target) &&
          !isInteractiveChild(e.target, true) &&
          ir.activeTool !== 'pan' &&
          ir.activeTool !== 'text'
        ) {
          isPenDownRef.current = true;
          activePenSourceRef.current = 'pointer';
          activePointerIdRef.current = e.pointerId;
          panStateRef.current = null;
          setIsPanning(false);
          activePinchPointersRef.current.clear();
          pointerPinchStateRef.current = null;
          cancelMomentum();
          ir.onCanvasInteractionStart?.();
          ir.onSelectVectorShape?.(null);
          ir.onSelectAccountingShape?.(null);
          const started = ir.beginInkSession(
            e.clientX,
            e.clientY,
            e.pressure ?? 0.5,
            e.tiltX ?? 0,
            e.tiltY ?? 0,
            'pen',
            e.timeStamp || performance.now(),
          );
          if (!started) {
            isPenDownRef.current = false;
            activePenSourceRef.current = 'none';
            activePointerIdRef.current = null;
          }
          return;
        }
        // WebKit reassigned-pointerId continuity: adopt seamlessly for eraser/lasso, and for continuous ink
        if (
          (activeModeRef.current === 'eraser' || activeModeRef.current === 'lasso') &&
          activePointerIdRef.current !== null &&
          activePointerIdRef.current !== e.pointerId &&
          penTouching
        ) {
          activePointerIdRef.current = e.pointerId;
        } else if (
          activeModeRef.current === 'ink' &&
          activePointerIdRef.current !== null &&
          activePointerIdRef.current !== e.pointerId &&
          penTouching
        ) {
          const wPt = ir.clientToWorld(e.clientX, e.clientY);
          const lastMeta = lastLivePointMetaRef.current;
          const isContinuous =
            lastMeta !== null &&
            performance.now() - lastMeta.t < 80 &&
            Math.hypot(wPt.x - lastMeta.x, wPt.y - lastMeta.y) < 45;
          if (isContinuous) {
            activePointerIdRef.current = e.pointerId;
          } else {
            ir.endInkSession(false);
            activePointerIdRef.current = e.pointerId;
            activePenSourceRef.current = 'pointer';
            isPenDownRef.current = true;
            const started = ir.beginInkSession(
              e.clientX,
              e.clientY,
              e.pressure ?? 0.5,
              e.tiltX ?? 0,
              e.tiltY ?? 0,
              'pen',
              e.timeStamp || performance.now(),
            );
            if (!started) {
              activePointerIdRef.current = null;
              activePenSourceRef.current = 'none';
              isPenDownRef.current = false;
            }
            return;
          }
        }
      }

      if (activePointerIdRef.current !== e.pointerId) return;
      if (activeModeRef.current === 'pan' && panStateRef.current) {
        const now = performance.now();
        const dx = e.clientX - panStateRef.current.x;
        const dy = e.clientY - panStateRef.current.y;
        const dt = Math.max(1, now - panVelocityRef.current.lastTime);
        panVelocityRef.current = {
          vx: panVelocityRef.current.vx * 0.35 + (dx / dt) * 0.65,
          vy: panVelocityRef.current.vy * 0.35 + (dy / dt) * 0.65,
          lastTime: now,
        };
        panStateRef.current = { x: e.clientX, y: e.clientY };
        applyLiveTransform((prev) => {
          const bounds = getPanBounds(
            prev.scale,
            worldDimsRef.current,
            pageRef.current.printouts.length > 0,
          );
          return {
            ...prev,
            tx: Math.min(bounds.maxTx, Math.max(bounds.minTx, prev.tx + dx)),
            ty: Math.min(bounds.maxTy, Math.max(bounds.minTy, prev.ty + dy)),
          };
        });
        return;
      }

      const rawCoalesced =
        e.pointerType === 'pen' && typeof e.getCoalescedEvents === 'function'
          ? e.getCoalescedEvents()
          : null;
      const validCoalesced = rawCoalesced
        ? rawCoalesced.filter(
            (s) =>
              Number.isFinite(s.clientX) &&
              Number.isFinite(s.clientY) &&
              (s.clientX !== 0 || s.clientY !== 0),
          )
        : [];
      const samples = validCoalesced.length > 0 ? validCoalesced : [e];
      if (
        e.pointerType === 'pen' &&
        activeModeRef.current === 'ink' &&
        typeof (e as PointerEvent & { getPredictedEvents?: () => PointerEvent[] }).getPredictedEvents === 'function'
      ) {
        const rawPred = (e as PointerEvent & { getPredictedEvents: () => PointerEvent[] }).getPredictedEvents();
        const nextPred: InkPoint[] = [];
        for (const p of rawPred) {
          if (!Number.isFinite(p.clientX) || !Number.isFinite(p.clientY)) continue;
          const wPt = ir.clientToWorld(p.clientX, p.clientY);
          nextPred.push({
            x: wPt.x,
            y: wPt.y,
            p: p.pressure ?? e.pressure ?? 0.5,
            tx: p.tiltX ?? e.tiltX ?? 0,
            ty: p.tiltY ?? e.tiltY ?? 0,
            t: p.timeStamp || performance.now(),
          });
        }
        predictedPtsRef.current = nextPred.slice(0, 3);
      } else {
        predictedPtsRef.current = [];
      }
      for (let idx = 0; idx < samples.length; idx++) {
        const s = samples[idx];
        ir.moveInkSession(
          s.clientX,
          s.clientY,
          s.pressure ?? e.pressure ?? 0.5,
          s.tiltX ?? e.tiltX ?? 0,
          s.tiltY ?? e.tiltY ?? 0,
          e.pointerType,
          s.timeStamp || performance.now(),
          idx < samples.length - 1,
        );
      }
    };

    const onWindowPointerUpOrCancel = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const ir = interactionRefs.current;
      if (e.pointerType === 'pen') {
        isPenDownRef.current = false;
        activeStylusTouchIdsRef.current.clear();
        lastStylusActivityTsRef.current = performance.now();
        if (stylusTouchEndWatchdogRef.current !== null) {
          window.clearTimeout(stylusTouchEndWatchdogRef.current);
          stylusTouchEndWatchdogRef.current = null;
        }
      }
      const isActivePenFallbackUp =
        e.pointerType === 'pen' &&
        activePenSourceRef.current === 'pointer' &&
        activeModeRef.current !== 'none';
      if (activePointerIdRef.current !== e.pointerId && !isActivePenFallbackUp) return;
      activePointerIdRef.current = null;
      if (e.pointerType === 'pen') {
        activePenSourceRef.current = 'none';
      }
      if (activeModeRef.current === 'pan') {
        activeModeRef.current = 'none';
        panStateRef.current = null;
        setIsPanning(false);
        ir.clearLiveOverlay();
        if (
          e.type !== 'pointercancel' &&
          performance.now() - panVelocityRef.current.lastTime < 90 &&
          Math.hypot(panVelocityRef.current.vx, panVelocityRef.current.vy) > 0.14
        ) {
          startMomentum(panVelocityRef.current.vx, panVelocityRef.current.vy);
        }
        return;
      }
      const shouldDiscard =
        e.type === 'pointercancel' &&
        !(activeModeRef.current === 'ink' && livePtsRef.current.length >= 2);
      ir.endInkSession(shouldDiscard);
    };

    const onTrackMouse = (e: MouseEvent) => {
      if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        lastPointerClientRef.current = { x: e.clientX, y: e.clientY };
      }
    };

    const applyWheelZoom = (e: WheelEvent) => {
      const rawDy =
        e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const dy = Math.max(-120, Math.min(120, rawDy));
      if (Math.abs(dy) <= 0.001) return;
      const { mx, my } = resolveFocalPoint(e.clientX, e.clientY, e.pageX, e.pageY);
      const factor = Math.exp(-dy * 0.01);
      cancelMomentum();
      applyLiveTransform((prev) => {
        const nextScale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev.scale * factor));
        const r = nextScale / prev.scale;
        return {
          tx: mx - (mx - prev.tx) * r,
          ty: my - (my - prev.ty) * r,
          scale: nextScale,
        };
      });
    };

    const onDocumentCtrlWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (isModalBackdrop(e.target)) return;
      e.stopPropagation();
      const canApplyWheel =
        (engine === 'wheel-ctrl' || engine === 'ios-pointer') && gestureAnchor === null;
      if (canApplyWheel) {
        isPinchGestureActiveRef.current = true;
        applyWheelZoom(e);
        if (wheelPinchSettleTimerRef.current) {
          window.clearTimeout(wheelPinchSettleTimerRef.current);
        }
        wheelPinchSettleTimerRef.current = window.setTimeout(() => {
          wheelPinchSettleTimerRef.current = null;
          settlePinchZoom();
        }, 180);
      }
      pushPinchDebugEntry({
        type: 'wheel(ctrl)',
        pointerCount: activePinchPointersRef.current.size,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        gestureScale: null,
        deltaY: e.deltaY,
        prevented: true,
        appliedBy: canApplyWheel ? engine : 'none',
      });
    };

    const onStageWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      // Ctrl/Meta wheel zoom is handled exclusively by onDocumentCtrlWheel in capture phase
      if (e.ctrlKey || e.metaKey) return;
      const unitScale = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? 400 : 1;
      const dx = e.deltaX * unitScale;
      const dy = e.deltaY * unitScale;
      cancelMomentum();

      const now = performance.now();
      const rawDt = now - wheelVelocityRef.current.lastTime;
      const isFreshSwipe = rawDt > 120;
      const dt = isFreshSwipe ? 16 : Math.max(4, rawDt);
      wheelGestureRef.current = recordWheelGestureSample(wheelGestureRef.current, {
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        now,
      });

      const instVx = -dx / dt;
      const instVy = -dy / dt;
      wheelVelocityRef.current = {
        vx: isFreshSwipe ? instVx : wheelVelocityRef.current.vx * 0.35 + instVx * 0.65,
        vy: isFreshSwipe ? instVy : wheelVelocityRef.current.vy * 0.35 + instVy * 0.65,
        lastTime: now,
      };

      applyLiveTransform((prev) => {
        const bounds = getPanBounds(
          prev.scale,
          worldDimsRef.current,
          pageRef.current.printouts.length > 0,
        );
        return {
          ...prev,
          tx: Math.min(bounds.maxTx, Math.max(bounds.minTx, prev.tx - dx)),
          ty: Math.min(bounds.maxTy, Math.max(bounds.minTy, prev.ty - dy)),
        };
      });

      if (shouldTriggerWheelMomentum(wheelGestureRef.current)) {
        wheelMomentumTimerRef.current = window.setTimeout(() => {
          wheelMomentumTimerRef.current = null;
          const v = wheelVelocityRef.current;
          if (
            performance.now() - v.lastTime < 100 &&
            Math.hypot(v.vx, v.vy) > 0.14
          ) {
            startMomentum(v.vx, v.vy);
          }
        }, 38);
      }

      pushPinchDebugEntry(
        {
          type: 'wheel(pan)',
          pointerCount: activePinchPointersRef.current.size,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          gestureScale: null,
          deltaY: e.deltaY,
          prevented: true,
          appliedBy: 'none',
        },
        80,
      );
    };

    el.addEventListener('pointerdown', onStagePointerDown);
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUpOrCancel);
    window.addEventListener('pointercancel', onWindowPointerUpOrCancel);
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEndOrCancel, { passive: false });
    el.addEventListener('touchcancel', onTouchEndOrCancel, { passive: false });
    el.addEventListener('touchforcechange', onTouchMove as EventListener, { passive: false });
    el.addEventListener('wheel', onStageWheel, { passive: false });
    document.addEventListener('touchstart', onDocumentMultiTouchPrevent, {
      passive: false,
      capture: true,
    });
    document.addEventListener('touchmove', onDocumentMultiTouchPrevent, {
      passive: false,
      capture: true,
    });
    document.addEventListener('gesturestart', onGestureStart, { passive: false, capture: true });
    document.addEventListener('gesturechange', onGestureChange, { passive: false, capture: true });
    document.addEventListener('gestureend', onGestureEnd, { passive: false, capture: true });
    document.addEventListener('wheel', onDocumentCtrlWheel, { passive: false, capture: true });
    document.addEventListener('pointerdown', onDocumentPointerDown, { capture: true });
    document.addEventListener('pointermove', onDocumentPointerMove, { capture: true });
    document.addEventListener('pointerup', onDocumentPointerUpOrCancel, { capture: true });
    document.addEventListener('pointercancel', onDocumentPointerUpOrCancel, { capture: true });
    document.addEventListener('mousemove', onTrackMouse, { passive: true, capture: true });
    window.addEventListener('blur', onWindowBlur);

    return () => {
      el.removeEventListener('pointerdown', onStagePointerDown);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUpOrCancel);
      window.removeEventListener('pointercancel', onWindowPointerUpOrCancel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEndOrCancel);
      el.removeEventListener('touchcancel', onTouchEndOrCancel);
      el.removeEventListener('touchforcechange', onTouchMove as EventListener);
      el.removeEventListener('wheel', onStageWheel);
      document.removeEventListener('touchstart', onDocumentMultiTouchPrevent, { capture: true });
      document.removeEventListener('touchmove', onDocumentMultiTouchPrevent, { capture: true });
      document.removeEventListener('gesturestart', onGestureStart, { capture: true });
      document.removeEventListener('gesturechange', onGestureChange, { capture: true });
      document.removeEventListener('gestureend', onGestureEnd, { capture: true });
      document.removeEventListener('wheel', onDocumentCtrlWheel, { capture: true });
      document.removeEventListener('pointerdown', onDocumentPointerDown, { capture: true });
      document.removeEventListener('pointermove', onDocumentPointerMove, { capture: true });
      document.removeEventListener('pointerup', onDocumentPointerUpOrCancel, { capture: true });
      document.removeEventListener('pointercancel', onDocumentPointerUpOrCancel, { capture: true });
      document.removeEventListener('mousemove', onTrackMouse, { capture: true });
      window.removeEventListener('blur', onWindowBlur);
      activePinchPointersRef.current.clear();
      pointerPinchStateRef.current = null;
      activePenSourceRef.current = 'none';
      activeStylusFallbackTouchIdRef.current = null;
      isPenDownRef.current = false;
      if (wheelMomentumTimerRef.current !== null) {
        window.clearTimeout(wheelMomentumTimerRef.current);
        wheelMomentumTimerRef.current = null;
      }
    };
  }, [
    pinchEngine,
    applyLiveTransform,
    cancelMomentum,
    startMomentum,
    paintCanvasesNow,
    pushPinchDebugEntry,
  ]);

  // Keyboard pan & undo/redo
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') spaceHeldRef.current = true;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
      }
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
  }, [onUndo, onRedo]);

  // Keyboard shortcuts are handled above; wheel/gesture/multi-touch are consolidated in the capture effect above.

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
      data-pinch-engine={pinchEngine}
      data-stroke-count={page.strokes.length}
      data-last-shape={lastShapeLabel}
      data-zoom={transform.scale.toFixed(2)}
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
          left: `${-CANVAS_OVERSCAN}px`,
          top: `${-CANVAS_OVERSCAN}px`,
          width: `${viewportSize.width + CANVAS_OVERSCAN * 2}px`,
          height: `${viewportSize.height + CANVAS_OVERSCAN * 2}px`,
          transformOrigin: `${CANVAS_OVERSCAN}px ${CANVAS_OVERSCAN}px`,
          willChange: 'transform',
          touchAction: 'none',
          overscrollBehavior: 'none',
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
          touchAction: 'none',
          overscrollBehavior: 'none',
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
            viewportWorldRect={viewportWorldRect}
            isPinching={isPinchGestureActiveRef.current}
            onRendered={handleTileRendered}
          />
        ))}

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
          left: `${-CANVAS_OVERSCAN}px`,
          top: `${-CANVAS_OVERSCAN}px`,
          width: `${viewportSize.width + CANVAS_OVERSCAN * 2}px`,
          height: `${viewportSize.height + CANVAS_OVERSCAN * 2}px`,
          opacity: darkPaper ? 0.42 : 0.58,
          mixBlendMode: darkPaper ? 'screen' : 'multiply',
          transformOrigin: `${CANVAS_OVERSCAN}px ${CANVAS_OVERSCAN}px`,
          willChange: 'transform',
          touchAction: 'none',
          overscrollBehavior: 'none',
        }}
        className="pointer-events-none absolute z-[12] block"
      />

      {/* Full-Retina Overscanned Ink Layer */}
      <canvas
        ref={inkCanvasRef}
        data-preview-layer="ink"
        style={{
          left: `${-CANVAS_OVERSCAN}px`,
          top: `${-CANVAS_OVERSCAN}px`,
          width: `${viewportSize.width + CANVAS_OVERSCAN * 2}px`,
          height: `${viewportSize.height + CANVAS_OVERSCAN * 2}px`,
          transformOrigin: `${CANVAS_OVERSCAN}px ${CANVAS_OVERSCAN}px`,
          willChange: 'transform',
          touchAction: 'none',
          overscrollBehavior: 'none',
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

      {showPinchDebug && (
        <PinchDebugOverlay
          engine={pinchEngine}
          vvScale={pinchDebugVvScale}
          pageZoom={transform.scale}
          activePointers={pinchDebugPointers}
          entries={pinchDebugEntries}
          onClear={() => {
            pinchDebugBufferRef.current = [];
            setPinchDebugEntries([]);
          }}
        />
      )}
    </div>
  );
});
