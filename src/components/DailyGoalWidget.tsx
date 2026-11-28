import { useEffect, useRef, useState } from 'react';
import { Pencil, Target } from 'lucide-react';
import {
  calculateDailyGoalProgress,
  MAX_DAILY_GOAL,
  MIN_DAILY_GOAL,
  readDailyGoal,
  writeDailyGoal,
} from '../lib/features/dailyGoal';
import { cx } from '../lib/util';
import { AnimatedMenuIcon } from './AnimatedMenuIcon';

function AnimatedGoalTickIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('goal-tick-svg shrink-0', className)}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" className="goal-tick-circle" />
      <path d="M8.2 12.4l2.5 2.5 5.2-5.4" className="goal-tick-path" />
    </svg>
  );
}

export interface DailyGoalWidgetProps {
  cardsCoveredToday: number;
  totalDue: number;
  dailyGoal?: number;
  onGoalChange?: (newGoal: number) => void;
  className?: string;
  /** When true, omits the outer bordered card shell so it sits seamlessly below a hairline divider */
  flat?: boolean;
}

export function DailyGoalWidget({
  cardsCoveredToday,
  totalDue,
  dailyGoal: controlledGoal,
  onGoalChange,
  className,
  flat = false,
}: DailyGoalWidgetProps) {
  const [goal, setGoal] = useState<number>(() => controlledGoal ?? readDailyGoal());
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string>(() => String(controlledGoal ?? readDailyGoal()));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (controlledGoal !== undefined) {
      setGoal(controlledGoal);
      if (!editing) {
        setDraft(String(controlledGoal));
      }
    }
  }, [controlledGoal, editing]);

  useEffect(() => {
    const handleGoalChanged = () => {
      if (controlledGoal === undefined) {
        const next = readDailyGoal();
        setGoal(next);
        if (!editing) {
          setDraft(String(next));
        }
      }
    };
    window.addEventListener('recall:daily-goal-changed', handleGoalChanged);
    return () => window.removeEventListener('recall:daily-goal-changed', handleGoalChanged);
  }, [controlledGoal, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const status = calculateDailyGoalProgress({
    cardsCoveredToday,
    dailyGoal: goal,
    totalDue,
  });

  const startEditing = () => {
    setDraft(String(status.dailyGoal));
    setEditing(true);
  };

  const commitDraft = () => {
    const parsed = Number(draft.trim());
    if (draft.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
      const saved = writeDailyGoal(parsed);
      setGoal(saved);
      setDraft(String(saved));
      onGoalChange?.(saved);
    } else {
      setDraft(String(status.dailyGoal));
    }
    setEditing(false);
  };

  const cancelEditing = () => {
    setDraft(String(status.dailyGoal));
    setEditing(false);
  };

  return (
    <div
      data-testid="daily-goal-widget"
      className={cx(
        'goal-tick-trigger dial-rev-trigger menu-item-interactive relative overflow-hidden transition-colors',
        flat
          ? 'p-0 bg-transparent border-0 rounded-none'
          : cx(
              'glass-panel rounded-[28px] border p-4 sm:p-5',
              status.isCaughtUp
                ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
                : 'border-[var(--border-subtle)] bg-[var(--surface-inset)]',
            ),
        className,
      )}
    >
      {/* Top 1px specular line (boxed mode only) */}
      {!flat && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/20 to-transparent" />
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        {/* Left: Circular goal ring (flat mode) + Progress summary & pill bar */}
        <div className="flex items-center gap-3 flex-1 min-w-0">
          {flat && (() => {
            const r = 13;
            const c = 2 * Math.PI * r;
            const offset = c * (1 - Math.max(0, Math.min(100, status.progressPct)) / 100);
            return (
              <div
                aria-hidden="true"
                className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-base)]/50 border border-[var(--border-subtle)] text-emerald-400"
              >
                <svg viewBox="0 0 32 32" className="dial-rev-ring absolute inset-0 h-full w-full -rotate-90">
                  <circle
                    cx="16"
                    cy="16"
                    r={r}
                    fill="none"
                    stroke="var(--border-subtle)"
                    strokeWidth="2.2"
                    strokeOpacity="0.45"
                  />
                  <circle
                    cx="16"
                    cy="16"
                    r={r}
                    fill="none"
                    stroke={status.isCaughtUp ? '#34d399' : 'var(--accent)'}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeDasharray={c}
                    strokeDashoffset={offset}
                    className="transition-all duration-300"
                  />
                </svg>
                {status.isCaughtUp ? (
                  <AnimatedGoalTickIcon className="relative z-10 h-4 w-4 text-emerald-400" />
                ) : (
                  <AnimatedMenuIcon icon={Target} type="target" className="relative z-10 h-3.5 w-3.5 text-[var(--accent)]" />
                )}
              </div>
            );
          })()}

          <div className="space-y-1.5 flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                {!flat && (
                  status.isCaughtUp ? (
                    <AnimatedGoalTickIcon className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <AnimatedMenuIcon icon={Target} type="target" className="h-4 w-4 text-[var(--accent)] shrink-0" />
                  )
                )}
                <span className="text-[11px] font-semibold tracking-wider font-mono text-[var(--text-secondary)] sepia:text-stone-800">
                  Daily goal
                </span>
                <span className="text-xs font-mono font-bold text-[var(--text-primary)] sepia:text-stone-900 tabular-nums">
                  {status.cardsCoveredToday} / {status.dailyGoal}<span className="hidden sm:inline"> cards reviewed</span>
                </span>
                {status.goalMet ? (
                  <span className="text-[11px] font-mono font-medium text-emerald-400 sepia:text-emerald-900 tabular-nums">
                    · goal reached
                  </span>
                ) : (
                  <span className="text-[11px] font-mono text-[var(--text-secondary)] sepia:text-stone-700 tabular-nums">
                    ({status.uncappedProgressPct}%)
                  </span>
                )}
              </div>

              {status.isCaughtUp ? (
                <span
                  data-testid="daily-goal-caught-up-badge"
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-mono font-bold text-emerald-400 sepia:text-emerald-950 sepia:bg-emerald-200/60 sepia:border-emerald-400/50"
                >
                  <AnimatedGoalTickIcon className="h-3.5 w-3.5" />
                  <span>Caught up for today · {status.caughtUpDetail}</span>
                </span>
              ) : (
                <span className="text-[11px] font-mono text-[var(--text-secondary)] sepia:text-stone-800 tabular-nums">
                  {status.remainingToGoal} left to reach goal
                </span>
              )}
            </div>

            {/* Progress Bar */}
            <div
              role="progressbar"
              aria-valuenow={status.progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Daily goal progress"
              className="h-1.5 w-full rounded-full bg-[var(--surface-base)]/70 border border-[var(--border-subtle)]/70 overflow-hidden"
            >
              <div
                style={{ width: `${status.progressPct}%` }}
                className={cx(
                  'h-full rounded-full transition-all duration-300',
                  status.isCaughtUp ? 'bg-emerald-400' : 'bg-[var(--accent)]',
                )}
              />
            </div>
          </div>
        </div>

        {/* Right: Click-to-edit goal pill */}
        <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label="Daily goal control">
          {editing ? (
            <div className="inline-flex items-center gap-1 rounded-full border border-[var(--accent)] bg-[var(--surface-card)] px-3 py-1 min-h-[44px]">
              <input
                ref={inputRef}
                type="number"
                inputMode="numeric"
                min={MIN_DAILY_GOAL}
                max={MAX_DAILY_GOAL}
                value={draft}
                data-testid="daily-goal-input"
                aria-label="Edit daily goal"
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitDraft();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelEditing();
                  }
                }}
                className="w-14 bg-transparent text-center font-mono text-xs font-bold text-[var(--text-primary)] sepia:text-stone-900 tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <span className="font-mono text-xs font-semibold text-[var(--text-secondary)] sepia:text-stone-700">
                /d
              </span>
            </div>
          ) : (
            <button
              type="button"
              data-testid="daily-goal-edit-button"
              onClick={startEditing}
              aria-label={`Daily goal ${status.dailyGoal} cards per day, click to edit`}
              title="Click to edit daily goal"
              className="menu-item-interactive min-h-[44px] inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 py-1.5 font-mono text-xs font-bold text-[var(--text-primary)] sepia:text-stone-900 tabular-nums hover:bg-[var(--surface-elevated)] hover:border-[var(--border-strong)] transition cursor-pointer"
            >
              <span>{status.dailyGoal}/d</span>
              <AnimatedMenuIcon icon={Pencil} type="pencil" className="h-3 w-3 text-[var(--text-secondary)] sepia:text-stone-700 shrink-0" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
