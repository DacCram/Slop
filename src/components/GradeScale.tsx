import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Rating } from '../types';
import { clampGrade, isWholeGrade, nearestRating } from '../lib/fsrs';
import { RATING_LABELS } from '../lib/sm2';
import { haptic } from '../lib/haptics';
import { cx } from '../lib/util';

/** Grade colours (rose, amber, sky, emerald) as RGB so in-between grades can blend smoothly. */
const STOP_RGB: Record<Rating, [number, number, number]> = {
  1: [244, 63, 94],
  2: [245, 158, 11],
  3: [56, 189, 248],
  4: [16, 185, 129],
};

const STOPS: Rating[] = [1, 2, 3, 4];
/** Stops sit in the centre of four equal zones, so a tap on a label is exactly that grade. */
const EDGE = 12.5;
const SPAN = 75;
/** Vertical drag distance (px) that cancels a slide without rating. */
const CANCEL_PX = 56;
/** Movement (px) below which a press counts as a tap on a preset. */
const TAP_PX = 6;

function gradeToPct(g: number): number {
  return EDGE + ((g - 1) / 3) * SPAN;
}

function colorFor(g: number, alpha = 1): string {
  const lo = Math.max(1, Math.min(4, Math.floor(g))) as Rating;
  const hi = Math.max(1, Math.min(4, Math.ceil(g))) as Rating;
  const w = g - lo;
  const a = STOP_RGB[lo];
  const b = STOP_RGB[hi];
  const mix = a.map((v, i) => Math.round(v + (b[i] - v) * w));
  return `rgba(${mix[0]}, ${mix[1]}, ${mix[2]}, ${alpha})`;
}

function describeGrade(g: number): string {
  if (isWholeGrade(g)) return RATING_LABELS[nearestRating(g)];
  const lo = Math.floor(g) as Rating;
  const w = g - lo;
  const name = RATING_LABELS[w < 0.5 ? lo : ((lo + 1) as Rating)];
  return w < 0.5 ? `${name}+` : `${name}−`;
}

export interface GradeScaleProps {
  /** Interval labels for the four standard grades (Again/Hard/Good/Easy). */
  labels: Record<Rating, string> | null;
  /** Interval preview for any grade on the scale. */
  previewFor: (grade: number) => string;
  /** Rate with a whole rating; grade is passed when the user released between two grades. */
  onRate: (rating: Rating, grade?: number) => void;
  /** Grade to highlight as a suggestion (e.g. from a typed answer). */
  initial?: Rating | null;
  /** Kept for API compatibility; the scale rates on release so there is nothing pending. */
  registerSubmit?: (submit: (() => void) | null) => void;
}

/**
 * Experimental FSRS grading capsule.
 * - Tap a grade: rates it instantly (keys 1 to 4 still work).
 * - Press, slide and release: rates the exact in-between grade in one motion.
 * - Slide away vertically before releasing to cancel.
 */
