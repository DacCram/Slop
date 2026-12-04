import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  Calendar,
  CalendarCheck,
  Check,
  CheckSquare,
  ChevronDown,
  ClipboardCheck,
  FileUp,
  Gamepad2,
  GraduationCap,
  Grid2X2,
  GripVertical,
  Layers,
  Table2,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import { Target } from 'lucide-react';
import type { Deck, Folder, SRSCard, StudyMode } from '../types';
import {
  getDeckCounts,
  getQueueCounts,
  calculateReviewDurationEstimate,
  calculateReviewForecast,
} from '../lib/counts';
import { getCourseColor } from '../lib/courseColors';
import { cx } from '../lib/util';
import { AnimatedMenuIcon, AnimatedFolderIcon, AnimatedCountBadge } from '../components/AnimatedMenuIcon';
import { DaytimeSkyIcon } from '../components/DaytimeSkyIcon';
import { addDays, srsToday } from '../lib/date';
import { calculateQualifiedStreak } from '../lib/stats';
import { recordQueueClearedForDate } from '../lib/features/streakHygiene';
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
import { ExamCramModal } from '../components/ExamCramModal';
import { useWidgetDragReorder } from '../hooks/useWidgetDragReorder';
import {
  DECK_ORDER_CHANGED_EVENT,
  getDeckOrderScopeKey,
  resolveEffectiveDeckOrder,
  saveDeckOrder,
  sortDecksWithCustomOrder,
} from '../lib/deckOrder';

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
  onStudyWeakSpots?: (cards: SRSCard[], deckId: string) => void;
  onReorderFolderDecks?: (folderId: string, deckOrder: string[]) => void;
  onStartExamSpeedrun?: (folderId: string) => void;
  todoDueCount?: number;
  onOpenTodo?: () => void;
}

interface ForecastData {
  days: {
    dateStr: string;
    label: string;
    count: number;
    isToday: boolean;
    newCount?: number;
    learningCount?: number;
    reviewCount?: number;
    predictedExtra?: number;
    predictedLapses?: number;
    effortSecs?: number;
    effortLevel?: 'rest' | 'light' | 'moderate' | 'heavy' | 'intense';
  }[];
  totalScheduled: number;
}

const EFFORT_TONE: Record<string, string> = {
  rest: 'bg-slate-400/40',
  light: 'bg-emerald-500',
  moderate: 'bg-sky-500',
  heavy: 'bg-amber-500',
  intense: 'bg-rose-500',
};

