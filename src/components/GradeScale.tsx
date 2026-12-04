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

/** Interval text uses the same shades as the standard Again / Hard / Good / Easy buttons. */
const TIME_CLASS: Record<Rating, string> = {
  1: 'text-rose-700 dark:text-rose-300',
  2: 'text-amber-700 dark:text-amber-300',
  3: 'text-sky-700 dark:text-sky-300',
  4: 'text-emerald-700 dark:text-emerald-300',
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
/**
 * Half-width (in grade units of track) of the flat "detent" around each whole grade while
 * hovering or dragging. Between detents the remaining track is stretched linearly so the grade,
 * and with it the time, changes continuously: no jump where a detent starts.
 */
const DETENT = 0.06;
/**
 * Fine scrubbing (touch/pen): sliding the finger up away from the track slows the pick down,
 * like scrubbing a video on iOS. Distance in px above the track -> speed.
 */
export function scrubSpeed(dyAbove: number): number {
  if (dyAbove > 110) return 0.25;
  if (dyAbove > 45) return 0.5;
  return 1;
}

/** Raw linear grade under a position (percent of track width), before any detent. */
function rawGradeAt(pct: number): number {
  return Math.min(4, Math.max(1, 1 + ((pct - EDGE) / SPAN) * 3));
}

/** Position on the track -> grade, with continuous detents at the four whole grades. */
export function pctToGrade(pct: number): number {
  const raw = rawGradeAt(pct);
  const lo = Math.floor(raw);
  if (lo >= 4) return 4;
  const d = raw - lo;
  if (d <= DETENT) return lo;
  if (d >= 1 - DETENT) return lo + 1;
  return clampGrade(lo + (d - DETENT) / (1 - 2 * DETENT));
}

/** Inverse of pctToGrade: where a grade sits on the track (whole grades sit on their label). */
export function gradeToPct(g: number): number {
  const lo = Math.floor(g);
  const d = g - lo;
  const raw = d < 0.005 ? lo : lo + DETENT + d * (1 - 2 * DETENT);
  return EDGE + ((raw - 1) / 3) * SPAN;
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

/** Calendar hint for a due moment: weekday within a week ("Mon"), otherwise a date ("12 Jan"). */
export function dueDayHint(due: number | null | undefined, now: number = Date.now()): string {
  if (!due || due - now < 20 * 3_600_000) return '';
  const d = new Date(due);
  const startOf = (t: number) => {
    const x = new Date(t);
    x.setHours(0, 0, 0, 0);
    return x.getTime();
  };
  const days = Math.round((startOf(due) - startOf(now)) / 86_400_000);
  if (days === 1) return 'Tmrw';
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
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
  /** Optional exact due moment for a grade, shown as a weekday/date next to the time. */
  dueFor?: (grade: number) => number | null;
  /** Rate with a whole rating; grade is passed for an in-between pick. */
  onRate: (rating: Rating, grade?: number) => void;
  /** Grade to suggest (e.g. from a typed answer); shown as the starting pick. */
  initial?: Rating | null;
  /** Lets the host's Enter key confirm the current pick. */
  registerSubmit?: (submit: (() => void) | null) => void;
}

/**
 * Experimental FSRS grading capsule.
 *   - Mouse: hovering shows the grade and next-review time under the pointer; one click rates it.
 *   - Touch: tap Again / Hard / Good / Easy to rate instantly. In-between grades take two steps:
 *     tap or slide to pick a point (its time shows), then tap the same spot again or the Rate bubble.
 *   - Keys 1 to 4 rate instantly; arrows adjust a pick and Enter rates it.
 */
export function GradeScale({ labels, previewFor, dueFor, onRate, initial, registerSubmit }: GradeScaleProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const press = useRef<{
    x: number;
    id: number;
    moved: boolean;
    /** Fine-scrub state: position (pct) and pointer x where the current speed took over. */
    anchorX: number;
    anchorPct: number;
    speed: number;
    pct: number;
  } | null>(null);
  const [scrub, setScrub] = useState(1);
  const lastStop = useRef<number>(0);
  const [live, setLive] = useState<number | null>(null);
  const [pending, setPending] = useState<number | null>(initial ?? null);
  const [pulse, setPulse] = useState(0);
  /** Grade under a hovering mouse (no button pressed). */
  const [hover, setHover] = useState<number | null>(null);
  /** After Escape, the hover preview stays hidden until the pointer leaves or presses again. */
  const hoverMuted = useRef(false);

  useEffect(() => {
    setPending(initial ?? null);
  }, [initial]);

  const shown = live ?? hover ?? pending;
  const preview = useMemo(() => (shown !== null ? previewFor(shown) : ''), [previewFor, shown]);
  const dueHint = useMemo(() => (shown !== null && dueFor ? dueDayHint(dueFor(shown)) : ''), [dueFor, shown]);

  // Light "ratchet" while dragging: one tick each time the preview crosses into a new whole day
  const lastDayTick = useRef<number | null>(null);
  useEffect(() => {
    if (live === null || !dueFor) {
      lastDayTick.current = null;
      return;
    }
    const due = dueFor(live);
    const day = due ? Math.floor((due - Date.now()) / 86_400_000) : 0;
    if (lastDayTick.current !== null && day !== lastDayTick.current && day >= 1) haptic('selection');
    lastDayTick.current = day;
  }, [live, dueFor]);

  // The Rate bubble overlaps the card's memory line on phones; fade that line while a pick is open
  const picking = live !== null || pending !== null;
  useEffect(() => {
    if (!picking) return;
    const root = document.documentElement;
    root.setAttribute('data-grade-picking', '');
    return () => root.removeAttribute('data-grade-picking');
  }, [picking]);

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

  // Escape cancels whatever is in progress: the hover preview, a pick, or a drag
  useEffect(() => {
    if (hover === null && pending === null && live === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      press.current = null;
      hoverMuted.current = true;
      setHover(null);
      setLive(null);
      setPending(null);
      trackRef.current?.style.setProperty('--glow-o', '0');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [hover, pending, live]);

  const pctAt = useCallback((clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 50;
    const rect = el.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * 100;
  }, []);

  const gradeAt = useCallback((clientX: number, snap: boolean): number => {
    if (!trackRef.current) return 3;
    const pct = pctAt(clientX);
    if (snap) {
      // Taps: generous target around each label so a preset is easy to hit
      const raw = rawGradeAt(pct);
      const whole = Math.round(raw);
      if (Math.abs(raw - whole) <= SNAP) return whole;
    }
    return pctToGrade(pct);
  }, [pctAt]);

  const track = (g: number) => {
    const whole = isWholeGrade(g) ? Math.round(g) : -1;
    if (whole !== lastStop.current) {
      lastStop.current = whole;
      if (whole > 0) haptic('selection');
    }
    setLive(g);
  };

  /** Moves the hover light to the pointer, tinted with the grade colour underneath. */
  const glowAt = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const g = rawGradeAt((x / rect.width) * 100);
    el.style.setProperty('--glow-x', `${x.toFixed(1)}px`);
    el.style.setProperty('--glow-c', colorFor(g, 0.42));
    el.style.setProperty('--glow-o', '1');
  };
  const glowOff = () => trackRef.current?.style.setProperty('--glow-o', '0');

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
          disabled={pending === null || live !== null || hover !== null}
          onClick={() => pending !== null && commit(pending)}
          className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 py-1 pl-3 pr-1 text-[11px] font-semibold text-white shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150 cursor-pointer disabled:cursor-default"
          style={{ background: colorFor(shown ?? 3, 0.92) }}
        >
          <span>{shown !== null ? describeGrade(shown) : ''}</span>
          {live !== null && scrub < 1 && (
            <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide">
              {scrub === 0.5 ? 'Fine' : 'Finer'}
            </span>
          )}
          <span className="font-mono tabular-nums opacity-85">{preview}</span>
          {dueHint && <span className="opacity-70 font-medium">· {dueHint}</span>}
          <span
            className={cx(
              'inline-flex h-6 items-center gap-1 rounded-full bg-black/25 px-2 text-[10px] font-bold uppercase tracking-wide transition-opacity',
              live !== null ? 'opacity-40' : 'opacity-100',
            )}
          >
            <Check className="h-3 w-3" />
            {hover !== null ? 'Click' : 'Rate'}
          </span>
        </button>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Grade this card. Click anywhere to rate with the time shown, or on touch tap a grade, or tap between grades and tap again to rate. While dragging, slide your finger up for finer control."
        aria-valuemin={1}
        aria-valuemax={4}
        aria-valuenow={shown ?? 3}
        aria-valuetext={shown !== null ? `${describeGrade(shown)}, next review ${preview}${dueHint ? ` (${dueHint})` : ''}` : 'No grade picked'}
        className="relative h-[60px] sm:h-16 w-full overflow-hidden rounded-full border border-white/10 bg-[var(--surface-card)] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_10px_30px_rgba(0,0,0,0.28)] backdrop-blur-xl touch-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          try {
            e.currentTarget.setPointerCapture?.(e.pointerId);
          } catch {
            /* synthetic or already-released pointer */
          }
          hoverMuted.current = false;
          const startPct = pctAt(e.clientX);
          press.current = { x: e.clientX, id: e.pointerId, moved: false, anchorX: e.clientX, anchorPct: startPct, speed: 1, pct: startPct };
          setScrub(1);
          lastStop.current = 0;
          glowAt(e.clientX);
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p && hoverMuted.current) return;
          glowAt(e.clientX);
          if (!p && e.pointerType === 'mouse') {
            // Same fine steps as dragging, so every in-between time can be previewed
            setHover(gradeAt(e.clientX, false));
            return;
          }
          if (!p || p.id !== e.pointerId) return;
          // How far the finger has slid up off the track decides the scrub speed (mouse stays 1:1)
          const top = trackRef.current?.getBoundingClientRect().top ?? e.clientY;
          const speed = e.pointerType === 'mouse' ? 1 : scrubSpeed(top - e.clientY);
          if (speed !== p.speed) {
            p.anchorX = e.clientX;
            p.anchorPct = p.pct;
            p.speed = speed;
            setScrub(speed);
            haptic('light');
          }
          if (!p.moved && Math.abs(e.clientX - p.x) <= TAP_PX) return;
          p.moved = true;
          const w = trackRef.current?.getBoundingClientRect().width || 1;
          p.pct = Math.max(0, Math.min(100, p.anchorPct + ((e.clientX - p.anchorX) / w) * 100 * p.speed));
          track(pctToGrade(p.pct));
        }}
        onPointerUp={(e) => {
          const p = press.current;
          press.current = null;
          if (e.pointerType === 'touch') glowOff();
          if (!p) return;
          setLive(null);
          setScrub(1);
          if (e.pointerType === 'mouse') {
            // The time is already showing under the pointer, so one click rates exactly that point
            commit(gradeAt(e.clientX, false));
            return;
          }
          if (p.moved) {
            pick(pctToGrade(p.pct));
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
          setScrub(1);
          setLive(null);
          glowOff();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'touch' || !press.current) glowOff();
          setHover(null);
          hoverMuted.current = false;
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.5 : e.altKey ? 0.02 : 0.1;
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

        {/* One continuous scale, blended from the four grade-button colours */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background: `linear-gradient(90deg, ${colorFor(1, 0.16)}, ${colorFor(2, 0.13)} 37%, ${colorFor(3, 0.13)} 63%, ${colorFor(4, 0.16)})`,
          }}
        />

        {/* Hover light: a soft glow that follows the pointer, like the flashcard spotlight */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 transition-opacity duration-200"
          style={{
            opacity: 'var(--glow-o, 0)',
            background:
              'radial-gradient(90px 70px at var(--glow-x, 50%) 50%, var(--glow-c, transparent), transparent 75%), radial-gradient(180px 120px at var(--glow-x, 50%) 50%, rgba(255,255,255,0.06), transparent 70%)',
          }}
        />

        {/* Lens: glass pill marking the picked point */}
        {shown !== null && (
          <div
            aria-hidden
            className={cx(
              'pointer-events-none absolute top-2 bottom-2 w-[17%] -translate-x-1/2 rounded-full border backdrop-blur-md',
              live !== null
                ? ''
                : hover !== null
                  ? 'transition-[left,background,border-color] duration-100 ease-out'
                  : 'transition-[left,background,border-color] duration-200 ease-out',
            )}
            style={{
              left: `${gradeToPct(shown)}%`,
              background: colorFor(shown, 0.16),
              borderColor: colorFor(shown, 0.55),
              boxShadow: `inset 0 1px 0 rgba(255,255,255,0.22), 0 0 24px ${colorFor(shown, 0.25)}`,
            }}
          />
        )}

        {/* The four grades */}
        <div className="relative grid h-full grid-cols-4">
          {STOPS.map((r) => {
            const near = shown !== null ? Math.max(0, 1 - Math.abs(shown - r) * 1.4) : 0;
            return (
              <div key={r} className="flex flex-col items-center justify-center leading-tight" data-testid={`grade-stop-${r}`}>
                <span className={cx('font-mono text-[12px] sm:text-[13px] font-bold tabular-nums', TIME_CLASS[r])}>
                  {labels?.[r] ?? ''}
                </span>
                <span
                  className="mt-0.5 text-[11px] sm:text-xs font-semibold text-[var(--text-primary)]"
                  style={{ opacity: 0.78 + near * 0.22 }}
                >
                  {RATING_LABELS[r]}
                </span>
              </div>
            );
          })}
        </div>

      </div>
    </div>
  );
}
