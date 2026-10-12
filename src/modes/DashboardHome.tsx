import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  CalendarCheck,
  ChevronDown,
  FileUp,
  Flame,
  Folder as FolderIcon,
  FolderPlus,
  HelpCircle,
  LayoutGrid,
  PieChart,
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
                  · {displayedDecks.length} study sets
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
                    <div className="absolute left-0 bottom-full mb-2 w-72 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3.5 text-xs text-[var(--text-secondary)] shadow-elevated z-30 leading-relaxed select-none">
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
            </div>
          </div>

          {/* Queue Breakdown Pills */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between rounded-xl p-3 border border-[var(--border-subtle)] bg-[var(--surface-subtle)]">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--state-new)]">
                  New cards
                </span>
                <div className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-0.5">
                  {reviewStats.newCount}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">Ready to learn</p>
              </div>
              <span className="pill-new rounded-lg px-2 py-1 text-xs font-bold font-mono">
                New
              </span>
            </div>

            <div className="flex items-center justify-between rounded-xl p-3 border border-[var(--border-subtle)] bg-[var(--surface-subtle)]">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--state-learning)]">
                  Learning
                </span>
                <div className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-0.5">
                  {reviewStats.learningCount}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">Active review steps</p>
              </div>
              <span className="pill-learning rounded-lg px-2 py-1 text-xs font-bold font-mono">
                Learning
              </span>
            </div>

            <div className="flex items-center justify-between rounded-xl p-3 border border-[var(--border-subtle)] bg-[var(--surface-subtle)]">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--state-review)]">
                  Due review
                </span>
                <div className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-0.5">
                  {reviewStats.reviewCount}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">Memory retention</p>
              </div>
              <span className="pill-review rounded-lg px-2 py-1 text-xs font-bold font-mono">
                Due
              </span>
            </div>
          </div>
        </motion.div>
      </section>

      {/* -------------------------------------------------------------------------------------- */}
      {/* 2. LIQUID GLASS ANALYTICS ROW (Follows Attachment: History, Retention Donut, Combo)     */}
      {/* -------------------------------------------------------------------------------------- */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {/* Card 1: History & 7-Day Forecast (Matching Attachment Card 1) */}
        <div className="relative overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 shadow-card space-y-4 flex flex-col justify-between">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />
          
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <CalendarCheck className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="font-sans text-base font-bold text-[var(--text-primary)]">
                  History & Forecast
                </h3>
              </div>
              <p className="text-xs font-mono text-[var(--text-secondary)] mt-0.5">
                Highest day: {forecastCap} cards · {forecast.totalScheduled} scheduled
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 px-2.5 py-1 text-xs font-mono text-[var(--text-secondary)]">
              <span>7 Days</span>
              <ChevronDown className="h-3 w-3 opacity-60" />
            </div>
          </div>

          {/* 3D Glass Bar Chart */}
          <div className="relative grid grid-cols-7 gap-2 items-end h-32 pt-8 border-b border-[var(--border-subtle)] pb-2">
            {forecast.days.map((d) => {
              const isOverCap = d.count > forecastCap;
              const heightPct = d.count === 0 ? 8 : Math.min(100, Math.max(14, Math.round((d.count / forecastCap) * 100)));

              return (
                <div
                  key={d.dateStr}
                  className="relative flex flex-col items-center justify-end h-full gap-1.5 group/bar"
                  title={`${d.label} (${d.dateStr}): ${d.count} cards scheduled${isOverCap ? ` (capped scale: >${forecastCap})` : ''}`}
                >
                  {/* Floating Tooltip Pill for Today (Matching Attachment "13 september · 19 cards") */}
                  {d.isToday && (
                    <div className="absolute top-0 rounded-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[10px] font-mono font-bold px-2 py-0.5 whitespace-nowrap shadow-md z-20 pointer-events-none">
                      Today · {d.count} cards
                    </div>
                  )}

                  <span className="text-xs font-mono font-bold text-[var(--text-primary)] tabular-nums">
                    {d.count}{isOverCap ? '+' : ''}
                  </span>
                  
                  <div className="w-full max-w-[28px] h-14 flex items-end">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={cx(
                        'w-full rounded-t-lg rounded-b-sm transition-all duration-300',
                        d.isToday
                          ? 'bg-[var(--state-review)] shadow-md shadow-emerald-500/20 ring-1 ring-white/30'
                          : d.count > 0
                          ? 'bg-[var(--surface-subtle)] group-hover/bar:bg-[var(--accent)]/70'
                          : 'bg-[var(--surface-subtle)]/40',
                      )}
                    />
                  </div>
                  <span
                    className={cx(
                      'text-xs font-mono font-semibold',
                      d.isToday ? 'text-[var(--state-review)] font-bold' : 'text-[var(--text-secondary)]',
                    )}
                  >
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Card 2: Memory Retention & Rate Donut (Matching Attachment Cards 2 & 4) */}
        <div className="relative overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 shadow-card space-y-4 flex flex-col justify-between">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <PieChart className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="font-sans text-base font-bold text-[var(--text-primary)]">
                  Retention & Rate
                </h3>
              </div>
              <p className="text-xs font-mono text-[var(--text-secondary)] mt-0.5">
                Total: {reviewStats.totalCards} cards
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 px-2.5 py-1 text-xs font-mono text-[var(--text-secondary)]">
              <span>All decks</span>
              <ChevronDown className="h-3 w-3 opacity-60" />
            </div>
          </div>

          {/* Donut Chart with Breakdown Legend */}
          <div className="flex items-center justify-around gap-4 py-2">
            {/* SVG 3D-Style Donut Ring */}
            <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
              <svg className="h-24 w-24 -rotate-90" viewBox="0 0 80 80">
                <circle
                  cx="40"
                  cy="40"
                  r="32"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="8"
                  className="text-[var(--surface-subtle)]/40"
                />
                {(() => {
                  const C = 2 * Math.PI * 32; // ~201.06
                  const T = Math.max(1, reviewStats.totalCards);
                  const lLen = (queueCounts.mature / T) * C;
                  const lrLen = (queueCounts.learning / T) * C;
                  const nLen = (queueCounts.new / T) * C;

                  return (
                    <>
                      {/* Learned Arc (Sage Green) */}
                      {lLen > 0 && (
                        <circle
                          cx="40"
                          cy="40"
                          r="32"
                          fill="none"
                          stroke="var(--state-review)"
                          strokeWidth="8"
                          strokeDasharray={`${lLen} ${C}`}
                          strokeDashoffset={0}
                          className="transition-all duration-500"
                        />
                      )}
                      {/* Learning Arc (Russet Amber) */}
                      {lrLen > 0 && (
                        <circle
                          cx="40"
                          cy="40"
                          r="32"
                          fill="none"
                          stroke="var(--state-learning)"
                          strokeWidth="8"
                          strokeDasharray={`${lrLen} ${C}`}
                          strokeDashoffset={-lLen}
                          className="transition-all duration-500"
                        />
                      )}
                      {/* New Arc (Slate Blue) */}
                      {nLen > 0 && (
                        <circle
                          cx="40"
                          cy="40"
                          r="32"
                          fill="none"
                          stroke="var(--state-new)"
                          strokeWidth="8"
                          strokeDasharray={`${nLen} ${C}`}
                          strokeDashoffset={-(lLen + lrLen)}
                          className="transition-all duration-500"
                        />
                      )}
                    </>
                  );
                })()}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-mono text-base font-bold text-[var(--text-primary)]">
                  {reviewStats.retentionRate}%
                </span>
                <span className="text-[9px] uppercase font-mono text-[var(--text-secondary)]">
                  Mastered
                </span>
              </div>
            </div>

            {/* Metrics Breakdown List (Matching Attachment Cards 2 & 4) */}
            <div className="space-y-2 text-xs font-mono">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[var(--state-review)] shrink-0" />
                <span className="text-[var(--text-primary)] font-bold">{reviewStats.retentionRate}%</span>
                <span className="text-[var(--text-secondary)]">Learned cards</span>
              </div>

              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[var(--state-learning)] shrink-0" />
                <span className="text-[var(--text-primary)] font-bold">{reviewStats.learningCount}</span>
                <span className="text-[var(--text-secondary)]">In progress</span>
              </div>

              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[var(--state-new)] shrink-0" />
                <span className="text-[var(--text-primary)] font-bold">{reviewStats.newCount}</span>
                <span className="text-[var(--text-secondary)]">Ready to learn</span>
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Combo & 12-Week Activity (Matching Attachment Card 3) */}
        <div className="relative overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 shadow-card space-y-4 flex flex-col justify-between">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="font-sans text-base font-bold text-[var(--text-primary)]">
                  Combo & Streak
                </h3>
              </div>
              <p className="text-xs font-mono text-[var(--text-secondary)] mt-0.5">
                Best combo: {streakDays} days
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="rounded-full bg-[var(--accent-subtle)] border border-[var(--accent)]/20 px-2.5 py-0.5 text-xs font-mono font-bold text-[var(--accent)]">
                {streakDays}d Combo
              </span>
              <div className="flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 px-2 py-0.5 text-xs font-mono text-[var(--text-secondary)]">
                <span>{new Date().getFullYear()}</span>
                <ChevronDown className="h-3 w-3 opacity-60" />
              </div>
            </div>
          </div>

          {/* 12-Week Dot Matrix Grid */}
          <div className="flex items-center justify-center overflow-x-auto py-1">
            <div className="flex items-start gap-1.5">
              <div className="flex flex-col justify-between h-[106px] text-xs font-mono text-[var(--text-secondary)] pr-1 select-none">
                <span>Mon</span>
                <span>Wed</span>
                <span>Fri</span>
                <span>Sun</span>
              </div>

              <div className="grid grid-flow-col grid-cols-12 gap-1.5">
                {heatmapData.map((week) => (
                  <div key={week.weekIndex} className="flex flex-col gap-1.5">
                    {week.days.map((day) => {
                      const count = day.count;
                      let dotClass = 'bg-[var(--surface-subtle)]/70';
                      if (count > 0 && count <= 5) dotClass = 'bg-[var(--accent)] opacity-45';
                      else if (count > 5 && count <= 15) dotClass = 'bg-[var(--accent)] opacity-75';
                      else if (count > 15) dotClass = 'bg-[var(--accent)] opacity-100 shadow-xs';

                      return (
                        <div
                          key={day.dateStr}
                          className={cx(
                            'h-3 w-3 rounded-full transition-transform hover:scale-125 cursor-default',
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

          {/* Footer Metrics matching Attachment */}
          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs font-mono text-[var(--text-secondary)]">
            <span>{reviewStats.totalCards} Total cards</span>
            <span>{totalReviews12w} Repetitions</span>
          </div>
        </div>
      </section>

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
                      <span className="pill-new px-2 py-0.5 rounded-md font-bold">
                        {fc.new} new
                      </span>
                      <span className="pill-learning px-2 py-0.5 rounded-md font-bold">
                        {fc.learning} learning
                      </span>
                      <span className="pill-review px-2 py-0.5 rounded-md font-bold">
                        {fc.review} due
                      </span>
                    </div>

                    {folder.description && (
                      <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                        {folder.description}
                      </p>
                    )}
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
              {activeFolder ? `${activeFolder.name} Sets` : 'Study Sets'}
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

                  {/* Title & Truncated Description */}
                  <div className="min-w-0 flex-1 my-1">
                    <h3 className="font-sans text-base sm:text-lg font-bold text-left line-clamp-2 leading-snug group-hover:text-[var(--accent)] transition text-[var(--text-primary)]">
                      {deck.name}
                    </h3>
                    {deck.description && (
                      <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-1 truncate">
                        {deck.description}
                      </p>
                    )}
                  </div>

                  {/* Progress info */}
                  <div className="mt-3 flex items-center justify-between gap-2 text-xs font-mono text-[var(--text-secondary)]">
                    <span>{maturePct > 0 ? `${maturePct}% mastered` : 'New deck'}</span>
                    <div className="w-16 h-1.5 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                      {maturePct > 0 && (
                        <div
                          className="h-full rounded-full bg-[var(--state-review)]"
                          style={{ width: `${maturePct}%` }}
                        />
                      )}
                    </div>
                  </div>

                  {/* Split queue pills */}
                  <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)]">
                    <div className="flex items-center gap-2 text-xs font-mono font-medium">
                      <span className="pill-new px-2 py-0.5 rounded text-xs">
                        {counts.new} new
                      </span>
                      <span className="pill-learning px-2 py-0.5 rounded text-xs">
                        {counts.learning} learn
                      </span>
                      <span className="pill-review px-2 py-0.5 rounded text-xs">
                        {counts.review} due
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
                    <span>{due > 0 ? `Study ${due} cards` : 'Study set'}</span>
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