function formatEffort(secs: number): string {
  const m = Math.round(secs / 60);
  if (m < 1) return '<1m';
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`;
}

function predictionNote(d: ForecastData['days'][number]): string {
  if (!d.effortSecs) return '';
  const parts = [`~${formatEffort(d.effortSecs)} ${d.effortLevel ?? ''} effort`.trim()];
  if (!d.isToday && (d.predictedExtra ?? 0) > 0) parts.push(`~${d.predictedExtra} expected from lapses and new-card follow-ups`);
  if ((d.predictedLapses ?? 0) >= 0.5) parts.push(`~${Math.round(d.predictedLapses ?? 0)} likely lapses`);
  return parts.join(' · ');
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
    <div className="w-full overflow-visible">
      <div className="grid grid-cols-7 gap-0.5 sm:gap-2.5 items-end pt-3 pb-1 select-none overflow-visible w-full min-w-0">
      {forecast.days.map((d) => {
        const isOverCap = d.count > forecastCap;
        const heightPct = d.count === 0 ? 0 : Math.min(100, Math.max(20, Math.round((d.count / forecastCap) * 100)));
        const isSelected = selectedDateStr === d.dateStr;
        const rCount = d.reviewCount ?? 0;
        const lCount = d.learningCount ?? 0;
        const nCount = d.newCount ?? 0;
        const isTodayWithCounts = d.isToday && (rCount > 0 || lCount > 0 || nCount > 0);
        const ariaLabelText = d.isToday
          ? `${d.label} (${d.dateStr}): ${rCount} due reviews · ${lCount} learning · ${nCount} new`
          : `${d.label} (${d.dateStr}): ${d.count} scheduled`;
        const tooltipText = d.isToday
          ? `${rCount} due reviews · ${lCount} learning · ${nCount} new`
          : `${d.label} · ${d.count} scheduled`;
        const note = predictionNote(d);
        const extra = d.isToday ? 0 : d.predictedExtra ?? 0;
        const ghostPct = extra > 0 ? Math.min(100 - heightPct, Math.max(6, Math.round((extra / forecastCap) * 100))) : 0;
        const titleText = `${ariaLabelText}${note ? ` · ${note}` : ''}${isOverCap ? ` (capped scale: >${forecastCap})` : ''} · Click to highlight`;

        return (
          <div
            key={d.dateStr}
            tabIndex={0}
            role="button"
            aria-label={ariaLabelText}
            onClick={() => onSelectDate?.(d.dateStr)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectDate?.(d.dateStr);
              }
            }}
            className={cx(
              'relative min-w-0 min-h-[44px] sm:min-h-0 flex flex-col items-center justify-end h-full gap-1 group/col outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded-2xl py-1 px-0.5 sm:px-1 transition-all cursor-pointer',
              isSelected && 'bg-white/[0.08] dark:bg-white/[0.05] ring-1 ring-[var(--accent)] shadow-xs',
            )}
            title={titleText}
          >
            {/* Floating Glass Tooltip Pill (desktop hover/focus only to prevent mobile horizontal overflow) */}
            <div className="pointer-events-none hidden sm:block absolute -top-7 left-1/2 -translate-x-1/2 opacity-0 group-hover/col:opacity-100 group-focus-within/col:opacity-100 transition-all duration-150 z-30 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-mono font-medium shadow-elevated bg-[var(--surface-elevated)]/95 backdrop-blur-md border border-white/[0.08] text-[var(--text-primary)]">
              {tooltipText}
            </div>

            {/* Day Scheduled Count */}
            <span className="text-[10px] font-mono font-semibold text-[var(--text-secondary)] tabular-nums leading-none">
              {d.count}
            </span>

            {/* Crisp Glass Track with Specular Highlight */}
            <div className="relative w-full max-w-[32px] sm:max-w-[44px] lg:max-w-[52px] h-14 sm:h-16 rounded-2xl overflow-hidden flex items-end justify-center bg-slate-200/50 dark:bg-white/[0.04] border border-slate-300/80 dark:border-white/10">
              {d.count > 0 ? (
                isTodayWithCounts ? (
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={cx(
                      'relative w-full transition-all duration-300 flex flex-col justify-end overflow-hidden shadow-sm',
                      heightPct < 96 && 'rounded-t-xl',
                    )}
                  >
                    {/* Top segment: new cards */}
                    {nCount > 0 && (
                      <div
                        style={{ flexGrow: nCount }}
                        className="w-full bg-[var(--state-new)] transition-all min-h-[2px]"
                        title={`${nCount} new`}
                      />
                    )}
                    {/* Middle segment: learning cards */}
                    {lCount > 0 && (
                      <div
                        style={{ flexGrow: lCount }}
                        className="w-full bg-[var(--state-learning)] transition-all min-h-[2px]"
                        title={`${lCount} learning`}
                      />
                    )}
                    {/* Bottom segment: due reviews */}
                    {rCount > 0 && (
                      <div
                        style={{ flexGrow: rCount }}
                        className="w-full bg-[var(--state-review)] transition-all min-h-[2px]"
                        title={`${rCount} due reviews`}
                      />
                    )}
                    {heightPct < 96 && (
                      <div className="absolute top-0 inset-x-0 h-[1.5px] bg-white/80 dark:bg-white/70 shrink-0 shadow-xs" />
                    )}
                  </div>
                ) : (
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={cx(
                      'relative w-full transition-all duration-300 flex flex-col justify-start overflow-hidden',
                      heightPct < 96 && 'rounded-t-xl',
                      d.isToday
                        ? 'bg-[var(--accent)] shadow-sm'
                        : isSelected
                        ? 'bg-[var(--accent)]/80 shadow-sm'
                        : 'bg-slate-500/45 bg-gradient-to-b from-slate-600/65 to-slate-500/40 dark:bg-white/[0.08] dark:from-white/45 dark:to-white/20 group-hover/col:brightness-110 border-t border-black/10 dark:border-white/15',
                    )}
                  >
                    {heightPct < 96 && (
                      <div className="w-full h-[1.5px] bg-white/80 dark:bg-white/70 rounded-full shrink-0 shadow-xs" />
                    )}
                  </div>
                )
              ) : (
                <div className="w-full h-1.5 bg-black/[0.06] dark:bg-white/10 rounded-full" />
              )}
              {ghostPct > 0 && (
                <div
                  aria-hidden="true"
                  data-forecast-predicted
                  style={{
                    height: `${ghostPct}%`,
                    bottom: `${d.count > 0 ? heightPct : 6}%`,
                    backgroundImage: 'repeating-linear-gradient(135deg, currentColor 0 2px, transparent 2px 5px)',
                  }}
                  className="absolute inset-x-0 text-[var(--accent)] opacity-35 border-t border-dashed border-[var(--accent)]/60 pointer-events-none"
                />
              )}
            </div>

            {/* Day Label with Full Clearance */}
            <span
              className={cx(
                'text-[10px] sm:text-xs font-mono font-semibold transition-colors mt-0.5',
                d.isToday
                  ? 'text-[var(--accent)] font-bold'
                  : isSelected
                  ? 'text-[var(--text-primary)] font-bold'
                  : 'text-[var(--text-secondary)] group-hover/col:text-[var(--text-primary)]',
              )}
            >
              {d.label}
            </span>
            {d.effortLevel && d.effortLevel !== 'rest' && (
              <span
                data-forecast-effort={d.effortLevel}
                className={cx('h-1 w-5 rounded-full', EFFORT_TONE[d.effortLevel])}
                aria-hidden="true"
              />
            )}
          </div>
        );
      })}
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
  onStudyWeakSpots,
  onReorderFolderDecks,
  onStartExamSpeedrun,
  todoDueCount = 0,
  onOpenTodo,
}: DashboardHomeProps) {
  const now = Date.now();
  const todayKey = srsToday(now);
  const weekdayLabel = useMemo(
    () => new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(new Date(now)),
    [todayKey],
  );
  const shortDateLabel = useMemo(
    () => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(now)),
    [todayKey],
  );
  const [selectedForecastDate, setSelectedForecastDate] = useState<string | null>(null);
  const [examModalFolder, setExamModalFolder] = useState<Folder | null>(null);
  const [cramExamMetrics, setCramExamMetrics] = useState<FolderExamMetrics | null>(null);
  const [vacationModalOpen, setVacationModalOpen] = useState(false);
  const [examConfigNonce, setExamConfigNonce] = useState(0);
  const [streakNonce, setStreakNonce] = useState(0);
  const [deckOrderNonce, setDeckOrderNonce] = useState(0);
  const [mobileFolderMenuOpen, setMobileFolderMenuOpen] = useState(false);
  const mobileFolderMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mobileFolderMenuOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (
        mobileFolderMenuRef.current &&
        !mobileFolderMenuRef.current.contains(event.target as Node)
      ) {
        setMobileFolderMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileFolderMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileFolderMenuOpen]);

  useEffect(() => {
    const refresh = () => setStreakNonce((n) => n + 1);
    const refreshOrder = () => setDeckOrderNonce((n) => n + 1);
    window.addEventListener('recall:daily-goal-changed', refresh);
    window.addEventListener('recall:streak-log-changed', refresh);
    window.addEventListener('recall:vacation-changed', refresh);
    window.addEventListener(DECK_ORDER_CHANGED_EVENT, refreshOrder);
    return () => {
      window.removeEventListener('recall:daily-goal-changed', refresh);
      window.removeEventListener('recall:streak-log-changed', refresh);
      window.removeEventListener('recall:vacation-changed', refresh);
      window.removeEventListener(DECK_ORDER_CHANGED_EVENT, refreshOrder);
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

  // Filter decks if a course folder is actively selected (custom widget order if set, else oldest to newest)
  const displayedDecks = useMemo(() => {
    const list = !activeFolderId
      ? decks
      : decks.filter((d) => d.folderId === activeFolderId || (activeFolder?.deckIds && activeFolder.deckIds.includes(d.id)));
    const customOrder = resolveEffectiveDeckOrder(activeFolder);
    return sortDecksWithCustomOrder(list, customOrder, (a, b) => {
      const tA = a.createdAt ?? 0;
      const tB = b.createdAt ?? 0;
      if (tA !== tB) return tA - tB;
      return 0;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decks, activeFolderId, activeFolder, deckOrderNonce]);

  const orderedDeckIds = useMemo(() => displayedDecks.map((d) => d.id), [displayedDecks]);
  const canDragReorderDecks = displayedDecks.length > 1;

  const deckReorder = useWidgetDragReorder({
    orderedIds: orderedDeckIds,
    enabled: canDragReorderDecks,
    onCommitOrder: (nextIds) => {
      const scopeKey = getDeckOrderScopeKey(activeFolderId);
      saveDeckOrder(scopeKey, nextIds);
      if (activeFolderId) {
        onReorderFolderDecks?.(activeFolderId, nextIds);
      }
      setDeckOrderNonce((n) => n + 1);
    },
  });

  const {
    arrangeMode,
    enterArrangeMode,
    exitArrangeMode,
    getItemProps,
    draggingId,
    dragOverlay,
    liveOrderIds,
    registerCardRef,
    handleCardPointerDown,
    shouldSuppressClick,
  } = deckReorder;

  useEffect(() => {
    exitArrangeMode();
  }, [activeFolderId, exitArrangeMode]);

  const renderedDecks = useMemo(() => {
    if (!liveOrderIds) return displayedDecks;
    const byId = new Map(displayedDecks.map((d) => [d.id, d]));
    return liveOrderIds.map((id) => byId.get(id)).filter((d): d is Deck => Boolean(d));
  }, [displayedDecks, liveOrderIds]);

  const draggedDeck = useMemo(
    () => (dragOverlay ? renderedDecks.find((d) => d.id === dragOverlay.id) ?? null : null),
    [dragOverlay, renderedDecks],
  );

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
    return calculateQualifiedStreak(reviewStatsDays, todayKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewStatsDays, todayKey, streakNonce]);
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
      <div className="w-full max-w-none space-y-2.5 sm:space-y-3.5 pb-4 sm:pb-6 lg:pb-0">
        {/* ROW 1: Ultra-Compact Course Command Bar */}
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)]/90 backdrop-blur-md p-2.5 sm:p-3.5 shadow-card"
        >
          {/* Specular highlight catch */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          {/* Top Line: Back button + Course Title + Primary Study CTA */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onSelectFolder(null)}
                className="menu-item-interactive flex h-11 w-11 sm:h-8 sm:w-auto sm:px-2.5 shrink-0 items-center justify-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer apple-press"
                title="Show all courses"
              >
                <X className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">All courses</span>
                <span className="sr-only">Show all courses</span>
              </button>

              <span
                className={cx(
                  'hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
                  courseColor.text,
                  courseColor.border,
                  courseColor.bgSubtle,
                )}
              >
                <AnimatedFolderIcon className="h-4 w-4 fill-current/20" />
              </span>

              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span className="sr-only">Filtered Course</span>
                <h2 className="font-sans text-base sm:text-lg font-extrabold text-[var(--text-primary)] truncate">
                  {activeFolder.name}
                </h2>
                <span className="text-xs text-[var(--text-secondary)] font-mono shrink-0">
                  ({displayedDecks.length})
                </span>
                <span className="hidden md:inline text-xs text-[var(--text-tertiary)] font-mono shrink-0">
                  · {allCards.length} {allCards.length === 1 ? 'card' : 'cards'} · ~{estimatedTimeStr}
                </span>
              </div>
            </div>

            <button
              onClick={() => onOpenGlobalSRS('all')}
              disabled={reviewStats.totalDue === 0}
              className="menu-item-interactive btn-primary min-h-[44px] h-11 sm:!min-h-[34px] sm:h-9 px-3.5 sm:px-4 text-xs font-bold shadow-card flex items-center justify-center gap-1.5 shrink-0 cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <AnimatedMenuIcon icon={Brain} type="brain" className="h-3.5 w-3.5 shrink-0" />
              <span>{reviewStats.totalDue > 0 ? 'Study today' : 'Caught up'}</span>
            </button>
          </div>

          {/* Sub-row: NEW, LEARN, DUE comes FIRST, cleanly accompanied by action icons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 mt-2 border-t border-[var(--border-subtle)]/60">
            {/* 1. New, Learn, Due metrics come FIRST */}
            <div className="flex items-center gap-1.5 text-[11px] font-mono shrink-0">
              <span className="pill-new inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-new)] shrink-0" />
                <strong className="font-bold tabular-nums"><AnimatedCountBadge count={reviewStats.newCount} /></strong>
                <span>New</span>
              </span>
              <span className="pill-learning inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-learning)] shrink-0" />
                <strong className="font-bold tabular-nums"><AnimatedCountBadge count={reviewStats.learningCount} /></strong>
                <span>Learn</span>
              </span>
              <span className="pill-review inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-review)] shrink-0" />
                <strong className="font-bold tabular-nums"><AnimatedCountBadge count={reviewStats.reviewCount} /></strong>
                <span>Due</span>
              </span>
              <span className="text-[11px] text-[var(--text-tertiary)] font-mono md:hidden ml-0.5">
                · {allCards.length} cards
              </span>
            </div>

            {/* 2. Action Icons: wrap cleanly on compact viewports, desktop untouched */}
            <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 shrink-0 max-w-full">
              {displayedDecks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenDeck(displayedDecks[0].id, 'learn')}
                    className="menu-item-interactive h-9 w-9 sm:h-8 sm:w-8 rounded-full btn-secondary min-h-0 sm:!min-h-[32px] !p-0 text-xs font-medium text-indigo-400 hover:text-indigo-300 border-indigo-500/25 inline-flex items-center justify-center shrink-0 cursor-pointer apple-press"
                    title={`Learn Mode (${displayedDecks[0].name})`}
                    aria-label="Learn"
                  >
                    <AnimatedMenuIcon icon={GraduationCap} type="learn" className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                    <span className="sr-only">Learn</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenDeck(displayedDecks[0].id, 'test')}
                    className="menu-item-interactive h-9 w-9 sm:h-8 sm:w-8 rounded-full btn-secondary min-h-0 sm:!min-h-[32px] !p-0 text-xs font-medium text-emerald-400 hover:text-emerald-300 border-emerald-500/25 inline-flex items-center justify-center shrink-0 cursor-pointer apple-press"
                    title={`Practice Test (${displayedDecks[0].name})`}
                    aria-label="Test"
                  >
                    <AnimatedMenuIcon icon={ClipboardCheck} type="test" className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    <span className="sr-only">Test</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenGames
                        ? onOpenGames(activeFolder.id)
                        : onOpenDeck(displayedDecks[0].id, 'blocks')
                    }
                    className="menu-item-interactive h-9 w-9 sm:h-8 sm:w-8 rounded-full btn-secondary min-h-0 sm:!min-h-[32px] !p-0 text-xs font-medium text-fuchsia-400 hover:text-fuchsia-300 border-fuchsia-500/25 inline-flex items-center justify-center shrink-0 cursor-pointer apple-press"
                    title={`Games Hub (${activeFolder.name})`}
                    aria-label="Games"
                  >
                    <AnimatedMenuIcon icon={Gamepad2} type="gamepad" className="h-3.5 w-3.5 text-fuchsia-400 shrink-0" />
                    <span className="sr-only">Games</span>
                  </button>
                </>
              )}

              {onCombineSets && (
                <button
                  type="button"
                  onClick={onCombineSets}
                  className="menu-item-interactive h-9 w-9 sm:h-8 sm:w-8 rounded-full btn-secondary min-h-0 sm:!min-h-[32px] !p-0 inline-flex items-center justify-center shrink-0 cursor-pointer apple-press"
                  title="Combine sets with smart deduplication"
                  aria-label="Combine Sets"
                >
                  <AnimatedMenuIcon icon={Layers} type="layers" className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <span className="sr-only">Combine Sets</span>
                </button>
              )}

              {onOpenWeakSpots && isFeatureEnabled('weakSpots') && (
                <button
                  type="button"
                  onClick={onOpenWeakSpots}
                  data-testid="dashboard-weak-spots-btn"
                  className="menu-item-interactive fire-button-lightup h-9 w-9 sm:h-8 sm:w-8 rounded-full btn-secondary min-h-0 sm:!min-h-[32px] !p-0 inline-flex items-center justify-center shrink-0 cursor-pointer apple-press"
                  title="View memory leeches and hardest cards"
                  aria-label="Weak spots"
                >
                  <AnimatedMenuIcon type="weakspot" className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                  <span className="sr-only">Weak spots</span>
                </button>
              )}

              {/* Set Exam: Icon only! */}
              <button
                type="button"
                onClick={() => setExamModalFolder(activeFolder)}
                className={cx(
                  'menu-item-interactive h-9 w-9 sm:h-8 sm:w-8 rounded-full btn-secondary min-h-0 sm:!min-h-[32px] !p-0 inline-flex items-center justify-center shrink-0 cursor-pointer apple-press',
                  activeExamMetrics
                    ? 'text-amber-400 hover:text-amber-300 border-amber-500/25 bg-amber-500/10'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
                title={
                  activeExamMetrics
                    ? `Exam: ${activeExamMetrics.config.examName} (${activeExamMetrics.daysRemaining}d left · ${activeExamMetrics.coveragePercent}% mastered)`
                    : 'Set Exam Target Date'
                }
                aria-label="Set Exam Target Date"
              >
                <AnimatedMenuIcon icon={Calendar} type="calendar" className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="sr-only">Set Exam</span>
              </button>

              {activeExamMetrics && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectFolder(activeFolder.id);
                    onOpenDeck(`folder:${activeFolder.id}`, 'review');
                  }}
                  className="menu-item-interactive h-9 sm:h-8 min-h-0 px-2.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 leading-none cursor-pointer apple-press"
                  title={`Pace required: ~${activeExamMetrics.requiredDailyPace}/day for ${activeExamMetrics.config.examName}`}
                >
                  <AnimatedMenuIcon icon={Sparkles} type="sparkles" className="h-3 w-3 shrink-0" />
                  <span>Exam Prep ({activeExamMetrics.daysRemaining}d)</span>
                </button>
              )}
            </div>
          </div>
        </motion.div>

        {/* ROW 2: Course Decks Grid (Above the fold!) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="font-sans text-sm sm:text-base font-bold text-[var(--text-primary)] font-mono">
                {activeFolder.name} Decks
              </h3>
              <span className="text-xs text-[var(--text-secondary)] font-mono">
                ({displayedDecks.length})
              </span>
              {arrangeMode && (
                <span className="hidden sm:inline text-[11px] font-mono text-[var(--accent)]">
                  · Drag or tap ↑↓ to reorder
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {canDragReorderDecks && (
                <button
                  type="button"
                  data-testid="dashboard-reorder-decks-btn"
                  onClick={() => (arrangeMode ? exitArrangeMode() : enterArrangeMode())}
                  aria-pressed={arrangeMode}
                  className={cx(
                    'menu-item-interactive min-h-[36px] sm:min-h-0 px-2.5 py-1 flex items-center gap-1.5 text-xs font-semibold transition duration-150 rounded-md border cursor-pointer',
                    arrangeMode
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-[var(--accent)] shadow-xs'
                      : 'border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                  title={arrangeMode ? 'Finish reordering sets' : 'Reorder sets like widgets'}
                >
                  {arrangeMode ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Done</span>
                    </>
                  ) : (
                    <>
                      <GripVertical className="h-3.5 w-3.5" />
                      <span>Reorder</span>
                    </>
                  )}
                </button>
              )}
              <button
                onClick={onImport}
                className="menu-item-interactive min-h-[44px] px-2.5 sm:min-h-0 sm:px-2 sm:py-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:opacity-85 transition rounded-full focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
              >
                <AnimatedMenuIcon icon={FileUp} type="upload" className="h-3.5 w-3.5" />
                <span>Import CSV</span>
              </button>
            </div>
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
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {renderedDecks.map((deck, deckIndex) => {
                const counts = getDeckCounts(deck, { folder: activeFolder, allDecksInFolder: decks, now });
                const due = counts.totalDue;
                const maturePct = counts.total > 0 ? Math.round((counts.mature / counts.total) * 100) : 0;
                const learnedPct = counts.total > 0 ? Math.round((counts.learned / counts.total) * 100) : 0;
                const hasProgress = counts.learned > 0 || counts.review > 0 || counts.learning > 0;
                const learnedBarPct = counts.total > 0 ? (counts.learned / counts.total) * 100 : 0;
                const learningBarPct = counts.total > 0 ? (counts.learning / counts.total) * 100 : 0;
                const isDraggingThis = draggingId === deck.id;
                const itemProps = getItemProps(deck.id);

                return (
                  <motion.div
                    key={deck.id}
                    ref={registerCardRef(deck.id)}
                    layout="position"
                    transition={{ type: 'spring', stiffness: 450, damping: 32, mass: 0.8 }}
                    data-deck-card-id={deck.id}
                    onPointerDown={(e) => handleCardPointerDown(deck.id, e)}
                    onClick={(e) => {
                      const target = e.target as HTMLElement | null;
                      if (target?.closest('[data-stop-card-open="true"]')) return;
                      if (shouldSuppressClick() || arrangeMode) return;
                      if (deck.isTemporaryExamSet) {
                        onOpenDeck(deck.id, 'flashcards');
                      } else if (onOpenStudyOptions) {
                        onOpenStudyOptions(deck);
                      } else {
                        onOpenDeck(deck.id, 'review');
                      }
                    }}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (deck.isTemporaryExamSet) {
                          onOpenDeck(deck.id, 'flashcards');
                        } else if (onOpenStudyOptions) {
                          onOpenStudyOptions(deck);
                        } else {
                          onOpenDeck(deck.id, 'review');
                        }
                      }
                    }}
                    style={itemProps.style}
                    className={cx(
                      'liquid-glass-deck-card menu-item-interactive group relative flex flex-col justify-between overflow-hidden rounded-2xl border backdrop-blur-xl p-3 sm:p-4 transition-[border-color,opacity,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] select-none min-h-[168px] sm:min-h-[205px]',
                      isDraggingThis
                        ? 'opacity-30 border-dashed border-[var(--accent)]/70 cursor-grabbing'
                        : arrangeMode
                        ? 'widget-jiggle border-[var(--accent)]/40 cursor-grab hover:border-[var(--accent)]'
                        : 'border-[var(--border-subtle)] hover:-translate-y-0.5 hover:border-[var(--border-strong)] cursor-grab active:cursor-grabbing',
                    )}
                  >
                    {/* Subtle liquid glass ambient light sheen */}
                    <div className="pointer-events-none hidden sm:block absolute -inset-px rounded-2xl bg-gradient-to-b from-white/30 dark:from-white/[0.04] to-transparent opacity-60 group-hover:opacity-100 transition-opacity duration-300" />

                    {/* Subtle liquid glass specular reflection */}
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/50 dark:via-white/20 to-transparent" />

                    {/* Floating control pill in Apple widget jiggle mode */}
                    {deckReorder.arrangeMode && (
                      <div
                        data-stop-card-open="true"
                        data-testid={`deck-jiggle-controls-${deck.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-0.5 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-elevated)]/95 backdrop-blur-md px-1 py-0.5 shadow-sm"
                      >
                        <button
                          type="button"
                          data-stop-card-open="true"
                          data-testid={`deck-move-prev-${deck.id}`}
                          disabled={deckIndex === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            deckReorder.moveItemByOffset(deck.id, -1);
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded text-xs font-mono font-bold text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent)] disabled:opacity-35 disabled:pointer-events-none transition cursor-pointer"
                          title="Move set earlier"
                          aria-label={`Move ${deck.name} earlier`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          data-stop-card-open="true"
                          data-testid={`deck-move-next-${deck.id}`}
                          disabled={deckIndex === renderedDecks.length - 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            deckReorder.moveItemByOffset(deck.id, 1);
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded text-xs font-mono font-bold text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent)] disabled:opacity-35 disabled:pointer-events-none transition cursor-pointer"
                          title="Move set later"
                          aria-label={`Move ${deck.name} later`}
                        >
                          ↓
                        </button>
                        <span
                          data-stop-card-open="true"
                          style={{ touchAction: 'none' }}
                          className="widget-drag-handle inline-flex h-7 w-6 items-center justify-center rounded text-[var(--accent)] cursor-grab active:cursor-grabbing"
                          title="Drag to reorder set"
                          aria-label={`Drag ${deck.name} to reorder`}
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    )}

                    <div>
                      {/* Top bar: Course badge on left, card count + mastery % + grip handle + settings on right */}
                      <div className="flex items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] border border-[var(--border-subtle)]">
                            <AnimatedFolderIcon className="h-3 w-3 shrink-0" />
                            <span>{activeFolder.name}</span>
                          </span>
                          {deck.isTemporaryExamSet && (
                            <span
                              data-testid="temp-exam-set-badge"
                              className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300 border border-amber-500/30"
                              title={deck.expiresAfterDate ? `Temporary exam set · Auto-deletes the day after ${deck.expiresAfterDate}` : 'Temporary exam set · Not tracked in review schedule'}
                            >
                              TEMP{deck.expiresAfterDate ? ` · Until ${deck.expiresAfterDate}` : ''}
                            </span>
                          )}
                        </div>

                        <div className={cx('flex items-center gap-1.5', deckReorder.arrangeMode && 'invisible')}>
                          <span className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
                            {counts.total} {counts.total === 1 ? 'card' : 'cards'} · {hasProgress ? (maturePct > 0 ? maturePct : learnedPct) : 0}%
                          </span>

                          {canDragReorderDecks && (
                            <span
                              data-stop-card-open="true"
                              style={{ touchAction: 'none' }}
                              onClick={(e) => e.stopPropagation()}
                              className="widget-drag-handle min-h-[32px] min-w-[28px] inline-flex items-center justify-center p-1 rounded-md text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-grab active:cursor-grabbing"
                              title="Drag to reorder set"
                              aria-label={`Drag ${deck.name} to reorder`}
                            >
                              <GripVertical className="h-3.5 w-3.5" />
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeckSettings(deck.id);
                            }}
                            className="menu-item-interactive min-h-[36px] min-w-[36px] h-9 w-9 sm:min-h-0 sm:min-w-0 sm:h-auto sm:w-auto inline-flex items-center justify-center p-2 sm:p-1.5 rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                            title="Deck Settings"
                            aria-label="Deck settings"
                          >
                            <AnimatedMenuIcon icon={Settings2} type="settings" className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Title & Description */}
                      <div className="min-w-0 flex-1 my-1">
                        <h3 className="font-sans text-base sm:text-lg font-bold text-left line-clamp-2 leading-snug group-hover:text-[var(--accent)] transition text-[var(--text-primary)] sm:min-h-[2.5rem]">
                          {deck.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)] line-clamp-1 truncate min-h-[20px] hidden sm:block">
                          {deck.description?.trim()
                            ? deck.description
                            : `${activeFolder.name} · ${counts.total} ${counts.total === 1 ? 'Spaced Repetition Card' : 'Spaced Repetition Cards'}`}
                        </p>
                      </div>

                      {/* Progress Bar (Learned & Learning ONLY) */}
                      <div className="mt-3 space-y-1">
                        <div className="h-1.5 w-full rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] overflow-hidden flex">
                          {learnedBarPct > 0 && (
                            <div
                              className="h-full bg-emerald-500 transition-all duration-300"
                              style={{ width: `${learnedBarPct}%` }}
                              title={`Learned: ${counts.learned}`}
                            />
                          )}
                          {learningBarPct > 0 && (
                            <div
                              className="h-full bg-amber-500 transition-all duration-300"
                              style={{ width: `${learningBarPct}%` }}
                              title={`Learning: ${counts.learning}`}
                            />
                          )}
                        </div>
                      </div>

                      {/* Inset Glass Well: 3 micro-metric columns (NEW | LEARN | DUE) */}
                      <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] backdrop-blur-sm p-2.5">
                        <div className="grid grid-cols-3 gap-1 text-center font-mono">
                          <div className="flex flex-col items-center" title={`${counts.new} new today · ${counts.newTotal} unseen total`}>
                            <span className="text-[11px] sm:text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] font-bold">
                              NEW
                            </span>
                            <span className="text-sm font-bold tabular-nums text-sky-500 dark:text-sky-400 mt-0.5">
                              {counts.newTotal > counts.new ? `${counts.new} / ${counts.newTotal}` : counts.new}
                            </span>
                          </div>
                          <div className="flex flex-col items-center border-x border-[var(--border-subtle)]" title={counts.learningTotal > 0 ? `${counts.learning} learning now · ${counts.learningTotal} total in learning` : 'No cards in learning'}>
                            <span className="text-[11px] sm:text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] font-bold">
                              LEARN
                            </span>
                            <span className="text-sm font-bold tabular-nums text-amber-500 dark:text-amber-400 mt-0.5">
                              {counts.learningTotal > counts.learning ? (counts.learning > 0 ? `${counts.learning} / ${counts.learningTotal}` : counts.learningTotal) : counts.learning}
                            </span>
                          </div>
                          <div className="flex flex-col items-center" title={counts.reviewDueTotal > counts.review ? `${counts.review} due today under limit · ${counts.reviewDueTotal} total due in deck` : `${counts.review} due for review`}>
                            <span className="text-[11px] sm:text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] font-bold">
                              DUE
                            </span>
                            <span className="text-sm font-bold tabular-nums text-emerald-500 dark:text-emerald-400 mt-0.5">
                              {counts.reviewDueTotal > counts.review ? `${counts.review} / ${counts.reviewDueTotal}` : counts.review}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] flex items-center gap-1 sm:gap-1.5 flex-nowrap sm:flex-wrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpenStudyOptions) onOpenStudyOptions(deck);
                          else onOpenDeck(deck.id, 'review');
                        }}
                        className="menu-item-interactive flex-1 min-w-[76px] sm:min-w-[100px] overflow-hidden min-h-0 h-9 px-2 sm:px-2.5 rounded-full sm:rounded-xl text-xs font-bold transition-all duration-150 btn-primary flex items-center justify-center gap-1.5 focus-visible:ring-2 focus-visible:ring-[var(--accent)] touch-manipulation cursor-pointer whitespace-nowrap"
                      >
                        <AnimatedMenuIcon icon={Brain} type="brain" className="h-3.5 w-3.5 shrink-0" />
                        <span className="inline-flex items-center gap-1 truncate">{due > 0 ? <>Study · <AnimatedCountBadge count={due} /></> : 'Study'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDeck(deck.id, 'learn');
                        }}
                        className="menu-item-interactive h-9 w-9 shrink-0 sm:h-9 sm:w-9 rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-indigo-400 hover:border-indigo-500/30 transition flex items-center justify-center cursor-pointer text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        title="Learn Mode (Adaptive mastery)"
                        aria-label="Learn Mode"
                      >
                        <AnimatedMenuIcon icon={Sparkles} type="sparkles" className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                        <span className="sr-only">Learn</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDeck(deck.id, 'test');
                        }}
                        className="menu-item-interactive h-9 w-9 shrink-0 sm:h-9 sm:w-9 rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-emerald-400 hover:border-emerald-500/30 transition flex items-center justify-center cursor-pointer text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        title="Practice Test"
                        aria-label="Practice Test"
                      >
                        <AnimatedMenuIcon icon={ClipboardCheck} type="test" className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        <span className="sr-only">Test</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDeck(deck.id, 'blocks');
                        }}
                        className="menu-item-interactive h-9 w-9 shrink-0 sm:h-9 sm:w-9 rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-fuchsia-400 hover:border-fuchsia-500/30 transition flex items-center justify-center cursor-pointer text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        title="Blocks"
                        aria-label="Blocks"
                      >
                        <AnimatedMenuIcon icon={Grid2X2} type="gamepad" className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" />
                        <span className="sr-only">Blocks</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDeck(deck.id, 'flashcards');
                        }}
                        className="menu-item-interactive h-9 w-9 shrink-0 sm:h-9 sm:w-9 rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center justify-center cursor-pointer text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        title="Casual Flashcards (Space to flip)"
                        aria-label="Casual Flashcards"
                      >
                        <AnimatedMenuIcon icon={BookOpen} type="cards" className="h-3.5 w-3.5 shrink-0" />
                        <span className="sr-only">Flashcards</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDeck(deck.id, 'browse');
                        }}
                        className="menu-item-interactive h-9 w-9 shrink-0 sm:h-9 sm:w-9 rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center justify-center cursor-pointer text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        title="Edit"
                        aria-label="Edit"
                      >
                        <AnimatedMenuIcon icon={Table2} type="edit" className="h-3.5 w-3.5 shrink-0" />
                        <span className="sr-only">Edit</span>
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}

          {/* Floating iPhone-widget Drag Preview Overlay */}
          {dragOverlay && draggedDeck && (
            <div
              data-testid="widget-drag-overlay"
              style={{
                position: 'fixed',
                left: dragOverlay.x - dragOverlay.offsetX,
                top: dragOverlay.y - dragOverlay.offsetY,
                width: dragOverlay.width,
                height: dragOverlay.height,
                zIndex: 60,
                pointerEvents: 'none',
                transform: 'scale(1.03) rotate(0.75deg)',
              }}
              className="liquid-glass-deck-card rounded-2xl border border-[var(--accent)] bg-[var(--surface-card)]/95 backdrop-blur-xl p-3 sm:p-4 shadow-2xl flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] border border-[var(--border-subtle)]">
                    <AnimatedFolderIcon className="h-3 w-3 shrink-0" />
                    <span>{activeFolder.name}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--accent)]">
                    <GripVertical className="h-3.5 w-3.5" />
                    Moving
                  </span>
                </div>
                <h3 className="font-sans text-base sm:text-lg font-bold text-left line-clamp-2 leading-snug text-[var(--text-primary)]">
                  {draggedDeck.name}
                </h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {draggedDeck.cards.length} cards
                </p>
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                Drop onto any slot to place
              </div>
            </div>
          )}

          {/* Floating Apple-widget "Done" Bar when in Arrange/Jiggle Mode */}
          {deckReorder.arrangeMode && (
            <div
              data-testid="dashboard-arrange-done-bar"
              className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-elevated)]/95 backdrop-blur-md px-3.5 py-2 shadow-lg"
            >
              <span className="text-xs font-mono text-[var(--text-primary)] whitespace-nowrap">
                Reordering sets · Drag or tap ↑↓
              </span>
              <button
                type="button"
                data-testid="dashboard-arrange-done-btn"
                onClick={() => deckReorder.exitArrangeMode()}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--accent-foreground)] shadow-xs transition hover:opacity-90 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Done</span>
              </button>
            </div>
          )}
        </section>

        {/* ROW 3: Course Analytics (Below Decks) */}
        {isFeatureEnabled('studyHistory') && (
          <section className="space-y-3 sm:space-y-4 pt-2 border-t border-[var(--border-subtle)]">
            <StudyHistorySection
              cards={allCards}
              statsDays={courseStatsDays}
              onOpenWeakSpots={onOpenWeakSpots}
              onStartSprint={onStartSprint}
            />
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
            onLaunchSpeedrun={onStartExamSpeedrun}
          />
        )}
      </div>
    );
  }

  return (
    <div className="w-full max-w-none lg:h-[calc(100vh-4.25rem)] lg:overflow-hidden lg:!h-auto lg:!overflow-visible flex flex-col gap-3 sm:gap-4 py-1 sm:py-2 px-0.5 sm:px-1 pb-4 sm:pb-6 lg:pb-10">
      {/* -------------------------------------------------------------------------------------- */}
      {/* 0. ONE-TAP COURSES STRIP (Mobile Only - Scrollable Strip w/ Affordance, Hidden sm+)   */}
      {/* -------------------------------------------------------------------------------------- */}
      <div className="sm:hidden relative w-full py-0.5 flex items-center gap-2">
        {onOpenTodo && (
          <button
            type="button"
            onClick={onOpenTodo}
            className="menu-item-interactive flex-1 min-w-0 min-h-0 h-9 px-3 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/90 backdrop-blur-md hover:bg-[var(--surface-elevated)] hover:border-[var(--border-strong)] flex items-center justify-between gap-1.5 text-xs font-semibold text-[var(--text-primary)] transition cursor-pointer shadow-xs"
            title="To-Do List & Daily Planner"
            aria-label="To-Do List"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <CheckSquare className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
              <span className="truncate">To-Do List</span>
            </div>
            {todoDueCount > 0 ? (
              <span className="flex items-center justify-center min-w-[22px] rounded-full bg-[var(--accent-primary)] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[var(--accent-foreground)] shadow-sm shadow-[var(--accent-glow)] shrink-0">
                {todoDueCount > 99 ? '99+' : todoDueCount}
              </span>
            ) : (
              <span className="text-[10px] font-mono text-[var(--text-tertiary)] shrink-0">
                Tasks
              </span>
            )}
          </button>
        )}

        {folders.length > 0 && (
          <div ref={mobileFolderMenuRef} className="relative flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileFolderMenuOpen((open) => !open)}
              aria-expanded={mobileFolderMenuOpen}
              aria-haspopup="menu"
              aria-label="Select folder"
              className={cx(
                'menu-item-interactive w-full min-h-0 h-9 px-3 rounded-full border backdrop-blur-md flex items-center justify-between gap-1.5 text-xs font-semibold transition cursor-pointer shadow-xs',
                mobileFolderMenuOpen
                  ? 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-card)]/90 text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] hover:border-[var(--border-strong)]',
              )}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <AnimatedFolderIcon className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                <span className="truncate">Folders</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[10px] font-mono text-[var(--text-tertiary)]">
                  {folders.length}
                </span>
                <ChevronDown
                  className={cx(
                    'h-3.5 w-3.5 text-[var(--text-tertiary)] transition-transform duration-150',
                    mobileFolderMenuOpen && 'rotate-180',
                  )}
                />
              </div>
            </button>

            {mobileFolderMenuOpen && (
              <div
                role="menu"
                aria-label="Folders"
                className="absolute right-0 top-full mt-1.5 w-60 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-elevated z-30 py-1.5 overflow-hidden"
              >
                <div className="max-h-64 overflow-y-auto py-0.5">
                  {folders.map((folder) => {
                    const cColor = getCourseColor(folder.color);
                    const fDecks = decks.filter(
                      (d) => d.folderId === folder.id || (folder.deckIds && folder.deckIds.includes(d.id)),
                    );
                    const isSelected = activeFolderId === folder.id;
                    return (
                      <button
                        key={folder.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isSelected}
                        onClick={() => {
                          onSelectFolder(folder.id);
                          setMobileFolderMenuOpen(false);
                        }}
                        className={cx(
                          'w-full px-3.5 py-2 flex items-center justify-between gap-2 text-xs transition cursor-pointer',
                          isSelected
                            ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] font-medium',
                        )}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <AnimatedFolderIcon className={cx('h-3.5 w-3.5 shrink-0', cColor.text)} />
                          <span className="truncate">{folder.name}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] font-mono text-[var(--text-tertiary)]">
                            {fDecks.length}
                          </span>
                          {isSelected && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* -------------------------------------------------------------------------------------- */}
      {/* 1. FOCAL DAY HERO BLOCK (Circular-themed editorial split + queue dials + integrated goal) */}
      {/* -------------------------------------------------------------------------------------- */}
      <section>
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel relative overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[var(--surface-card)] px-6 py-6 sm:px-8 sm:py-7 shadow-card space-y-6"
        >
          {/* Top 1px specular hairline */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--border-subtle)] to-transparent" />

          {/* Main Editorial Split: Left = Day + Celestial Icon, Right = Circular Queue Dials + Pill Study CTA */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 lg:gap-8">
            {/* Left: Micro-kicker, Day + Sky Emblem on right, non-redundant activity meta */}
            <div className="min-w-0 flex-1 space-y-2">
              {/* Micro-kicker: Date + inline Exam pills */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-[var(--text-tertiary)]">
                  {shortDateLabel}
                </span>

                {upcomingExams.length > 0 && (
                  <>
                    <span className="text-[var(--border-strong)]" aria-hidden="true">·</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {upcomingExams.map(({ folder, metrics }) => (
                        <button
                          key={folder.id}
                          type="button"
                          onClick={() => onSelectFolder(folder.id)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-base)]/60 hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)] px-2.5 py-0.5 text-[11px] font-mono transition duration-150 cursor-pointer group"
                          title={`View ${folder.name} Exam Plan`}
                        >
                          <span className="font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                            {folder.name}
                          </span>
                          <span
                            className={cx(
                              'font-bold tabular-nums',
                              metrics.examStatus === 'urgent' && 'text-rose-400',
                              metrics.examStatus === 'approaching' && 'text-amber-400',
                              metrics.examStatus === 'on-track' && 'text-sky-400',
                              metrics.examStatus === 'complete' && 'text-emerald-400',
                            )}
                          >
                            {metrics.daysRemaining}d
                          </span>
                          <span className="text-[var(--text-tertiary)] tabular-nums">
                            {metrics.coveragePercent}%
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {vacationStatus.active && (
                  <button
                    type="button"
                    data-testid="open-vacation-backlog-btn"
                    onClick={() => setVacationModalOpen(true)}
                    className="menu-item-interactive inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-mono font-semibold border transition cursor-pointer bg-amber-500/15 text-amber-400 border-amber-500/35"
                    aria-label="Vacation mode and backlog catch-up planner"
                  >
                    <AnimatedMenuIcon icon={Calendar} type="calendar" className="h-3 w-3 shrink-0" />
                    <span>{`Paused (${vacationStatus.daysRemaining}d)`}</span>
                  </button>
                )}
              </div>

              {/* Editorial Serif Display Weekday + Centered Celestial Emblem to its right */}
              <div className="flex items-center gap-3">
                <h2
                  data-testid="dashboard-day-heading"
                  className="font-serif text-3xl sm:text-[38px] font-bold text-[var(--text-primary)] tracking-tight leading-none"
                >
                  {weekdayLabel}
                </h2>
                <DaytimeSkyIcon className="h-9 w-9 sm:h-10 sm:w-10" />
              </div>

              {/* Concise non-redundant meta line (queue counts live in the circular dials) */}
              <div className="flex items-center gap-2 flex-wrap pt-0.5">
                {reviewStats.totalDue === 0 && (
                  <span className="inline-flex items-center rounded-full bg-emerald-500/12 border border-emerald-500/25 px-2.5 py-0.5 text-[11px] font-mono font-semibold text-emerald-400">
                    All caught up
                  </span>
                )}
                <p className="text-[11px] sm:text-xs text-[var(--text-tertiary)] font-mono" data-testid="home-study-counts">
                  Reviewed today: <strong className="text-[var(--text-primary)] font-semibold">{todayReviewed}</strong> {todayReviewed === 1 ? 'card' : 'cards'} · Active streak: {streakDays} {streakDays === 1 ? 'day' : 'days'}
                  {reviewStats.totalDue > 0 && (
                    <span className="hidden sm:inline"> · {estimatedTimeStr}</span>
                  )}
                  {todayCovered > todayReviewed ? ` · Study activity: ${todayCovered}` : ''}
                </p>
              </div>
            </div>

            {/* Right: Circular Queue Dials + High-Contrast Pill Study CTA */}
            <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5 shrink-0">
              {/* 3 Circular Queue Dials */}
              <div className="flex items-center gap-2.5 sm:gap-3">
                {(() => {
                  const totalQueue = Math.max(1, reviewStats.totalDue);
                  const ringRadius = 35;
                  const ringCircumference = 2 * Math.PI * ringRadius;
                  const dials: Array<{
                    key: string;
                    label: string;
                    count: number;
                    total?: number;
                    disabled: boolean;
                    ariaLabel: string;
                    title: string;
                    onClick: () => void;
                    strokeColor: string;
                    labelClass: string;
                    hoverBorder: string;
                  }> = [
                    {
                      key: 'new',
                      label: 'New',
                      count: reviewStats.newCount,
                      total: queueCounts.newTotal > reviewStats.newCount ? queueCounts.newTotal : undefined,
                      disabled: reviewStats.newCount === 0,
                      ariaLabel:
                        reviewStats.newCount === 0
                          ? 'No new cards'
                          : `Study ${reviewStats.newCount} new cards`,
                      title:
                        reviewStats.newCount === 0
                          ? 'No new cards'
                          : `${reviewStats.newCount} new today · ${queueCounts.newTotal} unseen total`,
                      onClick: () => onOpenGlobalSRS('new'),
                      strokeColor: 'var(--state-new)',
                      labelClass: 'text-[var(--state-new)]',
                      hoverBorder: 'hover:border-[var(--state-new)]/50',
                    },
                    {
                      key: 'learn',
                      label: 'Learn',
                      count: reviewStats.learningCount,
                      total: queueCounts.learningTotal > reviewStats.learningCount ? queueCounts.learningTotal : undefined,
                      disabled: queueCounts.learningTotal === 0,
                      ariaLabel:
                        queueCounts.learningTotal === 0
                          ? 'No learning cards'
                          : `Study ${queueCounts.learningTotal} learning cards`,
                      title:
                        queueCounts.learningTotal === 0
                          ? 'No learning cards'
                          : `${reviewStats.learningCount} learning now · ${queueCounts.learningTotal} total in learning`,
                      onClick: () => onOpenGlobalSRS('learned'),
                      strokeColor: 'var(--state-learning)',
                      labelClass: 'text-[var(--state-learning)]',
                      hoverBorder: 'hover:border-[var(--state-learning)]/50',
                    },
                    {
                      key: 'due',
                      label: 'Due',
                      count: reviewStats.reviewCount,
                      total: queueCounts.reviewDueTotal > reviewStats.reviewCount ? queueCounts.reviewDueTotal : undefined,
                      disabled: queueCounts.reviewDueTotal === 0,
                      ariaLabel:
                        queueCounts.reviewDueTotal === 0
                          ? 'No due review cards'
                          : `Study ${queueCounts.reviewDueTotal} due review cards`,
                      title:
                        queueCounts.reviewDueTotal === 0
                          ? 'No due review cards'
                          : `${reviewStats.reviewCount} due today under limit · ${queueCounts.reviewDueTotal} total due in queue`,
                      onClick: () => onOpenGlobalSRS('learned'),
                      strokeColor: 'var(--state-review)',
                      labelClass: 'text-[var(--state-review)]',
                      hoverBorder: 'hover:border-[var(--state-review)]/50',
                    },
                  ];

                  return dials.map((dial) => {
                    const share = dial.count > 0 ? Math.max(0.14, Math.min(1, dial.count / totalQueue)) : 0;
                    const dashOffset = ringCircumference * (1 - share);

                    return (
                      <div
                        key={dial.key}
                        tabIndex={dial.disabled ? -1 : 0}
                        role={dial.disabled ? undefined : 'button'}
                        aria-label={dial.ariaLabel}
                        title={dial.title}
                        onClick={dial.disabled ? undefined : dial.onClick}
                        onKeyDown={(e) => {
                          if (dial.disabled) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            dial.onClick();
                          }
                        }}
                        className={cx(
                          'group relative flex h-[74px] w-[74px] sm:h-[80px] sm:w-[80px] flex-col items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-base)]/45 transition-all duration-200 outline-none select-none',
                          dial.disabled
                            ? 'opacity-45 cursor-default'
                            : cx(
                                'dial-rev-trigger cursor-pointer hover:bg-[var(--surface-elevated)]/80 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                                dial.labelClass,
                                dial.hoverBorder,
                              ),
                        )}
                      >
                        {/* Circular proportional progress ring (revs up on interaction) */}
                        <svg
                          viewBox="0 0 80 80"
                          className="dial-rev-ring pointer-events-none absolute inset-0 h-full w-full -rotate-90"
                          aria-hidden="true"
                        >
                          <circle
                            cx="40"
                            cy="40"
                            r={ringRadius}
                            fill="none"
                            stroke="var(--border-subtle)"
                            strokeWidth="2.2"
                            strokeOpacity="0.45"
                          />
                          {share > 0 && (
                            <circle
                              cx="40"
                              cy="40"
                              r={ringRadius}
                              fill="none"
                              stroke={dial.strokeColor}
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeDasharray={ringCircumference}
                              strokeDashoffset={dashOffset}
                              className="transition-all duration-500 ease-out"
                            />
                          )}
                        </svg>

                        {/* Center count + micro label */}
                        <span className="dial-rev-value relative z-10 font-mono text-lg sm:text-[19px] font-bold text-[var(--text-primary)] leading-none tabular-nums">
                          <AnimatedCountBadge count={dial.count} />
                        </span>
                        <span
                          className={cx(
                            'relative z-10 mt-1 text-[9px] font-mono font-bold uppercase tracking-[0.14em] leading-none',
                            dial.disabled ? 'text-[var(--text-tertiary)]' : dial.labelClass,
                          )}
                        >
                          {dial.label}
                        </span>
                      </div>
                    );
                  });
                })()}
              </div>

              {/* Primary Study Action (Pill) */}
              <button
                data-testid="home-primary-study-btn"
                onClick={() => onOpenGlobalSRS('all')}
                disabled={reviewStats.totalDue === 0}
                className="menu-item-interactive btn-primary rounded-full min-h-[48px] sm:min-h-[56px] px-7 text-sm font-bold shadow-card flex items-center justify-center gap-2 cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)] w-full sm:w-auto shrink-0"
                title="Start spaced repetition review"
              >
                <AnimatedMenuIcon icon={Brain} type="brain" className="h-4 w-4 shrink-0" />
                <span>
                  {reviewStats.totalDue > 0 ? (
                    <>Study · <AnimatedCountBadge count={reviewStats.totalDue} /></>
                  ) : (
                    'Study'
                  )}
                </span>
              </button>
            </div>
          </div>

          {/* Integrated Daily Goal Footer (Flat, separated by a single crisp 1px rule) */}
          <div className="hidden sm:block pt-4 border-t border-[var(--border-subtle)]">
            <DailyGoalWidget
              flat
              cardsCoveredToday={todayCovered}
              totalDue={reviewStats.totalDue}
            />
          </div>

          {vacationStatus.active && (
            <div
              data-testid="home-vacation-banner"
              className="rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 flex items-center justify-between gap-2 flex-wrap text-xs font-mono"
            >
              <span className="text-amber-300 font-semibold">
                Vacation mode active: New cards paused until {vacationStatus.vacationUntil} ({vacationStatus.daysRemaining}d remaining)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVacationModalOpen(true)}
                  className="min-h-[44px] sm:min-h-0 inline-flex items-center px-3 py-1 rounded-full border border-amber-500/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 font-bold cursor-pointer"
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
                  className="min-h-[44px] sm:min-h-0 inline-flex items-center px-3 py-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 font-bold cursor-pointer"
                >
                  Resume now
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </section>

      {/* -------------------------------------------------------------------------------------- */}
      {/* 2. STATS & FORECAST (ALWAYS VISIBLE, NO NESTED COLLAPSE)                                */}
      {/* -------------------------------------------------------------------------------------- */}
      {isFeatureEnabled('studyHistory') ? (
        <div className="space-y-3 sm:space-y-4">
          {/* 7-Day Forecast Card */}
          <section className="menu-item-interactive glass-panel relative overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 sm:p-6 shadow-card flex flex-col justify-between space-y-3">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--border-subtle)] to-transparent" />

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
              <div className="flex items-center gap-2">
                <AnimatedMenuIcon icon={CalendarCheck} type="calendar" className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="font-sans text-sm font-bold tracking-tight text-[var(--text-primary)]">
                  7-Day Forecast
                </h3>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {selectedForecastDay ? (
                  <span className="text-xs font-mono text-[var(--text-secondary)]">
                    {selectedForecastDay.label} · {selectedForecastDay.count} scheduled
                  </span>
                ) : (
                  <span className="text-xs font-mono text-[var(--text-secondary)]" title="Bar heights are normalized to a maximum cap to prevent outliers from compressing the chart. Hatched areas are cards predicted to return from lapses and new-card follow-ups; the coloured dash is expected effort.">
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

            {selectedForecastDay && (
              <div
                data-testid="forecast-day-detail"
                className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/50 p-3.5 sm:p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {selectedForecastDay.isToday ? 'Today' : selectedForecastDay.label}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-tertiary)]">
                      {selectedForecastDay.count} scheduled
                    </div>
                    {predictionNote(selectedForecastDay) && (
                      <div data-testid="forecast-prediction" className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                        {predictionNote(selectedForecastDay)}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedForecastDate(null)}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                    title="Clear forecast day filter"
                    aria-label="Clear day filter"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {selectedForecastDay.isToday && (
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Due', value: selectedForecastDay.reviewCount ?? 0, tone: 'text-emerald-500' },
                      { label: 'Learning', value: selectedForecastDay.learningCount ?? 0, tone: 'text-amber-500' },
                      { label: 'New', value: selectedForecastDay.newCount ?? 0, tone: 'text-sky-500' },
                    ].map((st) => (
                      <div key={st.label} className="rounded-2xl bg-[var(--surface-card)] px-2 py-2 text-center">
                        <div className={cx('font-mono text-lg font-bold tabular-nums', st.tone)}>{st.value}</div>
                        <div className="text-[10px] text-[var(--text-tertiary)]">{st.label}</div>
                      </div>
                    ))}
                  </div>
                )}
                {forecastCourseBreakdown.length > 0 ? (
                  <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl bg-[var(--surface-card)]">
                    {forecastCourseBreakdown.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => (item.isCourse ? onSelectFolder(item.id) : onOpenDeck(item.id, 'review'))}
                          className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                          title={item.isCourse ? `Jump to course: ${item.name}` : `Study deck: ${item.name}`}
                        >
                          <span className="min-w-0 truncate">{item.name}</span>
                          <span className="shrink-0 rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                            {item.count}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">All courses caught up</p>
                )}
              </div>
            )}
          </section>

          {/* Analytics Bento Row (12-Week Activity + Accuracy, Weekly Retention, 14-Day Backlog Burn-Down) */}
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
          <div className="menu-item-interactive glass-panel rounded-[28px] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 sm:p-6 shadow-card space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AnimatedMenuIcon icon={CalendarCheck} type="calendar" className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="font-sans text-sm font-bold tracking-tight text-[var(--text-primary)]">
                  7-Day Forecast
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {selectedForecastDay ? (
                  <button
                    type="button"
                    onClick={() => setSelectedForecastDate(null)}
                    className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-mono bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]/30 hover:bg-[var(--accent)]/20 transition cursor-pointer"
                    title="Click to clear day filter"
                  >
                    <span>
                      {selectedForecastDay.isToday
                        ? `${selectedForecastDay.label}: ${selectedForecastDay.reviewCount ?? 0} due reviews · ${selectedForecastDay.learningCount ?? 0} learning · ${selectedForecastDay.newCount ?? 0} new`
                        : `${selectedForecastDay.label}: ${selectedForecastDay.count} scheduled`}
                    </span>
                    <span className="opacity-60 text-[10px] font-sans">· Click to clear</span>
                    <X className="h-3 w-3 ml-0.5" />
                  </button>
                ) : (
                  <span className="text-xs font-mono text-[var(--text-secondary)]" title="Bar heights are normalized to a maximum cap to prevent outliers from compressing the chart. Hatched areas are cards predicted to return from lapses and new-card follow-ups; the coloured dash is expected effort.">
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
          <div className="menu-item-interactive glass-panel rounded-[28px] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 sm:p-6 shadow-card space-y-3 sm:space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <AnimatedMenuIcon type="heatmap" className="h-4 w-4 text-emerald-400" />
                <h3 className="font-sans text-sm font-bold tracking-tight text-[var(--text-primary)]">
                  12-Week Activity
                </h3>
              </div>
              <span className="text-[11px] sm:text-xs font-mono text-[var(--text-secondary)]">
                {totalReviews12w} reviews · {streakDays}d streak
              </span>
            </div>

            {/* 12-Week Grid */}
            <div className="flex items-center [justify-content:safe_center] overflow-x-auto py-1">
              <div className="flex items-start gap-1 sm:gap-1.5">
                {/* Day Labels on Left */}
                <div className="flex flex-col justify-between h-[84px] sm:h-[106px] text-[10px] sm:text-xs font-mono text-[var(--text-secondary)] pr-1 select-none">
                  <span>Mon</span>
                  <span>Wed</span>
                  <span>Fri</span>
                  <span>Sun</span>
                </div>

                {/* 12 Weeks Columns */}
                <div className="grid grid-flow-col grid-cols-12 gap-1 sm:gap-1.5">
                  {heatmapData.map((week) => (
                    <div key={week.weekIndex} className="flex flex-col gap-1 sm:gap-1.5">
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
                              'h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full transition-transform hover:scale-125 cursor-default',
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

      {/* Mobile Daily Goal Widget: placed underneath Backlog Burn-Down as 3rd-last widget above Weak Spots & Exam Countdown */}
      <div data-testid="mobile-bottom-daily-goal" className="sm:hidden">
        <DailyGoalWidget
          cardsCoveredToday={todayCovered}
          totalDue={reviewStats.totalDue}
        />
      </div>

      {/* -------------------------------------------------------------------------------------- */}
      {/* 3. WEAK SPOTS & EXAM COUNTDOWN (BOTTOM OF HOMESCREEN, 50/50 ROW, STACKED ON MOBILE)   */}
      {/* -------------------------------------------------------------------------------------- */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 items-stretch pt-1">
        <WeakSpotsNudgeWidget
          cards={allCards}
          scopeLabel="All Decks"
          onOpenWeakSpots={onOpenWeakSpots}
          onStartWeakSpotsSession={(weakCards) => {
            if (onStudyWeakSpots) {
              const targetDeckId = displayedDecks[0]?.id || decks[0]?.id || 'default';
              onStudyWeakSpots(weakCards, targetDeckId);
            } else if (onOpenWeakSpots) {
              onOpenWeakSpots();
            } else if (onStartSprint) {
              onStartSprint(weakCards.length);
            } else {
              onOpenGlobalSRS('learned');
            }
          }}
        />

        {upcomingExams.length > 0 ? (
          <section
            data-testid="exam-countdown-widget"
            className="menu-item-interactive glass-panel relative overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 sm:p-6 shadow-card flex flex-col justify-between space-y-3 h-full"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--border-subtle)] to-transparent" />

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AnimatedMenuIcon icon={GraduationCap} type="learn" className="h-4 w-4 text-amber-400 shrink-0" />
                <h3 className="font-sans text-sm font-bold tracking-tight text-[var(--text-primary)]">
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
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-sans text-xs font-bold text-[var(--text-primary)] truncate">
                        {metrics.config.examName || folder.name}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0 tabular-nums">
                        {metrics.isPast ? 'Exam Past' : `${metrics.daysRemaining}d left`}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums shrink-0">
                      {metrics.coveragePercent}% cov · ~{metrics.requiredDailyPace}/day
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectFolder(folder.id);
                        onOpenDeck(`folder:${folder.id}`, 'review');
                      }}
                      className="menu-item-interactive btn-primary min-h-[44px] sm:min-h-[28px] px-3 sm:px-2.5 py-1 text-[10px] font-mono font-bold rounded-full flex items-center gap-1 cursor-pointer"
                    >
                      <AnimatedMenuIcon icon={Sparkles} type="sparkles" className="h-3 w-3 shrink-0" />
                      <span>Study for Exam</span>
                    </button>
                    <button
                      type="button"
                      data-testid="exam-cram-btn"
                      onClick={() => setCramExamMetrics(metrics)}
                      className="menu-item-interactive btn-secondary min-h-[44px] sm:min-h-[28px] px-3 sm:px-2.5 py-1 text-[10px] font-mono font-bold text-rose-400 bg-rose-500/10 border-rose-500/30 hover:bg-rose-500/20 rounded-full flex items-center gap-1 cursor-pointer"
                      title="High-intensity drill over weak spots and practice test misses"
                    >
                      <AnimatedMenuIcon icon={Target} type="target" className="h-3 w-3 shrink-0" />
                      <span>Cram Drill</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExamModalFolder(folder)}
                      className="menu-item-interactive min-h-[44px] sm:min-h-0 inline-flex items-center px-3 sm:px-2.5 py-1 rounded-full border border-[var(--border-subtle)] hover:border-[var(--accent)]/40 bg-white/[0.03] text-[10px] font-mono font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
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
                className="min-h-[44px] sm:min-h-0 inline-flex items-center font-bold text-[var(--accent)] hover:underline cursor-pointer"
              >
                Configure Exams -&gt;
              </button>
            </div>
          </section>
        ) : (
          <section
            data-testid="exam-countdown-widget"
            className="menu-item-interactive glass-panel relative overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 sm:p-6 shadow-card flex flex-col justify-between gap-3 h-full"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--border-subtle)] to-transparent" />
            <div className="flex items-start gap-3 min-w-0">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/15 text-amber-400 shrink-0">
                <AnimatedMenuIcon icon={GraduationCap} type="learn" className="h-4 w-4" />
              </div>
              <div className="min-w-0 space-y-1 flex-1">
                <h3 className="font-sans text-sm font-bold tracking-tight text-[var(--text-primary)] truncate">
                  Exam Countdown &amp; Priority Target
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-snug">
                  No exam date set. Lock in a date to calculate daily pace.
                </p>
              </div>
            </div>
            <div className="pt-2 flex items-center justify-end">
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
                className="menu-item-interactive btn-primary min-h-[44px] px-5 py-2 text-xs font-mono font-bold rounded-full flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <AnimatedMenuIcon icon={Calendar} type="calendar" className="h-3.5 w-3.5" />
                <span>Set Date</span>
              </button>
            </div>
          </section>
        )}
      </div>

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
          onLaunchSpeedrun={onStartExamSpeedrun}
        />
      )}

      {/* Vacation / Backlog Planner Modal */}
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
