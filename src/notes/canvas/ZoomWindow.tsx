import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Minus, MoveRight, Plus, X } from 'lucide-react';
import { StrokePointSmoother } from '../ink/filter';
import { computeStrokeBBox } from '../ink/geometry';
import { drawStroke } from '../ink/renderer';
import type { InkPoint, InkStroke, PenTool } from '../ink/types';

interface ZoomWindowProps {
  open: boolean;
  pageStrokes: InkStroke[];
  targetX: number;
  targetY: number;
  marginLeft: number;
  lineHeight: number;
  activeTool: 'pen' | 'highlighter';
  activeColor: string;
  activeSize: number;
  darkPaper: boolean;
  onMoveTarget: (x: number, y: number) => void;
  onCommitStroke: (stroke: InkStroke) => void;
  onClose: () => void;
}

export function ZoomWindow({
  open,
  pageStrokes,
  targetX,
  targetY,
  marginLeft,
  lineHeight,
  activeTool,
  activeColor,
  activeSize,
  darkPaper,
  onMoveTarget,
  onCommitStroke,
  onClose,
}: ZoomWindowProps) {
  const [zoomFactor, setZoomFactor] = useState<number>(2.5);
  const [boxWidth, setBoxWidth] = useState<number>(760);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const smootherRef = useRef(new StrokePointSmoother());
  const livePtsRef = useRef<InkPoint[]>([]);
  const drawingIdRef = useRef<number | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const maxRawWorldXRef = useRef<number>(targetX);

  const boxHeight = 152;
  const worldSpanW = boxWidth / zoomFactor;
  const worldSpanH = boxHeight / zoomFactor;
  const highlighterOpacity = darkPaper ? 0.48 : 0.52;

  useEffect(() => {
    if (!open || !containerRef.current) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 120) {
          setBoxWidth(Math.round(entry.contentRect.width));
        }
      }
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [open]);

  const renderWindowStrokes = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(boxWidth * dpr);
    c.height = Math.round(boxHeight * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = darkPaper ? '#1A1A19' : '#FDFCF9';
    ctx.fillRect(0, 0, boxWidth, boxHeight);

    // Baseline guide
    ctx.strokeStyle = darkPaper ? 'rgba(245,243,238,0.14)' : 'rgba(20,20,19,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, boxHeight * 0.72);
    ctx.lineTo(boxWidth, boxHeight * 0.72);
    ctx.stroke();

    // Auto-advance trigger zone on right
    ctx.fillStyle = 'rgba(217, 119, 87, 0.11)';
    ctx.fillRect(boxWidth * 0.82, 0, boxWidth * 0.18, boxHeight);

    ctx.save();
    ctx.scale(zoomFactor, zoomFactor);
    ctx.translate(-targetX, -targetY);
    for (const s of pageStrokes) {
      if (
        s.bbox.maxX >= targetX &&
        s.bbox.minX <= targetX + worldSpanW &&
        s.bbox.maxY >= targetY &&
        s.bbox.minY <= targetY + worldSpanH
      ) {
        if (s.tool === 'highlighter') {
          ctx.save();
          ctx.globalAlpha = highlighterOpacity;
          ctx.globalCompositeOperation = darkPaper ? 'screen' : 'multiply';
          drawStroke(ctx, s, { darkPaper });
          ctx.restore();
        } else {
          drawStroke(ctx, s, { darkPaper });
        }
      }
    }
    ctx.restore();
  }, [
    pageStrokes,
    targetX,
    targetY,
    zoomFactor,
    darkPaper,
    worldSpanW,
    worldSpanH,
    boxWidth,
    highlighterOpacity,
  ]);

  useEffect(() => {
    if (open) renderWindowStrokes();
  }, [open, renderWindowStrokes]);

  const toWorldPoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = liveCanvasRef.current!.getBoundingClientRect();
    const localX = ((clientX - rect.left) / Math.max(1, rect.width)) * boxWidth;
    const localY = ((clientY - rect.top) / Math.max(1, rect.height)) * boxHeight;
    return {
      x: targetX + localX / zoomFactor,
      y: targetY + localY / zoomFactor,
    };
  };

  const drawLive = () => {
    const c = liveCanvasRef.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(boxWidth * dpr);
    const ph = Math.round(boxHeight * dpr);
    if (c.width !== pw) c.width = pw;
    if (c.height !== ph) c.height = ph;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    if (livePtsRef.current.length > 0) {
      ctx.setTransform(
        dpr * zoomFactor,
        0,
        0,
        dpr * zoomFactor,
        -targetX * dpr * zoomFactor,
        -targetY * dpr * zoomFactor,
      );
      if (activeTool === 'highlighter') {
        ctx.save();
        ctx.globalAlpha = highlighterOpacity;
        ctx.globalCompositeOperation = darkPaper ? 'screen' : 'multiply';
      }
      drawStroke(
        ctx,
        {
          id: 'zw-live',
          tool: activeTool as PenTool,
          color: activeColor,
          size: activeSize,
          opacity: 1,
          points: livePtsRef.current,
          createdAt: 0,
          bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
        },
        { darkPaper },
      );
      if (activeTool === 'highlighter') ctx.restore();
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore synthetic or ended pointer */
    }
    drawingIdRef.current = e.pointerId;
    smootherRef.current.reset();
    livePtsRef.current = [];
    const pt = toWorldPoint(e.clientX, e.clientY);
    maxRawWorldXRef.current = pt.x;
    const f = smootherRef.current.push(
      {
        x: pt.x,
        y: pt.y,
        pressure: e.pressure || 0.5,
        tiltX: e.tiltX || 0,
        tiltY: e.tiltY || 0,
        t: e.timeStamp || performance.now(),
        pointerType: e.pointerType,
      },
      true,
    );
    if (f) livePtsRef.current.push(f);
    drawLive();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawingIdRef.current !== e.pointerId) return;
    const pt = toWorldPoint(e.clientX, e.clientY);
    if (pt.x > maxRawWorldXRef.current) maxRawWorldXRef.current = pt.x;
    const f = smootherRef.current.push({
      x: pt.x,
      y: pt.y,
      pressure: e.pressure || 0.5,
      tiltX: e.tiltX || 0,
      tiltY: e.tiltY || 0,
      t: e.timeStamp || performance.now(),
      pointerType: e.pointerType,
    });
    if (f) {
      livePtsRef.current.push(f);
      drawLive();
      if (advanceTimerRef.current) window.clearTimeout(advanceTimerRef.current);
      if (maxRawWorldXRef.current > targetX + worldSpanW * 0.78) {
        advanceTimerRef.current = window.setTimeout(() => {
          onMoveTarget(targetX + worldSpanW * 0.65, targetY);
        }, 500);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawingIdRef.current !== e.pointerId) return;
    drawingIdRef.current = null;
    if (advanceTimerRef.current) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    const pts = livePtsRef.current;
    livePtsRef.current = [];
    const lc = liveCanvasRef.current;
    if (lc) {
      const ctx = lc.getContext('2d');
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, lc.width, lc.height);
      }
    }
    if (pts.length > 0) {
      const stroke: InkStroke = {
        id: `stk_zw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        tool: activeTool as PenTool,
        color: activeColor,
        size: activeSize,
        opacity: 1,
        points: pts,
        createdAt: Date.now(),
        bbox: computeStrokeBBox(pts, Math.max(4, activeSize)),
      };
      onCommitStroke(stroke);

      // Auto-advance when writing reaches right 22% margin
      const rightEdge = Math.max(maxRawWorldXRef.current, ...pts.map((p) => p.x));
      if (rightEdge > targetX + worldSpanW * 0.78) {
        onMoveTarget(targetX + worldSpanW * 0.65, targetY);
      }
    }
  };

  if (!open) return null;

  return (
    <div
      data-testid="zoom-window"
      data-target-x={Math.round(targetX)}
      data-target-y={Math.round(targetY)}
      className="lg-surface-strong fixed bottom-24 left-1/2 z-40 w-[min(94vw,760px)] -translate-x-1/2 rounded-[28px] p-3 text-[var(--sn-ink)]"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-muted)]">
            Zoom Box
          </span>
          <span className="sn-tabular rounded-full bg-[var(--sn-accent-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--sn-accent)]">
            {Math.round(zoomFactor * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoomFactor((z) => Math.max(1.5, z - 0.5))}
            aria-label="Zoom box out"
            className="lg-orb h-7 w-7 text-[var(--sn-ink)]"
          >
            <Minus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setZoomFactor((z) => Math.min(4.5, z + 0.5))}
            aria-label="Zoom box in"
            className="lg-orb h-7 w-7 text-[var(--sn-ink)]"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onMoveTarget(targetX + worldSpanW * 0.65, targetY)}
            className="lg-pill inline-flex items-center gap-1 px-3 py-1 text-[11px] font-medium text-[var(--sn-ink)] hover:bg-[var(--sn-glass-bg-hover)]"
          >
            Advance <MoveRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => onMoveTarget(marginLeft, targetY + lineHeight)}
            className="lg-pill inline-flex items-center gap-1 px-3 py-1 text-[11px] font-medium text-[var(--sn-ink)] hover:bg-[var(--sn-glass-bg-hover)]"
          >
            Next Line <CornerDownLeft className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="lg-orb h-7 w-7 text-[var(--sn-muted)]"
            aria-label="Close Zoom Window"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative h-[152px] w-full overflow-hidden rounded-[20px] border border-[var(--sn-glass-border)]"
      >
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: '152px' }}
          className="block"
        />
        <canvas
          ref={liveCanvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          style={{ width: '100%', height: '152px', touchAction: 'none' }}
          className="absolute inset-0 block"
        />
      </div>
    </div>
  );
}
