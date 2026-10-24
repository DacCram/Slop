import { useEffect, useState } from 'react';
import { CheckCircle2, Minus, Plus, Target } from 'lucide-react';
import {
  DAILY_GOAL_PRESETS,
  calculateDailyGoalProgress,
  readDailyGoal,
  stepDailyGoal,
  writeDailyGoal,
} from '../lib/features/dailyGoal';
import { cx } from '../lib/util';

export interface DailyGoalWidgetProps {
  cardsCoveredToday: number;
  totalDue: number;
  dailyGoal?: number;
  onGoalChange?: (newGoal: number) => void;
  className?: string;
}

export function DailyGoalWidget({
  cardsCoveredToday,
  totalDue,
  dailyGoal: controlledGoal,
  onGoalChange,
  className,
}: DailyGoalWidgetProps) {
  const [goal, setGoal] = useState<number>(() => controlledGoal ?? readDailyGoal());

  useEffect(() => {
    if (controlledGoal !== undefined) {
      setGoal(controlledGoal);
    }
  }, [controlledGoal]);

  useEffect(() => {
    const handleGoalChanged = () => {
      if (controlledGoal === undefined) {
        setGoal(readDailyGoal());
      }
    };
    window.addEventListener('recall:daily-goal-changed', handleGoalChanged);
    return () => window.removeEventListener('recall:daily-goal-changed', handleGoalChanged);
  }, [controlledGoal]);

  const status = calculateDailyGoalProgress({
    cardsCoveredToday,
    dailyGoal: goal,
    totalDue,
  });

  const handleSelectGoal = (next: number) => {
    const saved = writeDailyGoal(next);
    setGoal(saved);
    onGoalChange?.(saved);
  };

  const handleStep = (deltaSteps: number) => {
    const saved = stepDailyGoal(goal, deltaSteps);
    setGoal(saved);
    onGoalChange?.(saved);
  };

  return (
    <div
      data-testid="daily-goal-widget"
      className={cx(
        'relative overflow-hidden rounded-xl border p-3 sm:p-3.5 transition-colors',
        status.isCaughtUp
          ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
          : 'border-[var(--border-subtle)] bg-[var(--surface-inset)]',
        className,
      )}
    >
      {/* Top 1px specular line */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/20 to-transparent" />

      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        {/* Left: Progress summary & status */}
        <div className="space-y-1.5 flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              {status.isCaughtUp ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              ) : (
                <Target className="h-4 w-4 text-[var(--accent)] shrink-0" />
              )}
              <span className="text-[11px] font-semibold tracking-wider uppercase font-mono text-[var(--text-secondary)]">
                Daily Goal
              </span>
              <span className="text-xs font-mono font-bold text-[var(--text-primary)] tabular-nums">
                {status.cardsCoveredToday} / {status.dailyGoal} cards
              </span>
              <span className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
                ({status.progressPct}%)
              </span>
            </div>

            {status.isCaughtUp ? (
              <span
                data-testid="daily-goal-caught-up-badge"
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-mono font-bold text-emerald-400"
              >
                <CheckCircle2 className="h-3 w-3 shrink-0" />
                <span>Caught up for today · {status.caughtUpDetail}</span>
              </span>
            ) : (
              <span className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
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
            className="h-2 w-full rounded-full bg-[var(--surface-card)] border border-[var(--border-subtle)] overflow-hidden"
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

        {/* Right: Presets (15, 30, 50, 100) + Stepper (- / +) with 44px touch targets */}
        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <div className="inline-flex items-center gap-1" role="group" aria-label="Daily goal presets">
            {DAILY_GOAL_PRESETS.map((preset) => {
              const isSelected = status.dailyGoal === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  data-testid={`daily-goal-preset-${preset}`}
                  onClick={() => handleSelectGoal(preset)}
                  className={cx(
                    'min-h-[44px] min-w-[44px] px-2.5 rounded-md text-xs font-mono font-semibold transition cursor-pointer border tabular-nums',
                    isSelected
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent)] border-[var(--accent)]/40 font-bold'
                      : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]',
                  )}
                  aria-pressed={isSelected}
                  title={`Set daily goal to ${preset} cards/day`}
                >
                  {preset}/d
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center gap-1" role="group" aria-label="Adjust daily goal">
            <button
              type="button"
              data-testid="daily-goal-step-down"
              onClick={() => handleStep(-1)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
              aria-label="Decrease daily goal by 5 cards"
              title="Decrease daily goal (-5)"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="daily-goal-step-up"
              onClick={() => handleStep(1)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
              aria-label="Increase daily goal by 5 cards"
              title="Increase daily goal (+5)"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
