import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BringToFront,
  Copy,
  PaintBucket,
  RotateCw,
  SendToBack,
  Trash2,
  Type,
} from 'lucide-react';
import type { PageShapeItem, VectorShapeKind } from '../data/types';
import { resolveStrokeRenderColor } from '../ink/geometry';
import { CURATED_INK_SWATCHES } from '../ink/types';
import {
  boxForLine,
  hasArrowEnd,
  hasArrowStart,
  isLinearShape,
  lineEndpoints,
  localOutline,
  pointsToSvgPath,
  shapeBounds,
  shapeDashArray,
  shapeGeometry,
  shapeHeadsSvgPath,
  type Pt,
} from './vectorShapeGeometry';

/**
 * Vector shapes on the page: rectangles, ellipses, polygons, stars, speech bubbles, lines and
 * arrows. Tap (finger, mouse, or the Pencil in the lasso/hand tools) to select; drag to move;
 * corner and edge handles resize, the top handle rotates (15 degree steps, Alt for free), and a
 * line's two ends drag on their own (snapping to 0/45/90 degrees). With an ink tool active the
 * Pencil writes straight over shapes instead of grabbing them.
 *
 * Handles and the toolbar are sized in screen pixels, so they stay usable at any zoom.
 */

export interface VectorShapeLayerProps {
  shapes: readonly PageShapeItem[];
  darkPaper: boolean;
  scale: number;
  selectedShapeId: string | null;
  onSelectShape: (id: string | null) => void;
  onChangeShape: (updated: PageShapeItem, opts?: { undoable?: boolean }) => void;
  onDeleteShape: (id: string) => void;
  onDuplicateShape?: (id: string) => void;
  onReorderShape?: (id: string, where: 'front' | 'back') => void;
  /** An ink tool is active: pen input passes through shapes to the page. */
  penPassThrough?: boolean;
}

const MIN_SIZE = 16;
const STROKE_WIDTH_OPTIONS = [1.5, 2.5, 4];
const DASH_CYCLE: Array<NonNullable<PageShapeItem['dash']>> = ['solid', 'dashed', 'dotted'];

function coarsePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false;
}

export function createVectorShapeItem(
  kind: VectorShapeKind,
  x: number,
  y: number,
  color?: string,
): PageShapeItem {
  const id = `vshape_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const base = {
    id,
    kind,
    strokeColor: color ?? '#141413',
    strokeWidth: 2.5,
    rotationDeg: 0,
  };
  if (kind === 'line' || kind === 'arrow') {
    const from = { x, y: y + 20 };
    const to = { x: x + 180, y: y + 20 };
    return { ...base, ...boxForLine(from, to), from, to };
  }
  const square = kind === 'ellipse' || kind === 'diamond' || kind === 'star' || kind === 'hexagon';
  return {
    ...base,
    x,
    y,
    width: square ? 140 : 160,
    height: square ? 140 : kind === 'speech' ? 120 : 110,
  };
}

/** A copy offset down-right, with a new id. */
export function duplicateVectorShape(sh: PageShapeItem, offset = 24): PageShapeItem {
  const id = `vshape_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const shift = (p?: Pt) => (p ? { x: p.x + offset, y: p.y + offset } : undefined);
  return { ...sh, id, x: sh.x + offset, y: sh.y + offset, from: shift(sh.from), to: shift(sh.to) };
}

/** Move a shape by a world delta (lines move both ends). */
export function translateVectorShape(sh: PageShapeItem, dx: number, dy: number): PageShapeItem {
  if (isLinearShape(sh)) {
    const { from, to } = lineEndpoints(sh);
    const nf = { x: from.x + dx, y: from.y + dy };
    const nt = { x: to.x + dx, y: to.y + dy };
    return { ...sh, ...boxForLine(nf, nt), from: nf, to: nt, rotationDeg: 0 };
  }
  return { ...sh, x: sh.x + dx, y: sh.y + dy };
}

