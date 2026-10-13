import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  CalendarCheck,
  FileUp,
  Flame,
  Folder as FolderIcon,
  FolderPlus,
  HelpCircle,
  LayoutGrid,
  Plus,
  Settings2,
  Sparkles,
  Table2,
  X,
} from 'lucide-react';
import type { Deck, Folder, StudyMode } from '../types';
import {
  getDeckCounts,
  getFolderCounts,
  getQueueCounts,
  calculateReviewDurationEstimate,
  calculateReviewForecast,
} from '../lib/counts';
import { getCourseColor } from '../lib/courseColors';
import { cx } from '../lib/util';
import { addDays, srsToday } from '../lib/date';
import { calculateStreak } from '../lib/stats';
import { ExamReadinessBadge } from '../components/ExamReadinessBadge';
import { StudyHistorySection } from '../components/StudyHistorySection';
import { isFeatureEnabled } from '../lib/features/featureSettings';

interface DashboardHomeProps {
  decks: Deck[];
  folders: Folder[];
  activeFolderId: string | null;
  statsDays?: Record<string, number>;
  onOpenDeck: (deckId: string, mode: StudyMode) => void;
  onOpenGlobalSRS: (filter?: 'all' | 'learned') => void;
  onSelectFolder: (folderId: string | null) => void;
  onNewFolder: () => void;
  onImport: () => void;
  onDeckSettings: (deckId: string) => void;
  onAssignFolder: (deck: Deck) => void;
  onOpenStudyOptions?: (deck: Deck) => void;
  onOpenWeakSpots?: () => void;
}

interface ForecastData {
  days: { dateStr: string; label: string; count: number; isToday: boolean }[];
  totalScheduled: number;
}

