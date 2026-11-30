import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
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

/** Zone styling mirrors the standard Again / Hard / Good / Easy buttons, including their hover. */
const ZONE_CLASS: Record<Rating, { zone: string; time: string }> = {
  1: { zone: 'border-rose-500/25 bg-rose-500/10 group-hover/zone:bg-rose-500/[0.22] group-hover/zone:border-rose-500/[0.5]', time: 'text-rose-700 dark:text-rose-300' },
  2: { zone: 'border-amber-500/25 bg-amber-500/10 group-hover/zone:bg-amber-500/[0.22] group-hover/zone:border-amber-500/[0.5]', time: 'text-amber-700 dark:text-amber-300' },
  3: { zone: 'border-sky-500/30 bg-sky-500/10 group-hover/zone:bg-sky-500/[0.22] group-hover/zone:border-sky-500/[0.55]', time: 'text-sky-700 dark:text-sky-300' },
  4: { zone: 'border-emerald-500/25 bg-emerald-500/10 group-hover/zone:bg-emerald-500/[0.22] group-hover/zone:border-emerald-500/[0.5]', time: 'text-emerald-700 dark:text-emerald-300' },
};

const STOPS: Rating[] = [1, 2, 3, 4];
/** Grades sit in the centre of four equal zones, so a tap on a label is exactly that grade. */
const EDGE = 12.5;
const SPAN = 75;
/** Movement (px) below which a press counts as a tap. */
const TAP_PX = 6;
/** A second tap within this many grade units of the pending pick confirms it. */
const CONFIRM_RADIUS = 0.35;
/** Taps this close to a whole grade (roughly its label) count as that preset and rate at once. */
const SNAP = 0.3;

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

export function describeGrade(g: number): string {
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
  /** Rate with a whole rating; grade is passed for an in-between pick. */
  onRate: (rating: Rating, grade?: number) => void;
  /** Grade to suggest (e.g. from a typed answer); shown as the starting pick. */
  initial?: Rating | null;
  /** Lets the host's Enter key confirm the current pick. */
  registerSubmit?: (submit: (() => void) | null) => void;
}

/**
 * Experimental FSRS grading capsule.
 *   - Tap Again / Hard / Good / Easy: rates instantly (as do keys 1 to 4).
 *   - In-between grades take two deliberate steps: tap between grades or slide to pick a point,
 *     then tap the same spot again, tap the Rate bubble, or press Enter.
 */
