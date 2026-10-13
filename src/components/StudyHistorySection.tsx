import { useMemo, useState } from 'react';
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

  // Heatmap interactive state
  const [heatmapMetric, setHeatmapMetric] = useState<'reviews' | 'accuracy'>('reviews');
  const [hoveredCell, setHoveredCell] = useState<{ date: string; count: number; accuracy: number | null } | null>(null);
  const [selectedCell, setSelectedCell] = useState<{ date: string; count: number; accuracy: number | null } | null>(null);

  // Right card interactive view mode: 'retention' vs 'intervals'
  const [rightView, setRightView] = useState<'retention' | 'intervals'>('retention');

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

  // Daily accuracy mapping from card history
  const dailyAccuracyMap = useMemo(() => {
    const map: Record<string, { total: number; successful: number }> = {};
    for (const entry of allReviewEntries) {
      const d = srsToday(entry.t);
      if (!map[d]) map[d] = { total: 0, successful: 0 };
      map[d].total++;
      if (entry.r >= 3) {
        map[d].successful++;
      }
    }
    const result: Record<string, number | null> = {};
    for (const [d, stats] of Object.entries(map)) {
      result[d] = stats.total > 0 ? Math.round((stats.successful / stats.total) * 100) : null;
    }
    return result;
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

  const activeDays = useMemo(() => {
    return dailyHistory.filter((d) => d.count > 0).length;
  }, [dailyHistory]);

  const bestStreak = useMemo(() => {
    let max = 0;
    let curr = 0;
    for (const d of dailyHistory) {
      if (d.count > 0) {
        curr++;
        if (curr > max) max = curr;
      } else {
        curr = 0;
      }
    }
    return Math.max(max, streakDays);
  }, [dailyHistory, streakDays]);

  // Chunk 12 weeks of daily reviews into 12 columns of 7 days
  const heatmapWeeks = useMemo(() => {
    const weeks: {
      weekIdx: number;
      days: { date: string; count: number; dayOfWeek: number; accuracy: number | null }[];
    }[] = [];
    for (let w = 0; w < 12; w++) {
      const slice = dailyHistory.slice(w * 7, (w + 1) * 7);
      weeks.push({
        weekIdx: w,
        days: slice.map((item, dIdx) => ({
          date: item.date,
          count: item.count,
          dayOfWeek: dIdx,
          accuracy: dailyAccuracyMap[item.date] ?? (item.count > 0 ? 100 : null),
        })),
      });
    }
    return weeks;
  }, [dailyHistory, dailyAccuracyMap]);

  // Overall retention percentage
  const overallRetention = useMemo(() => {
    const validWeeks = retentionSeries.filter((w) => w.retentionPercentage !== null);
    if (validWeeks.length === 0) return null;
    const totalSuccessful = validWeeks.reduce((sum, w) => sum + w.successfulReviews, 0);
    const totalReviews = validWeeks.reduce((sum, w) => sum + w.totalReviews, 0);
    return totalReviews > 0 ? Math.round((totalSuccessful / totalReviews) * 100) : 0;
  }, [retentionSeries]);

  // Intervals & Pace Analytics
  const intervalsAndPace = useMemo(() => {
    if (cards.length === 0) {
      return {
        avgInterval: 0,
        matureCount: 0,
        learningCount: 0,
        maturePct: 0,
        studyPace: 0,
        peakInterval: 0,
      };
    }
    const totalInterval = cards.reduce((sum, c) => sum + (c.interval || 0), 0);
    const avgInterval = Math.round((totalInterval / cards.length) * 10) / 10;
    const matureCount = cards.filter((c) => (c.interval || 0) >= 21).length;
    const learningCount = cards.length - matureCount;
    const maturePct = Math.round((matureCount / cards.length) * 100);
    const studyPace = activeDays > 0 ? Math.round(totalReviews12w / activeDays) : 0;
    const peakInterval = Math.max(...cards.map((c) => c.interval || 0), 0);
    return {
      avgInterval,
      matureCount,
      learningCount,
      maturePct,
      studyPace,
      peakInterval,
    };
  }, [cards, activeDays, totalReviews12w]);

  if (!isEnabled) return null;

  // Donut geometry for Button Click Rate
  const totalClicks = ratingBreakdown.total;
  const donutCirc = 213.63; // 2 * pi * 34
  const easyLen = totalClicks > 0 ? (ratingBreakdown.counts[4] / totalClicks) * donutCirc : 0;
  const goodLen = totalClicks > 0 ? (ratingBreakdown.counts[3] / totalClicks) * donutCirc : 0;
  const hardLen = totalClicks > 0 ? (ratingBreakdown.counts[2] / totalClicks) * donutCirc : 0;
  const againLen = totalClicks > 0 ? (ratingBreakdown.counts[1] / totalClicks) * donutCirc : 0;

  const activeCellDisplay = hoveredCell || selectedCell;

  return (
    <section className={cx('space-y-3 sm:space-y-4', className)}>
      {/* Section Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] font-mono">
            Study History & Retention
          </h2>
        </div>
        <span className="text-xs font-mono text-[var(--text-secondary)]">
          {totalReviews12w} reviews in 12 weeks · {streakDays}d streak
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
        {/* CARD 1: 12-WEEK ACTIVITY HEATMAP (Dot Matrix & Glass Style) */}
        <div className="relative rounded-2xl border border-white/[0.08] bg-[rgba(10,12,16,0.55)] dark:bg-[rgba(10,12,16,0.55)] backdrop-blur-md p-3.5 sm:p-4 shadow-card space-y-3 flex flex-col justify-between">
          {/* Specular highlight */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          {/* Header & Controls */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-500" />
              <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                12-Week Activity
              </h3>
            </div>

            <div className="flex items-center gap-2.5">
              {/* Dynamic Interactive Readout */}
              <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                {activeCellDisplay ? (
                  <span className="text-[var(--text-primary)] font-semibold">
                    {activeCellDisplay.date}: {heatmapMetric === 'accuracy'
                      ? (activeCellDisplay.accuracy !== null
                          ? `${activeCellDisplay.accuracy}% accuracy (${activeCellDisplay.count} reviews)`
                          : `${activeCellDisplay.count} reviews`)
                      : `${activeCellDisplay.count} ${activeCellDisplay.count === 1 ? 'review' : 'reviews'}`}
                  </span>
                ) : (
                  <span>Peak: {highestDay} cards/day</span>
                )}
              </div>

              {/* Metric Toggle Pill */}
              <div className="inline-flex items-center p-0.5 rounded-lg bg-black/40 border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setHeatmapMetric('reviews')}
                  className={cx(
                    'px-2 py-0.5 text-[10px] font-mono font-medium rounded-md transition',
                    heatmapMetric === 'reviews'
                      ? 'bg-white/15 text-white shadow-xs font-semibold'
                      : 'text-neutral-400 hover:text-white',
                  )}
                >
                  Reviews
                </button>
                <button
                  type="button"
                  onClick={() => setHeatmapMetric('accuracy')}
                  className={cx(
                    'px-2 py-0.5 text-[10px] font-mono font-medium rounded-md transition',
                    heatmapMetric === 'accuracy'
                      ? 'bg-white/15 text-white shadow-xs font-semibold'
                      : 'text-neutral-400 hover:text-white',
                  )}
                >
                  Accuracy
                </button>
              </div>
            </div>
          </div>

          {/* Compact Single-Row Stat Strip (Edit Card metadata style, retains test labels) */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap text-[11px] font-mono text-[var(--text-secondary)] px-2.5 py-1.5 rounded-xl bg-black/30 border border-white/[0.06]">
            <span>
              <span className="text-neutral-400 text-[10px] uppercase tracking-wider font-sans">Streak:</span>{' '}
              <strong className="text-[var(--text-primary)] font-semibold">{streakDays}d</strong>
            </span>
            <span className="text-white/10">·</span>
            <span>
              <span className="text-neutral-400 text-[10px] uppercase tracking-wider font-sans">Best streak:</span>{' '}
              <strong className="text-[var(--text-primary)] font-semibold">{bestStreak}d</strong>
            </span>
            <span className="text-white/10">·</span>
            <span>
              <span className="text-neutral-400 text-[10px] uppercase tracking-wider font-sans">Active days:</span>{' '}
              <strong className="text-[var(--text-primary)] font-semibold">{activeDays}d</strong>
            </span>
            <span className="text-white/10">·</span>
            <span>
              <span className="text-neutral-400 text-[10px] uppercase tracking-wider font-sans">Total reviews:</span>{' '}
              <strong className="text-[var(--text-primary)] font-semibold">{totalReviews12w}</strong>
            </span>
            <span className="text-white/10">·</span>
            <span>
              <span className="text-neutral-400 text-[10px] uppercase tracking-wider font-sans">Peak day:</span>{' '}
              <strong className="text-[var(--text-primary)] font-semibold">{highestDay}/day</strong>
            </span>
          </div>

          {/* Responsive Dot Matrix Heatmap Grid */}
          <div className="overflow-x-auto py-0.5">
            <div className="flex items-stretch gap-2 min-w-[280px]">
              {/* Day Labels */}
              <div className="flex flex-col justify-between text-[10px] font-mono text-[var(--text-secondary)] pr-1 select-none py-0.5 shrink-0">
                <span>Mon</span>
                <span>Wed</span>
                <span>Fri</span>
                <span>Sun</span>
              </div>

              {/* 12-Week Columns */}
              <div className="grid grid-flow-col grid-cols-12 gap-1 sm:gap-1.5 flex-1 w-full">
                {heatmapWeeks.map((week) => (
                  <div key={week.weekIdx} className="flex flex-col gap-1 sm:gap-1.5 w-full">
                    {week.days.map((day) => {
                      const count = day.count;
                      const accuracy = day.accuracy;
                      const isSelected = selectedCell?.date === day.date;
                      let bgClass = 'bg-zinc-200/50 dark:bg-zinc-800/60 border border-zinc-300/60 dark:border-zinc-700/60 hover:border-zinc-400 dark:hover:border-zinc-500';

                      if (heatmapMetric === 'reviews') {
                        if (count > 0 && count < 5) {
                          bgClass = 'bg-emerald-500/40 border border-emerald-500/60 shadow-xs';
                        } else if (count >= 5 && count < 12) {
                          bgClass = 'bg-emerald-500/70 border border-emerald-500/80 shadow-xs';
                        } else if (count >= 12 && count < 25) {
                          bgClass = 'bg-emerald-500 border border-emerald-400 shadow-xs';
                        } else if (count >= 25) {
                          bgClass = 'bg-emerald-400 border border-emerald-300 shadow-sm ring-1 ring-emerald-400/40';
                        }
                      } else {
                        // Accuracy mode
                        if (count === 0) {
                          bgClass = 'bg-zinc-200/40 dark:bg-zinc-800/40 border border-zinc-300/40 dark:border-zinc-700/40';
                        } else if (accuracy !== null && accuracy >= 80) {
                          bgClass = 'bg-emerald-500 border border-emerald-400 shadow-xs';
                        } else if (accuracy !== null && accuracy >= 60) {
                          bgClass = 'bg-amber-500 border border-amber-400 shadow-xs';
                        } else {
                          bgClass = 'bg-rose-500 border border-rose-400 shadow-xs';
                        }
                      }

                      return (
                        <div
                          key={day.date}
                          tabIndex={0}
                          role="button"
                          aria-label={`${day.date}: ${count} reviews${accuracy !== null ? `, ${accuracy}% accuracy` : ''}`}
                          onMouseEnter={() => setHoveredCell({ date: day.date, count, accuracy })}
                          onMouseLeave={() => setHoveredCell(null)}
                          onClick={() =>
                            setSelectedCell(
                              isSelected ? null : { date: day.date, count, accuracy },
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedCell(
                                isSelected ? null : { date: day.date, count, accuracy },
                              );
                            }
                          }}
                          className={cx(
                            'w-full aspect-square rounded-[3px] min-h-[9px] min-w-[9px] transition-all duration-150 hover:scale-125 cursor-pointer outline-none',
                            bgClass,
                            isSelected && 'ring-2 ring-[var(--accent)] scale-110',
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
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pt-1.5 border-t border-white/[0.06]">
            <span className="font-mono text-[10px]">84-day history</span>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px]">{heatmapMetric === 'reviews' ? 'Less' : 'Lower'}</span>
              {heatmapMetric === 'reviews' ? (
                <>
                  <div className="h-2 w-2 rounded-[2px] bg-zinc-200/50 dark:bg-zinc-800/60 border border-zinc-300/60 dark:border-zinc-700/60" />
                  <div className="h-2 w-2 rounded-[2px] bg-emerald-500/40 border border-emerald-500/60" />
                  <div className="h-2 w-2 rounded-[2px] bg-emerald-500/70 border border-emerald-500/80" />
                  <div className="h-2 w-2 rounded-[2px] bg-emerald-500 border border-emerald-400" />
                </>
              ) : (
                <>
                  <div className="h-2 w-2 rounded-[2px] bg-zinc-800/40 border border-zinc-700/40" />
                  <div className="h-2 w-2 rounded-[2px] bg-rose-500 border border-rose-400" />
                  <div className="h-2 w-2 rounded-[2px] bg-amber-500 border border-amber-400" />
                  <div className="h-2 w-2 rounded-[2px] bg-emerald-500 border border-emerald-400" />
                </>
              )}
              <span className="text-[10px]">{heatmapMetric === 'reviews' ? 'More' : 'Higher'}</span>
            </div>
          </div>
        </div>

        {/* CARD 2: WEEKLY RETENTION & BUTTON CLICK RATE / INTERVALS PACE */}
        <div className="relative rounded-2xl border border-white/[0.08] bg-[rgba(10,12,16,0.55)] dark:bg-[rgba(10,12,16,0.55)] backdrop-blur-md p-3.5 sm:p-4 shadow-card space-y-3 flex flex-col justify-between">
          {/* Specular highlight */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          {/* Header & View Mode Switcher */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                {rightView === 'retention' ? 'Weekly Retention' : 'Intervals & Pace'}
              </h3>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-black/40 border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setRightView('retention')}
                  className={cx(
                    'px-2 py-0.5 text-[10px] font-mono font-medium rounded-md transition',
                    rightView === 'retention'
                      ? 'bg-white/15 text-white shadow-xs font-semibold'
                      : 'text-neutral-400 hover:text-white',
                  )}
                >
                  Retention & Ratings
                </button>
                <button
                  type="button"
                  onClick={() => setRightView('intervals')}
                  className={cx(
                    'px-2 py-0.5 text-[10px] font-mono font-medium rounded-md transition',
                    rightView === 'intervals'
                      ? 'bg-white/15 text-white shadow-xs font-semibold'
                      : 'text-neutral-400 hover:text-white',
                  )}
                >
                  Intervals / Pace
                </button>
              </div>
            </div>
          </div>

          {rightView === 'retention' ? (
            <>
              {/* Sub-header retention status */}
              <div className="flex items-center justify-between text-xs font-mono text-[var(--text-secondary)]">
                <span>8-Week Performance</span>
                {overallRetention !== null ? (
                  <span className="font-bold text-[var(--state-review)]">
                    {overallRetention}% Retention Rate
                  </span>
                ) : (
                  <span>No review logs yet</span>
                )}
              </div>

              {/* Weekly Retention Bar Chart with Full-Height Glass Tracks */}
              <div className="grid grid-cols-8 gap-1.5 sm:gap-2 items-end h-20 pt-1 pb-1">
                {retentionSeries.map((w, idx) => {
                  const rate = w.retentionPercentage;
                  const hasReviews = rate !== null;
                  const heightPct = hasReviews ? Math.max(12, rate) : 0;

                  return (
                    <div
                      key={idx}
                      className="flex flex-col items-center justify-end h-full gap-1 group/ret"
                      title={`Week ${w.weekIndex + 1} (${w.startDate} - ${w.endDate}): ${
                        hasReviews
                          ? `${rate}% retention (${w.successfulReviews}/${w.totalReviews} good/easy)`
                          : 'No reviews'
                      }`}
                    >
                      <span
                        className={cx(
                          'text-[10px] font-mono font-bold tabular-nums',
                          hasReviews ? 'text-[var(--text-primary)]' : 'invisible',
                        )}
                      >
                        {hasReviews ? `${rate}%` : '0%'}
                      </span>

                      {/* Full-Height Subtle Glass Track */}
                      <div className="relative w-full max-w-[24px] sm:max-w-[28px] h-12 sm:h-14 rounded-[6px] overflow-hidden flex items-end justify-center bg-[rgba(15,23,42,0.05)] dark:bg-[rgba(255,255,255,0.04)] border border-[rgba(15,23,42,0.04)] dark:border-[rgba(255,255,255,0.03)]">
                        {hasReviews ? (
                          <div
                            style={{ height: `${heightPct}%` }}
                            className={cx(
                              'relative w-full rounded-md transition-all duration-300 flex flex-col justify-start',
                              rate >= 80
                                ? 'bg-[var(--state-review)] shadow-xs'
                                : rate >= 60
                                ? 'bg-[var(--state-learning)] shadow-xs'
                                : 'bg-rose-500 shadow-xs',
                            )}
                          >
                            <div className="w-full h-[1px] bg-white/50 rounded-t-sm shrink-0" />
                          </div>
                        ) : (
                          <div className="w-full h-1 bg-[rgba(15,23,42,0.08)] dark:bg-[rgba(255,255,255,0.06)] rounded-b-[5px]" />
                        )}
                      </div>

                      <span className="text-[10px] font-mono text-[var(--text-secondary)] font-semibold">
                        W{idx + 1}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Rating Distribution (Button click rate) Bento Section */}
              <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)] font-mono">
                  Rating Distribution (Button click rate)
                </span>

                <div className="flex items-center gap-3 sm:gap-4">
                  {/* Multi-Segment SVG Donut Ring */}
                  <div className="relative w-14 h-14 sm:w-16 sm:h-16 shrink-0 flex items-center justify-center">
                    <svg viewBox="0 0 88 88" className="w-full h-full -rotate-90">
                      <circle
                        cx="44"
                        cy="44"
                        r="34"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="7"
                        className="text-zinc-200/50 dark:text-zinc-800/80"
                      />
                      {easyLen > 0 && (
                        <circle
                          cx="44"
                          cy="44"
                          r="34"
                          fill="none"
                          stroke="var(--state-review)"
                          strokeWidth="7"
                          strokeDasharray={`${easyLen} ${donutCirc - easyLen}`}
                          strokeDashoffset="0"
                          className="transition-all duration-500"
                        />
                      )}
                      {goodLen > 0 && (
                        <circle
                          cx="44"
                          cy="44"
                          r="34"
                          fill="none"
                          stroke="var(--state-new)"
                          strokeWidth="7"
                          strokeDasharray={`${goodLen} ${donutCirc - goodLen}`}
                          strokeDashoffset={-easyLen}
                          className="transition-all duration-500"
                        />
                      )}
                      {hardLen > 0 && (
                        <circle
                          cx="44"
                          cy="44"
                          r="34"
                          fill="none"
                          stroke="var(--state-learning)"
                          strokeWidth="7"
                          strokeDasharray={`${hardLen} ${donutCirc - hardLen}`}
                          strokeDashoffset={-(easyLen + goodLen)}
                          className="transition-all duration-500"
                        />
                      )}
                      {againLen > 0 && (
                        <circle
                          cx="44"
                          cy="44"
                          r="34"
                          fill="none"
                          stroke="#f43f5e"
                          strokeWidth="7"
                          strokeDasharray={`${againLen} ${donutCirc - againLen}`}
                          strokeDashoffset={-(easyLen + goodLen + hardLen)}
                          className="transition-all duration-500"
                        />
                      )}
                    </svg>

                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none">
                      <span className="font-mono text-xs sm:text-sm font-extrabold text-[var(--text-primary)] tabular-nums leading-none">
                        {totalClicks}
                      </span>
                      <span className="text-[8px] font-sans font-medium uppercase tracking-wider text-[var(--text-secondary)] mt-0.5 leading-none">
                        clicks
                      </span>
                    </div>
                  </div>

                  {/* 4 Rating Bento Metric Items */}
                  <div className="grid grid-cols-2 gap-1.5 flex-1 w-full">
                    {/* Easy (4) */}
                    <div className="p-1.5 px-2 rounded-lg border border-white/[0.06] bg-black/20 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-review)] shadow-[0_0_6px_var(--state-review)] shrink-0" />
                        <span className="text-[10px] font-mono text-[var(--text-secondary)]">Easy (4)</span>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-xs font-bold font-mono text-[var(--text-primary)] tabular-nums">
                          {ratingBreakdown.counts[4]}
                        </span>
                        <span className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
                          {ratingBreakdown.percentages[4]}%
                        </span>
                      </div>
                    </div>

                    {/* Good (3) */}
                    <div className="p-1.5 px-2 rounded-lg border border-white/[0.06] bg-black/20 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-new)] shadow-[0_0_6px_var(--state-new)] shrink-0" />
                        <span className="text-[10px] font-mono text-[var(--text-secondary)]">Good (3)</span>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-xs font-bold font-mono text-[var(--text-primary)] tabular-nums">
                          {ratingBreakdown.counts[3]}
                        </span>
                        <span className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
                          {ratingBreakdown.percentages[3]}%
                        </span>
                      </div>
                    </div>

                    {/* Hard (2) */}
                    <div className="p-1.5 px-2 rounded-lg border border-white/[0.06] bg-black/20 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-learning)] shadow-[0_0_6px_var(--state-learning)] shrink-0" />
                        <span className="text-[10px] font-mono text-[var(--text-secondary)]">Hard (2)</span>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-xs font-bold font-mono text-[var(--text-primary)] tabular-nums">
                          {ratingBreakdown.counts[2]}
                        </span>
                        <span className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
                          {ratingBreakdown.percentages[2]}%
                        </span>
                      </div>
                    </div>

                    {/* Again (1) */}
                    <div className="p-1.5 px-2 rounded-lg border border-white/[0.06] bg-black/20 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.6)] shrink-0" />
                        <span className="text-[10px] font-mono text-[var(--text-secondary)]">Again (1)</span>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-xs font-bold font-mono text-[var(--text-primary)] tabular-nums">
                          {ratingBreakdown.counts[1]}
                        </span>
                        <span className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
                          {ratingBreakdown.percentages[1]}%
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          ) : (
            /* Intervals / Pace View */
            <div className="space-y-2.5 py-1 flex-1 flex flex-col justify-between">
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl border border-white/[0.06] bg-black/30">
                  <span className="text-[10px] uppercase font-mono tracking-wider text-[var(--text-secondary)] block">
                    Average Interval
                  </span>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className="text-lg sm:text-xl font-mono font-bold text-[var(--text-primary)] tabular-nums">
                      {intervalsAndPace.avgInterval}
                    </span>
                    <span className="text-xs font-mono text-[var(--text-secondary)]">days</span>
                  </div>
                  <span className="text-[10px] font-mono text-neutral-400 mt-0.5 block">
                    Peak: {intervalsAndPace.peakInterval}d
                  </span>
                </div>

                <div className="p-2.5 rounded-xl border border-white/[0.06] bg-black/30">
                  <span className="text-[10px] uppercase font-mono tracking-wider text-[var(--text-secondary)] block">
                    Daily Study Pace
                  </span>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className="text-lg sm:text-xl font-mono font-bold text-[var(--text-primary)] tabular-nums">
                      {intervalsAndPace.studyPace}
                    </span>
                    <span className="text-xs font-mono text-[var(--text-secondary)]">cards/day</span>
                  </div>
                  <span className="text-[10px] font-mono text-neutral-400 mt-0.5 block">
                    Active days: {activeDays}d
                  </span>
                </div>
              </div>

              {/* Mature vs Learning Proportion Bar */}
              <div className="p-2.5 rounded-xl border border-white/[0.06] bg-black/30 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[var(--text-primary)] font-semibold">
                    {intervalsAndPace.maturePct}% Mature Cards
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {intervalsAndPace.matureCount} mature · {intervalsAndPace.learningCount} young
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-black/40 overflow-hidden flex">
                  <div
                    style={{ width: `${intervalsAndPace.maturePct}%` }}
                    className="h-full bg-[var(--state-review)] transition-all duration-300"
                  />
                  <div
                    style={{ width: `${100 - intervalsAndPace.maturePct}%` }}
                    className="h-full bg-[var(--state-learning)] transition-all duration-300"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
