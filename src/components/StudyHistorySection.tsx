import { useMemo, useState } from 'react';
import { Flame, TrendingUp, Activity, X, Zap } from 'lucide-react';
import type { SRSCard, Rating } from '../types';
import { getReviewsPerDay, getWeeklyRetentionSeries } from '../lib/features/history';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { calculateStreak } from '../lib/stats';
import { srsToday, addDays } from '../lib/date';
import { cx } from '../lib/util';

interface StudyHistorySectionProps {
  cards: SRSCard[];
  statsDays?: Record<string, number>;
  now?: number;
  className?: string;
  onOpenWeakSpots?: () => void;
  onStartSprint?: (count: number) => void;
}

export function StudyHistorySection({
  cards,
  statsDays = {},
  now = Date.now(),
  className,
  onOpenWeakSpots,
  onStartSprint,
}: StudyHistorySectionProps) {
  const isEnabled = isFeatureEnabled('studyHistory');

  // Heatmap interactive state
  const [heatmapMetric, setHeatmapMetric] = useState<'reviews' | 'accuracy'>('reviews');
  const [hoveredCell, setHoveredCell] = useState<{ date: string; count: number; accuracy: number | null } | null>(null);
  const [selectedCell, setSelectedCell] = useState<{ date: string; count: number; accuracy: number | null } | null>(null);

  // Right card interactive view mode & selection states
  const [rightView, setRightView] = useState<'retention' | 'intervals'>('retention');
  const [selectedWeekIdx, setSelectedWeekIdx] = useState<number | null>(null);
  const [selectedRating, setSelectedRating] = useState<Rating | null>(null);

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

  // Daily ratings mapping
  const dailyRatingMap = useMemo(() => {
    const map: Record<string, Record<Rating, number>> = {};
    for (const entry of allReviewEntries) {
      const d = srsToday(entry.t);
      if (!map[d]) map[d] = { 1: 0, 2: 0, 3: 0, 4: 0 };
      if (map[d][entry.r] !== undefined) {
        map[d][entry.r]++;
      }
    }
    return map;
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

  // 12-Week totals for the mini sparkline
  const weeklyTotals = useMemo(() => {
    return heatmapWeeks.map((w) => w.days.reduce((acc, d) => acc + d.count, 0));
  }, [heatmapWeeks]);
  const maxWeeklyTotal = useMemo(() => Math.max(...weeklyTotals, 1), [weeklyTotals]);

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

  const todayKey = srsToday(now);

  // 14-Day Accuracy Trend Series & Sparkline Path
  const accuracyTrend14d = useMemo(() => {
    const list: { date: string; label: string; acc: number | null; total: number }[] = [];
    let sumAcc = 0;
    let countAcc = 0;

    for (let i = 13; i >= 0; i--) {
      const dStr = addDays(todayKey, -i);
      const acc = dailyAccuracyMap[dStr];
      const count = dailyHistory.find((h) => h.date === dStr)?.count || 0;
      if (acc !== undefined && acc !== null) {
        list.push({ date: dStr, label: dStr.slice(5), acc, total: count });
        sumAcc += acc;
        countAcc++;
      } else {
        list.push({ date: dStr, label: dStr.slice(5), acc: null, total: count });
      }
    }

    const avgAcc = countAcc > 0 ? Math.round(sumAcc / countAcc) : null;
    return { points: list, avgAcc };
  }, [dailyAccuracyMap, dailyHistory, todayKey]);

  const accuracySparkPath = useMemo(() => {
    const validPoints = accuracyTrend14d.points
      .map((pt, i) => {
        if (pt.acc === null) return null;
        const x = (i / 13) * 260 + 10;
        const y = 28 - (pt.acc / 100) * 24;
        return { x, y };
      })
      .filter((p): p is { x: number; y: number } => p !== null);

    if (validPoints.length === 0) {
      return { line: '', area: '' };
    }
    if (validPoints.length === 1) {
      const p = validPoints[0];
      return {
        line: `M 10 ${p.y} L 270 ${p.y}`,
        area: `M 10 ${p.y} L 270 ${p.y} L 270 32 L 10 32 Z`,
      };
    }

    const line = validPoints.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const first = validPoints[0];
    const last = validPoints[validPoints.length - 1];
    const area = `${line} L ${last.x.toFixed(1)} 32 L ${first.x.toFixed(1)} 32 Z`;
    return { line, area };
  }, [accuracyTrend14d]);

  // Backlog Burn-Down Metrics & Projection Path
  const currentDueCount = useMemo(() => {
    return cards.filter((c) => c.state !== 'new' && c.dueDate && c.dueDate <= todayKey).length;
  }, [cards, todayKey]);

  const burnDownPace = Math.max(10, intervalsAndPace.studyPace || 15);

  const burnDownSeries = useMemo(() => {
    const series: { day: number; label: string; count: number }[] = [];
    let remaining = currentDueCount;
    for (let i = 0; i < 14; i++) {
      const dStr = addDays(todayKey, i);
      series.push({
        day: i,
        label: dStr.slice(5),
        count: Math.max(0, remaining),
      });
      remaining = Math.max(0, remaining - burnDownPace);
    }
    const daysToZero = currentDueCount > 0 ? Math.ceil(currentDueCount / burnDownPace) : 0;
    const zeroDate = daysToZero > 0 ? addDays(todayKey, daysToZero) : todayKey;
    return { series, daysToZero, zeroDate };
  }, [currentDueCount, burnDownPace, todayKey]);

  const burnDownPath = useMemo(() => {
    const maxVal = Math.max(currentDueCount, 1);
    const pts = burnDownSeries.series.map((pt, i) => {
      const x = (i / 13) * 260 + 10;
      const y = 38 - (pt.count / maxVal) * 32;
      return { x, y };
    });

    const line = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const first = pts[0];
    const last = pts[pts.length - 1];
    const area = `${line} L ${last.x.toFixed(1)} 42 L ${first.x.toFixed(1)} 42 Z`;
    return { line, area };
  }, [burnDownSeries, currentDueCount]);

  if (!isEnabled) return null;

  // Donut geometry for Button Click Rate
  const totalClicks = ratingBreakdown.total;
  const donutCirc = 213.63; // 2 * pi * 34
  const easyLen = totalClicks > 0 ? (ratingBreakdown.counts[4] / totalClicks) * donutCirc : 0;
  const goodLen = totalClicks > 0 ? (ratingBreakdown.counts[3] / totalClicks) * donutCirc : 0;
  const hardLen = totalClicks > 0 ? (ratingBreakdown.counts[2] / totalClicks) * donutCirc : 0;
  const againLen = totalClicks > 0 ? (ratingBreakdown.counts[1] / totalClicks) * donutCirc : 0;

  const activeCellDisplay = hoveredCell || selectedCell;
  const activeDayRatings = selectedCell ? (dailyRatingMap[selectedCell.date] || { 1: 0, 2: 0, 3: 0, 4: 0 }) : null;

  const formatSelectedDate = (dateStr: string) => {
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const [y, m, d] = parts.map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  };

  return (
    <section className={cx('space-y-2.5 sm:space-y-3', className)}>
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* CARD 1: 12-WEEK ACTIVITY (Side-by-Side Matrix + Interactive Overview Panel) */}
        <div className="glass-panel relative rounded-2xl p-3 sm:p-3.5 shadow-card flex flex-col justify-between gap-2.5">
          {/* Header & Metric Controls */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-500" />
              <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                12-Week Activity
              </h3>
            </div>

            <div className="flex items-center gap-2">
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
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-inset)] border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setHeatmapMetric('reviews')}
                  className={cx(
                    'px-2 py-0.5 text-[10px] font-mono font-medium rounded-md transition cursor-pointer',
                    heatmapMetric === 'reviews'
                      ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Reviews
                </button>
                <button
                  type="button"
                  onClick={() => setHeatmapMetric('accuracy')}
                  className={cx(
                    'px-2 py-0.5 text-[10px] font-mono font-medium rounded-md transition cursor-pointer',
                    heatmapMetric === 'accuracy'
                      ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Accuracy
                </button>
              </div>
            </div>
          </div>

          {/* Side-by-Side: Left Heatmap Matrix + Right Interactive Overview Well */}
          <div className="flex flex-col sm:flex-row items-stretch gap-3">
            {/* Left: 12-Week x 7-Day Matrix with Fixed Glass Squircles (~135px tall) */}
            <div className="shrink-0 flex flex-col justify-between">
              <div className="flex items-stretch gap-1.5">
                {/* Day Labels */}
                <div className="flex flex-col justify-between text-[10px] font-mono text-[var(--text-secondary)] pr-1 select-none py-0.5 shrink-0 h-[135px]">
                  <span>Mon</span>
                  <span>Wed</span>
                  <span>Fri</span>
                  <span>Sun</span>
                </div>

                {/* 12-Week Columns */}
                <div className="grid grid-flow-col grid-cols-12 gap-1 sm:gap-1.5 h-[135px]">
                  {heatmapWeeks.map((week) => (
                    <div key={week.weekIdx} className="flex flex-col justify-between h-full">
                      {week.days.map((day) => {
                        const count = day.count;
                        const accuracy = day.accuracy;
                        const isSelected = selectedCell?.date === day.date;
                        let bgClass = 'bg-[var(--surface-inset)] border border-[var(--border-subtle)] hover:border-[var(--accent)]/40';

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
                            bgClass = 'bg-[var(--surface-inset)] border border-[var(--border-subtle)]';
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
                              'w-[15px] h-[15px] sm:w-[17px] sm:h-[17px] rounded-[4px] shrink-0 transition-all duration-150 cursor-pointer outline-none',
                              bgClass,
                              isSelected && 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--surface-card)] scale-110 z-10',
                            )}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              {/* Legend */}
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pt-1.5 border-t border-[var(--border-subtle)] mt-1.5">
                <span className="font-mono text-[10px]">84-day history</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px]">{heatmapMetric === 'reviews' ? 'Less' : 'Lower'}</span>
                  {heatmapMetric === 'reviews' ? (
                    <>
                      <div className="h-2 w-2 rounded-[2px] bg-[var(--surface-inset)] border border-[var(--border-subtle)]" />
                      <div className="h-2 w-2 rounded-[2px] bg-emerald-500/40 border border-emerald-500/60" />
                      <div className="h-2 w-2 rounded-[2px] bg-emerald-500/70 border border-emerald-500/80" />
                      <div className="h-2 w-2 rounded-[2px] bg-emerald-500 border border-emerald-400" />
                    </>
                  ) : (
                    <>
                      <div className="h-2 w-2 rounded-[2px] bg-[var(--surface-inset)] border border-[var(--border-subtle)]" />
                      <div className="h-2 w-2 rounded-[2px] bg-rose-500 border border-rose-400" />
                      <div className="h-2 w-2 rounded-[2px] bg-amber-500 border border-amber-400" />
                      <div className="h-2 w-2 rounded-[2px] bg-emerald-500 border border-emerald-400" />
                    </>
                  )}
                  <span className="text-[10px]">{heatmapMetric === 'reviews' ? 'More' : 'Higher'}</span>
                </div>
              </div>

              {/* 14-Day Accuracy Trend Sparkline */}
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-[var(--text-secondary)] font-bold uppercase tracking-wider flex items-center gap-1">
                    <Activity className="h-3 w-3 text-emerald-400" />
                    <span>Accuracy Trend (14d)</span>
                  </span>
                  <span className="text-emerald-400 font-bold">
                    {accuracyTrend14d.avgAcc !== null ? `${accuracyTrend14d.avgAcc}% avg` : 'No logs yet'}
                  </span>
                </div>
                <div className="h-8 w-full rounded-lg bg-[var(--surface-inset)]/60 p-1 flex items-center">
                  <svg className="w-full h-full" viewBox="0 0 280 32" preserveAspectRatio="none">
                    <defs>
                      <linearGradient id="accSparkGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity="0.35" />
                        <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>
                    {accuracySparkPath.area && (
                      <path d={accuracySparkPath.area} fill="url(#accSparkGrad)" />
                    )}
                    {accuracySparkPath.line && (
                      <path
                        d={accuracySparkPath.line}
                        fill="none"
                        stroke="#10b981"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {accuracyTrend14d.points.map((pt, i) => {
                      if (pt.acc === null) return null;
                      const x = (i / 13) * 260 + 10;
                      const y = 28 - (pt.acc / 100) * 24;
                      return (
                        <circle
                          key={pt.date}
                          cx={x}
                          cy={y}
                          r="2.5"
                          className="fill-emerald-400 stroke-black stroke-1"
                        >
                          <title>{`${pt.date}: ${pt.acc}% accuracy (${pt.total} reviews)`}</title>
                        </circle>
                      );
                    })}
                  </svg>
                </div>
              </div>
            </div>

            {/* Right: Interactive Overview Well */}
            <div className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5 sm:p-3 flex flex-col justify-between min-h-[145px]">
              {selectedCell ? (
                /* Daily Breakdown */
                <div className="space-y-2 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-center justify-between pb-1.5 border-b border-[var(--border-subtle)]">
                      <span className="font-bold text-xs font-mono text-[var(--text-primary)]">
                        {formatSelectedDate(selectedCell.date)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedCell(null)}
                        className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)] transition cursor-pointer"
                      >
                        Reset to 12w
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-xs font-mono mt-1.5">
                      <div className="p-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[10px] uppercase font-sans text-[var(--text-secondary)] block">Cards Reviewed</span>
                        <span className="text-sm sm:text-base font-extrabold text-[var(--text-primary)] tabular-nums">{selectedCell.count}</span>
                      </div>
                      <div className="p-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[10px] uppercase font-sans text-[var(--text-secondary)] block">Accuracy</span>
                        <span className="text-sm sm:text-base font-extrabold text-[var(--text-primary)] tabular-nums">
                          {selectedCell.accuracy !== null ? `${selectedCell.accuracy}%` : 'N/A'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] uppercase font-sans font-semibold text-[var(--text-secondary)] block mb-1">
                      Ratings Split
                    </span>
                    <div className="grid grid-cols-4 gap-1 text-[11px] font-mono">
                      <div className="p-1 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[9px] text-[var(--text-secondary)] block">Easy (4)</span>
                        <span className="font-bold text-[var(--state-review)] tabular-nums">{activeDayRatings ? activeDayRatings[4] : 0}</span>
                      </div>
                      <div className="p-1 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[9px] text-[var(--text-secondary)] block">Good (3)</span>
                        <span className="font-bold text-[var(--state-new)] tabular-nums">{activeDayRatings ? activeDayRatings[3] : 0}</span>
                      </div>
                      <div className="p-1 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[9px] text-[var(--text-secondary)] block">Hard (2)</span>
                        <span className="font-bold text-[var(--state-learning)] tabular-nums">{activeDayRatings ? activeDayRatings[2] : 0}</span>
                      </div>
                      <div className="p-1 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[9px] text-[var(--text-secondary)] block">Again (1)</span>
                        <span className="font-bold text-rose-500 tabular-nums">{activeDayRatings ? activeDayRatings[1] : 0}</span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* 12-Week High-Level Summary */
                <div className="space-y-2 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-center justify-between pb-1.5 border-b border-[var(--border-subtle)] mb-1.5">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                        12-Week Summary
                      </span>
                      <span className="text-[11px] font-mono font-semibold text-[var(--text-primary)] whitespace-nowrap">
                        Total reviews: <strong className="font-bold">{totalReviews12w}</strong>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-xs font-mono">
                      <div className="p-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[10px] uppercase font-sans text-[var(--text-secondary)] block">Streak</span>
                        <strong className="text-[var(--text-primary)] font-bold tabular-nums">{streakDays}d</strong>
                      </div>
                      <div className="p-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[10px] uppercase font-sans text-[var(--text-secondary)] block">Best streak</span>
                        <strong className="text-[var(--text-primary)] font-bold tabular-nums">{bestStreak}d</strong>
                      </div>
                      <div className="p-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[10px] uppercase font-sans text-[var(--text-secondary)] block">Active days</span>
                        <strong className="text-[var(--text-primary)] font-bold tabular-nums">{activeDays}d</strong>
                      </div>
                      <div className="p-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[10px] uppercase font-sans text-[var(--text-secondary)] block">Peak day</span>
                        <strong className="text-[var(--text-primary)] font-bold tabular-nums">{highestDay}/day</strong>
                      </div>
                    </div>
                  </div>

                  {/* Sparkline track */}
                  <div className="pt-1.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-[10px] font-mono text-[var(--text-secondary)]">
                    <span>Weekly activity:</span>
                    <div className="flex items-end gap-1 h-4">
                      {weeklyTotals.map((tot, i) => (
                        <div
                          key={i}
                          style={{ height: `${maxWeeklyTotal > 0 ? Math.max(3, Math.round((tot / maxWeeklyTotal) * 16)) : 3}px` }}
                          className="w-1.5 rounded-t-[1px] bg-[var(--accent)]/50 hover:bg-[var(--accent)] transition"
                          title={`Week ${i + 1}: ${tot} reviews`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* CARD 2: WEEKLY RETENTION & RATING DISTRIBUTION */}
        <div className="glass-panel relative rounded-2xl p-3 sm:p-3.5 shadow-card space-y-2.5 flex flex-col justify-between">
          {/* Header & View Mode Switcher */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                {rightView === 'retention' ? 'Weekly Retention' : 'Intervals & Pace'}
              </h3>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-inset)] border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setRightView('retention')}
                  className={cx(
                    'px-2 py-0.5 text-[10px] font-mono font-medium rounded-md transition cursor-pointer',
                    rightView === 'retention'
                      ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Retention & Ratings
                </button>
                <button
                  type="button"
                  onClick={() => setRightView('intervals')}
                  className={cx(
                    'px-2 py-0.5 text-[10px] font-mono font-medium rounded-md transition cursor-pointer',
                    rightView === 'intervals'
                      ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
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

              {/* Weekly Retention Bar Chart with 52px Compact Tracks */}
              <div className="grid grid-cols-8 gap-1 sm:gap-1.5 items-end h-[52px] pt-0.5 pb-0.5 select-none">
                {retentionSeries.map((w, idx) => {
                  const rate = w.retentionPercentage;
                  const hasReviews = rate !== null;
                  const heightPct = hasReviews ? Math.max(12, rate) : 0;
                  const isSelected = selectedWeekIdx === idx;

                  return (
                    <div
                      key={idx}
                      tabIndex={0}
                      role="button"
                      aria-label={`Week ${w.weekIndex + 1}: ${hasReviews ? `${rate}% retention` : 'No reviews'}`}
                      onClick={() => {
                        setSelectedWeekIdx(selectedWeekIdx === idx ? null : idx);
                        setSelectedRating(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedWeekIdx(selectedWeekIdx === idx ? null : idx);
                          setSelectedRating(null);
                        }
                      }}
                      className={cx(
                        'flex flex-col items-center justify-end h-full gap-0.5 group/ret outline-none rounded-md p-0.5 transition cursor-pointer',
                        isSelected && 'bg-[var(--surface-elevated)] ring-1 ring-[var(--accent)]',
                      )}
                      title={`Week ${w.weekIndex + 1} (${w.startDate} to ${w.endDate}): ${
                        hasReviews
                          ? `${rate}% retention (${w.successfulReviews}/${w.totalReviews} good/easy)`
                          : 'No reviews'
                      } - Click for breakdown`}
                    >
                      {/* Percent Numeral */}
                      <span className="text-[9px] font-mono font-bold text-[var(--text-secondary)] group-hover/ret:text-[var(--text-primary)] tabular-nums">
                        {hasReviews ? `${rate}%` : ''}
                      </span>

                      {/* Bar Track */}
                      <div className="relative w-full max-w-[24px] sm:max-w-[28px] h-7 rounded-[4px] overflow-hidden flex items-end justify-center bg-[var(--surface-inset)] border border-[var(--border-subtle)]">
                        {hasReviews ? (
                          <div
                            style={{ height: `${heightPct}%` }}
                            className={cx(
                              'relative w-full rounded-t-[3px] transition-all duration-300',
                              isSelected
                                ? 'bg-[var(--accent)] shadow-xs'
                                : rate >= 85
                                ? 'bg-[var(--state-review)]'
                                : rate >= 65
                                ? 'bg-amber-500'
                                : 'bg-rose-500',
                            )}
                          >
                            <div className="w-full h-[1px] bg-white/50 rounded-t-sm" />
                          </div>
                        ) : null}
                      </div>

                      {/* Week Label */}
                      <span className={cx(
                        'text-[9px] font-mono transition-colors',
                        isSelected ? 'text-[var(--accent)] font-bold' : 'text-[var(--text-secondary)]',
                      )}>
                        W{w.weekIndex + 1}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Bottom: Donut + 4 Rating Pills */}
              <div className="pt-2 border-t border-[var(--border-subtle)]">
                <div className="flex items-center gap-3">
                  {/* SVG Donut */}
                  <div className="relative w-14 h-14 sm:w-16 sm:h-16 shrink-0 flex items-center justify-center">
                    <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 88 88">
                      <circle
                        cx="44"
                        cy="44"
                        r="34"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="7"
                        className="text-[var(--border-subtle)] opacity-40"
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
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRating(selectedRating === 4 ? null : 4);
                        setSelectedWeekIdx(null);
                      }}
                      className={cx(
                        'p-1.5 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] flex items-center justify-between transition cursor-pointer text-left',
                        selectedRating === 4 && 'ring-1 ring-[var(--state-review)] bg-[var(--surface-elevated)]',
                      )}
                      title="Easy: Click to see breakdown"
                    >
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
                    </button>

                    {/* Good (3) */}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRating(selectedRating === 3 ? null : 3);
                        setSelectedWeekIdx(null);
                      }}
                      className={cx(
                        'p-1.5 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] flex items-center justify-between transition cursor-pointer text-left',
                        selectedRating === 3 && 'ring-1 ring-[var(--state-new)] bg-[var(--surface-elevated)]',
                      )}
                      title="Good: Click to see breakdown"
                    >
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
                    </button>

                    {/* Hard (2) */}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRating(selectedRating === 2 ? null : 2);
                        setSelectedWeekIdx(null);
                      }}
                      className={cx(
                        'p-1.5 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] flex items-center justify-between transition cursor-pointer text-left',
                        selectedRating === 2 && 'ring-1 ring-[var(--state-learning)] bg-[var(--surface-elevated)]',
                      )}
                      title="Hard: Click to see breakdown"
                    >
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
                    </button>

                    {/* Again (1) */}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRating(selectedRating === 1 ? null : 1);
                        setSelectedWeekIdx(null);
                      }}
                      className={cx(
                        'p-1.5 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] flex items-center justify-between transition cursor-pointer text-left',
                        selectedRating === 1 && 'ring-1 ring-rose-500 bg-[var(--surface-elevated)]',
                      )}
                      title="Again: Click to see breakdown"
                    >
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
                    </button>
                  </div>
                </div>
              </div>

              {/* High-Level Breakdown Strip */}
              <div className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-xs font-mono flex items-center justify-between gap-2">
                {selectedRating ? (
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[11px] text-[var(--text-primary)]">
                      {selectedRating === 1 && (
                        <>
                          <strong className="text-rose-500 font-bold">Again (Lapsed):</strong> {ratingBreakdown.counts[1]} reviews ({ratingBreakdown.percentages[1]}% of clicks) · Indicates cards needing shorter intervals
                        </>
                      )}
                      {selectedRating === 2 && (
                        <>
                          <strong className="text-[var(--state-learning)] font-bold">Hard:</strong> {ratingBreakdown.counts[2]} reviews ({ratingBreakdown.percentages[2]}% of clicks) · Recalled with significant effort, intervals grow moderately
                        </>
                      )}
                      {selectedRating === 3 && (
                        <>
                          <strong className="text-[var(--state-new)] font-bold">Good:</strong> {ratingBreakdown.counts[3]} reviews ({ratingBreakdown.percentages[3]}% of clicks) · Recalled with correct hesitation, standard SM-2 expansion
                        </>
                      )}
                      {selectedRating === 4 && (
                        <>
                          <strong className="text-[var(--state-review)] font-bold">Easy:</strong> {ratingBreakdown.counts[4]} reviews ({ratingBreakdown.percentages[4]}% of clicks) · Instant recall, accelerated ease factor and longer interval
                        </>
                      )}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {selectedRating === 1 && onOpenWeakSpots && isFeatureEnabled('weakSpots') && (
                        <button
                          type="button"
                          onClick={onOpenWeakSpots}
                          className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500 text-black hover:bg-amber-400 transition cursor-pointer"
                        >
                          Drill Weak Spots
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedRating(null)}
                        className="p-1 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        title="Clear selection"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ) : selectedWeekIdx !== null ? (
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[11px] text-[var(--text-primary)]">
                      <strong>Week {selectedWeekIdx + 1}:</strong> {retentionSeries[selectedWeekIdx].retentionPercentage !== null ? `${retentionSeries[selectedWeekIdx].retentionPercentage}% pass rate` : 'No reviews'} · {retentionSeries[selectedWeekIdx].totalReviews} reviews total
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedWeekIdx(null)}
                      className="p-1 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      title="Clear selection"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] w-full">
                    <span>Click any Week bar or Rating pill for metrics</span>
                    <span className="font-bold text-[var(--state-review)]">
                      {overallRetention !== null ? `${overallRetention}% Retention` : 'No logs yet'}
                    </span>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Intervals / Pace View */
            <div className="space-y-2 py-0.5 flex-1 flex flex-col justify-between">
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)]">
                  <span className="text-[10px] uppercase font-mono tracking-wider text-[var(--text-secondary)] block">
                    Average Interval
                  </span>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className="text-lg sm:text-xl font-mono font-bold text-[var(--text-primary)] tabular-nums">
                      {intervalsAndPace.avgInterval}
                    </span>
                    <span className="text-xs font-mono text-[var(--text-secondary)]">days</span>
                  </div>
                  <span className="text-[10px] font-mono text-[var(--text-tertiary)] mt-0.5 block">
                    Peak: {intervalsAndPace.peakInterval}d
                  </span>
                </div>

                <div className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)]">
                  <span className="text-[10px] uppercase font-mono tracking-wider text-[var(--text-secondary)] block">
                    Daily Study Pace
                  </span>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className="text-lg sm:text-xl font-mono font-bold text-[var(--text-primary)] tabular-nums">
                      {intervalsAndPace.studyPace}
                    </span>
                    <span className="text-xs font-mono text-[var(--text-secondary)]">cards/day</span>
                  </div>
                  <span className="text-[10px] font-mono text-[var(--text-tertiary)] mt-0.5 block">
                    Active days: {activeDays}d
                  </span>
                </div>
              </div>

              {/* Mature vs Learning Proportion Bar */}
              <div className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[var(--text-primary)] font-semibold">
                    {intervalsAndPace.maturePct}% Mature Cards
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {intervalsAndPace.matureCount} mature · {intervalsAndPace.learningCount} young
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--border-subtle)] overflow-hidden flex">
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

      {/* CARD 3: 14-DAY BACKLOG BURN-DOWN & MOMENTUM SPRINT */}
      <div className="glass-panel relative rounded-2xl p-3 sm:p-4 shadow-card space-y-3">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent" />
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-amber-400" />
            <div>
              <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                14-Day Backlog Burn-Down
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)] font-mono">
                {currentDueCount > 0
                  ? `${currentDueCount} cards due · Pace projection ~${burnDownPace} cards/day`
                  : 'All caught up · Zero backlog'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={cx(
                'px-2 py-0.5 rounded-full text-[10px] font-mono font-bold',
                burnDownSeries.daysToZero === 0
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : burnDownSeries.daysToZero <= 3
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
              )}
            >
              {burnDownSeries.daysToZero === 0 ? 'Caught Up' : `Clear in ~${burnDownSeries.daysToZero}d`}
            </span>

            {currentDueCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (onStartSprint) onStartSprint(10);
                  else if (onOpenWeakSpots) onOpenWeakSpots();
                }}
                className="btn-primary min-h-[30px] h-7 px-3 text-xs font-bold text-[#0a0c10] flex items-center gap-1 cursor-pointer"
              >
                <Zap className="h-3 w-3" />
                <span>Start 10-Card Sprint</span>
              </button>
            )}
          </div>
        </div>

        {/* Burn-Down SVG Chart */}
        <div className="space-y-1">
          <div className="h-14 w-full rounded-xl bg-[var(--surface-inset)]/70 p-2 flex items-center">
            <svg className="w-full h-full" viewBox="0 0 280 44" preserveAspectRatio="none">
              <defs>
                <linearGradient id="burnDownGrad" x1="0%" y1="0%" x2="0%" y2="1">
                  <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.3" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.05" />
                </linearGradient>
              </defs>
              {burnDownPath.area && (
                <path d={burnDownPath.area} fill="url(#burnDownGrad)" />
              )}
              {burnDownPath.line && (
                <path
                  d={burnDownPath.line}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {burnDownSeries.series.map((pt, i) => {
                const maxVal = Math.max(currentDueCount, 1);
                const x = (i / 13) * 260 + 10;
                const y = 38 - (pt.count / maxVal) * 32;
                return (
                  <circle
                    key={pt.day}
                    cx={x}
                    cy={y}
                    r={i === 0 ? 3.5 : 2}
                    className={i === 0 ? "fill-amber-400 stroke-black stroke-1" : "fill-emerald-400"}
                  >
                    <title>{`Day ${pt.day} (${pt.label}): ${pt.count} cards remaining`}</title>
                  </circle>
                );
              })}
            </svg>
          </div>
          <div className="flex items-center justify-between text-[9px] font-mono text-[var(--text-secondary)] px-1">
            <span>Today ({currentDueCount} due)</span>
            <span>Day 7 (~{burnDownSeries.series[7]?.count ?? 0} due)</span>
            <span>Day 14 ({burnDownSeries.series[13]?.count ?? 0} due)</span>
          </div>
        </div>
      </div>
    </section>
  );
}
