import { useEffect, useState } from 'react';
import { CalendarOff, CheckCircle2, Play, RotateCcw } from 'lucide-react';
import { Modal } from './Modal';
import { AnimatedMenuIcon } from './AnimatedMenuIcon';
import {
  CATCH_UP_SPREAD_PRESETS,
  VACATION_PRESET_DAYS,
  calculateCatchUpPlan,
  getVacationStatus,
  pauseNewCardsForDays,
  readVacationUntil,
  resumeNewCards,
} from '../lib/features/vacationBacklog';
import { srsToday } from '../lib/date';
import { cx } from '../lib/util';

export interface VacationBacklogModalProps {
  open: boolean;
  onClose: () => void;
  dueBacklog: number;
  today?: string;
  scheduledByDate?: Record<string, number>;
  onVacationChange?: (vacationUntil: string | null) => void;
  onStartCatchUpQuota?: (quota: number) => void;
}

export function VacationBacklogModal({
  open,
  onClose,
  dueBacklog,
  today = srsToday(),
  scheduledByDate,
  onVacationChange,
  onStartCatchUpQuota,
}: VacationBacklogModalProps) {
  const [vacationUntil, setVacationUntil] = useState<string | null>(() => readVacationUntil());
  const [customDays, setCustomDays] = useState<string>('5');
  const [spreadDays, setSpreadDays] = useState<number>(7);
  const [pendingPauseDays, setPendingPauseDays] = useState<number | null>(null);
  const [pendingCatchUpQuota, setPendingCatchUpQuota] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      setVacationUntil(readVacationUntil());
    }
  }, [open]);

  const vacationStatus = getVacationStatus(today, vacationUntil);
  const catchUpPlan = calculateCatchUpPlan({
    dueBacklog,
    spreadDays,
    today,
    scheduledByDate,
  });

  const handlePauseDays = (days: number) => {
    const until = pauseNewCardsForDays(days, today);
    setVacationUntil(until);
    onVacationChange?.(until);
  };

  const handleResumeNow = () => {
    resumeNewCards();
    setVacationUntil(null);
    onVacationChange?.(null);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Catch-Up"
      subtitle="Pause incoming new cards or spread your due review backlog across coming days"
      icon={<CalendarOff className="h-5 w-5 text-[var(--accent)]" />}
      size="lg"
      footer={
        <div className="flex items-center justify-between gap-2 w-full">
          <span className="text-xs font-mono text-[var(--text-secondary)]">
            Card schedules and review history are never altered.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary min-h-[44px] px-4 text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* SECTION 1: One-Tap Vacation Mode (Pause New Cards) */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3.5 sm:p-4 space-y-3">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-[11px] font-semibold tracking-wider uppercase font-mono text-[var(--text-secondary)]">
                1. Vacation Mode · Pause New Cards
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Holds daily new-card introductions at 0 across all courses while keeping existing reviews intact.
              </p>
            </div>

            {vacationStatus.active ? (
              <span
                data-testid="vacation-active-status"
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 border border-amber-500/35 px-2.5 py-1 text-xs font-mono font-bold text-amber-400"
              >
                <CalendarOff className="h-3.5 w-3.5 shrink-0" />
                <span>
                  New cards paused until {vacationStatus.vacationUntil} ({vacationStatus.daysRemaining}d left)
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 text-xs font-mono font-semibold text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>New cards active</span>
              </span>
            )}
          </div>

          {/* Preset Pause Buttons + Custom Days + Resume Now */}
          <div className="flex items-center gap-2 flex-wrap">
            {VACATION_PRESET_DAYS.map((days) => (
              <button
                key={days}
                type="button"
                data-testid={`vacation-pause-${days}`}
                onClick={() => setPendingPauseDays(days)}
                className="min-h-[44px] px-3.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] hover:border-[var(--accent)]/40 text-xs font-mono font-semibold text-[var(--text-primary)] transition cursor-pointer tabular-nums"
              >
                Pause {days} days
              </button>
            ))}

            <div className="inline-flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                max={365}
                value={customDays}
                onChange={(e) => setCustomDays(e.target.value)}
                aria-label="Custom vacation days"
                className="min-h-[44px] w-20 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 text-base font-mono text-[var(--text-primary)] tabular-nums focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
              <button
                type="button"
                data-testid="vacation-pause-custom-btn"
                onClick={() => {
                  const parsed = parseInt(customDays, 10);
                  if (Number.isFinite(parsed) && parsed > 0) {
                    setPendingPauseDays(parsed);
                  }
                }}
                className="min-h-[44px] px-3 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] text-xs font-mono font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
              >
                Set Custom
              </button>
            </div>

            {vacationStatus.active && (
              <button
                type="button"
                data-testid="vacation-resume-now"
                onClick={handleResumeNow}
                className="min-h-[44px] px-3.5 rounded-md border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-mono font-bold text-emerald-300 inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span>Resume now</span>
              </button>
            )}
          </div>

          {/* Pause Confirmation Step */}
          {pendingPauseDays !== null && (
            <div
              data-testid="vacation-pause-confirm-box"
              className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 space-y-2"
            >
              <p className="text-xs text-amber-200 font-medium">
                Pause incoming new cards for {pendingPauseDays} days?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="vacation-confirm-pause-btn"
                  onClick={() => {
                    handlePauseDays(pendingPauseDays);
                    setPendingPauseDays(null);
                  }}
                  className="btn-primary min-h-[36px] px-3.5 text-xs font-bold rounded-lg cursor-pointer"
                >
                  Confirm Pause
                </button>
                <button
                  type="button"
                  onClick={() => setPendingPauseDays(null)}
                  className="btn-secondary min-h-[36px] px-3 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>

        {/* SECTION 2: Backlog Catch-Up Planner (Burn-Down Simulator Math) */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3.5 sm:p-4 space-y-3">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-[11px] font-semibold tracking-wider uppercase font-mono text-[var(--text-secondary)]">
                2. Backlog Catch-Up Planner
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Spread your current due review backlog ({dueBacklog} {dueBacklog === 1 ? 'card' : 'cards'}) evenly over coming days.
              </p>
            </div>

            <div className="menu-item-interactive inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-subtle)] border border-[var(--accent)]/30 px-3 py-1 text-xs font-mono font-bold text-[var(--accent)] tabular-nums">
              <AnimatedMenuIcon type="burndown" className="h-3.5 w-3.5 shrink-0" />
              <span>{catchUpPlan.dailyCatchUpQuota} cards/day target</span>
            </div>
          </div>

          {/* Spread horizon buttons */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1.5 flex-wrap" role="group" aria-label="Catch-up horizon">
              {CATCH_UP_SPREAD_PRESETS.map((d) => {
                const isSelected = spreadDays === d;
                return (
                  <button
                    key={d}
                    type="button"
                    data-testid={`catchup-spread-${d}`}
                    onClick={() => setSpreadDays(d)}
                    className={cx(
                      'min-h-[44px] px-3 rounded-md text-xs font-mono font-semibold border transition cursor-pointer tabular-nums',
                      isSelected
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent)] border-[var(--accent)]/40 font-bold'
                        : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]',
                    )}
                    aria-pressed={isSelected}
                  >
                    Over {d} days
                  </button>
                );
              })}
            </div>

            {onStartCatchUpQuota && catchUpPlan.dailyCatchUpQuota > 0 && (
              <button
                type="button"
                data-testid="start-catchup-session-btn"
                onClick={() => setPendingCatchUpQuota(catchUpPlan.dailyCatchUpQuota)}
                className="btn-primary min-h-[44px] px-4 text-xs font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 shrink-0" />
                <span>Start Today&apos;s Catch-Up ({catchUpPlan.dailyCatchUpQuota} cards)</span>
              </button>
            )}
          </div>

          {/* Catch-Up Confirmation Step */}
          {pendingCatchUpQuota !== null && (
            <div
              data-testid="catchup-confirm-box"
              className="p-3 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-subtle)] space-y-2"
            >
              <p className="text-xs text-[var(--text-primary)] font-medium">
                Start today&apos;s catch-up quota of {pendingCatchUpQuota} cards?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="catchup-confirm-start-btn"
                  onClick={() => {
                    onStartCatchUpQuota?.(pendingCatchUpQuota);
                    setPendingCatchUpQuota(null);
                    onClose();
                  }}
                  className="btn-primary min-h-[36px] px-3.5 text-xs font-bold rounded-lg cursor-pointer"
                >
                  Confirm Catch-Up
                </button>
                <button
                  type="button"
                  onClick={() => setPendingCatchUpQuota(null)}
                  className="btn-secondary min-h-[36px] px-3 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Day-by-Day Catch-Up Schedule */}
          {dueBacklog === 0 ? (
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 text-center space-y-1">
              <CheckCircle2 className="h-6 w-6 text-emerald-400 mx-auto" />
              <h4 className="text-xs font-bold text-emerald-300">All caught up · Zero backlog</h4>
              <p className="text-[11px] text-[var(--text-secondary)]">Zero due backlog right now. You are completely caught up on due reviews.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
              {catchUpPlan.days.map((day) => (
                <div
                  key={day.dateStr}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono"
                >
                  <div>
                    <span className="font-bold text-[var(--text-primary)]">
                      Day {day.dayIndex} · {day.label}
                    </span>
                    <span className="block text-[10px] text-[var(--text-secondary)] tabular-nums">
                      {day.projectedRemainingAfterDay} backlog remaining after day
                    </span>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="font-bold text-[var(--accent)]">+{day.backlogQuota} backlog</span>
                    {day.scheduledReviews > 0 && (
                      <span className="block text-[10px] text-[var(--text-secondary)]">
                        +{day.scheduledReviews} scheduled ({day.totalTargetForDay} total)
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
