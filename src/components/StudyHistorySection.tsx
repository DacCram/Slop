import { useMemo, useState } from 'react';
import { X, Rocket } from 'lucide-react';
import type { SRSCard, Rating, Deck } from '../types';
import { getReviewsPerDay, getWeeklyRetentionSeries, calculatePerDeckRetention, calculateForecastAccuracy } from '../lib/features/history';
import { useOptionalStore } from '../store/StoreContext';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { computeBurnDownProjection } from '../lib/features/vacationBacklog';
import { calculateStreak, distributePercentages100 } from '../lib/stats';
import { srsToday, addDays } from '../lib/date';
import { getDeckDesiredRetention, getGlobalDesiredRetention } from '../lib/fsrs';
import { readSetting, writeSetting } from '../lib/repo';
import { haptic } from '../lib/haptics';
import { cx } from '../lib/util';
import { AnimatedMenuIcon } from './AnimatedMenuIcon';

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
    haptic('selection');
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

  const deckRetention = useMemo(
    () => calculatePerDeckRetention(effectiveDecks, 30, now),
    [effectiveDecks, now],
  );

  const forecastAccuracy = useMemo(
    () => calculateForecastAccuracy(effectiveDecks, 30, now),
    [effectiveDecks, now],
  );

  const activeRetentionTarget = useMemo(() => {
    const targetDeck = effectiveDecks.length === 1 ? effectiveDecks[0] : null;
    if (targetDeck) {
      return Math.round(getDeckDesiredRetention(targetDeck.id, targetDeck.settings) * 100);
    }
    return Math.round(getGlobalDesiredRetention() * 100);
  }, [effectiveDecks]);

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
    const reviewHistoryMap: Record<string, number> = {};
    for (const d of dailyHistory) {
      if (d.count > 0) reviewHistoryMap[d.date] = d.count;
    }
    return calculateStreak(reviewHistoryMap, srsToday(now));
  }, [dailyHistory, now]);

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
          accuracy: dailyAccuracyMap[item.date] ?? null,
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

  // Multi-segment donut ring geometry for Rating Click Rate (inspired by Apple / liquid-glass analytics)
  const donutSegments = useMemo(() => {
    const r = 20;
    const circumference = 2 * Math.PI * r;
    const items: { rating: Rating; pct: number; color: string; label: string }[] = [
      { rating: 4, pct: ratingBreakdown.percentages[4], color: '#68b392', label: 'Easy' },
      { rating: 3, pct: ratingBreakdown.percentages[3], color: '#eab354', label: 'Good' },
      { rating: 2, pct: ratingBreakdown.percentages[2], color: '#e07a5f', label: 'Hard' },
      { rating: 1, pct: ratingBreakdown.percentages[1], color: '#f43f5e', label: 'Again' },
    ];
    let cumulativePct = 0;
    const segments = items
      .filter((it) => it.pct > 0)
      .map((it) => {
        const dashLength = (it.pct / 100) * circumference;
        const dashOffset = -(cumulativePct / 100) * circumference;
        cumulativePct += it.pct;
        return {
          ...it,
          r,
          circumference,
          dashArray: `${Math.max(0.5, dashLength)} ${circumference}`,
          dashOffset,
        };
      });
    return { r, circumference, segments };
  }, [ratingBreakdown.percentages]);

  // 24-hour Study Time distribution (hours 1..24)
  const studyTimeByHour = useMemo(() => {
    const hours = new Array(24).fill(0) as number[];
    for (const entry of allReviewEntries) {
      if (typeof entry.t === 'number') {
        const hr = new Date(entry.t).getHours();
        if (hr >= 0 && hr < 24) hours[hr]++;
      }
    }
    const maxHour = Math.max(...hours, 1);
    return { hours, maxHour };
  }, [allReviewEntries]);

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
      const rawAcc = dailyAccuracyMap[dStr] ?? null;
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

  const activeCellDisplay = hoveredCell || selectedCell;
  const activeDayRatings = selectedCell ? (dailyRatingMap[selectedCell.date] || { 1: 0, 2: 0, 3: 0, 4: 0 }) : null;

  return (
    <section className={cx('space-y-2.5 sm:space-y-3', className)}>
      {/* Section Header */}
      <div className="widget-activity-trigger flex items-center justify-between">
        <div className="flex items-center gap-2">
          <AnimatedMenuIcon type="ecg" className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] font-mono">
            Study History & Retention
          </h2>
        </div>
        <span className="text-xs font-mono text-[var(--text-secondary)]">
          {totalReviews12w} {totalReviews12w === 1 ? 'review' : 'reviews'} in 12 weeks · {streakDays}d streak
        </span>
      </div>

      {/* LIQUID GLASS 3-COLUMN KPI STRIP (Combo · Total cards · Repetitions) */}
      <div
        data-testid="liquid-glass-kpi-strip"
        className="liquid-glass-kpi-strip grid grid-cols-3 divide-x divide-[var(--border-subtle)] rounded-[28px] py-3 px-4"
      >
        <div className="flex flex-col items-center justify-center px-2 text-center">
          <span className="text-sm sm:text-base font-extrabold font-sans tracking-tight text-[var(--text-primary)] tabular-nums">
            {streakDays} {streakDays === 1 ? 'day' : 'days'}
          </span>
          <span className="text-[10px] font-mono text-[var(--text-secondary)]">Combo</span>
        </div>
        <div className="flex flex-col items-center justify-center px-2 text-center">
          <span className="text-sm sm:text-base font-extrabold font-sans tracking-tight text-[var(--text-primary)] tabular-nums">
            {cards.length}
          </span>
          <span className="text-[10px] font-mono text-[var(--text-secondary)]">Total cards</span>
        </div>
        <div className="flex flex-col items-center justify-center px-2 text-center">
          <span className="text-sm sm:text-base font-extrabold font-sans tracking-tight text-[var(--text-primary)] tabular-nums">
            {allReviewEntries.length || totalReviews12w}
          </span>
          <span className="text-[10px] font-mono text-[var(--text-secondary)]">Repetitions</span>
        </div>
      </div>

      {/* UNIFIED 3-COLUMN ANALYTICS BENTO ROW ON DESKTOP (lg:grid-cols-12) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* CARD 1 (lg:col-span-4): 12-WEEK ACTIVITY + INTERACTIVE ACCURACY TREND */}
        <div className="menu-item-interactive widget-activity-trigger lg:col-span-4 glass-panel relative rounded-[28px] p-5 shadow-card flex flex-col justify-between gap-2.5">
          {/* Header & Metric Controls */}
          <div className="flex items-center justify-between gap-1.5 flex-nowrap">
            <div className="flex items-center gap-1.5 min-w-0">
              <AnimatedMenuIcon type="heatmap" className="h-4 w-4 text-emerald-400 shrink-0" />
              <h3 className="font-sans text-sm font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap">
                12-Week Activity
              </h3>
            </div>

            <div className="flex items-center justify-end gap-1.5 min-w-0 flex-1">
              {/* Dynamic Interactive Readout */}
              <div className="text-[10px] font-mono text-[var(--text-secondary)] truncate max-w-[92px] sm:max-w-[140px]">
                {activeCellDisplay ? (
                  <span className="text-[var(--text-primary)] font-semibold">
                    {activeCellDisplay.date}:{' '}
                    {heatmapMetric === 'accuracy'
                      ? activeCellDisplay.accuracy !== null
                        ? `${activeCellDisplay.accuracy}% accuracy (${activeCellDisplay.count} ${activeCellDisplay.count === 1 ? 'review' : 'reviews'})`
                        : `${activeCellDisplay.count} ${activeCellDisplay.count === 1 ? 'review' : 'reviews'}`
                      : `${activeCellDisplay.count} ${activeCellDisplay.count === 1 ? 'review' : 'reviews'}`}
                  </span>
                ) : (
                  <span>Peak: {highestDay}/day</span>
                )}
              </div>

              {/* Metric Toggle Pill */}
              <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    haptic('selection');
                    setHeatmapMetric('reviews');
                  }}
                  className={cx(
                    'min-h-0 px-2 py-0.5 text-[10px] font-mono font-medium rounded-full transition cursor-pointer',
                    heatmapMetric === 'reviews'
                      ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Reviews
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptic('selection');
                    setHeatmapMetric('accuracy');
                  }}
                  className={cx(
                    'min-h-0 px-2 py-0.5 text-[10px] font-mono font-medium rounded-full transition cursor-pointer',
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
          <div className="flex flex-row lg:flex-col 2xl:flex-row items-stretch gap-2 sm:gap-2.5">
            {/* Left: 12-Week x 7-Day Circular Dot Matrix (Combo Style) */}
            <div className="shrink-0 flex flex-col justify-between">
              <div className="flex items-stretch gap-1">
                {/* Day Labels */}
                <div className="flex flex-col justify-between text-[8px] sm:text-[9px] font-mono text-[var(--text-secondary)] pr-0.5 select-none py-0.5 shrink-0 h-[88px] sm:h-[116px]">
                  <span>Mon</span>
                  <span>Wed</span>
                  <span>Fri</span>
                  <span>Sun</span>
                </div>

                {/* 12-Week Columns */}
                <div className="grid grid-flow-col grid-cols-12 gap-[3px] sm:gap-1 h-[88px] sm:h-[116px]">
                  {heatmapWeeks.map((week) => (
                    <div key={week.weekIdx} className="flex flex-col justify-between h-full">
                      {week.days.map((day) => {
                        const count = day.count;
                        const accuracy = day.accuracy;
                        const isSelected = selectedCell?.date === day.date;
                        let bgClass =
                          'bg-slate-200/70 dark:bg-white/[0.08] border border-slate-300 dark:border-white/10 hover:border-slate-400 dark:hover:border-white/25';

                        if (heatmapMetric === 'reviews') {
                          if (count > 0 && count < 5) {
                            bgClass = 'bg-emerald-500/50 border border-emerald-600/70 dark:bg-emerald-500/45 dark:border-emerald-400/60 shadow-xs';
                          } else if (count >= 5 && count < 12) {
                            bgClass = 'bg-emerald-500/75 border border-emerald-500/80 shadow-xs';
                          } else if (count >= 12 && count < 25) {
                            bgClass = 'bg-emerald-500 border border-emerald-400 shadow-xs';
                          } else if (count >= 25) {
                            bgClass = 'bg-emerald-400 border border-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.45)] ring-1 ring-emerald-400/40';
                          }
                        } else {
                          if (count === 0) {
                            bgClass = 'bg-slate-200/70 dark:bg-white/[0.08] border border-slate-300 dark:border-white/10';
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
                            aria-label={`${day.date}: ${count} ${count === 1 ? 'review' : 'reviews'}${accuracy !== null ? `, ${accuracy}% accuracy` : ''}`}
                            onMouseEnter={() => setHoveredCell({ date: day.date, count, accuracy })}
                            onMouseLeave={() => setHoveredCell(null)}
                            onClick={() => {
                              haptic('selection');
                              const next = isSelected ? null : { date: day.date, count, accuracy };
                              setSelectedCell(next);
                              setSelectedAccDate(next ? next.date : null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                haptic('selection');
                                const next = isSelected ? null : { date: day.date, count, accuracy };
                                setSelectedCell(next);
                                setSelectedAccDate(next ? next.date : null);
                              }
                            }}
                            className={cx(
                              'w-[10px] h-[10px] sm:w-[14px] sm:h-[14px] rounded-full shrink-0 transition-all duration-150 cursor-pointer outline-none',
                              bgClass,
                              isSelected &&
                                'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--surface-card)] scale-115 z-10',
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
                <span className="font-mono text-[8px] sm:text-[9px]">84-day history</span>
                <div className="flex items-center gap-0.5 sm:gap-1">
                  <span className="text-[8px] sm:text-[9px]">{heatmapMetric === 'reviews' ? 'Less' : 'Lower'}</span>
                  {heatmapMetric === 'reviews' ? (
                    <>
                      <div className="h-2 w-2 rounded-full bg-slate-200/70 dark:bg-white/[0.08] border border-slate-300 dark:border-white/15" />
                      <div className="h-2 w-2 rounded-full bg-emerald-500/50 border border-emerald-600/70 dark:bg-emerald-500/45 dark:border-emerald-500/60" />
                      <div className="h-2 w-2 rounded-full bg-emerald-500/75 border border-emerald-500/80" />
                      <div className="h-2 w-2 rounded-full bg-emerald-500 border border-emerald-400" />
                    </>
                  ) : (
                    <>
                      <div className="h-2 w-2 rounded-full bg-slate-200/70 dark:bg-white/[0.08] border border-slate-300 dark:border-white/15" />
                      <div className="h-2 w-2 rounded-full bg-rose-500 border border-rose-400" />
                      <div className="h-2 w-2 rounded-full bg-amber-500 border border-amber-400" />
                      <div className="h-2 w-2 rounded-full bg-emerald-500 border border-emerald-400" />
                    </>
                  )}
                  <span className="text-[8px] sm:text-[9px]">{heatmapMetric === 'reviews' ? 'More' : 'Higher'}</span>
                </div>
              </div>
            </div>

            {/* Right: Interactive Overview Well */}
            <div className="flex-1 min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1.5 sm:p-2 flex flex-col justify-between min-h-0 sm:min-h-[120px]">
              {selectedCell ? (
                /* Daily Breakdown */
                <div className="space-y-1.5 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-center justify-between gap-1 pb-1 border-b border-[var(--border-subtle)]">
                      <span className="font-bold text-[10px] sm:text-[11px] font-mono text-[var(--text-primary)] truncate">
                        {formatSelectedDate(selectedCell.date)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCell(null);
                          setSelectedAccDate(null);
                        }}
                        className="min-h-0 inline-flex items-center text-[9px] font-mono px-2 py-0.5 rounded-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)] transition cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        Reset to 12w
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1 text-xs font-mono mt-1">
                      <div className="p-1 sm:p-1.5 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] min-w-0">
                        <span className="text-[8px] sm:text-[9px] uppercase font-sans text-[var(--text-secondary)] block truncate">
                          Cards Reviewed
                        </span>
                        <span className="text-[11px] sm:text-sm font-extrabold text-[var(--text-primary)] tabular-nums">
                          {selectedCell.count}
                        </span>
                      </div>
                      <div className="p-1 sm:p-1.5 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] min-w-0">
                        <span className="text-[8px] sm:text-[9px] uppercase font-sans text-[var(--text-secondary)] block truncate">
                          Accuracy
                        </span>
                        <span className="text-[11px] sm:text-sm font-extrabold text-[var(--text-primary)] tabular-nums">
                          {selectedCell.accuracy !== null ? `${selectedCell.accuracy}%` : 'N/A'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <span className="text-[8px] sm:text-[9px] uppercase font-sans font-semibold text-[var(--text-secondary)] block mb-0.5">
                      Ratings Split
                    </span>
                    <div className="grid grid-cols-4 gap-0.5 sm:gap-1 text-[9px] sm:text-[10px] font-mono">
                      <div className="p-0.5 sm:p-1 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[8px] text-[var(--text-secondary)] block">Easy</span>
                        <span className="font-bold text-[var(--state-review)] tabular-nums">
                          {activeDayRatings ? activeDayRatings[4] : 0}
                        </span>
                      </div>
                      <div className="p-0.5 sm:p-1 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[8px] text-[var(--text-secondary)] block">Good</span>
                        <span className="font-bold text-[var(--state-new)] tabular-nums">
                          {activeDayRatings ? activeDayRatings[3] : 0}
                        </span>
                      </div>
                      <div className="p-0.5 sm:p-1 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
                        <span className="text-[8px] text-[var(--text-secondary)] block">Hard</span>
                        <span className="font-bold text-[var(--state-learning)] tabular-nums">
                          {activeDayRatings ? activeDayRatings[2] : 0}
                        </span>
                      </div>
                      <div className="p-0.5 sm:p-1 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] text-center">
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
                    <div className="flex items-center justify-between gap-1 pb-1 border-b border-[var(--border-subtle)] mb-1">
                      <span className="text-[8px] sm:text-[9px] font-mono font-bold uppercase tracking-wider text-[var(--text-secondary)] truncate">
                        12-Week Summary
                      </span>
                      <span className="text-[9px] sm:text-[10px] font-mono font-semibold text-[var(--text-primary)] whitespace-nowrap shrink-0">
                        <span className="hidden sm:inline">Total reviews: </span>
                        <strong className="font-bold">{totalReviews12w}</strong>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1 text-[11px] sm:text-xs font-mono">
                      <div className="p-1 px-1 sm:px-2 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] min-w-0">
                        <span className="text-[8px] sm:text-[9px] uppercase font-sans text-[var(--text-secondary)] block truncate">Streak</span>
                        <strong className="text-[11px] sm:text-xs text-[var(--text-primary)] font-bold tabular-nums">{streakDays}d</strong>
                      </div>
                      <div className="p-1 px-1 sm:px-2 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] min-w-0">
                        <span className="text-[8px] sm:text-[9px] uppercase font-sans text-[var(--text-secondary)] block truncate">
                          Best streak
                        </span>
                        <strong className="text-[11px] sm:text-xs text-[var(--text-primary)] font-bold tabular-nums">{bestStreak}d</strong>
                      </div>
                      <div className="p-1 px-1 sm:px-2 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] min-w-0">
                        <span className="text-[8px] sm:text-[9px] uppercase font-sans text-[var(--text-secondary)] block truncate">
                          Active days
                        </span>
                        <strong className="text-[11px] sm:text-xs text-[var(--text-primary)] font-bold tabular-nums">{activeDays}d</strong>
                      </div>
                      <div className="p-1 px-1 sm:px-2 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-subtle)] min-w-0">
                        <span className="text-[8px] sm:text-[9px] uppercase font-sans text-[var(--text-secondary)] block truncate">
                          Peak day
                        </span>
                        <strong className="text-[11px] sm:text-xs text-[var(--text-primary)] font-bold tabular-nums">{highestDay}/day</strong>
                      </div>
                    </div>
                  </div>

                  {/* Sparkline track */}
                  <div className="pt-1 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[8px] sm:text-[9px] font-mono text-[var(--text-secondary)]">
                    <span>Weekly activity:</span>
                    <div className="flex items-end gap-0.5 h-3.5 shrink-0">
                      {weeklyTotals.map((tot, i) => (
                        <div
                          key={i}
                          style={{
                            height: `${maxWeeklyTotal > 0 ? Math.max(3, Math.round((tot / maxWeeklyTotal) * 14)) : 3}px`,
                          }}
                          className="w-1 sm:w-1.5 rounded-full bg-[var(--accent)]/50 hover:bg-[var(--accent)] transition"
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
              <span className="text-[var(--text-secondary)] font-bold uppercase tracking-wider flex items-center gap-1 min-w-0">
                <AnimatedMenuIcon type="ecg" className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">Accuracy Trend ({accWindow}d)</span>
              </span>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-emerald-700 dark:text-emerald-400 font-bold whitespace-nowrap">
                  {accuracyTrend.avgAcc !== null ? `${accuracyTrend.avgAcc}% avg` : 'No logs yet'}
                </span>
                {/* 14D | 30D Range Toggle Pill */}
                <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)]">
                  <button
                    type="button"
                    data-testid="acc-window-14d"
                    onClick={() => setAccWindow(14)}
                    className={cx(
                      'min-h-0 px-2 py-0.5 text-[9px] font-mono font-bold rounded-full transition cursor-pointer',
                      accWindow === 14
                        ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-600/35 dark:border-emerald-500/40'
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
                      'min-h-0 px-2 py-0.5 text-[9px] font-mono font-bold rounded-full transition cursor-pointer',
                      accWindow === 30
                        ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-600/35 dark:border-emerald-500/40'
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
              className="flex items-center justify-between rounded-2xl sm:rounded-full bg-[var(--surface-inset)] px-2.5 py-1 text-[10px] font-mono border border-[var(--border-subtle)] min-w-0"
            >
              {activeAccPoint ? (
                activeAccPoint.acc !== null || activeAccPoint.total > 0 ? (
                  <span className="text-[var(--text-primary)] font-semibold leading-snug">
                    {formatSelectedDate(activeAccPoint.date)} ·{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {activeAccPoint.acc !== null ? `${activeAccPoint.acc}% accuracy` : 'No accuracy log'}
                    </strong>{' '}
                    · {activeAccPoint.total} {activeAccPoint.total === 1 ? 'card' : 'cards'} reviewed
                  </span>
                ) : (
                  <span className="text-[var(--text-secondary)] font-semibold leading-snug">
                    {formatSelectedDate(activeAccPoint.date)}
                  </span>
                )
              ) : (
                <span className="text-[var(--text-secondary)] leading-snug">
                  Tap or hover a day point for daily accuracy
                </span>
              )}
              {selectedAccDate && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAccDate(null);
                    setSelectedCell(null);
                  }}
                  className="min-h-0 min-w-0 inline-flex items-center justify-center rounded-full p-0.5 ml-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                  title="Clear day selection"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="h-10 w-full rounded-2xl bg-[var(--surface-inset)]/70 px-1.5 py-1 flex items-center">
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
                  const hasData = pt.acc !== null || pt.total > 0;
                  return (
                    <g
                      key={pt.date}
                      role="button"
                      tabIndex={0}
                      data-testid={`acc-point-${pt.date}`}
                      aria-label={
                        hasData
                          ? `${formatSelectedDate(pt.date)}: ${pt.acc !== null ? `${pt.acc}% accuracy` : 'No accuracy log'}, ${pt.total} ${pt.total === 1 ? 'card' : 'cards'} reviewed`
                          : formatSelectedDate(pt.date)
                      }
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
                        <title>
                          {hasData
                            ? `${formatSelectedDate(pt.date)}: ${pt.acc !== null ? `${pt.acc}% accuracy` : 'No log'} · ${pt.total} ${pt.total === 1 ? 'card' : 'cards'} reviewed`
                            : formatSelectedDate(pt.date)}
                        </title>
                      </circle>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>

        {/* CARD 2 (lg:col-span-4): WEEKLY RETENTION & RATING DISTRIBUTION */}
        <div className="widget-trend-trigger lg:col-span-4 glass-panel relative rounded-[28px] p-5 shadow-card flex flex-col gap-2.5">
          {/* Header & View Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AnimatedMenuIcon type="stock" className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="font-sans text-sm font-bold tracking-tight text-[var(--text-primary)]">
                {rightView === 'retention' ? 'Weekly Retention' : 'Intervals & Pace'}
              </h3>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => {
                    haptic('selection');
                    setRightView('retention');
                  }}
                  className={cx(
                    'min-h-[44px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 sm:py-0.5 text-[10px] font-mono font-medium rounded-full transition cursor-pointer',
                    rightView === 'retention'
                      ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Retention & Ratings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptic('selection');
                    setRightView('intervals');
                  }}
                  className={cx(
                    'min-h-[44px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 sm:py-0.5 text-[10px] font-mono font-medium rounded-full transition cursor-pointer',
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
                ) : hasReviewEntries ? (
                  <span>No reviews in past 8 weeks</span>
                ) : (
                  <span>No review logs yet</span>
                )}
              </div>

              {/* Weekly Retention Bar Chart */}
              <div className="grid grid-cols-8 gap-1 sm:gap-1.5 items-end h-[80px] sm:h-[76px] pt-0.5 pb-0.5 select-none">
                {retentionSeries.map((w, idx) => {
                  const rate = w.retentionPercentage;
                  const hasReviews = rate !== null;
                  const heightPct = hasReviews ? Math.max(22, rate) : 0;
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
                        'min-h-[44px] sm:min-h-0 flex flex-col items-center justify-end h-full gap-0.5 group/ret outline-none rounded-2xl p-0.5 transition cursor-pointer',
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

                      {/* Rounded Bar Track */}
                      <div className="relative w-full max-w-[26px] sm:max-w-[32px] h-11 sm:h-12 rounded-xl overflow-hidden flex items-end justify-center bg-slate-200/50 dark:bg-white/[0.04] border border-slate-300/80 dark:border-white/10">
                        {hasReviews ? (
                          <div
                            style={{ height: `${heightPct}%` }}
                            className={cx(
                              'relative w-full rounded-xl transition-all duration-300',
                              isSelected
                                ? 'bg-[var(--accent)] shadow-xs'
                                : rate >= 85
                                  ? 'bg-[var(--state-review)]'
                                  : rate >= 65
                                    ? 'bg-amber-500'
                                    : 'bg-rose-500',
                            )}
                          >
                            <div className="w-full h-[1px] bg-white/50 rounded-full" />
                          </div>
                        ) : (
                          <div className="w-full h-1 bg-slate-300 dark:bg-white/20 rounded-full" />
                        )}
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

              {/* Bottom: Multi-Segment Donut Ring + 4 Rating Pills (Button Click Rate) */}
              <div className="dial-rev-trigger pt-2 border-t border-[var(--border-subtle)] flex items-center gap-2.5">
                {/* Multi-Segment SVG Donut Ring */}
                <div className="relative w-14 h-14 shrink-0 flex items-center justify-center text-[var(--accent)]">
                  <svg className="dial-rev-ring w-14 h-14 -rotate-90" viewBox="0 0 52 52" aria-label="Button click rate donut ring">
                    <circle
                      cx="26"
                      cy="26"
                      r={donutSegments.r}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="5.5"
                      className="text-slate-300/60 dark:text-white/10"
                    />
                    {donutSegments.segments.map((seg) => (
                      <circle
                        key={seg.rating}
                        cx="26"
                        cy="26"
                        r={seg.r}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={selectedRating === seg.rating ? '6.5' : '5.5'}
                        strokeDasharray={seg.dashArray}
                        strokeDashoffset={seg.dashOffset}
                        strokeLinecap="butt"
                        className="transition-all duration-300"
                      />
                    ))}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-[10px] font-mono font-extrabold text-[var(--text-primary)] tabular-nums leading-none">
                      {ratingBreakdown.total}
                    </span>
                    <span className="text-[7px] font-mono uppercase tracking-tighter text-[var(--text-secondary)]">
                      clicks
                    </span>
                  </div>
                </div>

                {/* 4 Rating Bento Metric Items */}
                <div className="grid grid-cols-2 gap-1.5 flex-1 min-w-0">
                  {(
                    [
                      {
                        rating: 4 as const,
                        label: 'Easy (4)',
                        title: 'Easy: Click to see breakdown',
                        dotClass: 'bg-[var(--state-review)] shadow-[0_0_6px_var(--state-review)]',
                        ringClass: 'ring-1 ring-[var(--state-review)] bg-[var(--surface-elevated)]',
                      },
                      {
                        rating: 3 as const,
                        label: 'Good (3)',
                        title: 'Good: Click to see breakdown',
                        dotClass: 'bg-[var(--state-new)] shadow-[0_0_6px_var(--state-new)]',
                        ringClass: 'ring-1 ring-[var(--state-new)] bg-[var(--surface-elevated)]',
                      },
                      {
                        rating: 2 as const,
                        label: 'Hard (2)',
                        title: 'Hard: Click to see breakdown',
                        dotClass: 'bg-[var(--state-learning)] shadow-[0_0_6px_var(--state-learning)]',
                        ringClass: 'ring-1 ring-[var(--state-learning)] bg-[var(--surface-elevated)]',
                      },
                      {
                        rating: 1 as const,
                        label: 'Again (1)',
                        title: 'Again: Click to see breakdown',
                        dotClass: 'bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.6)]',
                        ringClass: 'ring-1 ring-rose-500 bg-[var(--surface-elevated)]',
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.rating}
                      type="button"
                      onClick={() => {
                        haptic('selection');
                        setSelectedRating(selectedRating === item.rating ? null : item.rating);
                        setSelectedWeekIdx(null);
                      }}
                      className={cx(
                        'min-h-[44px] sm:min-h-0 py-1 px-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] flex items-center justify-between gap-1 transition cursor-pointer text-left',
                        selectedRating === item.rating && item.ringClass,
                      )}
                      title={item.title}
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <span className={cx('w-1.5 h-1.5 rounded-full shrink-0', item.dotClass)} />
                        <span className="text-[9px] sm:text-[9.5px] font-mono text-[var(--text-secondary)] whitespace-nowrap">
                          {item.label}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-0.5 shrink-0">
                        <span className="text-[11px] font-bold font-mono text-[var(--text-primary)] tabular-nums">
                          {ratingBreakdown.counts[item.rating]}
                        </span>
                        <span className="text-[9px] font-mono text-[var(--text-secondary)] tabular-nums">
                          {ratingBreakdown.percentages[item.rating]}%
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* High-Level Breakdown Strip */}
              <div className="mt-auto p-2 px-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-xs font-mono flex items-center justify-between gap-2">
                {selectedRating ? (
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[11px] text-[var(--text-primary)]">
                      {selectedRating === 1 && (
                        <>
                          <strong className="text-rose-500 font-bold">Again (Lapsed):</strong>{' '}
                          {ratingBreakdown.counts[1]} reviews ({ratingBreakdown.percentages[1]}% of reviews) · Indicates
                          cards needing shorter intervals
                        </>
                      )}
                      {selectedRating === 2 && (
                        <>
                          <strong className="text-[var(--state-learning)] font-bold">Hard:</strong>{' '}
                          {ratingBreakdown.counts[2]} reviews ({ratingBreakdown.percentages[2]}% of reviews) · Recalled
                          with significant effort, intervals grow moderately
                        </>
                      )}
                      {selectedRating === 3 && (
                        <>
                          <strong className="text-[var(--state-new)] font-bold">Good:</strong>{' '}
                          {ratingBreakdown.counts[3]} reviews ({ratingBreakdown.percentages[3]}% of reviews) · Recalled
                          with correct hesitation, standard SM-2 expansion
                        </>
                      )}
                      {selectedRating === 4 && (
                        <>
                          <strong className="text-[var(--state-review)] font-bold">Easy:</strong>{' '}
                          {ratingBreakdown.counts[4]} reviews ({ratingBreakdown.percentages[4]}% of reviews) · Instant
                          recall, accelerated ease factor and longer interval
                        </>
                      )}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {selectedRating === 1 && onOpenWeakSpots && isFeatureEnabled('weakSpots') && (
                        <button
                          type="button"
                          onClick={onOpenWeakSpots}
                          className="min-h-[44px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 sm:py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-black hover:bg-amber-400 transition cursor-pointer"
                        >
                          Drill Weak Spots
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedRating(null)}
                        className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center p-2 sm:p-1 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
                      · {retentionSeries[selectedWeekIdx].totalReviews} {retentionSeries[selectedWeekIdx].totalReviews === 1 ? 'review' : 'reviews'} total
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedWeekIdx(null)}
                      className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center p-2 sm:p-1 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
                <div className="p-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)]">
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

                <div className="p-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)]">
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
              <div className="p-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] space-y-1.5">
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
              <div data-testid="per-deck-retention-panel" className="p-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[var(--text-primary)] font-semibold">Per-Deck Retention (30D)</span>
                  <span className="text-[10px] text-[var(--text-secondary)]">Target: {activeRetentionTarget}%</span>
                </div>
                {deckRetention.length === 0 || deckRetention.every((d) => d.totalReviews === 0) ? (
                  <p className="text-[10px] font-mono text-[var(--text-secondary)]">
                    {hasReviewEntries ? 'No reviews in past 30 days' : 'No review logs recorded yet'}
                  </p>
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

              <div data-testid="forecast-accuracy-panel" className="p-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[var(--text-primary)] font-semibold">Forecast Accuracy ({forecastAccuracy.period})</span>
                  <span className="text-[10px] text-[var(--text-secondary)] tabular-nums">
                    Predicted: {forecastAccuracy.overallPredicted}% · Actual: {forecastAccuracy.overallActual}%
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-secondary)]">
                  <span>Calibration Gap</span>
                  <span className={cx(
                    'font-bold tabular-nums',
                    Math.abs(forecastAccuracy.calibrationGap) <= 5
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  )}>
                    {forecastAccuracy.calibrationGap >= 0 ? `+${forecastAccuracy.calibrationGap}%` : `${forecastAccuracy.calibrationGap}%`}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1 pt-0.5">
                  {forecastAccuracy.buckets.map((b) => (
                    <div key={b.range} className="p-1 rounded-2xl bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-center">
                      <span className="text-[9px] font-mono text-[var(--text-tertiary)] block">{b.range}</span>
                      <span className="text-[10px] font-mono font-bold text-[var(--text-primary)] tabular-nums block">
                        {b.count > 0 ? `${b.actualRate}%` : 'N/A'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 24-Hour Study Time Distribution Bar Chart */}
              <div data-testid="study-time-hourly-panel" className="p-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[var(--text-primary)] font-semibold">Study time</span>
                  <span className="text-[10px] text-[var(--text-secondary)] tabular-nums">
                    Total: {allReviewEntries.length} clicks
                  </span>
                </div>
                <div className="grid grid-cols-24 gap-0.5 items-end h-7 pt-0.5">
                  {studyTimeByHour.hours.map((cnt, hr) => {
                    const heightPct = cnt > 0 ? Math.max(15, Math.round((cnt / studyTimeByHour.maxHour) * 100)) : 8;
                    return (
                      <div
                        key={hr}
                        className="flex flex-col items-center justify-end h-full"
                        title={`${String(hr).padStart(2, '0')}:00: ${cnt} ${cnt === 1 ? 'review' : 'reviews'}`}
                      >
                        <div
                          style={{ height: `${heightPct}%` }}
                          className={cx(
                            'w-full rounded-full transition-all duration-300',
                            cnt > 0
                              ? 'bg-gradient-to-t from-white/35 to-white/75 dark:from-white/30 dark:to-white/80'
                              : 'bg-slate-300/50 dark:bg-white/[0.08]',
                          )}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between text-[8px] font-mono text-[var(--text-tertiary)]">
                  <span>01</span>
                  <span>06</span>
                  <span>12</span>
                  <span>18</span>
                  <span>24</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* CARD 3 (lg:col-span-4): INTERACTIVE 14-DAY BACKLOG BURN-DOWN & PACE SIMULATOR */}
        <div className="menu-item-interactive lg:col-span-4 glass-panel relative rounded-[28px] p-5 shadow-card flex flex-col gap-2.5">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent" />

          {/* Header & Clear Badge */}
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <AnimatedMenuIcon type="burndown" className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-sans text-sm font-bold tracking-tight text-[var(--text-primary)] leading-tight">
                    14-Day Backlog Burn-Down
                  </h3>
                  <p className="text-[10px] text-[var(--text-secondary)] font-mono leading-snug">
                    {currentDueCount > 0
                      ? `${currentDueCount} ${currentDueCount === 1 ? 'card' : 'cards'} due · Pace projection ~${effectiveBurnPace}/day (${baseBurnPace} base${paceBoost > 0 ? ` + ${paceBoost}` : ''})`
                      : 'All caught up · Zero backlog'}
                  </p>
                </div>
              </div>

              <span
                data-testid="burndown-clear-badge"
                className={cx(
                  'shrink-0 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold',
                  currentDueCount === 0 || burnDownData.daysToZero === 0
                    ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-600/35 dark:border-emerald-500/40'
                    : burnDownData.daysToZero <= 3
                      ? 'bg-sky-500/15 dark:bg-sky-500/20 text-sky-800 dark:text-sky-300 border border-sky-600/35 dark:border-sky-500/40'
                      : 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 border border-amber-600/35 dark:border-amber-500/40',
                )}
              >
                {currentDueCount === 0 || burnDownData.daysToZero === 0
                  ? 'Zero backlog'
                  : paceBoost > 0
                    ? `Clear in ~${burnDownData.daysToZero}d at +${paceBoost}/day`
                    : `Clear in ~${burnDownData.daysToZero}d`}
              </span>
            </div>

            {/* Interactive Pace Simulator Pills (shown only when there is a real backlog) */}
            {currentDueCount > 0 && (
              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                <div
                  role="group"
                  aria-label="Simulate daily study pace"
                  className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)]"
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
                          'min-h-[44px] sm:min-h-0 px-2.5 sm:px-2 py-1.5 sm:py-0.5 rounded-full text-[10px] font-mono font-semibold transition cursor-pointer whitespace-nowrap',
                          active
                            ? 'bg-amber-500/20 text-amber-900 dark:text-amber-300 border border-amber-600/40 dark:border-amber-500/40 shadow-2xs font-bold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    haptic('medium');
                    if (onStartSprint) onStartSprint(sprintCount);
                    else if (onOpenWeakSpots) onOpenWeakSpots();
                  }}
                  className="menu-item-interactive btn-primary min-h-[44px] sm:min-h-[26px] h-11 sm:h-6.5 px-3 sm:px-2.5 text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <AnimatedMenuIcon icon={Rocket} type="rocket" className="h-3 w-3" />
                  <span>Start {sprintCount}-Card Sprint</span>
                </button>
              </div>
            )}
          </div>

          {/* Interactive Burn-Down SVG Chart with generous viewBox & X-axis labels */}
          <div className="flex flex-1 flex-col justify-center gap-1.5 min-h-0">
            <div className="h-24 lg:h-32 w-full rounded-2xl bg-[var(--surface-inset)]/70 px-2 pt-2 pb-1 flex flex-col justify-between border border-[var(--border-subtle)]/60">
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
                          : `Day ${pt.dayOffset} (${pt.shortDate}): ${pt.backlog} due backlog · ${pt.covered} reviewed`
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
                            : `Day ${pt.dayOffset} (${pt.shortDate}): ${pt.backlog} due backlog · ${pt.covered} reviewed`}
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
                <text x="148" y="64" className="fill-amber-700 dark:fill-amber-400 text-[9px] font-mono font-bold">
                  Today ({currentDueCount} due)
                </text>
                <text x="245" y="64" className="fill-emerald-700 dark:fill-emerald-400 text-[9px] font-mono">
                  +7d (~{burnDownData.day7Remaining})
                </text>
              </svg>
            </div>

            {/* Live Interactive Readout Bar at the bottom of the Burn-Down card */}
            <div
              data-testid="burndown-readout"
              className="flex items-center justify-between rounded-2xl sm:rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-1.5 text-[10px] font-mono"
            >
              {activeBurnPoint ? (
                activeBurnPoint.isProjected ? (
                  <span className="text-[var(--text-primary)] font-semibold truncate">
                    Projected +{activeBurnPoint.dayOffset}d ({activeBurnPoint.shortDate}):{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400">{activeBurnPoint.backlog} due remaining</strong> at {paceLabel}{' '}
                    pace
                  </span>
                ) : (
                  <span className="text-[var(--text-primary)] font-semibold truncate">
                    {activeBurnPoint.dayOffset === 0 ? 'Today' : `Day ${activeBurnPoint.dayOffset}`} (
                    {activeBurnPoint.shortDate}):{' '}
                    <strong className="text-amber-700 dark:text-amber-400">{activeBurnPoint.backlog} due backlog</strong> ·{' '}
                    {activeBurnPoint.covered} reviewed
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
                  className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center p-2 sm:p-0 ml-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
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