export function GradeScale({ labels, previewFor, onRate, initial, registerSubmit }: GradeScaleProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  const lastStop = useRef<number>(0);
  const [value, setValue] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [focusValue, setFocusValue] = useState<number>(initial ?? 3);

  useEffect(() => {
    registerSubmit?.(null);
  }, [registerSubmit]);

  const active = value !== null;
  const shown = value ?? focusValue;
  const preview = useMemo(() => (active ? previewFor(shown) : ''), [active, previewFor, shown]);

  const gradeAt = useCallback((clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 3;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    const g = 1 + ((pct - EDGE) / SPAN) * 3;
    const clamped = clampGrade(g);
    const whole = Math.round(clamped);
    return Math.abs(clamped - whole) <= 0.08 ? whole : clamped;
  }, []);

  const commit = useCallback(
    (g: number) => {
      const r = nearestRating(g);
      haptic(r === 1 ? 'warning' : r === 4 ? 'success' : 'medium');
      onRate(r, isWholeGrade(g) ? undefined : clampGrade(g));
    },
    [onRate],
  );

  const track = (g: number) => {
    const whole = isWholeGrade(g) ? Math.round(g) : -1;
    if (whole !== lastStop.current) {
      lastStop.current = whole;
      if (whole > 0) haptic('selection');
    }
    setValue(g);
  };

  return (
    <div className="relative flex-1 min-w-0 select-none" data-testid="grade-scale">
      {/* Floating readout while sliding */}
      <div
        aria-hidden
        className={cx(
          'pointer-events-none absolute -top-9 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/15 px-3 py-1 text-[11px] font-semibold text-white shadow-lg backdrop-blur-xl transition-opacity duration-150',
          active && !cancelling ? 'opacity-100' : 'opacity-0',
        )}
        style={{ left: `${gradeToPct(shown)}%`, background: colorFor(shown, 0.85) }}
      >
        {describeGrade(shown)} <span className="font-mono opacity-85">· {preview}</span>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Grade this card. Tap a grade, or slide and release for an in-between grade."
        aria-valuemin={1}
        aria-valuemax={4}
        aria-valuenow={shown}
        aria-valuetext={describeGrade(shown)}
        className={cx(
          'relative h-[58px] sm:h-16 w-full overflow-hidden rounded-full border border-white/10 bg-[var(--surface-card)] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_8px_24px_rgba(0,0,0,0.25)] backdrop-blur-xl touch-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
          cancelling && 'opacity-60',
        )}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          try {
            e.currentTarget.setPointerCapture?.(e.pointerId);
          } catch {
            /* synthetic or already-released pointer: carry on without capture */
          }
          press.current = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
          lastStop.current = 0;
          setCancelling(false);
          track(gradeAt(e.clientX));
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p || p.id !== e.pointerId) return;
          if (Math.abs(e.clientX - p.x) > TAP_PX) p.moved = true;
          setCancelling(Math.abs(e.clientY - p.y) > CANCEL_PX);
          track(gradeAt(e.clientX));
        }}
        onPointerUp={(e) => {
          const p = press.current;
          press.current = null;
          if (!p) return;
          const g = gradeAt(e.clientX);
          const cancelled = Math.abs(e.clientY - p.y) > CANCEL_PX;
          setValue(null);
          setCancelling(false);
          if (cancelled) return;
          // A tap always picks the preset under the finger; a slide keeps the exact value.
          commit(p.moved ? g : Math.round(g));
        }}
        onPointerCancel={() => {
          press.current = null;
          setValue(null);
          setCancelling(false);
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.5 : 0.1;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            setFocusValue((v) => clampGrade(v - step));
          } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            setFocusValue((v) => clampGrade(v + step));
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            commit(focusValue);
          }
        }}
      >
        {/* Soft colour wash that follows the finger */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 transition-[background] duration-150"
          style={{
            background: active
              ? `radial-gradient(120px 80px at ${gradeToPct(shown)}% 50%, ${colorFor(shown, 0.35)}, transparent 70%)`
              : `linear-gradient(90deg, ${colorFor(1, 0.08)}, ${colorFor(2, 0.06)} 37%, ${colorFor(3, 0.06)} 63%, ${colorFor(4, 0.08)})`,
          }}
        />

        {/* Lens: a glass capsule that slides between the four grades */}
        <div
          aria-hidden
          className={cx(
            'pointer-events-none absolute top-1 bottom-1 w-[24%] -translate-x-1/2 rounded-full border border-white/20 bg-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] backdrop-blur-md',
            active ? 'opacity-100' : 'opacity-0',
            press.current?.moved ? '' : 'transition-[left,opacity] duration-150 ease-out',
          )}
          style={{ left: `${gradeToPct(shown)}%`, boxShadow: `0 0 0 1px ${colorFor(shown, 0.45)} inset` }}
        />

        {/* The four grades, each a quarter of the capsule */}
        <div className="relative grid h-full grid-cols-4">
          {STOPS.map((r) => {
            const near = active ? Math.max(0, 1 - Math.abs(shown - r)) : initial === r ? 0.6 : 0;
            return (
              <div key={r} className="flex flex-col items-center justify-center leading-tight" data-testid={`grade-stop-${r}`}>
                <span
                  className="font-mono text-[12px] sm:text-[13px] font-bold tabular-nums transition-colors"
                  style={{ color: colorFor(r, 0.55 + near * 0.45) }}
                >
                  {labels?.[r] ?? ''}
                </span>
                <span className="mt-0.5 text-[11px] sm:text-xs font-semibold text-[var(--text-primary)]" style={{ opacity: 0.6 + near * 0.4 }}>
                  {RATING_LABELS[r]}
                  <span className="hidden sm:inline font-mono text-[9px] text-[var(--text-tertiary)]"> {r}</span>
                </span>
              </div>
            );
          })}
        </div>

        {/* Thin progress line along the bottom edge marking the exact grade */}
        <div
          aria-hidden
          className={cx('pointer-events-none absolute bottom-[3px] h-[3px] w-6 -translate-x-1/2 rounded-full', active ? 'opacity-100' : 'opacity-0')}
          style={{ left: `${gradeToPct(shown)}%`, background: colorFor(shown) }}
        />
      </div>
    </div>
  );
}