/** End point `p` dragged from `anchor`: snaps to multiples of 45 degrees within 5, unless free. */
function snapLineEnd(anchor: Pt, p: Pt, free: boolean): Pt {
  if (free) return p;
  const len = Math.hypot(p.x - anchor.x, p.y - anchor.y);
  const ang = Math.atan2(p.y - anchor.y, p.x - anchor.x);
  const step = Math.PI / 4;
  const snapped = Math.round(ang / step) * step;
  if (Math.abs(ang - snapped) > (5 * Math.PI) / 180) return p;
  return { x: anchor.x + Math.cos(snapped) * len, y: anchor.y + Math.sin(snapped) * len };
}

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const HANDLE_DIRS: Record<Handle, { sx: -1 | 0 | 1; sy: -1 | 0 | 1; cursor: string }> = {
  nw: { sx: -1, sy: -1, cursor: 'nwse-resize' },
  n: { sx: 0, sy: -1, cursor: 'ns-resize' },
  ne: { sx: 1, sy: -1, cursor: 'nesw-resize' },
  e: { sx: 1, sy: 0, cursor: 'ew-resize' },
  se: { sx: 1, sy: 1, cursor: 'nwse-resize' },
  s: { sx: 0, sy: 1, cursor: 'ns-resize' },
  sw: { sx: -1, sy: 1, cursor: 'nesw-resize' },
  w: { sx: -1, sy: 0, cursor: 'ew-resize' },
};

interface DragState {
  kind: 'move' | 'resize' | 'rotate' | 'end-from' | 'end-to';
  pointerId: number;
  startX: number;
  startY: number;
  orig: PageShapeItem;
  last: PageShapeItem;
  changed: boolean;
  handle?: Handle;
  center?: { x: number; y: number };
}

