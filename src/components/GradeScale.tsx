import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { Rating } from '../types';
import { clampGrade, isWholeGrade, nearestRating } from '../lib/fsrs';
import { RATING_LABELS } from '../lib/sm2';
import { haptic } from '../lib/haptics';
import { cx } from '../lib/util';

const STOP_TONE: Record<Rating, { dot: string; text: string; ring: string }> = {
  1: { dot: 'bg-rose-500', text: 'text-rose-500 dark:text-rose-300', ring: 'ring-rose-500/50' },
  2: { dot: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-300', ring: 'ring-amber-500/50' },
  3: { dot: 'bg-sky-500', text: 'text-sky-600 dark:text-sky-300', ring: 'ring-sky-500/50' },
  4: { dot: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-300', ring: 'ring-emerald-500/50' },
};

/** Within this distance of a whole grade the thumb snaps onto the stop (magnetic detents). */
const SNAP = 0.08;

export interface GradeScaleProps {
  /** Interval labels for the four standard stops (Again/Hard/Good/Easy). */
  labels: Record<Rating, string> | null;
  /** Interval preview for any grade on the scale. */
  previewFor: (grade: number) => string;
  /** Rate with a whole rating; grade is passed when the user picked an in-between value. */
  onRate: (rating: Rating, grade?: number) => void;
  /** Where the thumb starts (e.g. the type-in suggestion). Defaults to Good. */
  initial?: Rating | null;
  /** Registers a submit function so the host's Enter key can rate the current slider value. */
  registerSubmit?: (submit: (() => void) | null) => void;
}

function gradeToPct(g: number): number {
  return ((g - 1) / 3) * 100;
}

function describeGrade(g: number): string {
  if (isWholeGrade(g)) return RATING_LABELS[nearestRating(g)];
  const lo = Math.floor(g) as Rating;
  const hi = Math.ceil(g) as Rating;
  return `${RATING_LABELS[lo]} to ${RATING_LABELS[hi]}`;
}

/**
 * Experimental FSRS grading scale. The four classic grades are stops on the track (tap to rate
 * instantly, keys 1 to 4 still work); dragging the thumb between stops picks a custom grade that
 * is submitted with the round check button or Enter.
 */
export function GradeScale({ labels, previewFor, onRate, initial, registerSubmit }: GradeScaleProps) {
  const [value, setValue] = useState<number>(initial ?? 3);
  const [dragging, setDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const lastHapticStop = useRef<number>(Math.round(initial ?? 3));

  useEffect(() => {
    setValue(initial ?? 3);
  }, [initial]);

  const custom = !isWholeGrade(value);
  const preview = useMemo(() => previewFor(value), [previewFor, value]);
  const nearest = nearestRating(value);

  const submit = useCallback(() => {
    haptic(nearest === 1 ? 'warning' : nearest === 4 ? 'success' : 'medium');
    onRate(nearest, custom ? clampGrade(value) : undefined);
  }, [custom, nearest, onRate, value]);

  useEffect(() => {
    registerSubmit?.(submit);
    return () => registerSubmit?.(null);
  }, [registerSubmit, submit]);

  const setFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    let g = clampGrade(1 + pct * 3);
    const whole = Math.round(g);
    if (Math.abs(g - whole) <= SNAP) g = whole;
    if (isWholeGrade(g) && lastHapticStop.current !== whole) {
      lastHapticStop.current = whole;
      haptic('selection');
    } else if (!isWholeGrade(g)) {
      lastHapticStop.current = -1;
    }
    setValue(g);
  };

  return (
    <div className="flex-1 min-w-0 select-none" data-testid="grade-scale">
      {/* Readout */}
      <div className="mb-0.5 flex h-6 items-center justify-center gap-1.5 text-[11px] leading-none">
        <span className={cx('font-semibold', STOP_TONE[nearest].text)}>{describeGrade(value)}</span>
        {custom && (
          <span className="font-mono tabular-nums text-[var(--text-secondary)]">{value.toFixed(1)}</span>
        )}
        <span className="font-mono tabular-nums text-[var(--text-tertiary)]">· {preview}</span>
        {custom && (
          <button
            type="button"
            onClick={submit}
            data-testid="grade-scale-submit"
            title="Rate this custom grade (Enter)"
            className="menu-item-interactive ml-1 inline-flex h-6 items-center gap-1 rounded-full bg-[var(--accent)] pl-1 pr-2.5 text-[11px] font-bold text-[var(--accent-foreground)] shadow-md transition active:scale-95 cursor-pointer"
          >
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white/25">
              <Check className="h-2.5 w-2.5" />
            </span>
            Rate
          </button>
        )}
      </div>

      {/* Track */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Grade how well you recalled this card"
        aria-valuemin={1}
        aria-valuemax={4}
        aria-valuenow={value}
        aria-valuetext={`${describeGrade(value)}${custom ? ` ${value.toFixed(1)}` : ''}, next review ${preview}`}
        className="relative mx-3 h-9 cursor-pointer touch-none outline-none focus-visible:[&>.grade-thumb]:ring-2 focus-visible:[&>.grade-thumb]:ring-[var(--accent)]"
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          setDragging(true);
          setFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (dragging) setFromClientX(e.clientX);
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.5 : 0.1;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            setValue((v) => clampGrade(v - step));
          } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            setValue((v) => clampGrade(v + step));
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            submit();
          }
        }}
      >
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-gradient-to-r from-rose-500/70 via-amber-400/70 via-40% to-emerald-500/70 opacity-80" />
        {([1, 2, 3, 4] as Rating[]).map((r) => (
          <span
            key={r}
            aria-hidden
            className={cx(
              'absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--surface-card)]',
              STOP_TONE[r].dot,
            )}
            style={{ left: `${gradeToPct(r)}%` }}
          />
        ))}
        <span
          aria-hidden
          className={cx(
            'grade-thumb absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40 bg-white/90 dark:bg-white/85 shadow-[0_4px_14px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-md ring-4',
            STOP_TONE[nearest].ring,
            dragging ? 'scale-110' : 'transition-[left] duration-150 ease-out',
          )}
          style={{ left: `${gradeToPct(value)}%` }}
        />
      </div>

      {/* Stops: tap to rate instantly (same as keys 1 to 4) */}
      <div className="relative mx-3 mt-0.5 h-9">
        {([1, 2, 3, 4] as Rating[]).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => {
              haptic(r === 1 ? 'warning' : r === 4 ? 'success' : 'medium');
              onRate(r);
            }}
            title={`${RATING_LABELS[r]} (${r})`}
            className={cx(
              'menu-item-interactive absolute top-0 flex -translate-x-1/2 flex-col items-center rounded-full px-1.5 py-0.5 leading-tight transition hover:bg-[var(--surface-subtle)] cursor-pointer',
              r === 1 && 'translate-x-[-30%]',
              r === 4 && 'translate-x-[-70%]',
            )}
            style={{ left: `${gradeToPct(r)}%` }}
          >
            <span className={cx('text-[11px] font-bold', STOP_TONE[r].text)}>{RATING_LABELS[r]}</span>
            <span className="font-mono text-[10px] tabular-nums text-[var(--text-tertiary)]">
              {labels?.[r] ?? ''}
              <span className="hidden sm:inline opacity-70"> · {r}</span>
            </span>
          </button>
        ))}
      </div>

    </div>
  );
}
