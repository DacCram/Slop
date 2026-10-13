import { useMemo } from 'react';
import { Flame, TrendingUp, Activity } from 'lucide-react';
import type { SRSCard, Rating } from '../types';
import { getReviewsPerDay, getWeeklyRetentionSeries } from '../lib/features/history';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { calculateStreak } from '../lib/stats';
import { srsToday } from '../lib/date';
import { cx } from '../lib/util';

interface StudyHistorySectionProps {
  cards: SRSCard[];
  statsDays?: Record<string, number>;
  now?: number;
  className?: string;
}

export function StudyHistorySection({
  cards,
  statsDays = {},
  now = Date.now(),
  className,
}: StudyHistorySectionProps) {
  const isEnabled = isFeatureEnabled('studyHistory');

  // Compute 12-week daily reviews from pure core
  const dailyHistory = useMemo(() => {
    const raw = getReviewsPerDay(cards, 12, now);
    // Merge with statsDays if card review logs are sparse
    return raw.map((d) => ({
      date: d.date,
      count: Math.max(d.count, statsDays[d.date] || 0),
    }));
  }, [cards, statsDays, now]);

  // Compute 8-week retention trend series from pure core
  const retentionSeries = useMemo(() => {
    return getWeeklyRetentionSeries(cards, 8, now);
  }, [cards, now]);

  // All review log entries from cards
  const allReviewEntries = useMemo(() => {
    return cards.flatMap((c) => c.history ?? []);
  }, [cards]);

  // Rating counts breakdown (1 = Again, 2 = Hard, 3 = Good, 4 = Easy)
  const ratingBreakdown = useMemo(() => {
    const counts: Record<Rating, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const e of allReviewEntries) {
      if (counts[e.r] !== undefined) {
        counts[e.r]++;
      }
    }
    const total = allReviewEntries.length;
    return {
      total,
      counts,
      percentages: {
        1: total > 0 ? Math.round((counts[1] / total) * 100) : 0,
        2: total > 0 ? Math.round((counts[2] / total) * 100) : 0,
        3: total > 0 ? Math.round((counts[3] / total) * 100) : 0,
        4: total > 0 ? Math.round((counts[4] / total) * 100) : 0,
      },
    };
  }, [allReviewEntries]);

  // Heatmap metrics
  const totalReviews12w = useMemo(() => {
    return dailyHistory.reduce((sum, d) => sum + d.count, 0);
  }, [dailyHistory]);

  const highestDay = useMemo(() => {
    return Math.max(...dailyHistory.map((d) => d.count), 0);
  }, [dailyHistory]);

  const streakDays = useMemo(() => {
    const mergedMap: Record<string, number> = { ...statsDays };
    for (const d of dailyHistory) {
      if (d.count > 0) mergedMap[d.date] = d.count;
    }
    return calculateStreak(mergedMap, srsToday(now));
  }, [statsDays, dailyHistory, now]);

  // Chunk 12 weeks of daily reviews into 12 columns of 7 days
  const heatmapWeeks = useMemo(() => {
    const weeks: { weekIdx: number; days: { date: string; count: number; dayOfWeek: number }[] }[] = [];
    for (let w = 0; w < 12; w++) {
      const slice = dailyHistory.slice(w * 7, (w + 1) * 7);
      weeks.push({
        weekIdx: w,
        days: slice.map((item, dIdx) => ({
          date: item.date,
          count: item.count,
          dayOfWeek: dIdx,
        })),
      });
    }
    return weeks;
  }, [dailyHistory]);

  // Overall retention percentage
  const overallRetention = useMemo(() => {
    const validWeeks = retentionSeries.filter((w) => w.retentionPercentage !== null);
    if (validWeeks.length === 0) return null;
    const totalSuccessful = validWeeks.reduce((sum, w) => sum + w.successfulReviews, 0);
    const totalReviews = validWeeks.reduce((sum, w) => sum + w.totalReviews, 0);
    return totalReviews > 0 ? Math.round((totalSuccessful / totalReviews) * 100) : 0;
  }, [retentionSeries]);

  if (!isEnabled) return null;

  return (
    <section className={cx('space-y-5', className)}>
      {/* Section Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Study History & Retention
          </h2>
        </div>
        <span className="text-xs font-mono text-[var(--text-secondary)]">
          {totalReviews12w} reviews in 12 weeks · {streakDays}d streak
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* CARD 1: 12-WEEK ACTIVITY HEATMAP (Dot Matrix & Glass Style) */}
        <div className="relative rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)]/90 backdrop-blur-md p-5 shadow-card space-y-4">
          {/* Specular highlight */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-500" />
              <h3 className="font-sans text-sm font-bold text-[var(--text-primary)]">
                12-Week Activity
              </h3>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-secondary)]">
              <span>Peak: {highestDay} cards/day</span>
            </div>
          </div>

          {/* Dot Matrix Heatmap Grid */}
          <div className="flex items-center justify-center overflow-x-auto py-2">
            <div className="flex items-start gap-2">
              {/* Day Labels */}
              <div className="flex flex-col justify-between h-[116px] text-[11px] font-mono text-[var(--text-secondary)] pr-1 select-none">
                <span>Mon</span>
                <span>Wed</span>
                <span>Fri</span>
                <span>Sun</span>
              </div>

              {/* 12-Week Columns */}
              <div className="grid grid-flow-col grid-cols-12 gap-1.5">
                {heatmapWeeks.map((week) => (
                  <div key={week.weekIdx} className="flex flex-col gap-1.5">
                    {week.days.map((day) => {
                      const count = day.count;
                      let bgClass = 'bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.09] hover:border-black/20 dark:hover:border-white/25';
                      if (count > 0 && count < 5) {
                        bgClass = 'bg-emerald-500/35 border border-emerald-500/50 shadow-xs';
                      } else if (count >= 5 && count < 12) {
                        bgClass = 'bg-emerald-500/60 border border-emerald-500/70 shadow-xs';
                      } else if (count >= 12 && count < 25) {
                        bgClass = 'bg-emerald-500/85 border border-emerald-400 shadow-xs';
                      } else if (count >= 25) {
                        bgClass = 'bg-emerald-400 border border-emerald-300 shadow-sm ring-1 ring-emerald-400/40';
                      }

                      return (
                        <div
                          key={day.date}
                          title={`${day.date}: ${count} reviews`}
                          className={cx(
                            'h-3.5 w-3.5 rounded-[4px] transition-all duration-150 hover:scale-125 cursor-pointer',
                            bgClass
                          )}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Legend */}
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pt-2 border-t border-[var(--border-subtle)]">
            <span className="font-mono text-[11px]">84-day history</span>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px]">Less</span>
              <div className="h-2.5 w-2.5 rounded-[2px] bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.09]" />
              <div className="h-2.5 w-2.5 rounded-[2px] bg-emerald-500/35 border border-emerald-500/50" />
              <div className="h-2.5 w-2.5 rounded-[2px] bg-emerald-500/60 border border-emerald-500/70" />
              <div className="h-2.5 w-2.5 rounded-[2px] bg-emerald-500 border border-emerald-400" />
              <span className="text-[11px]">More</span>
            </div>
          </div>
        </div>

        {/* CARD 2: WEEKLY RETENTION TRENDS (Apple Liquid Glass) */}
        <div className="relative rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)]/90 backdrop-blur-md p-5 shadow-card space-y-4">
          {/* Specular highlight */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="font-sans text-sm font-bold text-[var(--text-primary)]">
                Weekly Retention
              </h3>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-secondary)]">
              {overallRetention !== null ? (
                <span className="font-bold text-[var(--state-review)]">
                  {overallRetention}% Retention Rate
                </span>
              ) : (
                <span>No review logs yet</span>
              )}
            </div>
          </div>

          {/* Weekly Retention Bar Chart */}
          <div className="grid grid-cols-8 gap-2 items-end h-24 pt-2 border-b border-[var(--border-subtle)] pb-2">
            {retentionSeries.map((w, idx) => {
              const rate = w.retentionPercentage;
              const hasReviews = rate !== null;
              const heightPct = hasReviews ? Math.max(15, rate) : 8;

              return (
                <div
                  key={idx}
                  className="flex flex-col items-center justify-end h-full gap-1.5 group/ret"
                  title={`Week ${w.weekIndex + 1} (${w.startDate} - ${w.endDate}): ${
                    hasReviews ? `${rate}% retention (${w.successfulReviews}/${w.totalReviews} good/easy)` : 'No reviews'
                  }`}
                >
                  <span className="text-[11px] font-mono font-bold text-[var(--text-primary)] tabular-nums">
                    {hasReviews ? `${rate}%` : '—'}
                  </span>
                  <div className="w-full max-w-[28px] h-14 flex items-end">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={cx(
                        'w-full rounded-md transition-all duration-300',
                        hasReviews
                          ? rate >= 80
                            ? 'bg-[var(--state-review)] shadow-xs'
                            : rate >= 60
                            ? 'bg-[var(--state-learning)] shadow-xs'
                            : 'bg-rose-500 shadow-xs'
                          : 'bg-[var(--surface-subtle)]/40'
                      )}
                    />
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-secondary)]">
                    W{idx + 1}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Rating click rate breakdown pills */}
          <div className="space-y-1.5 pt-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Rating Distribution (Button click rate)
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
              <div className="flex items-center justify-between p-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300">
                <span className="font-semibold">Again (1)</span>
                <span className="font-bold">{ratingBreakdown.percentages[1]}%</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--state-learning-subtle)] border border-[var(--state-learning)]/25 text-[var(--state-learning)]">
                <span className="font-semibold">Hard (2)</span>
                <span className="font-bold">{ratingBreakdown.percentages[2]}%</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--state-new-subtle)] border border-[var(--state-new)]/25 text-[var(--state-new)]">
                <span className="font-semibold">Good (3)</span>
                <span className="font-bold">{ratingBreakdown.percentages[3]}%</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--state-review-subtle)] border border-[var(--state-review)]/25 text-[var(--state-review)]">
                <span className="font-semibold">Easy (4)</span>
                <span className="font-bold">{ratingBreakdown.percentages[4]}%</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
