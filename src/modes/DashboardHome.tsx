import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  Calendar,
  CalendarCheck,
  ClipboardCheck,
  FileUp,
  Flame,
  Folder as FolderIcon,
  Gamepad2,
  GraduationCap,
  Grid2X2,
  HelpCircle,
  Layers,
  Settings2,
  Sparkles,
  Table2,
  X,
} from 'lucide-react';
import { Zap, Target } from 'lucide-react';
import type { Deck, Folder, StudyMode } from '../types';
import {
  getDeckCounts,
  getQueueCounts,
  calculateReviewDurationEstimate,
  calculateReviewForecast,
} from '../lib/counts';
import { getCourseColor } from '../lib/courseColors';
import { cx } from '../lib/util';
import { addDays, srsToday } from '../lib/date';
import { calculateQualifiedStreak } from '../lib/stats';
import { claimWeeklyStreakFreeze, recordQueueClearedForDate } from '../lib/features/streakHygiene';
import { StudyHistorySection } from '../components/StudyHistorySection';
import { WeakSpotsNudgeWidget } from '../components/WeakSpotsNudgeWidget';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import {
  loadFolderExamConfig,
  calculateFolderExamMetrics,
  type FolderExamConfig,
  type FolderExamMetrics,
} from '../lib/examCountdown';
import { ExamCountdownModal } from '../components/ExamCountdownModal';
import { DailyGoalWidget } from '../components/DailyGoalWidget';
import { VacationBacklogModal } from '../components/VacationBacklogModal';
import { getVacationStatus, resumeNewCards } from '../lib/features/vacationBacklog';
import { getUnseenCards } from '../lib/quickLearn';
import { DailyWarmUpModal } from '../components/DailyWarmUpModal';
import { ExamCramModal } from '../components/ExamCramModal';
import { Modal } from '../components/Modal';

interface DashboardHomeProps {
  decks: Deck[];
  folders: Folder[];
  activeFolderId: string | null;
  statsDays?: Record<string, number>;
  onOpenDeck: (deckId: string, mode: StudyMode) => void;
  onOpenGlobalSRS: (filter?: 'all' | 'learned' | 'new' | 'mixed') => void;
  onSelectFolder: (folderId: string | null) => void;
  onNewFolder: () => void;
  onImport: () => void;
  onDeckSettings: (deckId: string) => void;
  onAssignFolder: (deck: Deck) => void;
  onOpenStudyOptions?: (deck: Deck) => void;
  onOpenWeakSpots?: () => void;
  onCombineSets?: () => void;
  onOpenGames?: (folderId?: string) => void;
  onStartSprint?: (count: number) => void;
}

interface ForecastData {
  days: { dateStr: string; label: string; count: number; isToday: boolean }[];
  totalScheduled: number;
}

