import { useMemo } from 'react';
import { BarChart3, Clock, Gauge, TrendingDown, TrendingUp } from 'lucide-react';
import type { SRSCard } from '../types';
import { simulateFsrsWorkload } from '../lib/fsrsWorkloadSimulator';
import { cx } from '../lib/util';

export interface FsrsWorkloadSimulatorCardProps {
  cards: SRSCard[];
  desiredRetention: number;
  newPerDay: number;
  reviewsPerDay: number;
  scopeLabel?: string;
}

export function FsrsWorkloadSimulatorCard({
  cards,
  desiredRetention,
  newPerDay,
  reviewsPerDay,
  scopeLabel,
}: FsrsWorkloadSimulatorCardProps) {
  const projection = useMemo(
    () =>
      simulateFsrsWorkload(cards, {
        desiredRetention,
        newPerDay,
        reviewsPerDay,
        days: 30,
      }),
    [cards, desiredRetention, newPerDay, reviewsPerDay],
  );

  const maxBar = Math.max(1, projection.peakDailyReviews);
  const deltaSign = projection.workloadDeltaPercent > 0 ? '+' : '';
  const isBaseline = projection.workloadDeltaPercent === 0;
  const isLowerWorkload = projection.workloadDeltaPercent < 0;

  return (
    <div
      data-testid="fsrs-workload-simulator"
      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5 space-y-3"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
            30-Day FSRS Workload Simulator
          </span>
          {scopeLabel && (
            <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[160px]">
              · {scopeLabel}
            </span>
          )}
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
          {projection.activeCardCount} active {projection.activeCardCount === 1 ? 'card' : 'cards'} · Peak {projection.peakDailyReviews}/d
        </span>
      </div>

      {/* 3 KPI Metrics */}
      <div className="grid grid-cols-3 gap-2">
        <div
          data-testid="fsrs-sim-daily-load"
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 py-2"
        >
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <Clock className="h-3 w-3 shrink-0" />
            <span className="truncate">Est. Daily Load</span>
          </div>
          <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">
            {projection.projectedDailyReviews}
            <span className="ml-0.5 text-[11px] font-normal text-[var(--text-muted)]">/day</span>
          </div>
          <div className="text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
            ~{projection.projectedMinutesPerDay} min/day
          </div>
        </div>

        <div
          data-testid="fsrs-sim-interval-mult"
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 py-2"
        >
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <Gauge className="h-3 w-3 shrink-0" />
            <span className="truncate">Interval Scale</span>
          </div>
          <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">
            {projection.intervalMultiplier.toFixed(2)}×
          </div>
          <div className="text-[10px] text-[var(--text-muted)] truncate">
            {projection.intervalMultiplier > 1.03
              ? 'Longer intervals'
              : projection.intervalMultiplier < 0.97
                ? 'Tighter intervals'
                : '90% reference'}
          </div>
        </div>

        <div
          data-testid="fsrs-sim-delta"
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 py-2"
        >
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            {isLowerWorkload ? (
              <TrendingDown className="h-3 w-3 shrink-0 text-emerald-500" />
            ) : (
              <TrendingUp className="h-3 w-3 shrink-0 text-amber-500" />
            )}
            <span className="truncate">vs 90% Target</span>
          </div>
          <div
            className={cx(
              'mt-0.5 font-mono text-sm font-bold tabular-nums',
              isBaseline
                ? 'text-[var(--text-primary)]'
                : isLowerWorkload
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400',
            )}
          >
            {isBaseline ? 'Baseline' : `${deltaSign}${projection.workloadDeltaPercent}%`}
          </div>
          <div className="text-[10px] text-[var(--text-muted)] truncate">
            {isBaseline
              ? `${projection.baselineDailyReviews}/day ref`
              : isLowerWorkload
                ? 'Fewer daily reviews'
                : 'More daily reviews'}
          </div>
        </div>
      </div>

      {/* 30-Day Mini Sparkline Bar Chart */}
      <div className="space-y-1">
        <div
          data-testid="fsrs-sim-sparkline"
          className="flex h-12 items-end gap-[2px] rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2 pt-2 pb-1"
          aria-label="30-day projected review workload chart"
        >
          {projection.dailyReviewsCurve.map((count, idx) => {
            const heightPct = count <= 0 ? 6 : Math.max(12, Math.round((count / maxBar) * 100));
            return (
              <div
                key={idx}
                title={`Day ${idx + 1}: ${count} projected reviews`}
                className={cx(
                  'flex-1 rounded-t-[2px] transition-all duration-150',
                  idx === 0
                    ? 'bg-[var(--accent)]'
                    : count >= projection.peakDailyReviews && count > 0
                      ? 'bg-amber-500/80 dark:bg-amber-400/80'
                      : 'bg-stone-400/65 dark:bg-stone-500/65',
                )}
                style={{ height: `${heightPct}%` }}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] px-0.5">
          <span>Today</span>
          <span>Day 15</span>
          <span>Day 30</span>
        </div>
      </div>
    </div>
  );
}
