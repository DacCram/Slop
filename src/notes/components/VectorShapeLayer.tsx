import React, { useRef } from 'react';
import { RotateCw, Trash2 } from 'lucide-react';
import type { PageShapeItem, VectorShapeKind } from '../data/types';
import { resolveStrokeRenderColor } from '../ink/geometry';
import { CURATED_INK_SWATCHES } from '../ink/types';

export interface VectorShapeLayerProps {
  shapes: readonly PageShapeItem[];
  darkPaper: boolean;
  scale: number;
  selectedShapeId: string | null;
  onSelectShape: (id: string | null) => void;
  onChangeShape: (updated: PageShapeItem, opts?: { undoable?: boolean }) => void;
  onDeleteShape: (id: string) => void;
}

const GRID_X = 24;
const GRID_Y = 28;
const MIN_SIZE = 24;
const STROKE_WIDTH_OPTIONS = [1.5, 2.5, 4];

function snapGrid(v: number, step: number, skip: boolean): number {
  return skip ? Math.round(v) : Math.round(v / step) * step;
}

export function createVectorShapeItem(
  kind: VectorShapeKind,
  x: number,
  y: number,
  color?: string,
): PageShapeItem {
  const isLinear = kind === 'line' || kind === 'arrow';
  const isSquare = kind === 'ellipse' || kind === 'diamond';
  return {
    id: `vshape_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    kind,
    x,
    y,
    width: isLinear ? 180 : isSquare ? 140 : 160,
    height: isLinear ? 40 : isSquare ? 140 : 110,
    strokeColor: color ?? '#141413',
    strokeWidth: 2.2,
    rotationDeg: 0,
  };
}

type CornerHandle = 'nw' | 'ne' | 'se' | 'sw';

function VectorShapeNode({
  shape,
  darkPaper,
  scale,
  isSelected,
  onSelect,
  onChange,
  onDelete,
}: {
  shape: PageShapeItem;
  darkPaper: boolean;
  scale: number;
  isSelected: boolean;
  onSelect: () => void;
  onChange: (updated: PageShapeItem, opts?: { undoable?: boolean }) => void;
  onDelete: () => void;
}) {
  const dragRef = useRef<{
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);

  const resizeRef = useRef<{
    corner: CornerHandle;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    lastShape: PageShapeItem;
    changed: boolean;
  } | null>(null);

  const rotateRef = useRef<{
    centerX: number;
    centerY: number;
    startClientX: number;
    startClientY: number;
    origDeg: number;
    lastDeg: number;
    changed: boolean;
  } | null>(null);

  const strokeRenderColor = resolveStrokeRenderColor(shape.strokeColor, 'pen', darkPaper);
  const rotation = shape.rotationDeg ?? 0;
  const sw = Math.max(1, shape.strokeWidth);
  const pad = Math.max(6, sw + 4);
  const w = Math.max(MIN_SIZE, shape.width);
  const h = Math.max(MIN_SIZE, shape.height);

  const startMove = (e: React.PointerEvent<HTMLElement | SVGElement>) => {
    e.stopPropagation();
    onSelect();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    dragRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: shape.x,
      origY: shape.y,
      lastX: shape.x,
      lastY: shape.y,
      moved: false,
    };
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement | SVGElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    const dx = (e.clientX - d.startClientX) / Math.max(0.25, scale);
    const dy = (e.clientY - d.startClientY) / Math.max(0.25, scale);
    const nx = snapGrid(d.origX + dx, GRID_X, e.altKey);
    const ny = snapGrid(d.origY + dy, GRID_Y, e.altKey);
    if (nx !== d.lastX || ny !== d.lastY) {
      d.moved = true;
      d.lastX = nx;
      d.lastY = ny;
      onChange({ ...shape, x: nx, y: ny }, { undoable: false });
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLElement | SVGElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    dragRef.current = null;
    if (d.moved) {
      onChange({ ...shape, x: d.lastX, y: d.lastY }, { undoable: true });
    }
  };

  const startResize = (corner: CornerHandle) => (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    onSelect();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    resizeRef.current = {
      corner,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: shape.x,
      origY: shape.y,
      origW: shape.width,
      origH: shape.height,
      lastShape: shape,
      changed: false,
    };
  };

  const moveResize = (e: React.PointerEvent<HTMLElement>) => {
    const r = resizeRef.current;
    if (!r) return;
    e.stopPropagation();

    const worldDx = (e.clientX - r.startClientX) / Math.max(0.25, scale);
    const worldDy = (e.clientY - r.startClientY) / Math.max(0.25, scale);

    // Project delta into local shape coordinates so rotated resize stays intuitive
    const rad = (rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const localDx = worldDx * cos + worldDy * sin;
    const localDy = -worldDx * sin + worldDy * cos;

    const signX = r.corner === 'ne' || r.corner === 'se' ? 1 : -1;
    const signY = r.corner === 'sw' || r.corner === 'se' ? 1 : -1;

    let nextW = Math.max(MIN_SIZE, r.origW + signX * localDx);
    let nextH = Math.max(MIN_SIZE, r.origH + signY * localDy);

    if (e.shiftKey && r.origH > 0) {
      const aspect = r.origW / r.origH;
      if (Math.abs(localDx) >= Math.abs(localDy)) {
        nextH = Math.max(MIN_SIZE, nextW / aspect);
      } else {
        nextW = Math.max(MIN_SIZE, nextH * aspect);
      }
    }

    // Anchor opposite corner in local space, then map center back to world space
    const dw = nextW - r.origW;
    const dh = nextH - r.origH;
    const localCenterShiftX = (signX * dw) / 2;
    const localCenterShiftY = (signY * dh) / 2;
    const worldCenterShiftX = localCenterShiftX * cos - localCenterShiftY * sin;
    const worldCenterShiftY = localCenterShiftX * sin + localCenterShiftY * cos;

    const origCx = r.origX + r.origW / 2;
    const origCy = r.origY + r.origH / 2;
    const nextCx = origCx + worldCenterShiftX;
    const nextCy = origCy + worldCenterShiftY;

    const updated: PageShapeItem = {
      ...shape,
      x: Math.round(nextCx - nextW / 2),
      y: Math.round(nextCy - nextH / 2),
      width: Math.round(nextW),
      height: Math.round(nextH),
    };
    r.lastShape = updated;
    r.changed = true;
    onChange(updated, { undoable: false });
  };

  const endResize = (e: React.PointerEvent<HTMLElement>) => {
    const r = resizeRef.current;
    if (!r) return;
    e.stopPropagation();
    resizeRef.current = null;
    if (r.changed) {
      onChange(r.lastShape, { undoable: true });
    }
  };

  const startRotate = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    onSelect();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const rect = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    rotateRef.current = {
      centerX: rect.left + rect.width / 2,
      centerY: rect.top + rect.height / 2,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origDeg: rotation,
      lastDeg: rotation,
      changed: false,
    };
  };

  const moveRotate = (e: React.PointerEvent<HTMLElement>) => {
    const rot = rotateRef.current;
    if (!rot) return;
    e.stopPropagation();
    const angleRad = Math.atan2(e.clientY - rot.centerY, e.clientX - rot.centerX);
    // Handle is at top (-90 deg), so offset by +90 deg
    const rawDeg = (angleRad * 180) / Math.PI + 90;
    const snapped = e.altKey ? Math.round(rawDeg) : Math.round(rawDeg / 15) * 15;
    const normalized = ((snapped % 360) + 360) % 360;
    if (normalized !== rot.lastDeg) {
      rot.lastDeg = normalized;
      rot.changed = true;
      onChange({ ...shape, rotationDeg: normalized }, { undoable: false });
    }
  };

  const endRotate = (e: React.PointerEvent<HTMLElement>) => {
    const rot = rotateRef.current;
    if (!rot) return;
    e.stopPropagation();
    rotateRef.current = null;
    if (rot.changed) {
      onChange({ ...shape, rotationDeg: rot.lastDeg }, { undoable: true });
    }
  };

  const renderGeometry = () => {
    const fill = shape.fillColor ?? 'none';
    const ix = pad;
    const iy = pad;
    const iw = Math.max(4, w - pad * 2);
    const ih = Math.max(4, h - pad * 2);
    const commonProps = {
      stroke: strokeRenderColor,
      strokeWidth: sw,
      fill,
      strokeLinecap: 'round' as const,
      strokeLinejoin: 'round' as const,
      style: { pointerEvents: 'auto' as const, cursor: 'grab' },
      onPointerDown: startMove,
      onPointerMove: moveDrag,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
    };

    switch (shape.kind) {
      case 'rect':
        return (
          <>
            <rect x={ix} y={iy} width={iw} height={ih} {...commonProps} />
            <rect
              x={ix}
              y={iy}
              width={iw}
              height={ih}
              fill="none"
              stroke="transparent"
              strokeWidth={sw + 14}
              style={{ pointerEvents: 'stroke', cursor: 'grab' }}
              onPointerDown={startMove}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
          </>
        );
      case 'rounded-rect':
        return (
          <>
            <rect
              x={ix}
              y={iy}
              width={iw}
              height={ih}
              rx={Math.min(18, iw * 0.2, ih * 0.2)}
              {...commonProps}
            />
            <rect
              x={ix}
              y={iy}
              width={iw}
              height={ih}
              rx={Math.min(18, iw * 0.2, ih * 0.2)}
              fill="none"
              stroke="transparent"
              strokeWidth={sw + 14}
              style={{ pointerEvents: 'stroke', cursor: 'grab' }}
              onPointerDown={startMove}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
          </>
        );
      case 'ellipse':
        return (
          <>
            <ellipse cx={w / 2} cy={h / 2} rx={iw / 2} ry={ih / 2} {...commonProps} />
            <ellipse
              cx={w / 2}
              cy={h / 2}
              rx={iw / 2}
              ry={ih / 2}
              fill="none"
              stroke="transparent"
              strokeWidth={sw + 14}
              style={{ pointerEvents: 'stroke', cursor: 'grab' }}
              onPointerDown={startMove}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
          </>
        );
      case 'triangle': {
        const pts = `${w / 2},${iy} ${ix + iw},${iy + ih} ${ix},${iy + ih}`;
        return (
          <>
            <polygon points={pts} {...commonProps} />
            <polygon
              points={pts}
              fill="none"
              stroke="transparent"
              strokeWidth={sw + 14}
              style={{ pointerEvents: 'stroke', cursor: 'grab' }}
              onPointerDown={startMove}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
          </>
        );
      }
      case 'diamond': {
        const pts = `${w / 2},${iy} ${ix + iw},${h / 2} ${w / 2},${iy + ih} ${ix},${h / 2}`;
        return (
          <>
            <polygon points={pts} {...commonProps} />
            <polygon
              points={pts}
              fill="none"
              stroke="transparent"
              strokeWidth={sw + 14}
              style={{ pointerEvents: 'stroke', cursor: 'grab' }}
              onPointerDown={startMove}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
          </>
        );
      }
      case 'line': {
        const cy = h / 2;
        return (
          <>
            <line x1={ix} y1={cy} x2={ix + iw} y2={cy} {...commonProps} />
            <line
              x1={ix}
              y1={cy}
              x2={ix + iw}
              y2={cy}
              stroke="transparent"
              strokeWidth={sw + 16}
              style={{ pointerEvents: 'stroke', cursor: 'grab' }}
              onPointerDown={startMove}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
          </>
        );
      }
      case 'arrow': {
        const cy = h / 2;
        const tipX = ix + iw;
        const head = Math.min(18, Math.max(9, iw * 0.14));
        const d = `M ${ix} ${cy} L ${tipX} ${cy} M ${tipX - head} ${cy - head * 0.58} L ${tipX} ${cy} L ${tipX - head} ${cy + head * 0.58}`;
        return (
          <>
            <path d={d} {...commonProps} fill="none" />
            <path
              d={d}
              fill="none"
              stroke="transparent"
              strokeWidth={sw + 16}
              style={{ pointerEvents: 'stroke', cursor: 'grab' }}
              onPointerDown={startMove}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
          </>
        );
      }
    }
  };

  const cornerPositions: Array<{ id: CornerHandle; style: React.CSSProperties; cursor: string }> = [
    { id: 'nw', style: { left: -5, top: -5 }, cursor: 'nwse-resize' },
    { id: 'ne', style: { right: -5, top: -5 }, cursor: 'nesw-resize' },
    { id: 'se', style: { right: -5, bottom: -5 }, cursor: 'nwse-resize' },
    { id: 'sw', style: { left: -5, bottom: -5 }, cursor: 'nesw-resize' },
  ];

  const isLinear = shape.kind === 'line' || shape.kind === 'arrow';
  const hasFill = Boolean(shape.fillColor && shape.fillColor !== 'none');

  const toggleFill = () => {
    if (hasFill) {
      onChange({ ...shape, fillColor: undefined });
    } else {
      onChange({ ...shape, fillColor: `${shape.strokeColor}24` });
    }
  };

  return (
    <div
      data-testid={`vector-shape-${shape.id}`}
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
      {/* Floating Liquid Glass Mini-Toolbar (kept unrotated above bounding box or counter-rotated) */}
      {isSelected && (
        <div
          data-testid={`vector-toolbar-${shape.id}`}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            transform: rotation ? `rotate(${-rotation}deg)` : undefined,
          }}
          className="lg-surface-strong pointer-events-auto absolute -top-14 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-[var(--sn-ink)]"
        >
          {/* Stroke color swatches */}
          <div className="flex items-center gap-1">
            {CURATED_INK_SWATCHES.map((swItem) => {
              const active = shape.strokeColor.toLowerCase() === swItem.hex.toLowerCase();
              return (
                <button
                  key={swItem.hex}
                  type="button"
                  title={swItem.label}
                  onClick={() =>
                    onChange({
                      ...shape,
                      strokeColor: swItem.hex,
                      fillColor: hasFill ? `${swItem.hex}24` : undefined,
                    })
                  }
                  style={{ backgroundColor: swItem.hex }}
                  className={`h-4 w-4 rounded-full border transition-transform ${
                    active
                      ? 'scale-110 border-white ring-2 ring-[var(--sn-accent)]'
                      : 'border-black/20 hover:scale-105'
                  }`}
                />
              );
            })}
          </div>

          <span className="h-3.5 w-px bg-[var(--sn-glass-border-strong)]" />

          {/* Stroke width */}
          <div className="flex items-center gap-0.5">
            {STROKE_WIDTH_OPTIONS.map((widthOpt) => (
              <button
                key={widthOpt}
                type="button"
                onClick={() => onChange({ ...shape, strokeWidth: widthOpt })}
                className={`h-5 rounded-full px-1.5 font-mono text-[10px] transition ${
                  Math.abs(shape.strokeWidth - widthOpt) < 0.3
                    ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                    : 'hover:bg-[var(--sn-surface-soft)]'
                }`}
              >
                {widthOpt}px
              </button>
            ))}
          </div>

          {!isLinear && (
            <>
              <span className="h-3.5 w-px bg-[var(--sn-glass-border-strong)]" />
              <button
                type="button"
                onClick={toggleFill}
                className={`h-5 rounded-full px-2 text-[10.5px] font-medium transition ${
                  hasFill
                    ? 'bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]'
                    : 'hover:bg-[var(--sn-surface-soft)]'
                }`}
              >
                Fill
              </button>
            </>
          )}

          <span className="h-3.5 w-px bg-[var(--sn-glass-border-strong)]" />

          <button
            type="button"
            onClick={onDelete}
            title="Delete shape"
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-rose-500 hover:bg-rose-500/15"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Selection Frame + Handles */}
      {isSelected && (
        <div
          className="pointer-events-none absolute inset-0 rounded-sm border border-[var(--sn-accent)]/75"
        >
          {/* Top Rotate Handle (15 deg snap) */}
          <div className="pointer-events-none absolute -top-7 left-1/2 h-7 w-px -translate-x-1/2 bg-[var(--sn-accent)]/70" />
          <button
            type="button"
            data-testid={`vector-rotate-${shape.id}`}
            onPointerDown={startRotate}
            onPointerMove={moveRotate}
            onPointerUp={endRotate}
            onPointerCancel={endRotate}
            title="Rotate (15° snap, hold Alt for free)"
            className="pointer-events-auto absolute -top-9 left-1/2 flex h-5 w-5 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border border-[var(--sn-accent)] bg-[var(--sn-glass-strong)] text-[var(--sn-accent)] shadow-sm active:cursor-grabbing"
          >
            <RotateCw className="h-3 w-3" />
          </button>

          {/* 4 Corner Resize Handles (Shift locks aspect) */}
          {cornerPositions.map((cp) => (
            <div
              key={cp.id}
              data-testid={`vector-resize-${cp.id}-${shape.id}`}
              onPointerDown={startResize(cp.id)}
              onPointerMove={moveResize}
              onPointerUp={endResize}
              onPointerCancel={endResize}
              title="Resize (hold Shift to lock aspect ratio)"
              style={{ ...cp.style, cursor: cp.cursor }}
              className="pointer-events-auto absolute h-3 w-3 rounded-full border-2 border-[var(--sn-accent)] bg-white shadow-sm"
            />
          ))}
        </div>
      )}

      {/* Crisp Vector SVG */}
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        className="pointer-events-none block overflow-visible"
      >
        {renderGeometry()}
      </svg>
    </div>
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
          onSelect={() => onSelectShape(shape.id)}
          onChange={(updated, opts) => onChangeShape(updated, opts)}
          onDelete={() => onDeleteShape(shape.id)}
        />
      ))}
    </>
  );
}