function ForecastBarChart({
  forecast,
  forecastCap,
}: {
  forecast: ForecastData;
  forecastCap: number;
}) {
  return (
    <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-32 pt-7 border-b border-[var(--border-subtle)] pb-2 select-none">
      {forecast.days.map((d) => {
        const isOverCap = d.count > forecastCap;
        const heightPct = d.count === 0 ? 0 : Math.min(100, Math.max(12, Math.round((d.count / forecastCap) * 100)));

        return (
          <div
            key={d.dateStr}
            tabIndex={0}
            role="figure"
            aria-label={`${d.label} (${d.dateStr}): ${d.count} cards due`}
            className="relative flex flex-col items-center justify-end h-full gap-1.5 group/col outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded-lg py-1 transition-all"
            title={`${d.label} (${d.dateStr}): ${d.count} cards due${isOverCap ? ` (capped scale: >${forecastCap})` : ''}`}
          >
            {/* Floating Glass Tooltip Pill */}
            <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 opacity-0 group-hover/col:opacity-100 group-focus-within/col:opacity-100 transition-all duration-150 z-30 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-mono font-medium shadow-elevated bg-[var(--surface-elevated)]/95 backdrop-blur-md border border-[var(--border-subtle)] text-[var(--text-primary)]">
              {d.label} - {d.count} cards due
            </div>

            {/* Top Count Numeral */}
            <span className="text-xs font-mono font-bold text-[var(--text-primary)] tabular-nums">
              {d.count}{isOverCap ? '+' : ''}
            </span>

            {/* Full-Height Subtle Glass Track */}
            <div className="relative w-full max-w-[32px] sm:max-w-[36px] h-16 sm:h-20 rounded-[8px] overflow-hidden flex items-end justify-center bg-[rgba(15,23,42,0.05)] dark:bg-[rgba(255,255,255,0.04)] border border-[rgba(15,23,42,0.04)] dark:border-[rgba(255,255,255,0.03)]">
              {d.count > 0 ? (
                <div
                  style={{ height: `${heightPct}%` }}
                  className={cx(
                    'relative w-full rounded-md transition-all duration-300 flex flex-col justify-start',
                    d.isToday
                      ? 'bg-[var(--accent)] shadow-sm'
                      : 'bg-gradient-to-b from-slate-700/30 to-slate-700/15 dark:from-white/28 dark:to-white/12 group-hover/col:brightness-125',
                  )}
                >
                  {/* 1px top specular highlight */}
                  <div className="w-full h-[1px] bg-white/60 dark:bg-white/50 rounded-t-sm shrink-0" />
                </div>
              ) : (
                /* Subtle baseline indicator for 0 cards */
                <div className="w-full h-1 bg-[rgba(15,23,42,0.08)] dark:bg-[rgba(255,255,255,0.06)] rounded-b-[7px]" />
              )}
            </div>

            {/* Day Label */}
            <span
              className={cx(
                'text-xs font-mono font-semibold transition-colors',
                d.isToday ? 'text-[var(--accent)] font-bold' : 'text-[var(--text-secondary)] group-hover/col:text-[var(--text-primary)]',
              )}
            >
              {d.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function DashboardHome({
  decks,
  folders,
  activeFolderId,
  statsDays = {},
  onOpenDeck,
  onOpenGlobalSRS,
  onSelectFolder,
  onNewFolder,
  onImport,
  onDeckSettings,
  onAssignFolder,
  onOpenStudyOptions,
  onOpenWeakSpots,
}: DashboardHomeProps) {
  const now = Date.now();
  const todayKey = srsToday(now);
  const todayReviewed = statsDays[todayKey] || 0;
  const [tooltipOpen, setTooltipOpen] = useState(false);

  const activeFolder = useMemo(() => {
    return activeFolderId ? folders.find((f) => f.id === activeFolderId) : null;
  }, [folders, activeFolderId]);

  // Filter decks if a course folder is actively selected
  const displayedDecks = useMemo(() => {
    if (!activeFolderId) return decks;
    return decks.filter((d) => d.folderId === activeFolderId);
  }, [decks, activeFolderId]);

  const allCards = useMemo(() => {
    return displayedDecks.flatMap((d) => d.cards);
  }, [displayedDecks]);

  // Aggregate review counts across displayed decks using unified counts engine
  const queueCounts = useMemo(() => {
    return getQueueCounts(displayedDecks, folders, now);
  }, [displayedDecks, folders, now]);

  const reviewStats = useMemo(() => {
    const coursesWithDue = new Set<string>();
    for (const d of displayedDecks) {
      if (d.folderId) {
        const parentFolder = folders.find((f) => f.id === d.folderId);
        const dc = getDeckCounts(d, { folder: parentFolder, allDecksInFolder: decks, now });
        if (dc.totalDue > 0) coursesWithDue.add(d.folderId);
      }
    }
    const coursesCount = Math.max(1, coursesWithDue.size);
    const retentionRate = queueCounts.total > 0 ? Math.round((queueCounts.mature / queueCounts.total) * 100) : 0;

    return {
      newCount: queueCounts.new,
      learningCount: queueCounts.learning,
      reviewCount: queueCounts.review,
      toReviewCount: queueCounts.learning + queueCounts.review,
      totalDue: queueCounts.totalDue,
      coursesCount,
      totalCards: queueCounts.total,
      retentionRate,
    };
  }, [displayedDecks, folders, decks, now, queueCounts]);

  // Estimated time based on real average review duration with slower weighting for new cards
  const estimatedTimeStr = useMemo(() => {
    return calculateReviewDurationEstimate(displayedDecks, queueCounts).estimatedTimeStr;
  }, [displayedDecks, queueCounts]);

  // 7-day queue forecast
  const forecast = useMemo(() => {
    return calculateReviewForecast(displayedDecks, folders, todayKey, now);
  }, [displayedDecks, folders, todayKey, now]);

  // Capped scale for forecast chart (cap at 45 so outliers don't squash other days)
  const forecastCap = useMemo(() => {
    const rawMax = Math.max(...forecast.days.map((d) => d.count), 1);
    return Math.max(25, Math.min(rawMax, 45));
  }, [forecast]);

  // Streak calculation
  const streakDays = useMemo(() => {
    return calculateStreak(statsDays, todayKey);
  }, [statsDays, todayKey]);

  // 12-Week Activity Heatmap Data (12 weeks = 84 days leading up to today)
  const heatmapData = useMemo(() => {
    const weeks: { weekIndex: number; days: { dateStr: string; dayIndex: number; count: number; isToday: boolean }[] }[] = [];
    for (let w = 0; w < 12; w++) {
      const days = [];
      for (let d = 0; d < 7; d++) {
        const dayOffset = (11 - w) * 7 + (6 - d);
        const dateStr = addDays(todayKey, -dayOffset);
        const count = statsDays[dateStr] || 0;
        days.push({
          dateStr,
          dayIndex: d,
          count,
          isToday: dayOffset === 0,
        });
      }
      weeks.push({ weekIndex: w, days });
    }
    return weeks;
  }, [todayKey, statsDays]);

  const totalReviews12w = useMemo(() => {
    let sum = 0;
    for (const w of heatmapData) {
      for (const d of w.days) {
        sum += d.count;
      }
    }
    return sum;
  }, [heatmapData]);

  return (
    <div className="mx-auto w-full max-w-7xl 2xl:max-w-[1500px] space-y-10 pb-16">
      {/* Active Folder Filter Banner (if selected from sidebar) */}
      {activeFolder && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 shadow-card"
        >
          <div className="flex items-center gap-3">
            {(() => {
              const color = getCourseColor(activeFolder.color);
              return (
                <span
                  className={cx(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                    color.text,
                    color.border,
                    color.bgSubtle,
                  )}
                >
                  <FolderIcon className="h-5 w-5 fill-current/20" />
                </span>
              );
            })()}
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Filtered Course
                </span>
                <span className="text-xs text-[var(--text-secondary)] font-mono">
                  · {displayedDecks.length} {displayedDecks.length === 1 ? 'deck' : 'decks'}
                </span>
              </div>
              <h2 className="font-sans text-xl font-bold text-[var(--text-primary)]">
                {activeFolder.name}
              </h2>
              {activeFolder.description && (
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {activeFolder.description}
                </p>
              )}
            </div>
          </div>

          <button
            onClick={() => onSelectFolder(null)}
            className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <X className="h-3.5 w-3.5" />
            <span>Show all courses</span>
          </button>
        </motion.div>
      )}

      {/* -------------------------------------------------------------------------------------- */}
      {/* 1. FOCAL "TODAY" BLOCK IN PLAIN LANGUAGE (Single source, no repetition)                */}
      {/* -------------------------------------------------------------------------------------- */}
      <section>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 sm:p-8 shadow-card space-y-6"
        >
          {/* Subtle liquid glass ambient light reflection */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          {/* Focal Block Header & Plain Language Summary */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <div className="flex items-center gap-2">
                <h2 className="font-sans text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] tracking-tight">
                  Today
                </h2>

                {/* Plain-Language Tooltip replacing SM-2 jargon */}
                <div className="relative inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => setTooltipOpen(!tooltipOpen)}
                    onMouseEnter={() => setTooltipOpen(true)}
                    onMouseLeave={() => setTooltipOpen(false)}
                    className="flex items-center gap-1 rounded-md bg-[var(--accent-subtle)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)] border border-[var(--accent)]/20 focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-help"
                    aria-label="How spaced repetition scheduling works"
                  >
                    <span>Spaced schedule</span>
                    <HelpCircle className="h-3 w-3" />
                  </button>
                  {tooltipOpen && (
                    <div className="absolute left-0 top-full mt-2 w-72 sm:w-80 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3.5 text-xs text-[var(--text-secondary)] shadow-elevated z-30 leading-relaxed select-none">
                      <strong className="text-[var(--text-primary)] block mb-1">
                        How Spaced Study Works
                      </strong>
                      Cards you recall easily return after expanding days and weeks. Cards you find challenging return sooner to lock them in memory before exams.
                    </div>
                  )}
                </div>
              </div>

              {/* Plain language focal sentence */}
              {reviewStats.totalDue > 0 ? (
                <p className="font-sans text-base sm:text-lg text-[var(--text-primary)] font-medium leading-relaxed">
                  <span className="font-bold text-[var(--state-new)]">{reviewStats.newCount} new</span>,{' '}
                  <span className="font-bold text-[var(--state-review)]">{reviewStats.toReviewCount} to review</span> ·{' '}
                  <span className="text-[var(--text-secondary)]">{estimatedTimeStr}</span>
                </p>
              ) : (
                <p className="font-sans text-base sm:text-lg text-[var(--state-review)] font-medium leading-relaxed">
                  All caught up for today · 0 cards to review
                </p>
              )}

              <p className="text-xs text-[var(--text-secondary)]">
                Reviewed today: <strong className="text-[var(--text-primary)]">{todayReviewed}</strong> cards
                {streakDays > 0 && (
                  <span className="ml-2 font-mono">· Active streak: {streakDays} {streakDays === 1 ? 'day' : 'days'}</span>
                )}
              </p>
            </div>

            {/* Action Buttons Right Beside It */}
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                onClick={() => onOpenGlobalSRS('all')}
                disabled={reviewStats.totalDue === 0}
                className="btn-primary min-h-[44px] px-6 text-sm font-bold shadow-card flex items-center justify-center gap-2 cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <Brain className="h-4 w-4" />
                <span>{reviewStats.totalDue > 0 ? 'Study today' : 'Caught up'}</span>
              </button>

              <button
                onClick={() => onOpenGlobalSRS('learned')}
                disabled={reviewStats.toReviewCount === 0}
                className="btn-secondary min-h-[44px] px-4 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1.5 focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                title="Review due cards only, skipping new unseen cards"
              >
                <span>Reviews only</span>
                <span className="font-mono text-xs opacity-75">({reviewStats.toReviewCount})</span>
              </button>

              {onOpenWeakSpots && isFeatureEnabled('weakSpots') && (
                <button
                  type="button"
                  onClick={onOpenWeakSpots}
                  className="btn-secondary min-h-[44px] px-3.5 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 border-amber-500/25 flex items-center justify-center gap-1.5 focus-visible:ring-2 focus-visible:ring-amber-500"
                  title="View memory leeches and hardest cards"
                >
                  <Flame className="h-4 w-4 text-amber-500" />
                  <span>Weak spots</span>
                </button>
              )}
            </div>
          </div>

          {/* Queue Breakdown Pills */}
          {(() => {
            const queueTotal = reviewStats.totalDue;
            const newPct = queueTotal > 0 ? Math.round((reviewStats.newCount / queueTotal) * 100) : 0;
            const learningPct = queueTotal > 0 ? Math.round((reviewStats.learningCount / queueTotal) * 100) : 0;
            const reviewPct = queueTotal > 0 ? Math.round((reviewStats.reviewCount / queueTotal) * 100) : 0;

            return (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[var(--border-subtle)]">
                {/* 1. New Cards */}
                <div className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 backdrop-blur-sm p-4 flex items-start justify-between gap-3">
                  <div className="pointer-events-none absolute -top-8 -right-8 w-24 h-24 rounded-full bg-[var(--state-new)]/12 blur-xl" />
                  <div className="relative z-10 min-w-0">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--state-new)]">
                      New cards
                    </span>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span className="text-2xl sm:text-3xl font-extrabold font-mono text-[var(--text-primary)] tabular-nums">
                        {reviewStats.newCount}
                      </span>
                      <span className="text-xs font-mono font-medium text-[var(--text-secondary)] tabular-nums">
                        {newPct}%
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">Ready to learn</p>
                  </div>
                  <span className="pill-new relative z-10 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold font-mono shrink-0 shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-new)] shadow-[0_0_8px_var(--state-new)] shrink-0" />
                    <span>New</span>
                  </span>
                </div>

                {/* 2. Learning */}
                <div className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 backdrop-blur-sm p-4 flex items-start justify-between gap-3">
                  <div className="pointer-events-none absolute -top-8 -right-8 w-24 h-24 rounded-full bg-[var(--state-learning)]/12 blur-xl" />
                  <div className="relative z-10 min-w-0">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--state-learning)]">
                      Learning
                    </span>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span className="text-2xl sm:text-3xl font-extrabold font-mono text-[var(--text-primary)] tabular-nums">
                        {reviewStats.learningCount}
                      </span>
                      <span className="text-xs font-mono font-medium text-[var(--text-secondary)] tabular-nums">
                        {learningPct}%
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">Active review steps</p>
                  </div>
                  <span className="pill-learning relative z-10 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold font-mono shrink-0 shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-learning)] shadow-[0_0_8px_var(--state-learning)] shrink-0" />
                    <span>Learning</span>
                  </span>
                </div>

                {/* 3. Due Review */}
                <div className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 backdrop-blur-sm p-4 flex items-start justify-between gap-3">
                  <div className="pointer-events-none absolute -top-8 -right-8 w-24 h-24 rounded-full bg-[var(--state-review)]/12 blur-xl" />
                  <div className="relative z-10 min-w-0">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--state-review)]">
                      Due review
                    </span>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span className="text-2xl sm:text-3xl font-extrabold font-mono text-[var(--text-primary)] tabular-nums">
                        {reviewStats.reviewCount}
                      </span>
                      <span className="text-xs font-mono font-medium text-[var(--text-secondary)] tabular-nums">
                        {reviewPct}%
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">Memory retention</p>
                  </div>
                  <span className="pill-review relative z-10 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold font-mono shrink-0 shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-review)] shadow-[0_0_8px_var(--state-review)] shrink-0" />
                    <span>Due</span>
                  </span>
                </div>
              </div>
            );
          })()}
        </motion.div>
      </section>

      {/* -------------------------------------------------------------------------------------- */}
      {/* 2. COMPACT FORECAST & STUDY HISTORY                                                     */}
      {/* -------------------------------------------------------------------------------------- */}
      {isFeatureEnabled('studyHistory') ? (
        <div className="space-y-6">
          {/* Compact Forecast Chart with Capped Scale */}
          <section className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 shadow-card space-y-4">
            {/* Liquid Glass Specular Line */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarCheck className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="font-sans text-sm font-bold text-[var(--text-primary)]">
                  7-Day Forecast
                </h3>
              </div>
              <span className="text-xs font-mono text-[var(--text-secondary)]">
                Capped scale · {forecast.totalScheduled} scheduled
              </span>
            </div>

            {/* Capped Bar Chart */}
            <ForecastBarChart forecast={forecast} forecastCap={forecastCap} />
          </section>

          {/* 12-Week Activity Heatmap & Retention Trends */}
          <StudyHistorySection cards={allCards} statsDays={statsDays} />
        </div>
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Compact Forecast Chart with Capped Scale */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 shadow-card space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarCheck className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="font-sans text-sm font-bold text-[var(--text-primary)]">
                  7-Day Forecast
                </h3>
              </div>
              <span className="text-xs font-mono text-[var(--text-secondary)]">
                Capped scale · {forecast.totalScheduled} scheduled
              </span>
            </div>

            {/* Capped Bar Chart */}
            <ForecastBarChart forecast={forecast} forecastCap={forecastCap} />
          </div>

          {/* 12-Week Activity Heatmap Fallback */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 shadow-card space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="font-sans text-sm font-bold text-[var(--text-primary)]">
                  12-Week Activity
                </h3>
              </div>
              <span className="text-xs font-mono text-[var(--text-secondary)]">
                {totalReviews12w} reviews · {streakDays}d streak
              </span>
            </div>

            {/* 12-Week Grid */}
            <div className="flex items-center justify-center overflow-x-auto py-1">
              <div className="flex items-start gap-1.5">
                {/* Day Labels on Left */}
                <div className="flex flex-col justify-between h-[106px] text-xs font-mono text-[var(--text-secondary)] pr-1 select-none">
                  <span>Mon</span>
                  <span>Wed</span>
                  <span>Fri</span>
                  <span>Sun</span>
                </div>

                {/* 12 Weeks Columns */}
                <div className="grid grid-flow-col grid-cols-12 gap-1.5">
                  {heatmapData.map((week) => (
                    <div key={week.weekIndex} className="flex flex-col gap-1.5">
                      {week.days.map((day) => {
                        // Intensity levels
                        const count = day.count;
                        let dotClass = 'bg-zinc-200/70 dark:bg-zinc-800/80 border border-zinc-300/80 dark:border-zinc-700/70';
                        if (count > 0 && count <= 5) dotClass = 'bg-emerald-500/40 border border-emerald-500/60';
                        else if (count > 5 && count <= 15) dotClass = 'bg-emerald-500/70 border border-emerald-500/80';
                        else if (count > 15) dotClass = 'bg-emerald-400 border border-emerald-300 shadow-xs';

                        return (
                          <div
                            key={day.dateStr}
                            className={cx(
                              'h-3 w-3 rounded-[3px] transition-transform hover:scale-125 cursor-default',
                              dotClass,
                              day.isToday && 'ring-1 ring-[var(--accent)]',
                            )}
                            title={`${day.dateStr}: ${day.count} reviews`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* -------------------------------------------------------------------------------------- */}
      {/* 3. COURSE CARDS (Progress Arc, New/Learning/Due Split, Per-Course Study, Course Palette)*/}
      {/* -------------------------------------------------------------------------------------- */}
      {!activeFolderId && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="font-sans text-xl font-bold tracking-tight text-[var(--text-primary)]">
                Courses
              </h2>
              <span className="text-xs text-[var(--text-secondary)] font-mono">
                ({folders.length})
              </span>
            </div>
            <button
              onClick={onNewFolder}
              className="btn-secondary !py-1.5 !px-3 text-xs font-semibold flex items-center gap-1.5 rounded-xl focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Add Course</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {folders.map((folder) => {
              const courseColor = getCourseColor(folder.color);
              const folderDecks = decks.filter((d) => d.folderId === folder.id);
              const totalCards = folderDecks.reduce((sum, d) => sum + d.cards.length, 0);

              const fc = getFolderCounts(folder, decks, now);
              const progressPct = fc.progressPct;
              const isStarted = fc.isStarted;

              return (
                <div
                  key={folder.id}
                  onClick={() => onSelectFolder(folder.id)}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectFolder(folder.id);
                    }
                  }}
                  className="panel group cursor-pointer p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated rounded-2xl relative overflow-hidden min-h-[220px] flex flex-col justify-between focus-visible:ring-2 focus-visible:ring-[var(--accent)] outline-none"
                >
                  <div className="space-y-3">
                    {/* Header: Course Icon, Name & Progress Arc */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={cx(
                            'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                            courseColor.text,
                            courseColor.border,
                            courseColor.bgSubtle,
                          )}
                        >
                          <FolderIcon className="h-5 w-5 fill-current/20" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="font-sans text-base font-bold text-[var(--text-primary)] truncate group-hover:text-[var(--accent)] transition">
                            {folder.name}
                          </h3>
                          <p className="text-xs text-[var(--text-secondary)] mt-0.5 font-mono">
                            {folderDecks.length} deck{folderDecks.length === 1 ? '' : 's'} · {totalCards} cards
                          </p>
                        </div>
                      </div>

                      {/* Apple-style Progress Arc */}
                      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
                        <svg className="h-11 w-11 -rotate-90" viewBox="0 0 44 44">
                          <circle
                            cx="22"
                            cy="22"
                            r="18"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3.5"
                            className="text-[var(--border-subtle)]"
                          />
                          <circle
                            cx="22"
                            cy="22"
                            r="18"
                            fill="none"
                            stroke={courseColor.accent}
                            strokeWidth="3.5"
                            strokeDasharray={113.1}
                            strokeDashoffset={113.1 - (113.1 * Math.min(100, isStarted ? progressPct : 0)) / 100}
                            strokeLinecap="round"
                            className="transition-all duration-500"
                          />
                        </svg>
                        <span className="absolute inset-0 flex items-center justify-center font-mono text-xs font-bold text-[var(--text-primary)]">
                          {isStarted ? `${progressPct}%` : '0%'}
                        </span>
                      </div>
                    </div>

                    {/* New, Learning, and Due split (using designated state colours) */}
                    <div className="flex items-center gap-2 flex-wrap text-xs font-mono">
                      <span className="pill-new inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-new)] shadow-[0_0_6px_var(--state-new)] shrink-0" />
                        <span className="font-bold tabular-nums">{fc.new}</span>
                        <span>new</span>
                      </span>
                      <span className="pill-learning inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-learning)] shadow-[0_0_6px_var(--state-learning)] shrink-0" />
                        <span className="font-bold tabular-nums">{fc.learning}</span>
                        <span>learning</span>
                      </span>
                      <span className="pill-review inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-review)] shadow-[0_0_6px_var(--state-review)] shrink-0" />
                        <span className="font-bold tabular-nums">{fc.review}</span>
                        <span>due</span>
                      </span>
                    </div>

                    {folder.description && (
                      <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                        {folder.description}
                      </p>
                    )}

                    <ExamReadinessBadge
                      folder={folder}
                      cards={folderDecks.flatMap((d) => d.cards)}
                      className="mt-2"
                    />
                  </div>

                  {/* Per-Course Study Button on Footer */}
                  <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--text-secondary)] font-mono">
                      {!isStarted ? 'Not started' : `${progressPct}% mastered`}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectFolder(folder.id);
                      }}
                      className="btn-secondary !min-h-[38px] !py-1.5 !px-3 text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <Brain className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Study Course</span>
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Dashed placeholder tile if no folders exist */}
            {folders.length === 0 && (
              <button
                onClick={onNewFolder}
                className="col-span-full flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--border-subtle)] p-6 text-center text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--text-secondary)]">
                  <FolderPlus className="h-5 w-5" />
                </div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Create your first course folder
                </p>
              </button>
            )}
          </div>
        </section>
      )}

      {/* -------------------------------------------------------------------------------------- */}
      {/* 4. STUDY SETS / DECKS SECTION                                                          */}
      {/* -------------------------------------------------------------------------------------- */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="font-sans text-xl font-bold tracking-tight text-[var(--text-primary)]">
              {activeFolder ? `${activeFolder.name} Decks` : 'Decks'}
            </h2>
            <span className="text-xs text-[var(--text-secondary)] font-mono">
              ({displayedDecks.length})
            </span>
          </div>
          <button
            onClick={onImport}
            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:opacity-85 transition rounded-lg p-1 focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Import CSV</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {displayedDecks.map((deck) => {
            const parentFolder = folders.find((f) => f.id === deck.folderId);
            const counts = getDeckCounts(deck, { folder: parentFolder, allDecksInFolder: decks, now });
            const due = counts.totalDue;
            const courseColor = parentFolder ? getCourseColor(parentFolder.color) : null;
            const maturePct = counts.total > 0 ? Math.round((counts.mature / counts.total) * 100) : 0;
            const learnedPct = counts.total > 0 ? Math.round((counts.learned / counts.total) * 100) : 0;
            const hasProgress = counts.learned > 0 || counts.review > 0 || counts.learning > 0;

            return (
              <div
                key={deck.id}
                onClick={() => (onOpenStudyOptions ? onOpenStudyOptions(deck) : onOpenDeck(deck.id, 'review'))}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (onOpenStudyOptions) onOpenStudyOptions(deck);
                    else onOpenDeck(deck.id, 'review');
                  }
                }}
                className="panel group relative flex flex-col justify-between p-5 cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated rounded-2xl focus-visible:ring-2 focus-visible:ring-[var(--accent)] outline-none"
              >
                <div>
                  {/* Header row: Card count badge & Course Folder tag */}
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-xs font-bold text-[var(--text-primary)] font-mono">
                        {counts.total} cards
                      </span>

                      {parentFolder && courseColor ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectFolder(parentFolder.id);
                          }}
                          className={cx(
                            'rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider transition hover:opacity-85 flex items-center gap-1 border',
                            courseColor.text,
                            courseColor.border,
                            courseColor.bgSubtle,
                          )}
                        >
                          <FolderIcon className="h-3 w-3 fill-current/20" />
                          <span>{parentFolder.name}</span>
                        </button>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onAssignFolder(deck);
                          }}
                          className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-xs text-[var(--text-secondary)] hover:text-[var(--accent)] transition"
                        >
                          + Add Course
                        </button>
                      )}
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeckSettings(deck.id);
                      }}
                      className="icon-btn opacity-80 sm:opacity-50 sm:group-hover:opacity-100 transition focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      title="Deck Settings"
                      aria-label="Deck settings"
                    >
                      <Settings2 className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Title & Truncated Description with Reserved Consistent Height */}
                  <div className="min-w-0 flex-1 my-1">
                    <h3 className="font-sans text-base sm:text-lg font-bold text-left line-clamp-2 leading-snug group-hover:text-[var(--accent)] transition text-[var(--text-primary)] min-h-[2.5rem]">
                      {deck.name}
                    </h3>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-1 truncate min-h-[1.125rem]">
                      {deck.description || '\u00A0'}
                    </p>
                  </div>

                  {/* Single Consistent Progress Row & Sleek 4px Full-Width Progress Bar */}
                  <div className="mt-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono text-[var(--text-secondary)]">
                      <span>
                        {hasProgress
                          ? maturePct > 0
                            ? `${maturePct}% mastered`
                            : `${counts.learned} of ${counts.total} learned`
                          : 'Not started'}
                      </span>
                      <span className="tabular-nums font-semibold">
                        {hasProgress ? `${maturePct > 0 ? maturePct : learnedPct}%` : '0%'}
                      </span>
                    </div>
                    <div className="h-1 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                      {hasProgress && (maturePct > 0 || learnedPct > 0) && (
                        <div
                          className="h-full rounded-full bg-[var(--state-review)] transition-all duration-300"
                          style={{ width: `${maturePct > 0 ? maturePct : learnedPct}%` }}
                        />
                      )}
                    </div>
                  </div>

                  {/* Split queue pills with 6px glowing dots and tabular-nums */}
                  <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)]">
                    <div className="flex items-center gap-2 flex-wrap text-xs font-mono">
                      <span className="pill-new inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-new)] shadow-[0_0_6px_var(--state-new)] shrink-0" />
                        <span className="font-bold tabular-nums">{counts.new}</span>
                        <span>new</span>
                      </span>
                      <span className="pill-learning inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-learning)] shadow-[0_0_6px_var(--state-learning)] shrink-0" />
                        <span className="font-bold tabular-nums">{counts.learning}</span>
                        <span>learn</span>
                      </span>
                      <span className="pill-review inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-review)] shadow-[0_0_6px_var(--state-review)] shrink-0" />
                        <span className="font-bold tabular-nums">{counts.review}</span>
                        <span>due</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Quick Action Buttons on Card Footer */}
                <div className="mt-4 flex items-center gap-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onOpenStudyOptions) onOpenStudyOptions(deck);
                      else onOpenDeck(deck.id, 'review');
                    }}
                    className="flex-1 min-h-[44px] py-2 px-3 rounded-xl text-xs font-bold transition-all duration-150 btn-primary flex items-center justify-center gap-2 focus-visible:ring-2 focus-visible:ring-[var(--accent)] touch-manipulation"
                  >
                    <Brain className="h-4 w-4" />
                    <span>{due > 0 ? `Study ${due} cards` : 'Study deck'}</span>
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDeck(deck.id, 'flashcards');
                    }}
                    className="icon-btn border border-[var(--border-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    title="Casual Flipcards (Space to flip)"
                    aria-label="Casual Flipcards"
                  >
                    <BookOpen className="h-4 w-4" />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDeck(deck.id, 'match');
                    }}
                    className="icon-btn border border-[var(--border-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    title="Match Scatter Game"
                    aria-label="Match Scatter Game"
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDeck(deck.id, 'browse');
                    }}
                    className="icon-btn border border-[var(--border-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    title="Browse & Edit Cards"
                    aria-label="Browse & Edit Cards"
                  >
                    <Table2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}

          {/* Compact "+ Drop CSV to Add Deck" Card */}
          <button
            onClick={onImport}
            className="group flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[var(--border-subtle)] p-6 text-center transition hover:border-[var(--accent)] hover:bg-[var(--accent-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--text-secondary)] transition group-hover:scale-110 group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-foreground)]">
              <FileUp className="h-6 w-6" />
            </div>
            <div>
              <p className="font-sans font-bold text-sm text-[var(--text-primary)]">
                + Drop CSV to Add Deck
              </p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Gemini Notebook 2-column format
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]">
              <Sparkles className="h-3 w-3" /> One-drop import
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