function ForecastBarChart({
  forecast,
  forecastCap,
  selectedDateStr,
  onSelectDate,
}: {
  forecast: ForecastData;
  forecastCap: number;
  selectedDateStr?: string | null;
  onSelectDate?: (dateStr: string) => void;
}) {
  return (
    <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5 items-end pt-3 pb-1 select-none overflow-visible">
      {forecast.days.map((d) => {
        const isOverCap = d.count > forecastCap;
        const heightPct = d.count === 0 ? 0 : Math.min(100, Math.max(12, Math.round((d.count / forecastCap) * 100)));
        const isSelected = selectedDateStr === d.dateStr;

        return (
          <div
            key={d.dateStr}
            tabIndex={0}
            role="button"
            aria-label={`${d.label} (${d.dateStr}): ${d.count} ${d.count === 1 ? 'card' : 'cards'} due`}
            onClick={() => onSelectDate?.(d.dateStr)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectDate?.(d.dateStr);
              }
            }}
            className={cx(
              'relative flex flex-col items-center justify-end h-full gap-1 group/col outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded-lg py-1 px-1 transition-all cursor-pointer',
              isSelected && 'bg-white/[0.08] dark:bg-white/[0.05] ring-1 ring-[var(--accent)] shadow-xs',
            )}
            title={`${d.label} (${d.dateStr}): ${d.count} ${d.count === 1 ? 'card' : 'cards'} due${isOverCap ? ` (capped scale: >${forecastCap})` : ''} - Click to highlight`}
          >
            {/* Floating Glass Tooltip Pill */}
            <div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 opacity-0 group-hover/col:opacity-100 group-focus-within/col:opacity-100 transition-all duration-150 z-30 whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-mono font-medium shadow-elevated bg-[var(--surface-elevated)]/95 backdrop-blur-md border border-white/[0.08] text-[var(--text-primary)]">
              {`${d.label} · ${d.count} ${d.count === 1 ? 'card' : 'cards'} due`}
            </div>

            {/* Crisp Glass Track with Specular Highlight */}
            <div className="relative w-full max-w-[32px] sm:max-w-[38px] lg:max-w-[42px] h-14 sm:h-16 rounded-[7px] overflow-hidden flex items-end justify-center bg-[var(--surface-inset)] border border-[var(--border-subtle)]">
              {d.count > 0 ? (
                <div
                  style={{ height: `${heightPct}%` }}
                  className={cx(
                    'relative w-full rounded-t-[5px] transition-all duration-300 flex flex-col justify-start',
                    d.isToday
                      ? 'bg-[var(--accent)] shadow-sm'
                      : isSelected
                      ? 'bg-sky-500 shadow-sm'
                      : 'bg-gradient-to-b from-slate-600/40 to-slate-600/20 dark:from-white/45 dark:to-white/20 group-hover/col:brightness-125',
                  )}
                >
                  <div className="w-full h-[1.5px] bg-white/80 dark:bg-white/70 rounded-t-sm shrink-0 shadow-xs" />
                </div>
              ) : (
                <div className="w-full h-1 bg-[var(--border-subtle)] rounded-b-[6px]" />
              )}
            </div>

            {/* Day Label with Full Clearance */}
            <span
              className={cx(
                'text-[11px] sm:text-xs font-mono font-semibold transition-colors mt-0.5',
                d.isToday
                  ? 'text-[var(--accent)] font-bold'
                  : isSelected
                  ? 'text-[var(--text-primary)] font-bold'
                  : 'text-[var(--text-secondary)] group-hover/col:text-[var(--text-primary)]',
              )}
            >
              {d.label}
            </span>
          </div>
        );
      })}
      <div className="col-span-7 pt-1.5 text-center">
        <p className="text-[10px] font-mono text-[var(--text-muted)]">
          Capped scale: Bar heights are normalized to a maximum cap so peak days do not squash regular review days.
        </p>
      </div>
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
  onNewFolder: _onNewFolder,
  onImport,
  onDeckSettings,
  onAssignFolder: _onAssignFolder,
  onOpenStudyOptions,
  onOpenWeakSpots,
  onCombineSets,
  onOpenGames,
  onStartSprint,
}: DashboardHomeProps) {
  const now = Date.now();
  const todayKey = srsToday(now);
  const [selectedForecastDate, setSelectedForecastDate] = useState<string | null>(null);
  const [examModalFolder, setExamModalFolder] = useState<Folder | null>(null);
  const [srsExplainerOpen, setSrsExplainerOpen] = useState(false);
  const [warmUpOpen, setWarmUpOpen] = useState(false);
  const [cramExamMetrics, setCramExamMetrics] = useState<FolderExamMetrics | null>(null);
  const [vacationModalOpen, setVacationModalOpen] = useState(false);
  const [examConfigNonce, setExamConfigNonce] = useState(0);
  const [pacingMode, setPacingMode] = useState<'queue' | 'sprint' | 'due'>('queue');
  const [streakNonce, setStreakNonce] = useState(0);

  useEffect(() => {
    const refresh = () => setStreakNonce((n) => n + 1);
    window.addEventListener('recall:daily-goal-changed', refresh);
    window.addEventListener('recall:streak-log-changed', refresh);
    window.addEventListener('recall:vacation-changed', refresh);
    return () => {
      window.removeEventListener('recall:daily-goal-changed', refresh);
      window.removeEventListener('recall:streak-log-changed', refresh);
      window.removeEventListener('recall:vacation-changed', refresh);
    };
  }, []);

  const activeFolder = useMemo(() => {
    return activeFolderId ? folders.find((f) => f.id === activeFolderId) : null;
  }, [folders, activeFolderId]);

  const activeExamConfig = useMemo(() => {
    if (!activeFolder) return null;
    return loadFolderExamConfig(activeFolder.id, activeFolder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFolder, examConfigNonce]);

  const activeExamMetrics = useMemo(() => {
    if (!activeExamConfig) return null;
    return calculateFolderExamMetrics(activeExamConfig, decks, todayKey);
  }, [activeExamConfig, decks, todayKey]);

  const upcomingExams = useMemo(() => {
    return folders
      .map((f) => {
        const config = loadFolderExamConfig(f.id, f);
        if (!config) return null;
        const metrics = calculateFolderExamMetrics(config, decks, todayKey);
        return { folder: f, config, metrics };
      })
      .filter((x): x is { folder: Folder; config: FolderExamConfig; metrics: ReturnType<typeof calculateFolderExamMetrics> } => x !== null)
      .sort((a, b) => a.metrics.daysRemaining - b.metrics.daysRemaining);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folders, decks, todayKey, examConfigNonce]);

  // Filter decks if a course folder is actively selected
  const displayedDecks = useMemo(() => {
    if (!activeFolderId) return decks;
    return decks.filter((d) => d.folderId === activeFolderId || (activeFolder?.deckIds && activeFolder.deckIds.includes(d.id)));
  }, [decks, activeFolderId, activeFolder]);

  const allCards = useMemo(() => {
    return displayedDecks.flatMap((d) => d.cards);
  }, [displayedDecks]);

  const reviewStatsDays = useMemo(() => {
    const map: Record<string, number> = {};
    for (const card of allCards) {
      for (const entry of card.history ?? []) {
        const d = srsToday(entry.t);
        map[d] = (map[d] || 0) + 1;
      }
    }
    return map;
  }, [allCards]);

  const effectiveStatsDays = useMemo(() => {
    const map = { ...statsDays };
    for (const [d, count] of Object.entries(reviewStatsDays)) {
      map[d] = Math.max(map[d] || 0, count);
    }
    return map;
  }, [statsDays, reviewStatsDays]);

  const todayReviewed = reviewStatsDays[todayKey] || 0;
  const todayCovered = effectiveStatsDays[todayKey] || 0;

  const vacationStatus = useMemo(() => {
    return getVacationStatus(todayKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayKey, streakNonce]);

  // Aggregate review counts across displayed decks using unified counts engine
  const queueCounts = useMemo(() => {
    return getQueueCounts(displayedDecks, folders, now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayedDecks, folders, now, streakNonce]);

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

  const dueOnlyTimeStr = useMemo(() => {
    return calculateReviewDurationEstimate(displayedDecks, {
      ...queueCounts,
      new: 0,
      totalDue: queueCounts.learning + queueCounts.review,
    }).estimatedTimeStr;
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

  const selectedForecastDay = useMemo(() => {
    if (!selectedForecastDate) return null;
    return forecast.days.find((d) => d.dateStr === selectedForecastDate) || null;
  }, [forecast.days, selectedForecastDate]);

  const forecastCourseBreakdown = useMemo(() => {
    if (!selectedForecastDate || !selectedForecastDay) return [];
    const folderCounts: Record<string, number> = {};
    const deckCountsMap: Record<string, number> = {};

    for (const deck of decks) {
      const dueCardsForDeck = deck.cards.filter((c) => {
        if (c.state === 'new') return false;
        if (selectedForecastDay.isToday) {
          return c.dueDate <= todayKey;
        }
        return c.dueDate === selectedForecastDate;
      }).length;

      if (dueCardsForDeck > 0) {
        deckCountsMap[deck.id] = dueCardsForDeck;
        const fid = deck.folderId || 'unassigned';
        folderCounts[fid] = (folderCounts[fid] || 0) + dueCardsForDeck;
      }
    }

    const items: Array<{ id: string; name: string; count: number; isCourse: boolean; color?: string }> = [];

    for (const folder of folders) {
      if (folderCounts[folder.id]) {
        items.push({
          id: folder.id,
          name: folder.name,
          count: folderCounts[folder.id],
          isCourse: true,
          color: folder.color,
        });
      }
    }

    if (folderCounts['unassigned']) {
      for (const deck of decks.filter((d) => !d.folderId)) {
        if (deckCountsMap[deck.id]) {
          items.push({
            id: deck.id,
            name: deck.name,
            count: deckCountsMap[deck.id],
            isCourse: false,
          });
        }
      }
    }

    const totalReviewCards = Object.values(folderCounts).reduce((a, b) => a + b, 0);
    const plannedNew = Math.max(0, selectedForecastDay.count - totalReviewCards);
    if (plannedNew > 0) {
      items.push({ id: 'planned-new', name: 'Planned New Cards', count: plannedNew, isCourse: false });
    }

    items.sort((a, b) => b.count - a.count);
    return items;
  }, [selectedForecastDate, selectedForecastDay, decks, folders, todayKey]);

  const courseStatsDays = useMemo(() => {
    if (!activeFolderId) return effectiveStatsDays;
    const days: Record<string, number> = {};
    for (const card of allCards) {
      for (const entry of card.history ?? []) {
        const d = srsToday(entry.t);
        days[d] = (days[d] || 0) + 1;
      }
    }
    return days;
  }, [activeFolderId, effectiveStatsDays, allCards]);

  // Streak calculation strictly driven by true SRS reviews

  const todayQueueCleared = queueCounts.totalDue === 0 && todayCovered > 0;
  useEffect(() => {
    if (todayQueueCleared) {
      recordQueueClearedForDate(todayKey);
    }
  }, [todayQueueCleared, todayKey]);

  const qualifiedStreak = useMemo(() => {
    return calculateQualifiedStreak(effectiveStatsDays, todayKey, {
      todayQueueCleared,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveStatsDays, todayKey, todayQueueCleared, streakNonce]);
  const streakDays = qualifiedStreak.streak;


  // 12-Week Activity Heatmap Data (12 weeks = 84 days leading up to today)
  const heatmapData = useMemo(() => {
    const weeks: { weekIndex: number; days: { dateStr: string; dayIndex: number; count: number; isToday: boolean }[] }[] = [];
    for (let w = 0; w < 12; w++) {
      const days = [];
      for (let d = 0; d < 7; d++) {
        const dayOffset = (11 - w) * 7 + (6 - d);
        const dateStr = addDays(todayKey, -dayOffset);
        const count = effectiveStatsDays[dateStr] || 0;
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
  }, [todayKey, effectiveStatsDays]);

  const totalReviews12w = useMemo(() => {
    let sum = 0;
    for (const w of heatmapData) {
      for (const d of w.days) {
        sum += d.count;
      }
    }
    return sum;
  }, [heatmapData]);

  if (activeFolder) {
    const courseColor = getCourseColor(activeFolder.color);

    return (
      <div className="mx-auto w-full max-w-7xl 2xl:max-w-[1500px] space-y-3 sm:space-y-4 lg:space-y-3.5 pb-24 lg:pb-0">
        {/* ROW 1: Compact Course Command Bar */}
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[rgba(10,12,16,0.55)] dark:bg-[rgba(10,12,16,0.55)] backdrop-blur-md p-3.5 sm:p-4 shadow-card"
        >
          {/* Specular highlight catch */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 sm:gap-4">
            {/* Left: Course icon, title, deck/card counts, inline glowing state pills */}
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
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)] font-mono">
                    Filtered Course
                  </span>
                  <span className="text-xs text-[var(--text-secondary)] font-mono">
                    · {displayedDecks.length} {displayedDecks.length === 1 ? 'deck' : 'decks'} · {allCards.length} {allCards.length === 1 ? 'card' : 'cards'}
                  </span>
                </div>
                <h2 className="font-sans text-lg sm:text-xl font-bold text-[var(--text-primary)] truncate">
                  {activeFolder.name}
                </h2>

                {/* Inline glowing state pills + duration */}
                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap mt-1 text-xs font-mono">
                  <span className="pill-new inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-medium text-[11px]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-new)] shadow-[0_0_6px_var(--state-new)] shrink-0" />
                    <strong className="font-bold tabular-nums">{reviewStats.newCount}</strong>
                    <span>New</span>
                  </span>
                  <span className="pill-learning inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-medium text-[11px]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-learning)] shadow-[0_0_6px_var(--state-learning)] shrink-0" />
                    <strong className="font-bold tabular-nums">{reviewStats.learningCount}</strong>
                    <span>Learn</span>
                  </span>
                  <span className="pill-review inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-medium text-[11px]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-review)] shadow-[0_0_6px_var(--state-review)] shrink-0" />
                    <strong className="font-bold tabular-nums">{reviewStats.reviewCount}</strong>
                    <span>Due</span>
                  </span>
                  <span className="text-[var(--text-secondary)]">· ~{estimatedTimeStr}</span>
                </div>
              </div>
            </div>

            {/* Right: Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                onClick={() => onOpenGlobalSRS('all')}
                disabled={reviewStats.totalDue === 0}
                className="btn-primary min-h-[36px] h-9 px-4 text-xs font-bold shadow-card flex items-center justify-center gap-1.5 cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <Brain className="h-4 w-4 shrink-0" />
                <span>{reviewStats.totalDue > 0 ? 'Study today' : 'Caught up'}</span>
              </button>

              <button
                onClick={() => onOpenGlobalSRS('learned')}
                disabled={reviewStats.toReviewCount === 0}
                className="h-9 px-3 rounded-full btn-secondary text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer disabled:opacity-50"
                title="Review due cards only, skipping new unseen cards"
              >
                <span>Reviews ({reviewStats.toReviewCount})</span>
              </button>

              {displayedDecks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenDeck(displayedDecks[0].id, 'learn')}
                    className="h-9 px-3 rounded-full btn-secondary text-xs font-medium text-indigo-400 hover:text-indigo-300 border-indigo-500/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
                    title={`Learn Mode (${displayedDecks[0].name})`}
                  >
                    <GraduationCap className="h-4 w-4 text-indigo-400 shrink-0" />
                    <span>Learn</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenDeck(displayedDecks[0].id, 'test')}
                    className="h-9 px-3 rounded-full btn-secondary text-xs font-medium text-emerald-400 hover:text-emerald-300 border-emerald-500/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                    title={`Practice Test (${displayedDecks[0].name})`}
                  >
                    <ClipboardCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span>Test</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenGames
                        ? onOpenGames(activeFolder.id)
                        : onOpenDeck(displayedDecks[0].id, 'blocks')
                    }
                    className="h-9 px-3 rounded-full btn-secondary text-xs font-medium text-fuchsia-400 hover:text-fuchsia-300 border-fuchsia-500/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-fuchsia-500 cursor-pointer"
                    title={`Games Hub (${activeFolder.name})`}
                  >
                    <Gamepad2 className="h-4 w-4 text-fuchsia-400 shrink-0" />
                    <span>Games</span>
                  </button>
                </>
              )}

              {onCombineSets && (
                <button
                  type="button"
                  onClick={onCombineSets}
                  className="h-9 px-3 rounded-full btn-secondary text-xs font-medium text-sky-400 hover:text-sky-300 border-sky-500/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-sky-500 cursor-pointer"
                  title="Combine sets with smart deduplication"
                >
                  <Layers className="h-4 w-4 text-sky-400 shrink-0" />
                  <span>Combine Sets</span>
                </button>
              )}

              {onOpenWeakSpots && isFeatureEnabled('weakSpots') && (
                <button
                  type="button"
                  onClick={onOpenWeakSpots}
                  className="h-9 px-3 rounded-full btn-secondary text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 border-amber-500/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer"
                  title="View memory leeches and hardest cards"
                >
                  <Flame className="h-4 w-4 text-amber-500 shrink-0" />
                  <span>Weak spots</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setExamModalFolder(activeFolder)}
                className={cx(
                  "h-9 px-3 rounded-full btn-secondary text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer",
                  activeExamMetrics
                    ? "text-amber-400 hover:text-amber-300 border-amber-500/25"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
                title={activeExamMetrics ? `Exam: ${activeExamMetrics.config.examName} (${activeExamMetrics.daysRemaining}d left)` : "Set Exam Target Date"}
              >
                <Calendar className="h-4 w-4 shrink-0 text-amber-400" />
                <span>{activeExamMetrics ? `${activeExamMetrics.daysRemaining}d to Exam` : 'Set Exam'}</span>
              </button>

              <button
                onClick={() => onSelectFolder(null)}
                className="flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-black/20 hover:bg-white/[0.08] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                title="Show all courses"
              >
                <X className="h-3.5 w-3.5" />
                <span>Show all courses</span>
              </button>
            </div>
          </div>
        </motion.div>

        {/* ROW 1.5: Course Exam Countdown & Pacing Banner */}
        {activeExamMetrics && (
          <motion.div
            initial={{ opacity: 0, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[rgba(10,12,16,0.6)] backdrop-blur-md p-3.5 sm:p-4 shadow-card"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent" />
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 sm:gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Calendar className="h-4 w-4 text-[var(--accent)]" />
                  <h4 className="font-bold text-sm sm:text-base text-[var(--text-primary)]">
                    {activeExamMetrics.config.examName}
                  </h4>
                  <span
                    className={cx(
                      'px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold tracking-tight',
                      activeExamMetrics.examStatus === 'urgent' &&
                        'bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-[0_0_12px_rgba(244,63,94,0.3)] animate-pulse',
                      activeExamMetrics.examStatus === 'approaching' &&
                        'bg-amber-500/20 text-amber-300 border border-amber-500/40',
                      activeExamMetrics.examStatus === 'complete' &&
                        'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
                      activeExamMetrics.examStatus === 'on-track' &&
                        'bg-sky-500/20 text-sky-300 border border-sky-500/40',
                    )}
                  >
                    {activeExamMetrics.isPast ? 'Exam Past' : `${activeExamMetrics.daysRemaining} Days Left`}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] font-mono flex-wrap">
                  <span>Target Date: {activeExamMetrics.config.targetDate}</span>
                  <span>·</span>
                  <span>Scope: {activeExamMetrics.totalCards} cards ({activeExamMetrics.targetDecks.length} {activeExamMetrics.targetDecks.length === 1 ? 'deck' : 'decks'})</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-3 text-xs font-mono">
                  <div className="flex flex-col">
                    <span className="text-[10px] text-[var(--text-secondary)] uppercase">Readiness</span>
                    <span className="text-sm font-bold text-emerald-400">{activeExamMetrics.coveragePercent}% mastered</span>
                  </div>
                  <span className="text-[var(--border-subtle)]">|</span>
                  <div className="flex flex-col">
                    <span className="text-[10px] text-[var(--text-secondary)] uppercase">Pace Req</span>
                    <span className="text-sm font-bold text-amber-300">~{activeExamMetrics.requiredDailyPace}/day</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (activeFolder) {
                        onSelectFolder(activeFolder.id);
                        onOpenDeck(`folder:${activeFolder.id}`, 'review');
                      } else {
                        onOpenGlobalSRS('all');
                      }
                    }}
                    className="btn-primary min-h-[34px] h-8 px-3.5 text-xs font-bold shadow-card flex items-center gap-1.5 cursor-pointer text-[#0a0c10]"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span>Study for Exam</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExamModalFolder(activeFolder)}
                    className="btn-secondary min-h-[34px] h-8 px-3 text-xs font-medium cursor-pointer"
                  >
                    Edit Target
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* ROW 2: Course Decks Grid (Above the fold!) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="font-sans text-sm sm:text-base font-bold text-[var(--text-primary)] font-mono">
                {activeFolder.name} Decks
              </h3>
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

          {displayedDecks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[rgba(10,12,16,0.3)] p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                No decks in this course yet
              </p>
              <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
                Create a deck or import flashcards to start studying {activeFolder.name}.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
              {displayedDecks.map((deck) => {
                const counts = getDeckCounts(deck, { folder: activeFolder, allDecksInFolder: decks, now });
                const due = counts.totalDue;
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
                    className="panel group relative flex flex-col justify-between p-3.5 sm:p-4 cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated rounded-2xl border border-white/[0.08] bg-[rgba(10,12,16,0.55)] dark:bg-[rgba(10,12,16,0.55)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] outline-none min-h-[175px] sm:min-h-[185px]"
                  >
                    <div>
                      {/* Header row: Card count badge & Deck Settings */}
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="rounded-full bg-black/30 border border-white/[0.06] px-2 py-0.5 text-[11px] font-bold text-[var(--text-primary)] font-mono">
                          {counts.total} {counts.total === 1 ? 'card' : 'cards'}
                        </span>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeckSettings(deck.id);
                        }}
                        className="icon-btn opacity-80 sm:opacity-50 sm:group-hover:opacity-100 transition focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        title="Deck Settings"
                        aria-label="Deck settings"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Title & Description */}
                    <div className="min-w-0 flex-1 my-0.5">
                      <h4 className="font-sans text-sm sm:text-base font-bold text-left line-clamp-1 leading-snug group-hover:text-[var(--accent)] transition text-[var(--text-primary)]">
                        {deck.name}
                      </h4>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)] line-clamp-1 truncate">
                        {deck.description || '\u00A0'}
                      </p>
                    </div>

                    {/* Progress Bar & Rate */}
                    <div className="mt-2 space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-secondary)]">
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
                      <div className="h-1 w-full rounded-full bg-black/30 overflow-hidden">
                        {hasProgress && (maturePct > 0 || learnedPct > 0) && (
                          <div
                            className="h-full rounded-full bg-[var(--state-review)] transition-all duration-300"
                            style={{ width: `${maturePct > 0 ? maturePct : learnedPct}%` }}
                          />
                        )}
                      </div>
                    </div>

                    {/* Split queue pills with glowing dots */}
                    <div className="mt-2 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-mono">
                        <span className="pill-new inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-medium text-[10px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-new)] shadow-[0_0_6px_var(--state-new)] shrink-0" />
                          <span className="font-bold tabular-nums">{counts.new}</span>
                          <span>new</span>
                        </span>
                        <span className="pill-learning inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-medium text-[10px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-learning)] shadow-[0_0_6px_var(--state-learning)] shrink-0" />
                          <span className="font-bold tabular-nums">{counts.learning}</span>
                          <span>learn</span>
                        </span>
                        <span className="pill-review inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-medium text-[10px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-review)] shadow-[0_0_6px_var(--state-review)] shrink-0" />
                          <span className="font-bold tabular-nums">{counts.review}</span>
                          <span>due</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onOpenStudyOptions) onOpenStudyOptions(deck);
                        else onOpenDeck(deck.id, 'review');
                      }}
                      className="flex-1 min-w-[70px] min-h-[34px] py-1 px-2 rounded-xl text-xs font-bold transition-all duration-150 btn-primary flex items-center justify-center gap-1 focus-visible:ring-2 focus-visible:ring-[var(--accent)] touch-manipulation cursor-pointer"
                    >
                      <Brain className="h-3.5 w-3.5 shrink-0" />
                      <span>{due > 0 ? `Study ${due}` : 'Study'}</span>
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDeck(deck.id, 'learn');
                      }}
                      className="min-h-[34px] py-1 px-2 rounded-xl border border-white/[0.08] hover:bg-white/[0.08] text-[var(--text-secondary)] hover:text-indigo-400 hover:border-indigo-500/30 transition flex items-center justify-center gap-1 cursor-pointer text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      title="Learn Mode (Adaptive mastery)"
                      aria-label="Learn Mode"
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                      <span className="hidden xs:inline">Learn</span>
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDeck(deck.id, 'test');
                      }}
                      className="min-h-[34px] py-1 px-2 rounded-xl border border-white/[0.08] hover:bg-white/[0.08] text-[var(--text-secondary)] hover:text-emerald-400 hover:border-emerald-500/30 transition flex items-center justify-center gap-1 cursor-pointer text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      title="Practice Exam and Test Mode"
                      aria-label="Practice Exam"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span className="hidden xs:inline">Test</span>
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDeck(deck.id, 'blocks');
                      }}
                      className="min-h-[34px] py-1 px-2 rounded-xl border border-white/[0.08] hover:bg-white/[0.08] text-[var(--text-secondary)] hover:text-fuchsia-400 hover:border-fuchsia-500/30 transition flex items-center justify-center gap-1 cursor-pointer text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      title="Blocks Puzzle Game"
                      aria-label="Blocks Game"
                    >
                      <Grid2X2 className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" />
                      <span className="hidden xs:inline">Blocks</span>
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDeck(deck.id, 'flashcards');
                      }}
                      className="min-h-[34px] py-1 px-2 rounded-xl border border-white/[0.08] hover:bg-white/[0.08] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center justify-center gap-1 cursor-pointer text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      title="Casual Flipcards (Space to flip)"
                      aria-label="Casual Flipcards"
                    >
                      <BookOpen className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden xs:inline">Cards</span>
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDeck(deck.id, 'browse');
                      }}
                      className="min-h-[34px] py-1 px-2 rounded-xl border border-white/[0.08] hover:bg-white/[0.08] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center justify-center gap-1 cursor-pointer text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      title="Browse and Edit Cards"
                      aria-label="Browse and Edit Cards"
                    >
                      <Table2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden xs:inline">Edit</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          )}
        </section>

        {/* ROW 3: Course Analytics (Below Decks) */}
        <section className="space-y-3 sm:space-y-4 pt-2 border-t border-white/[0.06]">
          {isFeatureEnabled('studyHistory') ? (
            <div className="space-y-3 sm:space-y-4">
              {/* 7-Day Forecast Card */}
              <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[rgba(10,12,16,0.55)] dark:bg-[rgba(10,12,16,0.55)] p-3.5 sm:p-4 shadow-card space-y-2">
                <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CalendarCheck className="h-4 w-4 text-[var(--accent)]" />
                    <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)] font-mono">
                      {activeFolder.name} 7-Day Forecast
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedForecastDay ? (
                      <button
                        type="button"
                        onClick={() => setSelectedForecastDate(null)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-xs font-mono bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]/30 hover:bg-[var(--accent)]/20 transition cursor-pointer"
                        title="Click to clear day filter"
                      >
                        <span>{selectedForecastDay.label}: {selectedForecastDay.count} review {selectedForecastDay.count === 1 ? 'card' : 'cards'} due</span>
                        <span className="opacity-60 text-[10px] font-sans">· Click to clear</span>
                        <X className="h-3 w-3 ml-0.5" />
                      </button>
                    ) : (
                      <span className="text-xs font-mono text-[var(--text-secondary)]" title="Bar heights are normalized to a maximum cap to prevent outliers from compressing the chart">
                        {`Capped scale · ${forecast.totalScheduled} scheduled`}
                      </span>
                    )}
                  </div>
                </div>
                <ForecastBarChart
                  forecast={forecast}
                  forecastCap={forecastCap}
                  selectedDateStr={selectedForecastDate}
                  onSelectDate={(dateStr) =>
                    setSelectedForecastDate((curr) => (curr === dateStr ? null : dateStr))
                  }
                />
              </div>

              {/* Course Study History & Retention */}
              <div>
                <StudyHistorySection
                  cards={allCards}
                  statsDays={courseStatsDays}
                  onOpenWeakSpots={onOpenWeakSpots}
                  onStartSprint={onStartSprint}
                />
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-white/[0.08] bg-[rgba(10,12,16,0.55)] dark:bg-[rgba(10,12,16,0.55)] p-3.5 sm:p-4 shadow-card space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CalendarCheck className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)] font-mono">
                    {activeFolder.name} 7-Day Forecast
                  </h3>
                </div>
                <span className="text-xs font-mono text-[var(--text-secondary)]" title="Bar heights are normalized to a maximum cap to prevent outliers from compressing the chart">
                  {`Capped scale · ${forecast.totalScheduled} scheduled`}
                </span>
              </div>
              <ForecastBarChart
                forecast={forecast}
                forecastCap={forecastCap}
                selectedDateStr={selectedForecastDate}
                onSelectDate={(dateStr) =>
                  setSelectedForecastDate((curr) => (curr === dateStr ? null : dateStr))
                }
              />
            </div>
          )}
        </section>

        {/* Exam Countdown Modal */}
        {examModalFolder && (
          <ExamCountdownModal
            open={Boolean(examModalFolder)}
            folder={examModalFolder}
            decks={decks}
            initialConfig={loadFolderExamConfig(examModalFolder.id, examModalFolder)}
            onClose={() => setExamModalFolder(null)}
            onSaved={() => {
              setExamConfigNonce((n) => n + 1);
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl 2xl:max-w-[1600px] lg:h-[calc(100vh-4.25rem)] lg:overflow-hidden lg:!h-auto lg:!overflow-visible flex flex-col gap-3.5 sm:gap-4 lg:gap-4 py-2 sm:py-3 px-2 sm:px-4 pb-24 lg:pb-10">
      {/* -------------------------------------------------------------------------------------- */}
      {/* 1. FOCAL "TODAY" BLOCK IN PLAIN LANGUAGE (Single source, no repetition)                */}
      {/* -------------------------------------------------------------------------------------- */}
      <section>
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 sm:p-5 shadow-card space-y-3"
        >
          {/* Subtle liquid glass ambient light reflection */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--border-subtle)] to-transparent" />

          {/* Focal Block Header & Plain Language Summary */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 sm:gap-4">
            <div className="space-y-1 max-w-xl">
              <div className="flex items-center gap-2">
                <h2 className="font-sans text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] tracking-tight">
                  Today
                </h2>

                {/* Spaced schedule explainer trigger */}
                <button
                  type="button"
                  data-testid="open-vacation-backlog-btn"
                  onClick={() => setVacationModalOpen(true)}
                  className={cx(
                    'flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold border transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                    vacationStatus.active
                      ? 'bg-amber-500/15 text-amber-400 border-amber-500/35'
                      : 'bg-[var(--surface-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]',
                  )}
                  aria-label="Vacation mode and backlog catch-up planner"
                >
                  <span>
                    {vacationStatus.active
                      ? `New paused (${vacationStatus.daysRemaining}d)`
                      : 'Vacation & Catch-Up'}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="daily-warmup-btn"
                  onClick={() => setWarmUpOpen(true)}
                  className="flex items-center gap-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 px-2 py-0.5 text-xs font-semibold text-amber-400 border border-amber-500/35 transition cursor-pointer focus-visible:ring-2 focus-visible:ring-amber-500"
                  aria-label="Launch 2-minute daily warm-up"
                  title="2-minute mixed retrieval starter (8 cards) · counts toward daily goal"
                >
                  <Flame className="h-3 w-3 shrink-0" />
                  <span>Warm-Up · 2m</span>
                </button>
                <div className="relative inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => setSrsExplainerOpen(true)}
                    className="flex items-center gap-1 rounded-md bg-[var(--accent-subtle)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)] border border-[var(--accent)]/20 focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                    aria-label="How spaced repetition scheduling works"
                  >
                    <span>Spaced schedule</span>
                    <HelpCircle className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {/* Plain language focal sentence */}
              {reviewStats.totalDue > 0 ? (
                <p className="font-sans text-sm sm:text-base text-[var(--text-primary)] font-medium leading-snug">
                  <span className="font-bold text-[var(--state-new)]">{reviewStats.newCount} new</span>,{' '}
                  <span className="font-bold text-[var(--state-review)]">{reviewStats.toReviewCount} to review</span> ·{' '}
                  <span className="text-[var(--text-secondary)]">{estimatedTimeStr}</span>
                </p>
              ) : (
                <p className="font-sans text-sm sm:text-base text-[var(--state-review)] font-medium leading-snug">
                  All caught up for today · 0 cards to review
                </p>
              )}

              <p className="text-[11px] text-[var(--text-secondary)] font-mono">
                Covered today: <strong className="text-[var(--text-primary)]">{todayCovered}</strong> cards · Active streak: {streakDays} {streakDays === 1 ? 'day' : 'days'}
                <span className="mt-1 flex items-center gap-2 flex-wrap">
                  {qualifiedStreak.streakAtRisk && (
                    <span
                      data-testid="streak-at-risk-badge"
                      className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[10px] font-bold text-amber-400"
                    >
                      <Flame className="h-3 w-3 shrink-0" />
                      <span>Streak at risk · Hit {qualifiedStreak.dailyGoal}/d or clear due queue</span>
                    </span>
                  )}
                  <span
                    data-testid="streak-freeze-indicator"
                    className={cx(
                      'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold',
                      qualifiedStreak.freezesAvailable > 0
                        ? 'bg-sky-500/10 border-sky-500/30 text-sky-400'
                        : 'bg-[var(--surface-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)]',
                    )}
                    title="1 streak freeze per ISO week protects a single missed day"
                  >
                    <span>{qualifiedStreak.freezesAvailable}/1 freeze this week</span>
                  </span>
                  {qualifiedStreak.streakAtRisk && qualifiedStreak.freezesAvailable > 0 && (
                    <button
                      type="button"
                      data-testid="claim-streak-freeze-btn"
                      onClick={() => {
                        claimWeeklyStreakFreeze(todayKey);
                        setStreakNonce((n) => n + 1);
                      }}
                      className="rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 px-2 py-0.5 text-[10px] font-bold text-sky-300 transition cursor-pointer"
                    >
                      Use Freeze
                    </button>
                  )}
                </span>
              </p>
            </div>

            {/* Interactive Time-to-Clear Today Progress Ring */}
            {(() => {
              const cardsCoveredToday = todayReviewed;
              const totalTodayTarget = cardsCoveredToday + reviewStats.totalDue;
              const clearProgressPct =
                totalTodayTarget > 0
                  ? Math.min(100, Math.round((cardsCoveredToday / totalTodayTarget) * 100))
                  : 100;
              const ringRadius = 28;
              const ringCircumference = 2 * Math.PI * ringRadius; // ~175.93
              const ringOffset = ringCircumference - (clearProgressPct / 100) * ringCircumference;

              const cyclePacingMode = () => {
                setPacingMode((prev) =>
                  prev === 'queue' ? 'sprint' : prev === 'sprint' ? 'due' : 'queue',
                );
              };

              const modeLabel =
                pacingMode === 'queue'
                  ? 'Queue Pace'
                  : pacingMode === 'sprint'
                  ? 'Quick 5m Sprint'
                  : 'Due Only Time';

              return (
                <div
                  data-testid="time-to-clear-widget"
                  role="button"
                  tabIndex={0}
                  onClick={cyclePacingMode}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      cyclePacingMode();
                    }
                  }}
                  title="Click to cycle pacing views (Queue Pace, Quick 5m Sprint, Due Only Time)"
                  className="group/ring flex items-center gap-3 p-2 sm:p-2.5 rounded-2xl border border-[var(--border-subtle)] hover:border-[var(--accent)]/40 bg-[var(--surface-inset)] hover:bg-[var(--surface-elevated)] shrink-0 select-none shadow-xs transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)] outline-none"
                >
                  <div className="relative w-14 h-14 sm:w-16 sm:h-16 shrink-0 flex items-center justify-center">
                    <svg className="w-14 h-14 sm:w-16 sm:h-16 -rotate-90 transform" viewBox="0 0 68 68">
                      <defs>
                        <linearGradient id="clearRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                          <stop offset="0%" stopColor="#38bdf8" />
                          <stop offset="100%" stopColor="#34d399" />
                        </linearGradient>
                      </defs>
                      <circle
                        cx="34"
                        cy="34"
                        r={ringRadius}
                        className="stroke-[var(--border-subtle)]"
                        strokeWidth="5"
                        fill="transparent"
                      />
                      <circle
                        cx="34"
                        cy="34"
                        r={ringRadius}
                        stroke="url(#clearRingGrad)"
                        strokeWidth="5"
                        strokeLinecap="round"
                        fill="transparent"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringOffset}
                        className="transition-all duration-700 ease-out"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-none">
                      <span className="text-xs sm:text-sm font-extrabold font-mono text-[var(--text-primary)] tabular-nums">
                        {clearProgressPct}%
                      </span>
                      <span className="text-[7px] sm:text-[7.5px] uppercase font-sans font-bold text-[var(--text-secondary)] mt-0.5 tracking-tight">
                        Cleared
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col justify-center min-w-[140px] pr-1 gap-0.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[9px] sm:text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                        Time to Clear · <span className="text-[var(--accent)]">{modeLabel}</span>
                      </span>
                    </div>

                    {pacingMode === 'queue' && (
                      <>
                        <span className="text-xs sm:text-sm font-bold font-mono text-[var(--text-primary)] tabular-nums">
                          {reviewStats.totalDue === 0 ? '0m · Done!' : `~${estimatedTimeStr}`}
                        </span>
                        <span className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
                          {cardsCoveredToday} of {totalTodayTarget} cards
                        </span>
                      </>
                    )}

                    {pacingMode === 'sprint' && (
                      <>
                        <span className="text-xs sm:text-sm font-bold font-mono text-[var(--text-primary)] tabular-nums">
                          20 cards · ~5 min sprint
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onStartSprint) onStartSprint(20);
                            else onOpenGlobalSRS('all');
                          }}
                          className="text-left text-[10px] font-mono font-bold text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          Start 5m Sprint -&gt;
                        </button>
                      </>
                    )}

                    {pacingMode === 'due' && (
                      <>
                        <span className="text-xs sm:text-sm font-bold font-mono text-[var(--text-primary)] tabular-nums">
                          ~{dueOnlyTimeStr} · {reviewStats.toReviewCount} {reviewStats.toReviewCount === 1 ? 'due card' : 'due cards'}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenGlobalSRS('learned');
                          }}
                          className="text-left text-[10px] font-mono font-bold text-[var(--state-review)] hover:underline cursor-pointer"
                        >
                          Reviews Only -&gt;
                        </button>
                      </>
                    )}

                    <div className="flex items-center gap-1 mt-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onStartSprint) onStartSprint(20);
                          else onOpenGlobalSRS('all');
                        }}
                        className="px-1.5 py-0.5 rounded bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]/25 text-[9px] font-mono font-bold hover:opacity-90 transition cursor-pointer"
                        title="Launch a quick 5-minute 20-card sprint"
                      >
                        5m Sprint
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onStartSprint) onStartSprint(45);
                          else onOpenGlobalSRS('all');
                        }}
                        className="px-1.5 py-0.5 rounded bg-white/[0.04] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] text-[9px] font-mono font-semibold transition cursor-pointer"
                        title="Launch a 15-minute 45-card study sprint"
                      >
                        15m
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Action Buttons: thumb-friendly row on mobile */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0 w-full sm:w-auto">
              <button
                onClick={() => onOpenGlobalSRS('all')}
                disabled={reviewStats.totalDue === 0}
                className="btn-primary w-full sm:w-auto min-h-[38px] px-5 text-xs font-bold shadow-card flex items-center justify-center gap-2 cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)] text-[#0a0c10]"
              >
                <Brain className="h-4 w-4" />
                <span>{reviewStats.totalDue > 0 ? 'Study today' : 'Caught up'}</span>
              </button>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto flex-1">
                <button
                  onClick={() => onOpenGlobalSRS('learned')}
                  disabled={reviewStats.toReviewCount === 0}
                  className="col-span-2 sm:col-span-1 h-9 px-3.5 rounded-full btn-secondary text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer disabled:opacity-50"
                  title="Review due cards only, skipping new unseen cards"
                >
                  <span>Reviews ({reviewStats.toReviewCount})</span>
                </button>

                {decks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onOpenGlobalSRS('mixed')}
                    data-testid="home-mixed-review-btn"
                    className="col-span-2 sm:col-span-1 h-9 px-3.5 rounded-full btn-secondary text-xs font-semibold text-purple-400 hover:text-purple-300 border-purple-500/35 bg-purple-500/10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-purple-500 cursor-pointer"
                    title="Cross-deck mixed review session interleaved across decks"
                  >
                    <Layers className="h-4 w-4 text-purple-400 shrink-0" />
                    <span>Mixed Review</span>
                  </button>
                )}

                {decks.length > 0 && (
                  <>
                    {reviewStats.newCount > 0 && (
                      <button
                        type="button"
                        data-testid="home-quick-learn-btn"
                        onClick={() => {
                          const targetDeck = decks.find((d) => getUnseenCards(d.cards).length > 0) ?? decks[0];
                          if (targetDeck) onOpenDeck(targetDeck.id, 'quick-learn');
                        }}
                        className="h-9 px-3 rounded-full btn-secondary text-xs font-semibold text-emerald-400 hover:text-emerald-300 border-emerald-500/35 bg-emerald-500/10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                        title="Rapid 30s survey over unseen cards"
                      >
                        <Zap className="h-4 w-4 text-emerald-400 shrink-0" />
                        <span>Quick Pass ({reviewStats.newCount} new)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenStudyOptions ? onOpenStudyOptions(decks[0]) : onOpenDeck(decks[0].id, 'learn')}
                      className="h-9 px-3 rounded-full btn-secondary text-xs font-medium text-indigo-400 hover:text-indigo-300 border-indigo-500/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
                      title="Learn Mode (Adaptive mastery)"
                    >
                      <GraduationCap className="h-4 w-4 text-indigo-400 shrink-0" />
                      <span>Learn</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenStudyOptions ? onOpenStudyOptions(decks[0]) : onOpenDeck(decks[0].id, 'test')}
                      className="h-9 px-3 rounded-full btn-secondary text-xs font-medium text-emerald-400 hover:text-emerald-300 border-emerald-500/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                      title="Practice Exam and Test Mode"
                    >
                      <ClipboardCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span>Test</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenGames ? onOpenGames() : (onOpenStudyOptions ? onOpenStudyOptions(decks[0]) : onOpenDeck(decks[0].id, 'blocks'))}
                      className="h-9 px-3 rounded-full btn-secondary text-xs font-medium text-fuchsia-400 hover:text-fuchsia-300 border-fuchsia-500/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-fuchsia-500 cursor-pointer"
                      title="Games Hub (Roadster, Blocks, Match, Falling Terms)"
                    >
                      <Gamepad2 className="h-4 w-4 text-fuchsia-400 shrink-0" />
                      <span>Games</span>
                    </button>
                  </>
                )}

                {onOpenWeakSpots && isFeatureEnabled('weakSpots') && (
                  <button
                    type="button"
                    onClick={onOpenWeakSpots}
                    className="h-9 px-3 rounded-full btn-secondary text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 border-amber-500/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap leading-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer"
                    title="View memory leeches and hardest cards"
                  >
                    <Flame className="h-4 w-4 text-amber-500 shrink-0" />
                    <span>Weak spots</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Upcoming Exam Ticker Strip */}
          {upcomingExams.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pt-2 border-t border-[var(--border-subtle)] scrollbar-none">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-secondary)] shrink-0 flex items-center gap-1">
                <Calendar className="h-3 w-3 text-amber-400" />
                <span>Exams:</span>
              </span>
              {upcomingExams.map(({ folder, metrics }) => (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => onSelectFolder(folder.id)}
                  className="shrink-0 flex items-center gap-2 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] hover:bg-[var(--surface-elevated)] transition cursor-pointer text-xs group"
                  title={`View ${folder.name} Exam Plan`}
                >
                  <span className="font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">{folder.name}</span>
                  <span
                    className={cx(
                      'px-1.5 py-0.5 rounded text-[10px] font-mono font-bold',
                      metrics.examStatus === 'urgent' && 'bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse',
                      metrics.examStatus === 'approaching' && 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
                      metrics.examStatus === 'on-track' && 'bg-sky-500/20 text-sky-300 border border-sky-500/40',
                      metrics.examStatus === 'complete' && 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
                    )}
                  >
                    {metrics.daysRemaining}d
                  </span>
                  <span className="text-[10px] font-mono text-emerald-400 font-bold">{metrics.coveragePercent}%</span>
                </button>
              ))}
            </div>
          )}

          {/* Queue Breakdown Pills: compact py-2.5 px-3.5 and interactive */}
          {(() => {
            const queueTotal = reviewStats.totalDue;
            const newPct = queueTotal > 0 ? Math.round((reviewStats.newCount / queueTotal) * 100) : 0;
            const learningPct = queueTotal > 0 ? Math.round((reviewStats.learningCount / queueTotal) * 100) : 0;
            const reviewPct = queueTotal > 0 ? Math.round((reviewStats.reviewCount / queueTotal) * 100) : 0;

            return (
              <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-2.5 border-t border-[var(--border-subtle)]">
                {/* 1. New Cards */}
                <div
                  tabIndex={reviewStats.newCount === 0 ? -1 : 0}
                  role={reviewStats.newCount === 0 ? undefined : 'button'}
                  aria-label={
                    reviewStats.newCount === 0
                      ? 'No new cards'
                      : `Study ${reviewStats.newCount} new cards`
                  }
                  onClick={reviewStats.newCount === 0 ? undefined : () => onOpenGlobalSRS('new')}
                  onKeyDown={(e) => {
                    if (reviewStats.newCount === 0) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenGlobalSRS('new');
                    }
                  }}
                  className={cx(
                    'relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2 sm:py-2.5 sm:px-3.5 lg:py-3 lg:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-3 transition group outline-none',
                    reviewStats.newCount === 0
                      ? 'opacity-60 cursor-default'
                      : 'cursor-pointer hover:bg-[var(--surface-elevated)] hover:border-[var(--state-new)]/40 focus-visible:ring-1 focus-visible:ring-[var(--state-new)]',
                  )}
                  title={reviewStats.newCount === 0 ? 'No new cards' : 'Click to study new cards only'}
                >
                  <div className="pointer-events-none absolute -top-8 -right-8 w-20 h-20 rounded-full bg-[var(--state-new)]/10 blur-xl group-hover:bg-[var(--state-new)]/20 transition" />
                  <div className="relative z-10 min-w-0">
                    <div className="flex items-center gap-1 sm:hidden">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-new)] shadow-[0_0_6px_var(--state-new)] shrink-0" />
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--state-new)] font-mono truncate">
                        New
                      </span>
                    </div>
                    <span className="hidden sm:block text-[10px] font-bold uppercase tracking-wider text-[var(--state-new)] font-mono">
                      New cards
                    </span>
                    <div className="flex items-baseline gap-1.5 sm:gap-2 mt-0.5">
                      <span className="text-base sm:text-2xl lg:text-[26px] font-extrabold font-mono text-[var(--text-primary)] tabular-nums">
                        {reviewStats.newCount}
                      </span>
                      <span className="text-[10px] sm:text-xs font-mono font-medium text-[var(--text-secondary)] tabular-nums">
                        {newPct}%
                      </span>
                    </div>
                  </div>
                  <span className="pill-new relative z-10 hidden sm:inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold font-mono shrink-0 shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-new)] shadow-[0_0_6px_var(--state-new)] shrink-0" />
                    <span>New</span>
                  </span>
                </div>

                {/* 2. Learning */}
                <div
                  tabIndex={reviewStats.learningCount === 0 ? -1 : 0}
                  role={reviewStats.learningCount === 0 ? undefined : 'button'}
                  aria-label={
                    reviewStats.learningCount === 0
                      ? 'No learning cards'
                      : `Study ${reviewStats.learningCount} learning cards`
                  }
                  onClick={reviewStats.learningCount === 0 ? undefined : () => onOpenGlobalSRS('learned')}
                  onKeyDown={(e) => {
                    if (reviewStats.learningCount === 0) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenGlobalSRS('learned');
                    }
                  }}
                  className={cx(
                    'relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2 sm:py-2.5 sm:px-3.5 lg:py-3 lg:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-3 transition group outline-none',
                    reviewStats.learningCount === 0
                      ? 'opacity-60 cursor-default'
                      : 'cursor-pointer hover:bg-[var(--surface-elevated)] hover:border-[var(--state-learning)]/40 focus-visible:ring-1 focus-visible:ring-[var(--state-learning)]',
                  )}
                  title={reviewStats.learningCount === 0 ? 'No learning cards' : 'Click to study learning cards'}
                >
                  <div className="pointer-events-none absolute -top-8 -right-8 w-20 h-20 rounded-full bg-[var(--state-learning)]/10 blur-xl group-hover:bg-[var(--state-learning)]/20 transition" />
                  <div className="relative z-10 min-w-0">
                    <div className="flex items-center gap-1 sm:hidden">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-learning)] shadow-[0_0_6px_var(--state-learning)] shrink-0" />
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--state-learning)] font-mono truncate">
                        Learn
                      </span>
                    </div>
                    <span className="hidden sm:block text-[10px] font-bold uppercase tracking-wider text-[var(--state-learning)] font-mono">
                      Learning
                    </span>
                    <div className="flex items-baseline gap-1.5 sm:gap-2 mt-0.5">
                      <span className="text-base sm:text-2xl lg:text-[26px] font-extrabold font-mono text-[var(--text-primary)] tabular-nums">
                        {reviewStats.learningCount}
                      </span>
                      <span className="text-[10px] sm:text-xs font-mono font-medium text-[var(--text-secondary)] tabular-nums">
                        {learningPct}%
                      </span>
                    </div>
                  </div>
                  <span className="pill-learning relative z-10 hidden sm:inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold font-mono shrink-0 shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-learning)] shadow-[0_0_6px_var(--state-learning)] shrink-0" />
                    <span>Learning</span>
                  </span>
                </div>

                {/* 3. Due Review */}
                <div
                  tabIndex={reviewStats.reviewCount === 0 ? -1 : 0}
                  role={reviewStats.reviewCount === 0 ? undefined : 'button'}
                  aria-label={
                    reviewStats.reviewCount === 0
                      ? 'No due review cards'
                      : `Study ${reviewStats.reviewCount} due review cards`
                  }
                  onClick={reviewStats.reviewCount === 0 ? undefined : () => onOpenGlobalSRS('learned')}
                  onKeyDown={(e) => {
                    if (reviewStats.reviewCount === 0) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenGlobalSRS('learned');
                    }
                  }}
                  className={cx(
                    'relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2 sm:py-2.5 sm:px-3.5 lg:py-3 lg:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-3 transition group outline-none',
                    reviewStats.reviewCount === 0
                      ? 'opacity-60 cursor-default'
                      : 'cursor-pointer hover:bg-[var(--surface-elevated)] hover:border-[var(--state-review)]/40 focus-visible:ring-1 focus-visible:ring-[var(--state-review)]',
                  )}
                  title={reviewStats.reviewCount === 0 ? 'No due review cards' : 'Click to study due review cards'}
                >
                  <div className="pointer-events-none absolute -top-8 -right-8 w-20 h-20 rounded-full bg-[var(--state-review)]/10 blur-xl group-hover:bg-[var(--state-review)]/20 transition" />
                  <div className="relative z-10 min-w-0">
                    <div className="flex items-center gap-1 sm:hidden">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-review)] shadow-[0_0_6px_var(--state-review)] shrink-0" />
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--state-review)] font-mono truncate">
                        Due
                      </span>
                    </div>
                    <span className="hidden sm:block text-[10px] font-bold uppercase tracking-wider text-[var(--state-review)] font-mono">
                      Due review
                    </span>
                    <div className="flex items-baseline gap-1.5 sm:gap-2 mt-0.5">
                      <span className="text-base sm:text-2xl lg:text-[26px] font-extrabold font-mono text-[var(--text-primary)] tabular-nums">
                        {reviewStats.reviewCount}
                      </span>
                      <span className="text-[10px] sm:text-xs font-mono font-medium text-[var(--text-secondary)] tabular-nums">
                        {reviewPct}%
                      </span>
                    </div>
                  </div>
                  <span className="pill-review relative z-10 hidden sm:inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold font-mono shrink-0 shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-review)] shadow-[0_0_8px_var(--state-review)] shrink-0" />
                    <span>Due</span>
                  </span>
                </div>
              </div>
            );
          })()}

          <DailyGoalWidget
            cardsCoveredToday={todayCovered}
            totalDue={reviewStats.totalDue}
          />

          {vacationStatus.active && (
            <div
              data-testid="home-vacation-banner"
              className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 flex items-center justify-between gap-2 flex-wrap text-xs font-mono"
            >
              <span className="text-amber-300 font-semibold">
                Vacation mode active: New cards paused until {vacationStatus.vacationUntil} ({vacationStatus.daysRemaining}d remaining)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVacationModalOpen(true)}
                  className="px-2.5 py-1 rounded-md border border-amber-500/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 font-bold cursor-pointer"
                >
                  Catch-Up Plan
                </button>
                <button
                  type="button"
                  data-testid="home-vacation-resume-btn"
                  onClick={() => {
                    resumeNewCards();
                    setStreakNonce((n) => n + 1);
                  }}
                  className="px-2.5 py-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 font-bold cursor-pointer"
                >
                  Resume now
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </section>

      {/* -------------------------------------------------------------------------------------- */}
      {/* 2. ROW 2 (FORECAST + EXAM COUNTDOWN) & ROW 3 (3-COLUMN ANALYTICS BENTO)                */}
      <WeakSpotsNudgeWidget
        cards={allCards}
        onOpenWeakSpots={onOpenWeakSpots}
        onStartWeakSpotsSession={(weakCards) => {
          if (onOpenWeakSpots) {
            onOpenWeakSpots();
          } else if (onStartSprint) {
            onStartSprint(weakCards.length);
          } else {
            onOpenGlobalSRS('learned');
          }
        }}
      />
      {/* -------------------------------------------------------------------------------------- */}
      {isFeatureEnabled('studyHistory') ? (
        <div className="space-y-3 sm:space-y-4">
          {/* ROW 2: 2-Column Bento Row on Desktop (7-Day Forecast + Exam Countdown & Priority Target) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Left (lg:col-span-7): 7-Day Forecast Card */}
            <section className="lg:col-span-7 relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5 sm:p-4 lg:p-5 shadow-card flex flex-col justify-between space-y-2">
              {/* Liquid Glass Specular Line */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--border-subtle)] to-transparent" />

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                <div className="flex items-center gap-2">
                  <CalendarCheck className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="font-sans text-xs sm:text-sm lg:text-base font-bold text-[var(--text-primary)] font-mono">
                    7-Day Forecast
                  </h3>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {selectedForecastDay ? (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-xs font-mono bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]/30">
                      <span className="font-bold">
                        {selectedForecastDay.label} ({selectedForecastDay.count} due):
                      </span>
                      {forecastCourseBreakdown.length > 0 ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {forecastCourseBreakdown.map((item, idx) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                if (item.isCourse) {
                                  onSelectFolder(item.id);
                                } else {
                                  onOpenDeck(item.id, 'review');
                                }
                              }}
                              className="hover:underline font-semibold text-[var(--text-primary)] cursor-pointer inline-flex items-center gap-0.5"
                              title={item.isCourse ? `Jump to course: ${item.name}` : `Study deck: ${item.name}`}
                            >
                              <span>{item.name} ({item.count})</span>
                              {idx < forecastCourseBreakdown.length - 1 && <span className="opacity-40">·</span>}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span>All courses caught up</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedForecastDate(null)}
                        className="ml-1 p-0.5 rounded hover:bg-[var(--accent)]/20 transition cursor-pointer"
                        title="Clear forecast day filter"
                        aria-label="Clear day filter"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs font-mono text-[var(--text-secondary)]" title="Bar heights are normalized to a maximum cap to prevent outliers from compressing the chart">
                      {`Capped scale · ${forecast.totalScheduled} scheduled`}
                    </span>
                  )}
                </div>
              </div>

              {/* Capped Bar Chart */}
              <ForecastBarChart
                forecast={forecast}
                forecastCap={forecastCap}
                selectedDateStr={selectedForecastDate}
                onSelectDate={(dateStr) =>
                  setSelectedForecastDate((curr) => (curr === dateStr ? null : dateStr))
                }
              />
            </section>

            {/* Right (lg:col-span-5): Exam Countdown & Priority Target Card */}
            {upcomingExams.length > 0 ? (
              <section
                data-testid="exam-countdown-widget"
                className="lg:col-span-5 relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5 sm:p-4 lg:p-5 shadow-card flex flex-col justify-between space-y-2.5"
              >
                <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--border-subtle)] to-transparent" />

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <GraduationCap className="h-4 w-4 text-amber-400 shrink-0" />
                    <h3 className="font-sans text-xs sm:text-sm lg:text-base font-bold text-[var(--text-primary)] font-mono">
                      Exam Countdown &amp; Priority Target
                    </h3>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    {`${upcomingExams.length} active`}
                  </span>
                </div>

                <div className="space-y-2">
                  {upcomingExams.slice(0, 2).map(({ folder, metrics }) => (
                    <div
                      key={folder.id}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-sans text-xs font-bold text-[var(--text-primary)] truncate">
                            {metrics.config.examName || folder.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0 tabular-nums">
                            {metrics.isPast ? 'Exam Past' : `${metrics.daysRemaining}d left`}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums shrink-0">
                          {metrics.coveragePercent}% cov · ~{metrics.requiredDailyPace}/day
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectFolder(folder.id);
                            onOpenDeck(`folder:${folder.id}`, 'review');
                          }}
                          className="btn-primary min-h-[28px] px-2.5 py-1 text-[10px] font-mono font-bold rounded-lg flex items-center gap-1 cursor-pointer text-[#0a0c10]"
                        >
                          <Sparkles className="h-3 w-3 shrink-0" />
                          <span>Study for Exam</span>
                        </button>
                        <button
                          type="button"
                          data-testid="exam-cram-btn"
                          onClick={() => setCramExamMetrics(metrics)}
                          className="btn-secondary min-h-[28px] px-2.5 py-1 text-[10px] font-mono font-bold text-rose-400 bg-rose-500/10 border-rose-500/30 hover:bg-rose-500/20 rounded-lg flex items-center gap-1 cursor-pointer"
                          title="High-intensity drill over weak spots and practice test misses"
                        >
                          <Target className="h-3 w-3 shrink-0" />
                          <span>Cram Drill</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setExamModalFolder(folder)}
                          className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] hover:border-[var(--accent)]/40 bg-white/[0.03] text-[10px] font-mono font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                        >
                          Configure
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] font-mono text-[var(--text-secondary)]">
                  <span>Priority scheduler · {reviewStats.totalDue} due now</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (upcomingExams[0]) {
                        setExamModalFolder(upcomingExams[0].folder);
                      }
                    }}
                    className="font-bold text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    Configure Exams -&gt;
                  </button>
                </div>
              </section>
            ) : (
              <section
                data-testid="exam-countdown-widget"
                className="lg:col-span-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 sm:p-3.5 shadow-card flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
                    <GraduationCap className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)] font-mono truncate">
                      Exam Countdown &amp; Priority Target
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)] truncate">
                      No exam date set. Lock in a date to calculate daily pace.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="exam-countdown-set-date"
                  onClick={() => {
                    const firstFolder: Folder = folders[0] || {
                      id: 'ac116',
                      name: 'AC116',
                      deckIds: [],
                      createdAt: todayKey,
                    };
                    setExamModalFolder(firstFolder);
                  }}
                  className="btn-primary shrink-0 px-3 py-1.5 text-xs font-mono font-bold rounded-xl flex items-center gap-1.5 cursor-pointer text-[#0a0c10]"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Set Date</span>
                </button>
              </section>
            )}
          </div>

          {/* ROW 3: 3-Column Analytics Bento Row (12-Week Activity + Accuracy, Weekly Retention, 14-Day Backlog Burn-Down) */}
          <div>
            <StudyHistorySection
              cards={allCards}
              statsDays={statsDays}
              onOpenWeakSpots={onOpenWeakSpots}
              onStartSprint={onStartSprint}
            />
          </div>
        </div>
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
          {/* Compact Forecast Chart with Capped Scale */}
          <div className="rounded-2xl border border-white/[0.08] bg-[rgba(10,12,16,0.55)] dark:bg-[rgba(10,12,16,0.55)] p-3.5 sm:p-4 shadow-card space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarCheck className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)] font-mono">
                  7-Day Forecast
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {selectedForecastDay ? (
                  <button
                    type="button"
                    onClick={() => setSelectedForecastDate(null)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-xs font-mono bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]/30 hover:bg-[var(--accent)]/20 transition cursor-pointer"
                    title="Click to clear day filter"
                  >
                    <span>{selectedForecastDay.label}: {selectedForecastDay.count} review {selectedForecastDay.count === 1 ? 'card' : 'cards'} due</span>
                    <span className="opacity-60 text-[10px] font-sans">· Click to clear</span>
                    <X className="h-3 w-3 ml-0.5" />
                  </button>
                ) : (
                  <span className="text-xs font-mono text-[var(--text-secondary)]" title="Bar heights are normalized to a maximum cap to prevent outliers from compressing the chart">
                    {`Capped scale · ${forecast.totalScheduled} scheduled`}
                  </span>
                )}
              </div>
            </div>

            {/* Capped Bar Chart */}
            <ForecastBarChart
              forecast={forecast}
              forecastCap={forecastCap}
              selectedDateStr={selectedForecastDate}
              onSelectDate={(dateStr) =>
                setSelectedForecastDate((curr) => (curr === dateStr ? null : dateStr))
              }
            />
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

      {/* Exam Countdown Modal */}
      {examModalFolder && (
        <ExamCountdownModal
          open={Boolean(examModalFolder)}
          folder={examModalFolder}
          decks={decks}
          initialConfig={loadFolderExamConfig(examModalFolder.id, examModalFolder)}
          onClose={() => setExamModalFolder(null)}
          onSaved={() => {
            setExamConfigNonce((n) => n + 1);
          }}
        />
      )}

      {/* Spaced Repetition Explainer Modal */}
      <VacationBacklogModal
        open={vacationModalOpen}
        onClose={() => setVacationModalOpen(false)}
        dueBacklog={queueCounts.reviewDueTotal + queueCounts.learningTotal}
        today={todayKey}
        onVacationChange={() => setStreakNonce((n) => n + 1)}
        onStartCatchUpQuota={(quota) => {
          if (onStartSprint) onStartSprint(quota);
          else onOpenGlobalSRS('learned');
        }}
      />
      <Modal
        open={srsExplainerOpen}
        onClose={() => setSrsExplainerOpen(false)}
        title="How Spaced Repetition Works"
        subtitle="SuperMemo-2 (SM-2) scheduling engine"
        icon={<Sparkles className="h-5 w-5 text-[var(--accent)]" />}
        footer={
          <div className="flex justify-end w-full">
            <button
              type="button"
              onClick={() => setSrsExplainerOpen(false)}
              className="btn-primary text-xs px-4 py-2 cursor-pointer"
            >
              Got it
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
          <p>
            Slopcards schedules your study reviews using the SuperMemo-2 (SM-2) algorithm to optimize retention while minimizing review time.
          </p>
          <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
            <div className="flex items-start gap-2.5">
              <span className="font-mono font-bold text-[var(--state-new)] text-xs mt-0.5">•</span>
              <div>
                <strong className="text-[var(--text-primary)] font-semibold">New Cards:</strong>
                {' '}Introduced in minute-level steps (1m, 5m) so unfamiliar terms stick immediately.
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="font-mono font-bold text-[var(--state-review)] text-xs mt-0.5">•</span>
              <div>
                <strong className="text-[var(--text-primary)] font-semibold">Good & Easy Recall:</strong>
                {' '}Graduates cards to 1 day, then 6 days, then exponentially expanding intervals based on the card ease factor.
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="font-mono font-bold text-[var(--state-learning)] text-xs mt-0.5">•</span>
              <div>
                <strong className="text-[var(--text-primary)] font-semibold">Again & Hard Ratings:</strong>
                {' '}Reduces the ease factor and schedules cards sooner so challenging concepts get extra practice.
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="font-mono font-bold text-emerald-400 text-xs mt-0.5">•</span>
              <div>
                <strong className="text-[var(--text-primary)] font-semibold">Practice Tests & Games:</strong>
                {' '}Provide zero-risk exposure to reinforce recall without rescheduling your spaced repetition queue.
              </div>
            </div>
          </div>
        </div>
      </Modal>
      <DailyWarmUpModal
        decks={decks}
        isOpen={warmUpOpen}
        onClose={() => setWarmUpOpen(false)}
        onStartReview={() => onOpenGlobalSRS('all')}
        onSuccess={() => setStreakNonce((n) => n + 1)}
      />
      {cramExamMetrics && (
        <ExamCramModal
          cards={cramExamMetrics.candidateCards}
          daysRemaining={cramExamMetrics.daysRemaining}
          examName={cramExamMetrics.config.examName}
          isOpen={Boolean(cramExamMetrics)}
          onClose={() => setCramExamMetrics(null)}
        />
      )}
    </div>
  );
}
