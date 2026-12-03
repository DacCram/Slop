import { useEffect, useRef, type RefObject } from 'react';

/**
 * Laser pointer for presenting and screen sharing: while it is on, the Pencil, a pen or the
 * mouse draws a glowing trail that fades within a second and is never saved. Fingers still
 * scroll and zoom the page. It sits above the stage and takes pen/mouse input in the capture
 * phase, so the page underneath never sees it (no ink, no selection).
 */

const FADE_MS = 900;
const PEN_TOUCH_GRACE_MS = 300;

interface TrailPoint {
  x: number;
  y: number;
  t: number;
  /** First point of a new trail (no segment from the previous point). */
  start: boolean;
}

export function LaserPointer({
  active,
  containerRef,
  color = '#FF3B30',
}: {
  active: boolean;
  containerRef: RefObject<HTMLElement | null>;
  color?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const host = containerRef.current;
    const canvas = canvasRef.current;
    if (!active || !host || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const points: TrailPoint[] = [];
    let raf = 0;
    let drawing = false;
    let lastStylusTouch = -Infinity;

    const resize = () => {
      const r = host.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(host);

    const frame = () => {
      raf = 0;
      const now = performance.now();
      while (points.length && now - points[0].t > FADE_MS) points.shift();
      const r = host.getBoundingClientRect();
      ctx.clearRect(0, 0, r.width, r.height);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        if (b.start) continue;
        const life = 1 - (now - b.t) / FADE_MS;
        if (life <= 0) continue;
        ctx.globalAlpha = life;
        ctx.strokeStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 12;
        ctx.lineWidth = 3 + 3 * life;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      // The live tip: a bright dot where the pen is.
      const tip = points[points.length - 1];
      if (drawing && tip) {
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 18;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      if (points.length || drawing) raf = window.requestAnimationFrame(frame);
    };
    const kick = () => {
      if (!raf) raf = window.requestAnimationFrame(frame);
    };
    const add = (clientX: number, clientY: number, start: boolean) => {
      const r = host.getBoundingClientRect();
      points.push({ x: clientX - r.left, y: clientY - r.top, t: performance.now(), start });
      kick();
    };

    // Controls (toolbars, buttons, fields) keep working while the laser is on.
    const isChrome = (target: EventTarget | null) =>
      target instanceof Element &&
      !!target.closest('button, input, textarea, select, [data-no-canvas-touch="true"], [data-popover-root="true"]');

    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (e.pointerType === 'pen' && performance.now() - lastStylusTouch < PEN_TOUCH_GRACE_MS) {
        e.stopPropagation();
        return;
      }
      if (e.type === 'pointerdown') {
        if (isChrome(e.target) || (e.pointerType === 'mouse' && e.button !== 0)) return;
        drawing = true;
        add(e.clientX, e.clientY, true);
      } else if (!drawing) {
        return;
      } else if (e.type === 'pointermove') {
        add(e.clientX, e.clientY, false);
      } else {
        drawing = false;
        kick();
      }
      e.stopPropagation();
      e.preventDefault();
    };

    const stylusTouches = (list: TouchList) => {
      const out: Touch[] = [];
      for (let i = 0; i < list.length; i++) {
        const t = list[i] as Touch & { touchType?: string };
        if (t.touchType === 'stylus') out.push(t);
      }
      return out;
    };
    const onTouch = (e: TouchEvent) => {
      const pens = stylusTouches(e.changedTouches);
      if (pens.length === 0) return;
      if (e.type === 'touchstart' && isChrome(e.target)) return;
      lastStylusTouch = performance.now();
      e.stopPropagation();
      e.preventDefault();
      const t = pens[0];
      if (e.type === 'touchstart') {
        drawing = true;
        add(t.clientX, t.clientY, true);
      } else if (e.type === 'touchmove') {
        if (drawing) add(t.clientX, t.clientY, false);
      } else {
        drawing = false;
        kick();
      }
    };

    const ptrTypes = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;
    const touchTypes = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const;
    for (const type of ptrTypes) host.addEventListener(type, onPointer, { capture: true, passive: false });
    for (const type of touchTypes) host.addEventListener(type, onTouch, { capture: true, passive: false });
    return () => {
      for (const type of ptrTypes) host.removeEventListener(type, onPointer, { capture: true });
      for (const type of touchTypes) host.removeEventListener(type, onTouch, { capture: true });
      ro?.disconnect();
      if (raf) window.cancelAnimationFrame(raf);
      const r = host.getBoundingClientRect();
      ctx.clearRect(0, 0, r.width, r.height);
    };
  }, [active, containerRef, color]);

  if (!active) return null;
  return (
    <canvas
      ref={canvasRef}
      data-testid="laser-pointer-layer"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[25]"
    />
  );
}
