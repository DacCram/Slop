import React, { useLayoutEffect, useRef, useState } from 'react';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
  accent: boolean;
}

interface LiquidIndicatorProps {
  /** The positioned container (add `sn-liquid-group` to it) holding the options. */
  containerRef: React.RefObject<HTMLElement>;
  /** Changes whenever the selected option changes (e.g. the active tab id). */
  activeKey: string | null | undefined;
}

/**
 * A drop of ink that flows to the selected option inside `containerRef` (the child marked
 * `data-seg-active="true"`). The edge facing the new option travels first and the trailing
 * edge follows, so the drop stretches towards its target and then settles, like liquid.
 * Takes the accent colour when the selected option is an `.lg-orb-accent` (the eraser).
 */
export function LiquidIndicator({ containerRef, activeKey }: LiquidIndicatorProps) {
  const [box, setBox] = useState<Box | null>(null);
  const prevRef = useRef<Box | null>(null);
  const [direction, setDirection] = useState<1 | -1 | 0>(0);
  // On first mount a child's layout effect runs before React attaches the parent's ref, so
  // the container may not be available yet: retry on the next frame.
  const [retry, setRetry] = useState(0);

  useLayoutEffect(() => {
    const root = containerRef.current;
    if (!root) {
      if (retry > 3) return;
      const id = window.requestAnimationFrame(() => setRetry((n) => n + 1));
      return () => window.cancelAnimationFrame(id);
    }
    const measure = () => {
      const active = root.querySelector<HTMLElement>('[data-seg-active="true"]');
      if (!active || active.offsetParent === null) {
        prevRef.current = null;
        setBox(null);
        return;
      }
      const next: Box = {
        left: active.offsetLeft,
        top: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
        accent: active.classList.contains('lg-orb-accent'),
      };
      const prev = prevRef.current;
      if (
        prev &&
        prev.left === next.left &&
        prev.top === next.top &&
        prev.width === next.width &&
        prev.height === next.height &&
        prev.accent === next.accent
      ) {
        return;
      }
      setDirection(prev ? (next.left > prev.left ? 1 : next.left < prev.left ? -1 : 0) : 0);
      prevRef.current = next;
      setBox(next);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [containerRef, activeKey, retry]);

  if (!box) return null;

  const lead = '240ms cubic-bezier(0.3, 0.9, 0.3, 1)';
  const trail = '460ms cubic-bezier(0.55, 0, 0.15, 1)';
  // Animate the left edge and the right edge separately so the drop stretches.
  const transition =
    direction === 0
      ? 'none'
      : direction > 0
        ? `left ${trail}, right ${lead}, top 300ms ease, bottom 300ms ease, background-color 300ms ease`
        : `left ${lead}, right ${trail}, top 300ms ease, bottom 300ms ease, background-color 300ms ease`;
  const parentWidth = containerRef.current?.scrollWidth ?? 0;
  const parentHeight = containerRef.current?.scrollHeight ?? 0;

  return (
    <span
      aria-hidden="true"
      data-accent={box.accent ? 'true' : undefined}
      className="sn-liquid-blob"
      style={{
        left: box.left,
        right: Math.max(0, parentWidth - box.left - box.width),
        top: box.top,
        bottom: Math.max(0, parentHeight - box.top - box.height),
        transition,
      }}
    />
  );
}