export function GradeScale({ labels, previewFor, onRate, initial, registerSubmit }: GradeScaleProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; id: number; moved: boolean } | null>(null);
  const lastStop = useRef<number>(0);
  const [live, setLive] = useState<number | null>(null);
  const [pending, setPending] = useState<number | null>(initial ?? null);
  const [pulse, setPulse] = useState(0);

  useEffect(() => {
    setPending(initial ?? null);
  }, [initial]);

  const shown = live ?? pending;
  const preview = useMemo(() => (shown !== null ? previewFor(shown) : ''), [previewFor, shown]);

  const commit = useCallback(
    (g: number) => {
      const r = nearestRating(g);
      haptic(r === 1 ? 'warning' : r === 4 ? 'success' : 'medium');
      onRate(r, isWholeGrade(g) ? undefined : clampGrade(g));
    },
    [onRate],
  );

  useEffect(() => {
    registerSubmit?.(pending !== null ? () => commit(pending) : null);
    return () => registerSubmit?.(null);
  }, [registerSubmit, pending, commit]);

  const gradeAt = useCallback((clientX: number, snap: boolean): number => {
    const el = trackRef.current;
    if (!el) return 3;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    const g = clampGrade(1 + ((pct - EDGE) / SPAN) * 3);
    const whole = Math.round(g);
    return Math.abs(g - whole) <= (snap ? SNAP : 0.06) ? whole : g;
  }, []);

  const track = (g: number) => {
    const whole = isWholeGrade(g) ? Math.round(g) : -1;
    if (whole !== lastStop.current) {
      lastStop.current = whole;
      if (whole > 0) haptic('selection');
    }
    setLive(g);
  };

  const pick = (g: number) => {
    setPending(g);
    setPulse((n) => n + 1);
    haptic('selection');
  };

  return (
    <div className="relative flex-1 min-w-0 select-none" data-testid="grade-scale">
      {/* Pick bubble: shows the grade and time; tapping it confirms */}
      <div
        className={cx(
          'absolute -top-11 z-20 -translate-x-1/2 transition-[left,opacity,transform] duration-150 ease-out',
          shown !== null ? 'opacity-100' : 'pointer-events-none opacity-0 translate-y-1',
        )}
        // Keep the bubble fully on screen at the Again/Easy ends
        style={{ left: `clamp(78px, ${gradeToPct(shown ?? 3)}%, calc(100% - 78px))` }}
      >
        <button
          type="button"
          key={pulse}
          data-testid="grade-scale-confirm"
          disabled={pending === null || live !== null}
          onClick={() => pending !== null && commit(pending)}
          className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 py-1 pl-3 pr-1 text-[11px] font-semibold text-white shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150 cursor-pointer disabled:cursor-default"
          style={{ background: colorFor(shown ?? 3, 0.92) }}
        >
          <span>{shown !== null ? describeGrade(shown) : ''}</span>
          <span className="font-mono opacity-85">{preview}</span>
          <span
            className={cx(
              'inline-flex h-6 items-center gap-1 rounded-full bg-black/25 px-2 text-[10px] font-bold uppercase tracking-wide transition-opacity',
              live !== null ? 'opacity-40' : 'opacity-100',
            )}
          >
            <Check className="h-3 w-3" />
            Rate
          </span>
        </button>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Grade this card. Tap a grade to rate it, or tap or slide between grades to pick a point and tap again to rate it."
        aria-valuemin={1}
        aria-valuemax={4}
        aria-valuenow={shown ?? 3}
        aria-valuetext={shown !== null ? `${describeGrade(shown)}, next review ${preview}` : 'No grade picked'}
        className="relative h-[60px] sm:h-16 w-full overflow-hidden rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_10px_30px_rgba(0,0,0,0.28)] backdrop-blur-xl touch-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          try {
            e.currentTarget.setPointerCapture?.(e.pointerId);
          } catch {
            /* synthetic or already-released pointer */
          }
          press.current = { x: e.clientX, id: e.pointerId, moved: false };
          lastStop.current = 0;
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p || p.id !== e.pointerId) return;
          if (!p.moved && Math.abs(e.clientX - p.x) <= TAP_PX) return;
          p.moved = true;
          track(gradeAt(e.clientX, false));
        }}
        onPointerUp={(e) => {
          const p = press.current;
          press.current = null;
          if (!p) return;
          setLive(null);
          if (p.moved) {
            pick(gradeAt(e.clientX, false));
            return;
          }
          const g = gradeAt(e.clientX, true);
          if (isWholeGrade(g)) {
            // Presets (Again / Hard / Good / Easy) rate with a single tap
            commit(g);
          } else if (pending !== null && Math.abs(g - pending) <= CONFIRM_RADIUS) {
            commit(pending);
          } else {
            pick(g);
          }
        }}
        onPointerCancel={() => {
          press.current = null;
          setLive(null);
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.5 : 0.1;
          const base = pending ?? 3;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            setPending(clampGrade(base - step));
          } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            setPending(clampGrade(base + step));
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            if (pending !== null) commit(pending);
            else setPending(3);
          } else if (e.key === 'Escape') {
            setPending(null);
          }
        }}
      >

        {/* Lens: glass pill marking the picked point */}
        {shown !== null && (
          <div
            aria-hidden
            className={cx(
              'pointer-events-none absolute top-1.5 bottom-1.5 w-[23%] -translate-x-1/2 rounded-full border backdrop-blur-md',
              live !== null ? '' : 'transition-[left,background,border-color] duration-200 ease-out',
            )}
            style={{
              left: `${gradeToPct(shown)}%`,
              background: colorFor(shown, 0.16),
              borderColor: colorFor(shown, 0.55),
              boxShadow: `inset 0 1px 0 rgba(255,255,255,0.22), 0 0 24px ${colorFor(shown, 0.25)}`,
            }}
          />
        )}

        {/* The four grades, styled like the standard grade buttons; the zone under the pointer lights up */}
        <div className="relative grid h-full grid-cols-4 gap-1 p-1">
          {STOPS.map((r) => {
            const near = shown !== null ? Math.max(0, 1 - Math.abs(shown - r) * 1.4) : 0;
            return (
              <div key={r} className="group/zone relative" data-testid={`grade-stop-${r}`}>
                <div
                  className={cx(
                    'flex h-full flex-col items-center justify-center rounded-full border leading-tight transition-colors duration-150',
                    ZONE_CLASS[r].zone,
                  )}
                >
                  <span className={cx('font-mono text-[12px] sm:text-[13px] font-bold tabular-nums', ZONE_CLASS[r].time)}>
                    {labels?.[r] ?? ''}
                  </span>
                  <span
                    className="mt-0.5 text-[11px] sm:text-xs font-semibold text-[var(--text-primary)] transition-opacity group-hover/zone:opacity-100"
                    style={{ opacity: 0.8 + near * 0.2 }}
                  >
                    {RATING_LABELS[r]}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
