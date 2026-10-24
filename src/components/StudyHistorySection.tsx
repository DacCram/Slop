import { useMemo, useState } from 'react';
import { Flame, TrendingUp, Activity, X, Zap } from 'lucide-react';
import type { SRSCard, Rating, Deck } from '../types';
import { getReviewsPerDay, getWeeklyRetentionSeries, hasMeaningfulActivityData, calculatePerDeckRetention, calculateForecastAccuracy } from '../lib/features/history';
import { useOptionalStore } from '../store/StoreContext';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { computeBurnDownProjection } from '../lib/features/vacationBacklog';
import { calculateStreak, distributePercentages100 } from '../lib/stats';
import { srsToday, addDays } from '../lib/date';
import { readSetting, writeSetting } from '../lib/repo';
import { cx } from '../lib/util';

interface StudyHistorySectionProps {
  cards: SRSCard[];
  decks?: Deck[];
  statsDays?: Record<string, number>;
  now?: number;
  className?: string;
  onOpenWeakSpots?: () => void;
  onStartSprint?: (count: number) => void;
}

export function StudyHistorySection({
  cards,
  decks,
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

  // Accuracy Trend interactive state (14D | 30D window + point selection/hover)
  const [accWindow, setAccWindow] = useState<14 | 30>(14);
  const [hoveredAccDate, setHoveredAccDate] = useState<string | null>(null);
  const [selectedAccDate, setSelectedAccDate] = useState<string | null>(null);

  // Right card interactive view mode & selection states
  const [rightView, setRightView] = useState<'retention' | 'intervals'>('retention');
  const [selectedWeekIdx, setSelectedWeekIdx] = useState<number | null>(null);
  const [selectedRating, setSelectedRating] = useState<Rating | null>(null);

  // Backlog Burn-Down interactive state (pace simulator + point selection/hover)
  const [paceBoost, setPaceBoost] = useState<0 | 15 | 30 | 50>(() => {
    const stored = readSetting('recall.burndown.pace');
    const val = Number(stored);
    if (val === 15 || val === 30 || val === 50) return val;
    return 0;
  });

  const handlePaceBoostChange = (boost: 0 | 15 | 30 | 50) => {
    setPaceBoost(boost);
    writeSetting('recall.burndown.pace', String(boost));
  };
  const [hoveredBurnIdx, setHoveredBurnIdx] = useState<number | null>(null);
  const [selectedBurnIdx, setSelectedBurnIdx] = useState<number | null>(null);

  // All review log entries from cards
  const allReviewEntries = useMemo(() => {
    return cards.flatMap((c) => c.history ?? []);
  }, [cards]);

  const hasReviewEntries = allReviewEntries.length > 0;

  const optionalStore = useOptionalStore();
  const effectiveDecks = useMemo(() => decks || optionalStore?.data?.decks || [], [decks, optionalStore?.data?.decks]);

  // Compute 12-week daily reviews from pure core
  const dailyHistory = useMemo(() => {
    const raw = getReviewsPerDay(cards, 12, now);
    // Card review logs are authoritative when present
    return raw.map((d) => ({
      date: d.date,
      count: hasReviewEntries ? d.count : (statsDays[d.date] || 0),
    }));
  }, [cards, statsDays, now, hasReviewEntries]);

  const hasData = useMemo(() => hasMeaningfulActivityData(dailyHistory), [dailyHistory]);
  const [gridExpanded, setGridExpanded] = useState<boolean>(false);
  const isGridVisible = hasData || gridExpanded;

  const deckRetention = useMemo(
    () => calculatePerDeckRetention(effectiveDecks, 30, now),
    [effectiveDecks, now],
  );

  const forecastAccuracy = useMemo(
    () => calculateForecastAccuracy(effectiveDecks),
    [effectiveDecks],
  );

  // Compute 8-week retention trend series from pure core
  const retentionSeries = useMemo(() => {
    return getWeeklyRetentionSeries(cards, 8, now);
  }, [cards, now]);

  // Rating counts breakdown (1 = Again, 2 = Hard, 3 = Good, 4 = Easy)
  const ratingBreakdown = useMemo(() => {
    const counts: Record<Rating, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const e of allReviewEntries) {
      if (counts[e.r] !== undefined) {
        counts[e.r]++;
      }
    }
    const total = allReviewEntries.length;
    const roundedPcts = distributePercentages100([counts[1], counts[2], counts[3], counts[4]]);
    return {
      total,
      counts,
      percentages: {
        1: roundedPcts[0],
        2: roundedPcts[1],
        3: roundedPcts[2],
        4: roundedPcts[3],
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
      if (d.count > 0) mergedMap[d.date] = Math.max(mergedMap[d.date] || 0, d.count);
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

  const formatSelectedDate = (dateStr: string) => {
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const [y, m, d] = parts.map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    return dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  };

  const formatShortDate = (dateStr: string) => {
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const [y, m, d] = parts.map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  };

  // Interactive Accuracy Trend Series (14D or 30D) & Sparkline Path
  const accuracyTrend = useMemo(() => {
    const list: { date: string; label: string; acc: number | null; displayAcc: number; total: number }[] = [];
    let sumAcc = 0;
    let countAcc = 0;

    for (let i = accWindow - 1; i >= 0; i--) {
      const dStr = addDays(todayKey, -i);
      const count = dailyHistory.find((h) => h.date === dStr)?.count || (statsDays[dStr] ?? 0);
      const rawAcc = dailyAccuracyMap[dStr] ?? (count > 0 ? 100 : null);
      if (rawAcc !== null) {
        list.push({ date: dStr, label: dStr.slice(5), acc: rawAcc, displayAcc: rawAcc, total: count });
        sumAcc += rawAcc;
        countAcc++;
      } else {
        list.push({ date: dStr, label: dStr.slice(5), acc: null, displayAcc: 85, total: count });
      }
    }

    const avgAcc = countAcc > 0 ? Math.round(sumAcc / countAcc) : null;
    return { points: list, avgAcc };
  }, [accWindow, dailyAccuracyMap, dailyHistory, statsDays, todayKey]);

  const accuracySparkGeometry = useMemo(() => {
    const totalPts = Math.max(1, accuracyTrend.points.length - 1);
    const coords = accuracyTrend.points.map((pt, i) => {
      const x = (i / totalPts) * 260 + 10;
      const val = pt.acc !== null ? pt.acc : (accuracyTrend.avgAcc ?? 80);
      const y = 30 - (val / 100) * 24;
      return { ...pt, x, y };
    });

    const validCoords = coords.filter((p) => p.acc !== null);
    const lineSource = validCoords.length >= 2 ? validCoords : coords;
    const line = lineSource
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const first = lineSource[0];
    const last = lineSource[lineSource.length - 1];
    const area =
      first && last
        ? `${line} L ${last.x.toFixed(1)} 36 L ${first.x.toFixed(1)} 36 Z`
        : '';
    return { coords, line, area };
  }, [accuracyTrend]);

  const activeAccDate = hoveredAccDate || selectedAccDate || selectedCell?.date || null;
  const activeAccPoint = useMemo(() => {
    if (!activeAccDate) return null;
    return accuracyTrend.points.find((p) => p.date === activeAccDate) || null;
  }, [accuracyTrend.points, activeAccDate]);

  // Backlog Burn-Down Metrics & Historical (-14d..Today) + Projected (+1d..+7d) Path
  const currentDueCount = useMemo(() => {
    return cards.filter((c) => c.state !== 'new' && c.dueDate && c.dueDate <= todayKey).length;
  }, [cards, todayKey]);

  const baseBurnPace = Math.max(10, intervalsAndPace.studyPace || 15);
  const effectiveBurnPace = baseBurnPace + paceBoost;
  const sprintCount = paceBoost > 0 ? paceBoost : 10;
  const paceLabel = paceBoost > 0 ? `+${paceBoost}/day (~${effectiveBurnPace}/day)` : `~${effectiveBurnPace}/day`;

  const burnDownData = useMemo(() => {
    // Build 9 key nodes across -14d to +7d so every historical & projected point is easy to click/hover
    const dayOffsets = [-14, -10, -7, -3, -1, 0, 1, 2, 4, 7, 14];
    const points: {
      idx: number;
      dayOffset: number;
      dateStr: string;
      shortDate: string;
      backlog: number;
      covered: number;
      isProjected: boolean;
    }[] = [];

    // Reconstruct historical backlog and covered counts from real activity data and card creation dates
    dayOffsets.forEach((offset, idx) => {
      const dStr = addDays(todayKey, offset);
      const shortDate = formatShortDate(dStr);
      if (offset <= 0) {
        const coveredOnDay = dailyHistory.find((h) => h.date === dStr)?.count || (statsDays[dStr] ?? 0);
        const cardsExistedOnDate = cards.filter(
          (c) => !c.createdAt || srsToday(c.createdAt) <= dStr,
        ).length;

        let historicalBacklog = 0;
        if (offset === 0) {
          historicalBacklog = currentDueCount;
        } else if (cardsExistedOnDate > 0) {
          const reviewsBetween = dailyHistory
            .filter((h) => h.date > dStr && h.date <= todayKey)
            .reduce((sum, h) => sum + h.count, 0);
          const cardsDueOnDate = cards.filter(
            (c) => (!c.createdAt || srsToday(c.createdAt) <= dStr) && (!c.dueDate || c.dueDate <= dStr),
          ).length;
          historicalBacklog = Math.min(
            cardsExistedOnDate,
            reviewsBetween > 0
              ? Math.max(cardsDueOnDate, currentDueCount + reviewsBetween)
              : Math.min(currentDueCount, cardsDueOnDate > 0 ? cardsDueOnDate : currentDueCount),
          );
        }

        points.push({
          idx,
          dayOffset: offset,
          dateStr: dStr,
          shortDate,
          backlog: historicalBacklog,
          covered: coveredOnDay,
          isProjected: false,
        });
      } else {
        const projectedRemaining = Math.max(0, currentDueCount - offset * effectiveBurnPace);
        points.push({
          idx,
          dayOffset: offset,
          dateStr: dStr,
          shortDate,
          backlog: projectedRemaining,
          covered: effectiveBurnPace,
          isProjected: true,
        });
      }
    });

    const daysToZero =
      currentDueCount > 0
        ? Math.max(1, Math.ceil(currentDueCount / effectiveBurnPace))
        : paceBoost > 0
          ? Math.max(1, Math.ceil(60 / effectiveBurnPace))
          : 0;
    const { zeroDate } = computeBurnDownProjection({
      currentDueCount,
      effectiveBurnPace,
      todayKey,
      paceBoost,
    });

    const maxBacklog = Math.max(...points.map((p) => p.backlog), currentDueCount, 10);
    const coords = points.map((p, i) => {
      const x = (i / (points.length - 1)) * 280 + 20;
      const y = 46 - (p.backlog / maxBacklog) * 36;
      return { ...p, x, y };
    });

    const histCoords = coords.filter((c) => !c.isProjected);
    const todayCoord = coords.find((c) => c.dayOffset === 0);
    const projCoords = todayCoord ? [todayCoord, ...coords.filter((c) => c.isProjected)] : coords.filter((c) => c.isProjected);

    const histLine = histCoords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const projLine = projCoords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const fullLine = coords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const area =
      coords.length > 1
        ? `${fullLine} L ${coords[coords.length - 1].x.toFixed(1)} 50 L ${coords[0].x.toFixed(1)} 50 Z`
        : '';

    const day7Remaining = coords.find((c) => c.dayOffset === 7)?.backlog ?? 0;
    const day14Remaining = coords.find((c) => c.dayOffset === 14)?.backlog ?? 0;

    return {
      coords,
      histLine,
      projLine,
      area,
      daysToZero,
      zeroDate,
      day7Remaining,
      day14Remaining,
    };
  }, [currentDueCount, baseBurnPace, effectiveBurnPace, paceBoost, dailyHistory, statsDays, todayKey]);

  const activeBurnIdx = hoveredBurnIdx ?? selectedBurnIdx;
  const activeBurnPoint = activeBurnIdx !== null ? burnDownData.coords[activeBurnIdx] ?? null : null;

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

      {/* UNIFIED 3-COLUMN ANALYTICS BENTO ROW ON DESKTOP (lg:grid-cols-12) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* CARD 1 (lg:col-span-4): 12-WEEK ACTIVITY + INTERACTIVE ACCURACY TREND */}
        <div className="lg:col-span-4 glass-panel relative rounded-2xl p-3 sm:p-3.5 shadow-card flex flex-col justify-between gap-2.5">
          {/* Header & Metric Controls */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <Flame className="h-4 w-4 text-amber-500 shrink-0" />
              <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                12-Week Activity
              </h3>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Dynamic Interactive Readout */}
              <div className="text-[10px] font-mono text-[var(--text-secondary)] truncate max-w-[140px]">
                {activeCellDisplay ? (
                  <span className="text-[var(--text-primary)] font-semibold">
                    {activeCellDisplay.date}:{' '}
                    {heatmapMetric === 'accuracy'
                      ? activeCellDisplay.accuracy !== null
                        ? `${activeCellDisplay.accuracy}% accuracy (${activeCellDisplay.count} reviews)`
                        : `${activeCellDisplay.count} reviews`
                      : `${activeCellDisplay.count} ${activeCellDisplay.count === 1 ? 'review' : 'reviews'}`}
                  </span>
                ) : (
                  <span>Peak: {highestDay}/day</span>
                )}
              </div>

              {/* Metric Toggle Pill */}
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-inset)] border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setHeatmapMetric('reviews')}
                  className={cx(
                    'px-1.5 py-0.5 text-[10px] font-mono font-medium rounded-md transition cursor-pointer',
                    heatmapMetric === 'reviews'
                      ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Reviews
                </button>
                <button
                  type="button"
                  data-testid="activity-grid-collapse-toggle"
                  onClick={() => setGridExpanded((prev) => !prev)}
                  className="px-1.5 py-0.5 text-[10px] font-mono font-medium rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                  title="Toggle 12-Week Grid Visibility"
                >
                  {isGridVisible ? 'Collapse' : 'Expand'}
                </button>
                <button
                  type="button"
                  onClick={() => setHeatmapMetric('accuracy')}
                  className={cx(
                    'px-1.5 py-0.5 text-[10px] font-mono font-medium rounded-md transition cursor-pointer',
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

          {/* Heatmap + Summary Well */}
          <div className="flex flex-col xl:flex-row items-stretch gap-2.5">
            {/* Left: 12-Week x 7-Day Matrix */}
            {!isGridVisible ? (
              <div
                data-testid="activity-grid-collapsed-banner"
                className="shrink-0 flex flex-col items-center justify-center p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-center gap-1.5 w-full xl:w-[280px] min-h-[120px]"
              >
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  12-Week Grid Collapsed
                </span>
                <span className="text-[10px] text-[var(--text-secondary)]">
                  Study consistently (5+ days or 25+ reviews) to expand automatically.
                </span>
                <button
                  type="button"
                  data-testid="activity-grid-collapse-toggle"
                  onClick={() => setGridExpanded(true)}
                  className="mt-1 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-card)] text-[10px] font-semibold text-[var(--text-primary)] transition cursor-pointer"
                >
                  Show 12-Week Grid
                </button>
              </div>
            ) : (
            <div className="shrink-0 flex flex-col justify-between">
              <div className="flex items-stretch gap-1">
                {/* Day Labels */}
                <div className="flex flex-col justify-between text-[9px] font-mono text-[var(--text-secondary)] pr-0.5 select-none py-0.5 shrink-0 h-[116px]">
                  <span>Mon</span>
                  <span>Wed</span>
                  <span>Fri</span>
                  <span>Sun</span>
                </div>

                {/* 12-Week Columns */}
                <div className="grid grid-flow-col grid-cols-12 gap-1 h-[116px]">
                  {heatmapWeeks.map((week) => (
                    <div key={week.weekIdx} className="flex flex-col justify-between h-full">
                      {week.days.map((day) => {
                        const count = day.count;
                        const accuracy = day.accuracy;
                        const isSelected = selectedCell?.date === day.date;
                        let bgClass =
                          'bg-[var(--surface-inset)] border border-[var(--border-subtle)] hover:border-[var(--accent)]/40';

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
                            onClick={() => {
                              const next = isSelected ? null : { date: day.date, count, accuracy };
                              setSelectedCell(next);
                              setSelectedAccDate(next ? next.date : null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                const next = isSelected ? null : { date: day.date, count, accuracy };
                                setSelectedCell(next);
                                setSelectedAccDate(next ? next.date : null);
                              }
                            }}
                            className={cx(
                              'w-[13px] h-[13px] sm:w-[14px] sm:h-[14px] rounded-[3px] shrink-0 transition-all duration-150 cursor-pointer outline-none',
                              bgClass,
                              isSelected &&
                                'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--surface-card)] scale-110 z-10',
                            )}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              {/* Legend */}
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pt-1 border-t border-[var(--border-subtle)] mt-1">
                <span className="font-mono text-[9px]">84-day history</span>
                <div className="flex items-center gap-1">
                  <span className="text-[9px]">{heatmapMetric === 'reviews' ? 'Less' : 'Lower'}</span>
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
                  <span className="text-[9px]">{heatmapMetric === 'reviews' ? 'More' : 'Higher'}</span>
                </div>
              </div>
            </div>
            )}

            {/* Right: Interactive Overview Well */}
            <div className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2 flex flex-col justify-between min-h-[120px]">
              {selectedCell ? (
                /* Daily Breakdown */
                <div className="space-y-1.5 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-center justify-between pb-1 border-b border-[var(--border-subtle)]">
                      <span className="font-bold text-[11px] font-mono text-[var(--text-primary)]">
                        {formatSelectedDate(selectedCell.date)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCell(null);
                          setSelectedAccDate(null);
                        }}
                        className="text-[9px] font-mono px-1.5 py-0.5 rounded-md bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)] transition cursor-pointer"
                      >
                        Reset to 12w
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1 text-xs font-mono mt-1">
                      <div className="p-1 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[9px] uppercase font-sans text-[var(--text-secondary)] block">
                          Cards Reviewed
                        </span>
                        <span className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)] tabular-nums">
                          {selectedCell.count}
                        </span>
                      </div>
                      <div className="p-1 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[9px] uppercase font-sans text-[var(--text-secondary)] block">
                          Accuracy
                        </span>
                        <span className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)] tabular-nums">
                          {selectedCell.accuracy !== null ? `${selectedCell.accuracy}%` : 'N/A'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <span className="text-[9px] uppercase font-sans font-semibold text-[var(--text-secondary)] block mb-0.5">
                      Ratings Split
                    </span>
                    <div className="grid grid-cols-4 gap-1 text-[10px] font-mono">
                      <div className="p-0.5 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[8px] text-[var(--text-secondary)] block">Easy</span>
                        <span className="font-bold text-[var(--state-review)] tabular-nums">
                          {activeDayRatings ? activeDayRatings[4] : 0}
                        </span>
                      </div>
                      <div className="p-0.5 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[8px] text-[var(--text-secondary)] block">Good</span>
                        <span className="font-bold text-[var(--state-new)] tabular-nums">
                          {activeDayRatings ? activeDayRatings[3] : 0}
                        </span>
                      </div>
                      <div className="p-0.5 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[8px] text-[var(--text-secondary)] block">Hard</span>
                        <span className="font-bold text-[var(--state-learning)] tabular-nums">
                          {activeDayRatings ? activeDayRatings[2] : 0}
                        </span>
                      </div>
                      <div className="p-0.5 rounded bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[8px] text-[var(--text-secondary)] block">Again</span>
                        <span className="font-bold text-rose-500 tabular-nums">
                          {activeDayRatings ? activeDayRatings[1] : 0}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* 12-Week High-Level Summary */
                <div className="space-y-1.5 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-center justify-between pb-1 border-b border-[var(--border-subtle)] mb-1">
                      <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                        12-Week Summary
                      </span>
                      <span className="text-[10px] font-mono font-semibold text-[var(--text-primary)] whitespace-nowrap">
                        Total reviews: <strong className="font-bold">{totalReviews12w}</strong>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1 text-xs font-mono">
                      <div className="p-1 px-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[9px] uppercase font-sans text-[var(--text-secondary)] block">Streak</span>
                        <strong className="text-[var(--text-primary)] font-bold tabular-nums">{streakDays}d</strong>
                      </div>
                      <div className="p-1 px-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[9px] uppercase font-sans text-[var(--text-secondary)] block">
                          Best streak
                        </span>
                        <strong className="text-[var(--text-primary)] font-bold tabular-nums">{bestStreak}d</strong>
                      </div>
                      <div className="p-1 px-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[9px] uppercase font-sans text-[var(--text-secondary)] block">
                          Active days
                        </span>
                        <strong className="text-[var(--text-primary)] font-bold tabular-nums">{activeDays}d</strong>
                      </div>
                      <div className="p-1 px-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                        <span className="text-[9px] uppercase font-sans text-[var(--text-secondary)] block">
                          Peak day
                        </span>
                        <strong className="text-[var(--text-primary)] font-bold tabular-nums">{highestDay}/day</strong>
                      </div>
                    </div>
                  </div>

                  {/* Sparkline track */}
                  <div className="pt-1 border-t border-[var(--border-subtle)] flex items-center justify-between text-[9px] font-mono text-[var(--text-secondary)]">
                    <span>Weekly activity:</span>
                    <div className="flex items-end gap-0.5 h-3.5">
                      {weeklyTotals.map((tot, i) => (
                        <div
                          key={i}
                          style={{
                            height: `${maxWeeklyTotal > 0 ? Math.max(3, Math.round((tot / maxWeeklyTotal) * 14)) : 3}px`,
                          }}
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

          {/* Interactive Accuracy Trend (14D | 30D) Sparkline */}
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
              <span className="text-[var(--text-secondary)] font-bold uppercase tracking-wider flex items-center gap-1">
                <Activity className="h-3 w-3 text-emerald-400" />
                <span>Accuracy Trend ({accWindow}d)</span>
              </span>

              <div className="flex items-center gap-2">
                <span className="text-emerald-400 font-bold">
                  {accuracyTrend.avgAcc !== null ? `${accuracyTrend.avgAcc}% avg` : 'No logs yet'}
                </span>
                {/* 14D | 30D Range Toggle Pill */}
                <div className="inline-flex items-center p-0.5 rounded-md bg-[var(--surface-inset)] border border-[var(--border-subtle)]">
                  <button
                    type="button"
                    data-testid="acc-window-14d"
                    onClick={() => setAccWindow(14)}
                    className={cx(
                      'px-1.5 py-0.5 text-[9px] font-mono font-bold rounded transition cursor-pointer',
                      accWindow === 14
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    14D
                  </button>
                  <button
                    type="button"
                    data-testid="acc-window-30d"
                    onClick={() => setAccWindow(30)}
                    className={cx(
                      'px-1.5 py-0.5 text-[9px] font-mono font-bold rounded transition cursor-pointer',
                      accWindow === 30
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    30D
                  </button>
                </div>
              </div>
            </div>

            {/* Live Interactive Readout Pill above Sparkline */}
            <div
              data-testid="accuracy-trend-readout"
              className="flex items-center justify-between rounded-md bg-[var(--surface-inset)] px-2 py-1 text-[10px] font-mono border border-[var(--border-subtle)]"
            >
              {activeAccPoint ? (
                <span className="text-[var(--text-primary)] font-semibold truncate">
                  {formatSelectedDate(activeAccPoint.date)} ·{' '}
                  <strong className="text-emerald-400">
                    {activeAccPoint.acc !== null ? `${activeAccPoint.acc}% accuracy` : 'No accuracy log'}
                  </strong>{' '}
                  · {activeAccPoint.total} {activeAccPoint.total === 1 ? 'card' : 'cards'} covered
                </span>
              ) : (
                <span className="text-[var(--text-secondary)] truncate">
                  Click or hover any day point for daily accuracy & cards covered
                </span>
              )}
              {selectedAccDate && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAccDate(null);
                    setSelectedCell(null);
                  }}
                  className="ml-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                  title="Clear day selection"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="h-10 w-full rounded-lg bg-[var(--surface-inset)]/70 px-1.5 py-1 flex items-center">
              <svg className="w-full h-full overflow-visible" viewBox="0 0 280 38" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="accSparkGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                {accuracySparkGeometry.area && (
                  <path d={accuracySparkGeometry.area} fill="url(#accSparkGrad)" />
                )}
                {accuracySparkGeometry.line && (
                  <path
                    d={accuracySparkGeometry.line}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {accuracySparkGeometry.coords.map((pt) => {
                  const isActive = activeAccDate === pt.date;
                  return (
                    <g
                      key={pt.date}
                      role="button"
                      tabIndex={0}
                      data-testid={`acc-point-${pt.date}`}
                      aria-label={`${formatSelectedDate(pt.date)}: ${pt.acc !== null ? `${pt.acc}% accuracy` : 'No accuracy log'}, ${pt.total} cards covered`}
                      className="cursor-pointer outline-none"
                      onMouseEnter={() => setHoveredAccDate(pt.date)}
                      onMouseLeave={() => setHoveredAccDate(null)}
                      onClick={() => {
                        const nextDate = selectedAccDate === pt.date ? null : pt.date;
                        setSelectedAccDate(nextDate);
                        setSelectedCell(
                          nextDate
                            ? { date: pt.date, count: pt.total, accuracy: pt.acc }
                            : null,
                        );
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          const nextDate = selectedAccDate === pt.date ? null : pt.date;
                          setSelectedAccDate(nextDate);
                          setSelectedCell(
                            nextDate
                              ? { date: pt.date, count: pt.total, accuracy: pt.acc }
                              : null,
                          );
                        }
                      }}
                    >
                      {/* Invisible larger hit target for touch & mouse */}
                      <circle cx={pt.x} cy={pt.y} r={8} fill="transparent" />
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isActive ? 5 : pt.acc !== null ? 3 : 2}
                        className={cx(
                          'transition-all duration-150',
                          isActive
                            ? 'fill-emerald-300 stroke-white stroke-2'
                            : pt.acc !== null
                              ? 'fill-emerald-400 stroke-black stroke-1'
                              : 'fill-emerald-500/40',
                        )}
                      >
                        <title>{`${formatSelectedDate(pt.date)}: ${pt.acc !== null ? `${pt.acc}% accuracy` : 'No log'} · ${pt.total} cards covered`}</title>
                      </circle>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>

        {/* CARD 2 (lg:col-span-4): WEEKLY RETENTION & RATING DISTRIBUTION */}
        <div className="lg:col-span-4 glass-panel relative rounded-2xl p-3 sm:p-3.5 shadow-card space-y-2.5 flex flex-col justify-between">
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
                      <span
                        className={cx(
                          'text-[9px] font-mono transition-colors',
                          isSelected ? 'text-[var(--accent)] font-bold' : 'text-[var(--text-secondary)]',
                        )}
                      >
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
                          <strong className="text-rose-500 font-bold">Again (Lapsed):</strong>{' '}
                          {ratingBreakdown.counts[1]} reviews ({ratingBreakdown.percentages[1]}% of clicks) · Indicates
                          cards needing shorter intervals
                        </>
                      )}
                      {selectedRating === 2 && (
                        <>
                          <strong className="text-[var(--state-learning)] font-bold">Hard:</strong>{' '}
                          {ratingBreakdown.counts[2]} reviews ({ratingBreakdown.percentages[2]}% of clicks) · Recalled
                          with significant effort, intervals grow moderately
                        </>
                      )}
                      {selectedRating === 3 && (
                        <>
                          <strong className="text-[var(--state-new)] font-bold">Good:</strong>{' '}
                          {ratingBreakdown.counts[3]} reviews ({ratingBreakdown.percentages[3]}% of clicks) · Recalled
                          with correct hesitation, standard SM-2 expansion
                        </>
                      )}
                      {selectedRating === 4 && (
                        <>
                          <strong className="text-[var(--state-review)] font-bold">Easy:</strong>{' '}
                          {ratingBreakdown.counts[4]} reviews ({ratingBreakdown.percentages[4]}% of clicks) · Instant
                          recall, accelerated ease factor and longer interval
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
                      <strong>Week {selectedWeekIdx + 1}:</strong>{' '}
                      {retentionSeries[selectedWeekIdx].retentionPercentage !== null
                        ? `${retentionSeries[selectedWeekIdx].retentionPercentage}% pass rate`
                        : 'No reviews'}{' '}
                      · {retentionSeries[selectedWeekIdx].totalReviews} reviews total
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

              {/* Item 20: Per-Deck Retention & Forecast Accuracy */}
              <div data-testid="per-deck-retention-panel" className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[var(--text-primary)] font-semibold">Per-Deck Retention (30D)</span>
                  <span className="text-[10px] text-[var(--text-secondary)]">Target: 85-90%</span>
                </div>
                {deckRetention.length === 0 || deckRetention.every((d) => d.totalReviews === 0) ? (
                  <p className="text-[10px] font-mono text-[var(--text-secondary)]">No review logs recorded yet</p>
                ) : (
                  <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
                    {deckRetention.map((d) => (
                      <div key={d.deckId} className="flex items-center justify-between text-[10px] font-mono">
                        <span className="text-[var(--text-secondary)] truncate max-w-[140px]">{d.deckName}</span>
                        <span className="font-bold text-[var(--text-primary)] tabular-nums">
                          {d.retentionPercentage !== null ? `${d.retentionPercentage}% (${d.totalReviews})` : 'No logs'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div data-testid="forecast-accuracy-panel" className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[var(--text-primary)] font-semibold">Forecast Accuracy</span>
                  <span className="text-[10px] text-[var(--text-secondary)] tabular-nums">
                    Predicted: {forecastAccuracy.overallPredicted}% · Actual: {forecastAccuracy.overallActual}%
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-secondary)]">
                  <span>Calibration Gap</span>
                  <span className={cx(
                    'font-bold tabular-nums',
                    Math.abs(forecastAccuracy.calibrationGap) <= 5 ? 'text-emerald-400' : 'text-amber-400'
                  )}>
                    {forecastAccuracy.calibrationGap >= 0 ? `+${forecastAccuracy.calibrationGap}%` : `${forecastAccuracy.calibrationGap}%`}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1 pt-0.5">
                  {forecastAccuracy.buckets.map((b) => (
                    <div key={b.range} className="p-1 rounded bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-center">
                      <span className="text-[9px] font-mono text-[var(--text-tertiary)] block">{b.range}</span>
                      <span className="text-[10px] font-mono font-bold text-[var(--text-primary)] tabular-nums block">
                        {b.count > 0 ? `${b.actualRate}%` : 'N/A'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* CARD 3 (lg:col-span-4): INTERACTIVE 14-DAY BACKLOG BURN-DOWN & PACE SIMULATOR */}
        <div className="lg:col-span-4 glass-panel relative rounded-2xl p-3 sm:p-3.5 shadow-card flex flex-col justify-between gap-2.5">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent" />

          {/* Header & Clear Badge */}
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Flame className="h-4 w-4 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate">
                    14-Day Backlog Burn-Down
                  </h3>
                  <p className="text-[10px] text-[var(--text-secondary)] font-mono truncate">
                    {currentDueCount > 0
                      ? `${currentDueCount} ${currentDueCount === 1 ? 'card' : 'cards'} due · Pace projection ~${effectiveBurnPace} ${effectiveBurnPace === 1 ? 'card' : 'cards'}/day`
                      : paceBoost > 0
                        ? `Simulating +${paceBoost}/day (~${effectiveBurnPace} ${effectiveBurnPace === 1 ? 'card' : 'cards'}/day)`
                        : 'All caught up · Zero backlog'}
                  </p>
                </div>
              </div>

              <span
                data-testid="burndown-clear-badge"
                className={cx(
                  'shrink-0 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold',
                  burnDownData.daysToZero === 0
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : burnDownData.daysToZero <= 3
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
                )}
              >
                {burnDownData.daysToZero === 0
                  ? 'Caught Up'
                  : paceBoost > 0
                    ? `Clear in ~${burnDownData.daysToZero}d at +${paceBoost}/day`
                    : `Clear in ~${burnDownData.daysToZero}d`}
              </span>
            </div>

            {/* Interactive Pace Simulator Pills */}
            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <div
                role="group"
                aria-label="Simulate daily study pace"
                className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--surface-inset)] border border-[var(--border-subtle)]"
              >
                {(
                  [
                    { boost: 0 as const, label: 'Current Pace', testId: 'pace-pill-current' },
                    { boost: 15 as const, label: '+15/day', testId: 'pace-pill-15' },
                    { boost: 30 as const, label: '+30/day', testId: 'pace-pill-30' },
                    { boost: 50 as const, label: '+50/day', testId: 'pace-pill-50' },
                  ] as const
                ).map((item) => {
                  const active = paceBoost === item.boost;
                  return (
                    <button
                      key={item.boost}
                      type="button"
                      data-testid={item.testId}
                      onClick={() => handlePaceBoostChange(item.boost)}
                      className={cx(
                        'px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold transition cursor-pointer',
                        active
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-2xs font-bold'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {(currentDueCount > 0 || paceBoost > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    if (onStartSprint) onStartSprint(sprintCount);
                    else if (onOpenWeakSpots) onOpenWeakSpots();
                  }}
                  className="btn-primary min-h-[26px] h-6.5 px-2.5 text-[10px] font-bold text-[#0a0c10] flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Zap className="h-3 w-3" />
                  <span>Start {sprintCount}-Card Sprint</span>
                </button>
              )}
            </div>
          </div>

          {/* Interactive Burn-Down SVG Chart with generous viewBox & X-axis labels */}
          <div className="space-y-1.5">
            <div className="h-24 w-full rounded-xl bg-[var(--surface-inset)]/70 px-2 pt-2 pb-1 flex flex-col justify-between border border-[var(--border-subtle)]/60">
              <svg className="w-full h-full overflow-visible" viewBox="0 0 320 68" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="burnDownGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#10b981" stopOpacity="0.04" />
                  </linearGradient>
                </defs>

                {/* Area under curve */}
                {burnDownData.area && <path d={burnDownData.area} fill="url(#burnDownGrad)" />}

                {/* Solid Historical Line (-14d to Today) */}
                {burnDownData.histLine && (
                  <path
                    d={burnDownData.histLine}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Dashed Projected Line (Today to +14d) */}
                {burnDownData.projLine && (
                  <path
                    d={burnDownData.projLine}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="2.2"
                    strokeDasharray="5 3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Interactive Hit-Target Data Points */}
                {burnDownData.coords.map((pt) => {
                  const isActive = activeBurnIdx === pt.idx;
                  const isToday = pt.dayOffset === 0;
                  return (
                    <g
                      key={pt.dayOffset}
                      role="button"
                      tabIndex={0}
                      data-testid={`burndown-point-${pt.dayOffset}`}
                      aria-label={
                        pt.isProjected
                          ? `Projected +${pt.dayOffset}d (${pt.shortDate}): ${pt.backlog} due remaining at ${paceLabel} pace`
                          : `Day ${pt.dayOffset} (${pt.shortDate}): ${pt.backlog} due backlog · ${pt.covered} covered`
                      }
                      className="cursor-pointer outline-none"
                      onMouseEnter={() => setHoveredBurnIdx(pt.idx)}
                      onMouseLeave={() => setHoveredBurnIdx(null)}
                      onClick={() => setSelectedBurnIdx(selectedBurnIdx === pt.idx ? null : pt.idx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedBurnIdx(selectedBurnIdx === pt.idx ? null : pt.idx);
                        }
                      }}
                    >
                      <circle cx={pt.x} cy={pt.y} r={9} fill="transparent" />
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isActive ? 5 : isToday ? 4 : 2.8}
                        className={cx(
                          'transition-all duration-150',
                          isActive
                            ? 'fill-white stroke-amber-400 stroke-2'
                            : isToday
                              ? 'fill-amber-400 stroke-black stroke-1'
                              : pt.isProjected
                                ? 'fill-emerald-400 stroke-black stroke-1'
                                : 'fill-amber-400/80 stroke-black stroke-1',
                        )}
                      >
                        <title>
                          {pt.isProjected
                            ? `Projected +${pt.dayOffset}d (${pt.shortDate}): ${pt.backlog} due remaining`
                            : `Day ${pt.dayOffset} (${pt.shortDate}): ${pt.backlog} due backlog · ${pt.covered} covered`}
                        </title>
                      </circle>
                    </g>
                  );
                })}

                {/* Generous bottom X-axis labels inside SVG viewBox so they never clip */}
                <text x="16" y="64" className="fill-[var(--text-secondary)] text-[9px] font-mono">
                  -14d
                </text>
                <text x="78" y="64" className="fill-[var(--text-secondary)] text-[9px] font-mono">
                  -7d
                </text>
                <text x="148" y="64" className="fill-amber-400 text-[9px] font-mono font-bold">
                  Today ({currentDueCount} due)
                </text>
                <text x="245" y="64" className="fill-emerald-400 text-[9px] font-mono">
                  +7d (~{burnDownData.day7Remaining})
                </text>
              </svg>
            </div>

            {/* Live Interactive Readout Bar at the bottom of the Burn-Down card */}
            <div
              data-testid="burndown-readout"
              className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1.5 text-[10px] font-mono"
            >
              {activeBurnPoint ? (
                activeBurnPoint.isProjected ? (
                  <span className="text-[var(--text-primary)] font-semibold truncate">
                    Projected +{activeBurnPoint.dayOffset}d ({activeBurnPoint.shortDate}):{' '}
                    <strong className="text-emerald-400">{activeBurnPoint.backlog} due remaining</strong> at {paceLabel}{' '}
                    pace
                  </span>
                ) : (
                  <span className="text-[var(--text-primary)] font-semibold truncate">
                    {activeBurnPoint.dayOffset === 0 ? 'Today' : `Day ${activeBurnPoint.dayOffset}`} (
                    {activeBurnPoint.shortDate}):{' '}
                    <strong className="text-amber-400">{activeBurnPoint.backlog} due backlog</strong> ·{' '}
                    {activeBurnPoint.covered} covered
                  </span>
                )
              ) : (
                <div className="flex items-center justify-between w-full text-[var(--text-secondary)]">
                  <span>Today ({currentDueCount} due)</span>
                  <span>Day 7 (~{burnDownData.day7Remaining} due)</span>
                  <span>Day 14 ({burnDownData.day14Remaining} due)</span>
                </div>
              )}
              {selectedBurnIdx !== null && (
                <button
                  type="button"
                  onClick={() => setSelectedBurnIdx(null)}
                  className="ml-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                  title="Clear point selection"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
