import React, { useEffect, useRef } from 'react';
import { RotateCw, X } from 'lucide-react';
import type { RulerState } from '../ink/types';

interface CanvasRulerProps {
  ruler: RulerState;
  scale: number;
  onChange: (next: RulerState) => void;
}

type DragMode = 'move' | 'rotate' | 'resize-left' | 'resize-right';

const MIN_RULER_LENGTH = 240;
const MAX_RULER_LENGTH = 1100;

function isStylusTouchEvent(e: React.TouchEvent): boolean {
  for (let i = 0; i < e.changedTouches.length; i++) {
    const t = e.changedTouches[i] as Touch & { touchType?: string };
    if (t.touchType === 'stylus') return true;
  }
  return false;
}

export function CanvasRuler({ ruler, scale, onChange }: CanvasRulerProps) {
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const latestRef = useRef({ ruler, scale, onChange });
  latestRef.current = { ruler, scale, onChange };

  const dragRef = useRef<{
    mode: DragMode;
    pointerId: number;
    startX: number;
    startY: number;
    origCx: number;
    origCy: number;
    origAngle: number;
    origLength: number;
    startPointerAngleDeg: number;
    centerScreenX: number;
    centerScreenY: number;
  } | null>(null);

  useEffect(() => {
    const handleWindowMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const { ruler: cur, scale: curScale, onChange: emit } = latestRef.current;
      const safeScale = Math.max(0.1, curScale);

      if (d.mode === 'move') {
        emit({
          ...cur,
          cx: d.origCx + (e.clientX - d.startX) / safeScale,
          cy: d.origCy + (e.clientY - d.startY) / safeScale,
        });
        return;
      }

      if (d.mode === 'rotate') {
        const dxCenter = e.clientX - d.centerScreenX;
        const dyCenter = e.clientY - d.centerScreenY;
        let rawAngle: number;
        if (Math.hypot(dxCenter, dyCenter) >= 8) {
          const curPointerAngleDeg = (Math.atan2(dyCenter, dxCenter) * 180) / Math.PI;
          const deltaDeg = ((curPointerAngleDeg - d.startPointerAngleDeg + 540) % 360) - 180;
          rawAngle = d.origAngle + deltaDeg;
        } else {
          rawAngle = d.origAngle + (e.clientY - d.startY) * 0.45;
        }
        const nearest15 = Math.round(rawAngle / 15) * 15;
        const snapped = Math.abs(rawAngle - nearest15) < 4 ? nearest15 : rawAngle;
        emit({ ...cur, angleDeg: snapped });
        return;
      }

      // End-cap resize along the ruler's current axis, keeping the opposite end anchored
      const rad = (d.origAngle * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uy = Math.sin(rad);
      const deltaAlong =
        ((e.clientX - d.startX) * ux + (e.clientY - d.startY) * uy) / safeScale;

      if (d.mode === 'resize-right') {
        const nextLength = Math.round(
          Math.min(MAX_RULER_LENGTH, Math.max(MIN_RULER_LENGTH, d.origLength + deltaAlong)),
        );
        const shift = (nextLength - d.origLength) * 0.5;
        emit({
          ...cur,
          length: nextLength,
          cx: d.origCx + shift * ux,
          cy: d.origCy + shift * uy,
        });
      } else {
        const nextLength = Math.round(
          Math.min(MAX_RULER_LENGTH, Math.max(MIN_RULER_LENGTH, d.origLength - deltaAlong)),
        );
        const shift = -(nextLength - d.origLength) * 0.5;
        emit({
          ...cur,
          length: nextLength,
          cx: d.origCx + shift * ux,
          cy: d.origCy + shift * uy,
        });
      }
    };

    const handleWindowUp = (e: PointerEvent) => {
      if (dragRef.current && e.pointerId === dragRef.current.pointerId) {
        dragRef.current = null;
      }
    };

    window.addEventListener('pointermove', handleWindowMove);
    window.addEventListener('pointerup', handleWindowUp);
    window.addEventListener('pointercancel', handleWindowUp);
    return () => {
      window.removeEventListener('pointermove', handleWindowMove);
      window.removeEventListener('pointerup', handleWindowUp);
      window.removeEventListener('pointercancel', handleWindowUp);
    };
  }, []);

  if (!ruler.visible) return null;

  const startDrag = (mode: DragMode, e: React.PointerEvent) => {
    // Let stylus/pen draw straight along either ruler edge without dragging the ruler
    if (e.pointerType === 'pen') return;
    e.stopPropagation();
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const rect = rulerRef.current?.getBoundingClientRect();
    const centerScreenX = rect ? rect.left + rect.width * 0.5 : e.clientX;
    const centerScreenY = rect ? rect.top + rect.height * 0.5 : e.clientY;
    const startPointerAngleDeg =
      (Math.atan2(e.clientY - centerScreenY, e.clientX - centerScreenX) * 180) / Math.PI;

    dragRef.current = {
      mode,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origCx: ruler.cx,
      origCy: ruler.cy,
      origAngle: ruler.angleDeg,
      origLength: ruler.length,
      startPointerAngleDeg,
      centerScreenX,
      centerScreenY,
    };
  };

  const stopTouchForCanvasPan = (e: React.TouchEvent) => {
    if (!isStylusTouchEvent(e)) {
      e.stopPropagation();
    }
  };

  const ticks = Array.from({ length: Math.floor(ruler.length / 20) + 1 }, (_, i) => i * 20);

  return (
    <div
      ref={rulerRef}
      data-testid="canvas-ruler"
      style={{
        width: `${ruler.length}px`,
        height: '64px',
        left: `${ruler.cx - ruler.length / 2}px`,
        top: `${ruler.cy - 32}px`,
        transform: `rotate(${ruler.angleDeg}deg)`,
        transformOrigin: 'center center',
      }}
      className="lg-surface-strong pointer-events-none absolute z-40 flex select-none items-center justify-between rounded-[20px] px-4 text-[var(--sn-ink)]"
    >
      {/* Top & bottom millimeter/cm tick strips (pointer-events-none so stylus draws cleanly on edge) */}
      <div className="pointer-events-none absolute inset-x-4 top-0 flex justify-between">
        {ticks.map((t) => (
          <div
            key={`top_${t}`}
            className={`w-px ${t % 100 === 0 ? 'h-3.5 bg-[var(--sn-accent)]' : 'h-2 bg-[var(--sn-ink)]/25'}`}
          />
        ))}
      </div>
      <div className="pointer-events-none absolute inset-x-4 bottom-0 flex justify-between">
        {ticks.map((t) => (
          <div
            key={`bot_${t}`}
            className={`w-px ${t % 100 === 0 ? 'h-3.5 bg-[var(--sn-accent)]' : 'h-2 bg-[var(--sn-ink)]/25'}`}
          />
        ))}
      </div>

      {/* Left scalable circular end-cap handle */}
      <button
        type="button"
        data-testid="ruler-resize-left"
        data-no-canvas-touch="true"
        onPointerDown={(e) => startDrag('resize-left', e)}
        onTouchStart={stopTouchForCanvasPan}
        onTouchMove={stopTouchForCanvasPan}
        onTouchEnd={stopTouchForCanvasPan}
        title="Drag to resize ruler length"
        aria-label="Resize ruler left"
        style={{ touchAction: 'none' }}
        className="lg-orb pointer-events-auto absolute -left-2.5 top-1/2 h-5 w-5 -translate-y-1/2 cursor-ew-resize border-[var(--sn-accent)]/60 bg-[var(--sn-glass-strong)] hover:scale-110"
      >
        <span className="h-2 w-0.5 rounded-full bg-[var(--sn-accent)]" />
      </button>

      {/* Interactive central drag band */}
      <div
        data-no-canvas-touch="true"
        onPointerDown={(e) => startDrag('move', e)}
        onTouchStart={stopTouchForCanvasPan}
        onTouchMove={stopTouchForCanvasPan}
        onTouchEnd={stopTouchForCanvasPan}
        style={{ touchAction: 'none' }}
        className="pointer-events-auto mx-auto flex h-9 w-full cursor-grab items-center justify-between px-1 active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5">
          <span className="sn-tabular rounded-full bg-[var(--sn-surface-soft)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--sn-ink)]">
            {Math.round(((ruler.angleDeg % 360) + 360) % 360)}°
          </span>
          <span className="sn-tabular hidden rounded-full bg-[var(--sn-surface-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--sn-muted)] sm:inline">
            {Math.round(ruler.length)}px
          </span>
        </div>

        <span className="hidden font-mono text-[10px] uppercase tracking-wider text-[var(--sn-muted)] md:inline">
          Draw along edge · 15° snap
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="ruler-rotate-btn"
            data-no-canvas-touch="true"
            onPointerDown={(e) => startDrag('rotate', e)}
            onTouchStart={stopTouchForCanvasPan}
            onTouchMove={stopTouchForCanvasPan}
            onTouchEnd={stopTouchForCanvasPan}
            title="Drag to rotate (15° snap)"
            aria-label="Rotate ruler"
            style={{ touchAction: 'none' }}
            className="lg-orb h-7 w-7 cursor-grab text-[var(--sn-ink)] active:cursor-grabbing"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-no-canvas-touch="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={stopTouchForCanvasPan}
            onClick={() => onChange({ ...ruler, visible: false })}
            title="Close ruler"
            aria-label="Close ruler"
            className="lg-orb h-7 w-7 text-[var(--sn-muted)] hover:text-rose-500"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Right scalable circular end-cap handle */}
      <button
        type="button"
        data-testid="ruler-resize-right"
        data-no-canvas-touch="true"
        onPointerDown={(e) => startDrag('resize-right', e)}
        onTouchStart={stopTouchForCanvasPan}
        onTouchMove={stopTouchForCanvasPan}
        onTouchEnd={stopTouchForCanvasPan}
        title="Drag to resize ruler length"
        aria-label="Resize ruler right"
        style={{ touchAction: 'none' }}
        className="lg-orb pointer-events-auto absolute -right-2.5 top-1/2 h-5 w-5 -translate-y-1/2 cursor-ew-resize border-[var(--sn-accent)]/60 bg-[var(--sn-glass-strong)] hover:scale-110"
      >
        <span className="h-2 w-0.5 rounded-full bg-[var(--sn-accent)]" />
      </button>
    </div>
  );
}