function VectorShapeNode({
  shape,
  darkPaper,
  scale,
  isSelected,
  penPassThrough,
  onSelect,
  onChange,
  onDelete,
  onDuplicate,
  onReorder,
}: {
  shape: PageShapeItem;
  darkPaper: boolean;
  scale: number;
  isSelected: boolean;
  penPassThrough: boolean;
  onSelect: () => void;
  onChange: (updated: PageShapeItem, opts?: { undoable?: boolean }) => void;
  onDelete: () => void;
  onDuplicate?: () => void;
  onReorder?: (where: 'front' | 'back') => void;
}) {
  const dragRef = useRef<DragState | null>(null);
  const [editingLabel, setEditingLabel] = useState(false);
  const labelRef = useRef<HTMLTextAreaElement | null>(null);
  const coarse = useMemo(coarsePointer, []);
  const safeScale = Math.max(0.2, scale);
  /** World px for a size given in screen px. */
  const px = (screen: number) => screen / safeScale;

  const strokeColor = resolveStrokeRenderColor(shape.strokeColor, 'pen', darkPaper);
  const sw = Math.max(1, shape.strokeWidth);
  const dash = shapeDashArray(shape);
  const dashAttr = dash ? dash.join(' ') : undefined;
  const linear = isLinearShape(shape);
  const rotation = shape.rotationDeg ?? 0;
  const hasFill = Boolean(shape.fillColor && shape.fillColor !== 'none');

  useEffect(() => {
    if (!isSelected) setEditingLabel(false);
  }, [isSelected]);
  useEffect(() => {
    if (editingLabel) labelRef.current?.focus();
  }, [editingLabel]);

  const begin = (kind: DragState['kind'], handle?: Handle) => (e: React.PointerEvent<Element>) => {
    // With an ink tool, the Pencil writes over shapes: let the event reach the page.
    if (penPassThrough && e.pointerType === 'pen' && kind === 'move') return;
    e.stopPropagation();
    onSelect();
    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    let center: DragState['center'];
    if (kind === 'rotate') {
      const box = (e.currentTarget as Element).closest('[data-vector-box="true"]') as HTMLElement | null;
      const r = box?.getBoundingClientRect();
      center = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: e.clientX, y: e.clientY + 40 };
    }
    dragRef.current = {
      kind,
      handle,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      orig: shape,
      last: shape,
      changed: false,
      center,
    };
  };

  const move = (e: React.PointerEvent<Element>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = (e.clientX - d.startX) / safeScale;
    const dy = (e.clientY - d.startY) / safeScale;
    let next: PageShapeItem = d.orig;
    if (d.kind === 'move') {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3 && !d.changed) return;
      next = translateVectorShape(d.orig, Math.round(dx), Math.round(dy));
    } else if (d.kind === 'end-from' || d.kind === 'end-to') {
      const { from, to } = lineEndpoints(d.orig);
      if (d.kind === 'end-to') {
        const nt = snapLineEnd(from, { x: to.x + dx, y: to.y + dy }, e.altKey);
        next = { ...d.orig, ...boxForLine(from, nt), from, to: nt, rotationDeg: 0 };
      } else {
        const nf = snapLineEnd(to, { x: from.x + dx, y: from.y + dy }, e.altKey);
        next = { ...d.orig, ...boxForLine(nf, to), from: nf, to, rotationDeg: 0 };
      }
    } else if (d.kind === 'rotate' && d.center) {
      const ang = (Math.atan2(e.clientY - d.center.y, e.clientX - d.center.x) * 180) / Math.PI + 90;
      const snapped = e.altKey ? Math.round(ang) : Math.round(ang / 15) * 15;
      next = { ...d.orig, rotationDeg: ((snapped % 360) + 360) % 360 };
    } else if (d.kind === 'resize' && d.handle) {
      const { sx, sy } = HANDLE_DIRS[d.handle];
      const rad = (rotation * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const ldx = dx * cos + dy * sin;
      const ldy = -dx * sin + dy * cos;
      let w = sx ? Math.max(MIN_SIZE, d.orig.width + sx * ldx) : d.orig.width;
      let h = sy ? Math.max(MIN_SIZE, d.orig.height + sy * ldy) : d.orig.height;
      if (e.shiftKey && sx && sy && d.orig.height > 0) {
        const aspect = d.orig.width / d.orig.height;
        if (Math.abs(ldx) >= Math.abs(ldy)) h = Math.max(MIN_SIZE, w / aspect);
        else w = Math.max(MIN_SIZE, h * aspect);
      }
      // Keep the opposite side/corner fixed (in the shape's own rotated frame).
      const lcx = (sx * (w - d.orig.width)) / 2;
      const lcy = (sy * (h - d.orig.height)) / 2;
      const cx = d.orig.x + d.orig.width / 2 + lcx * cos - lcy * sin;
      const cy = d.orig.y + d.orig.height / 2 + lcx * sin + lcy * cos;
      next = { ...d.orig, x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), width: Math.round(w), height: Math.round(h) };
    }
    d.last = next;
    d.changed = true;
    onChange(next, { undoable: false });
  };

  const end = (e: React.PointerEvent<Element>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragRef.current = null;
    if (d.changed) onChange(d.last, { undoable: true });
  };

  const dragHandlers = (kind: DragState['kind'], handle?: Handle) => ({
    onPointerDown: begin(kind, handle),
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
  });

  const handleSize = px(coarse ? 22 : 13);
  const handleStyle = (extra: React.CSSProperties): React.CSSProperties => ({
    width: handleSize,
    height: handleSize,
    borderWidth: px(2),
    borderStyle: 'solid',
    ...extra,
  });

  const toolbarButton =
    'inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-[11px] transition hover:bg-[var(--sn-surface-soft)]';
  const activeButton = 'bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]';
  const nextDash = () => {
    const cur = shape.dash ?? 'solid';
    const nextKind = DASH_CYCLE[(DASH_CYCLE.indexOf(cur) + 1) % DASH_CYCLE.length];
    onChange({ ...shape, dash: nextKind === 'solid' ? undefined : nextKind });
  };

  const bounds = shapeBounds(shape);
  const toolbar = isSelected ? (
    <div
      data-testid={`vector-toolbar-${shape.id}`}
      data-no-canvas-touch="true"
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left: (bounds.minX + bounds.maxX) / 2,
        top: bounds.minY - px(linear ? 22 : 44),
        transform: `translate(-50%, -100%) scale(${1 / safeScale})`,
        transformOrigin: '50% 100%',
      }}
      className="lg-surface-strong pointer-events-auto absolute z-30 flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[var(--sn-ink)]"
    >
      <div className="flex items-center gap-1 px-0.5">
        {CURATED_INK_SWATCHES.map((swItem) => {
          const active = shape.strokeColor.toLowerCase() === swItem.hex.toLowerCase();
          return (
            <button
              key={swItem.hex}
              type="button"
              title={swItem.label}
              aria-label={swItem.label}
              onClick={() =>
                onChange({ ...shape, strokeColor: swItem.hex, fillColor: hasFill ? `${swItem.hex}24` : undefined })
              }
              style={{ backgroundColor: swItem.hex }}
              className={`h-5 w-5 rounded-full border transition-transform ${
                active ? 'scale-110 border-white ring-2 ring-[var(--sn-accent)]' : 'border-black/20 hover:scale-105'
              }`}
            />
          );
        })}
      </div>
      <span className="h-4 w-px bg-[var(--sn-glass-border-strong)]" />
      {STROKE_WIDTH_OPTIONS.map((widthOpt) => (
        <button
          key={widthOpt}
          type="button"
          title={`${widthOpt}px outline`}
          aria-label={`${widthOpt}px outline`}
          onClick={() => onChange({ ...shape, strokeWidth: widthOpt })}
          className={`${toolbarButton} ${Math.abs(shape.strokeWidth - widthOpt) < 0.3 ? activeButton : ''}`}
        >
          <span className="block rounded-full bg-current" style={{ width: 14, height: widthOpt }} />
        </button>
      ))}
      <button
        type="button"
        data-testid={`vector-dash-${shape.id}`}
        title="Outline style: solid, dashed, dotted"
        aria-label="Outline style"
        onClick={nextDash}
        className={`${toolbarButton} ${shape.dash ? activeButton : ''}`}
      >
        <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden>
          <line
            x1="1"
            y1="3"
            x2="17"
            y2="3"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={shape.dash === 'dashed' ? '4 3' : shape.dash === 'dotted' ? '0.1 4' : undefined}
          />
        </svg>
      </button>
      <span className="h-4 w-px bg-[var(--sn-glass-border-strong)]" />
      {linear ? (
        <>
          <button
            type="button"
            data-testid={`vector-arrow-start-${shape.id}`}
            title="Arrowhead at the start"
            aria-label="Arrowhead at the start"
            aria-pressed={hasArrowStart(shape)}
            onClick={() => onChange({ ...shape, arrowStart: !hasArrowStart(shape) })}
            className={`${toolbarButton} ${hasArrowStart(shape) ? activeButton : ''}`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid={`vector-arrow-end-${shape.id}`}
            title="Arrowhead at the end"
            aria-label="Arrowhead at the end"
            aria-pressed={hasArrowEnd(shape)}
            onClick={() => onChange({ ...shape, arrowEnd: !hasArrowEnd(shape) })}
            className={`${toolbarButton} ${hasArrowEnd(shape) ? activeButton : ''}`}
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            title="Fill"
            aria-label="Fill"
            aria-pressed={hasFill}
            onClick={() =>
              onChange({ ...shape, fillColor: hasFill ? undefined : `${shape.strokeColor}24` })
            }
            className={`${toolbarButton} ${hasFill ? activeButton : ''}`}
          >
            <PaintBucket className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid={`vector-label-${shape.id}`}
            title="Text inside the shape"
            aria-label="Text inside the shape"
            onClick={() => setEditingLabel(true)}
            className={`${toolbarButton} ${shape.label ? activeButton : ''}`}
          >
            <Type className="h-3.5 w-3.5" />
          </button>
        </>
      )}
      <span className="h-4 w-px bg-[var(--sn-glass-border-strong)]" />
      {onDuplicate && (
        <button type="button" title="Duplicate" aria-label="Duplicate" onClick={onDuplicate} className={toolbarButton}>
          <Copy className="h-3.5 w-3.5" />
        </button>
      )}
      {onReorder && (
        <>
          <button type="button" title="Bring to front" aria-label="Bring to front" onClick={() => onReorder('front')} className={toolbarButton}>
            <BringToFront className="h-3.5 w-3.5" />
          </button>
          <button type="button" title="Send to back" aria-label="Send to back" onClick={() => onReorder('back')} className={toolbarButton}>
            <SendToBack className="h-3.5 w-3.5" />
          </button>
        </>
      )}
      <button
        type="button"
        onClick={onDelete}
        title="Delete shape"
        aria-label="Delete shape"
        className={`${toolbarButton} text-rose-500 hover:bg-rose-500/15`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  ) : null;

  if (linear) {
    const g = shapeGeometry(shape);
    const { from, to } = lineEndpoints(shape);
    const margin = Math.max(px(24), sw * 3);
    const ox = bounds.minX - margin;
    const oy = bounds.minY - margin;
    const w = bounds.maxX - bounds.minX + margin * 2;
    const h = bounds.maxY - bounds.minY + margin * 2;
    const local = (p: Pt) => ({ x: p.x - ox, y: p.y - oy });
    const lineD = pointsToSvgPath([from, to], false, local);
    const headsD = shapeHeadsSvgPath(g, local);
    const endHandle = (which: 'end-from' | 'end-to', p: Pt) => (
      <div
        data-testid={`vector-${which}-${shape.id}`}
        data-vector-hit="true"
        {...dragHandlers(which)}
        title="Drag to move this end (snaps to 45°, Alt for free)"
        style={handleStyle({ left: p.x - handleSize / 2, top: p.y - handleSize / 2, cursor: 'crosshair' })}
        className="pointer-events-auto absolute z-20 rounded-full border-[var(--sn-accent)] bg-white shadow-sm"
      />
    );
    return (
      <>
        <svg
          data-testid={`vector-shape-${shape.id}`}
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          style={{ left: ox, top: oy }}
          className="pointer-events-none absolute z-[18] block overflow-visible"
        >
          <path d={lineD} stroke={strokeColor} strokeWidth={sw} strokeDasharray={dashAttr} strokeLinecap="round" fill="none" />
          {headsD && <path d={headsD} stroke={strokeColor} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
          <path
            d={`${lineD} ${headsD}`}
            data-vector-hit="true"
            stroke="transparent"
            strokeWidth={Math.max(sw + px(18), px(coarse ? 30 : 18))}
            fill="none"
            style={{ pointerEvents: 'stroke', cursor: 'grab' }}
            {...dragHandlers('move')}
          />
          {isSelected && (
            <path d={lineD} stroke="var(--sn-accent)" strokeOpacity={0.35} strokeWidth={sw + px(6)} fill="none" strokeLinecap="round" />
          )}
        </svg>
        {isSelected && endHandle('end-from', from)}
        {isSelected && endHandle('end-to', to)}
        {toolbar}
      </>
    );
  }

  const w = Math.max(MIN_SIZE, shape.width);
  const h = Math.max(MIN_SIZE, shape.height);
  const outlineD = pointsToSvgPath(localOutline(shape.kind, w, h), true);
  const handles: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const handlePos = (hd: Handle): React.CSSProperties => {
    const { sx, sy } = HANDLE_DIRS[hd];
    return {
      left: (w * (sx + 1)) / 2 - handleSize / 2,
      top: (h * (sy + 1)) / 2 - handleSize / 2,
    };
  };
  const labelTop = '0%';
  const labelHeight = shape.kind === 'speech' ? '80%' : '100%';

  return (
    <>
      <div
        data-testid={`vector-shape-${shape.id}`}
        data-vector-box="true"
        style={{
          left: `${shape.x}px`,
          top: `${shape.y}px`,
          width: `${w}px`,
          height: `${h}px`,
          transform: rotation ? `rotate(${rotation}deg)` : undefined,
          transformOrigin: 'center center',
        }}
        className="pointer-events-none absolute z-[18]"
      >
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="pointer-events-none block overflow-visible">
          <path
            d={outlineD}
            stroke={strokeColor}
            strokeWidth={sw}
            strokeDasharray={dashAttr}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill={shape.fillColor ?? 'none'}
          />
          <path
            d={outlineD}
            data-vector-hit="true"
            stroke="transparent"
            strokeWidth={Math.max(sw + px(14), px(coarse ? 28 : 16))}
            fill={hasFill || shape.label ? 'transparent' : 'none'}
            style={{ pointerEvents: hasFill || shape.label ? 'all' : 'stroke', cursor: 'grab' }}
            onDoubleClick={() => setEditingLabel(true)}
            {...dragHandlers('move')}
          />
        </svg>

        {(shape.label || editingLabel) && (
          <div
            className="absolute inset-x-2 flex items-center justify-center text-center"
            style={{ top: labelTop, height: labelHeight, pointerEvents: editingLabel ? 'auto' : 'none' }}
          >
            {editingLabel ? (
              <textarea
                ref={labelRef}
                data-testid={`vector-label-input-${shape.id}`}
                data-no-canvas-touch="true"
                defaultValue={shape.label ?? ''}
                rows={2}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
                    e.preventDefault();
                    (e.target as HTMLTextAreaElement).blur();
                  }
                }}
                onBlur={(e) => {
                  const text = e.target.value.trim();
                  setEditingLabel(false);
                  if (text !== (shape.label ?? '')) onChange({ ...shape, label: text || undefined }, { undoable: true });
                }}
                className="w-full resize-none bg-transparent text-center font-medium leading-tight outline-none"
                style={{ fontSize: shape.labelSize ?? 15, color: shape.labelColor ?? strokeColor }}
              />
            ) : (
              <span
                className="whitespace-pre-wrap break-words font-medium leading-tight"
                style={{ fontSize: shape.labelSize ?? 15, color: shape.labelColor ?? strokeColor }}
              >
                {shape.label}
              </span>
            )}
          </div>
        )}

        {isSelected && (
          <div className="pointer-events-none absolute inset-0" style={{ outline: `${px(1.5)}px solid color-mix(in srgb, var(--sn-accent) 70%, transparent)` }}>
            <div
              className="pointer-events-none absolute left-1/2 bg-[var(--sn-accent)]/70"
              style={{ top: -px(26), height: px(26), width: px(1.5), transform: 'translateX(-50%)' }}
            />
            <button
              type="button"
              data-testid={`vector-rotate-${shape.id}`}
              {...dragHandlers('rotate')}
              title="Rotate (15° steps, hold Alt for free)"
              aria-label="Rotate"
              style={{
                top: -px(26) - handleSize,
                width: handleSize * 1.3,
                height: handleSize * 1.3,
                transform: 'translateX(-50%)',
                borderWidth: px(1.5),
                borderStyle: 'solid',
              }}
              className="pointer-events-auto absolute left-1/2 flex cursor-grab items-center justify-center rounded-full border-[var(--sn-accent)] bg-[var(--sn-glass-strong)] text-[var(--sn-accent)] shadow-sm active:cursor-grabbing"
            >
              <RotateCw style={{ width: handleSize * 0.8, height: handleSize * 0.8 }} />
            </button>
            {handles.map((hd) => (
              <div
                key={hd}
                data-testid={`vector-resize-${hd}-${shape.id}`}
                data-vector-hit="true"
                {...dragHandlers('resize', hd)}
                title="Resize (Shift keeps the proportions)"
                style={handleStyle({ ...handlePos(hd), cursor: HANDLE_DIRS[hd].cursor })}
                className={`pointer-events-auto absolute border-[var(--sn-accent)] bg-white shadow-sm ${
                  hd.length === 2 ? 'rounded-full' : 'rounded-[3px]'
                }`}
              />
            ))}
          </div>
        )}
      </div>
      {toolbar}
    </>
  );
}

export function VectorShapeLayer({
  shapes,
  darkPaper,
  scale,
  selectedShapeId,
  onSelectShape,
  onChangeShape,
  onDeleteShape,
  onDuplicateShape,
  onReorderShape,
  penPassThrough = false,
}: VectorShapeLayerProps) {
  if (shapes.length === 0) return null;

  return (
    <>
      {shapes.map((shape) => (
        <VectorShapeNode
          key={shape.id}
          shape={shape}
          darkPaper={darkPaper}
          scale={scale}
          isSelected={selectedShapeId === shape.id}
          penPassThrough={penPassThrough}
          onSelect={() => onSelectShape(shape.id)}
          onChange={(updated, opts) => onChangeShape(updated, opts)}
          onDelete={() => onDeleteShape(shape.id)}
          onDuplicate={onDuplicateShape ? () => onDuplicateShape(shape.id) : undefined}
          onReorder={onReorderShape ? (where) => onReorderShape(shape.id, where) : undefined}
        />
      ))}
    </>
  );
}
