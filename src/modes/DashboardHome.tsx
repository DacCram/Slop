import { useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileUp,
  Flame,
  Folder as FolderIcon,
  FolderPlus,
  Info,
  LayoutGrid,
  Plus,
  RotateCw,
  Settings2,
  Sparkles,
  Table2,
  X,
} from 'lucide-react';
import type { Deck, Folder, StudyMode } from '../types';
import { deckCounts } from '../lib/sm2';
import { getFolderColor } from '../components/FolderModal';
import { cx } from '../lib/util';
import { addDays, srsToday } from '../lib/date';

interface DashboardHomeProps {
  decks: Deck[];
  folders: Folder[];
  activeFolderId: string | null;
  statsDays?: Record<string, number>;
  onOpenDeck: (deckId: string, mode: StudyMode) => void;
  onOpenGlobalSRS: () => void;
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

  const activeFolder = useMemo(() => {
    return activeFolderId ? folders.find((f) => f.id === activeFolderId) : null;
  }, [folders, activeFolderId]);

  // Filter decks if a course folder is actively selected
  const displayedDecks = useMemo(() => {
    if (!activeFolderId) return decks;
    return decks.filter((d) => d.folderId === activeFolderId);
  }, [decks, activeFolderId]);

  // Aggregate SM-2 review counts across displayed decks
  const reviewStats = useMemo(() => {
    let newCount = 0;
    let learningCount = 0;
    let reviewCount = 0;
    let totalCards = 0;
    let totalMature = 0;
    const coursesWithDue = new Set<string>();

    for (const d of displayedDecks) {
      const c = deckCounts(d, now);
      newCount += c.new;
      learningCount += c.learning;
      reviewCount += c.review;
      totalCards += c.total;
      totalMature += c.mature;
      if (c.new + c.learning + c.review > 0 && d.folderId) {
        coursesWithDue.add(d.folderId);
      }
    }

    const totalDue = newCount + learningCount + reviewCount;
    const coursesCount = Math.max(1, coursesWithDue.size);
    const retentionRate = totalCards > 0 ? Math.round((totalMature / totalCards) * 100) : 0;

    return {
      newCount,
      learningCount,
      reviewCount,
      totalDue,
      coursesCount,
      totalCards,
      totalMature,
      retentionRate,
    };
  }, [displayedDecks, now]);

  // Estimated time based on ~8 seconds per active card review
  const estimatedTimeStr = useMemo(() => {
    if (reviewStats.totalDue === 0) return '0 min';
    const totalSecs = reviewStats.totalDue * 8;
    if (totalSecs < 60) return '< 1 min';
    const mins = Math.max(1, Math.round(totalSecs / 60));
    return `about ${mins} min`;
  }, [reviewStats.totalDue]);

  // 7-day SRS queue forecast (pure lightweight SVG/HTML bars, zero dependencies)
  const forecast = useMemo(() => {
    const days: { dateStr: string; label: string; count: number; isToday: boolean }[] = [];

    for (let i = 0; i < 7; i++) {
      const dStr = addDays(todayKey, i);
      let count = 0;

      if (i === 0) {
        count = reviewStats.totalDue;
      } else {
        // Sum cards due on this future date across displayed decks
        for (const deck of displayedDecks) {
          for (const card of deck.cards) {
            if (card.state === 'review' && card.dueDate === dStr) {
              count++;
            }
          }
        }
      }

      const [y, m, d] = dStr.split('-').map(Number);
      const dateObj = new Date(y, (m || 1) - 1, d || 1);
      const label = i === 0 ? 'Today' : dateObj.toLocaleDateString('en-US', { weekday: 'short' });

      days.push({
        dateStr: dStr,
        label,
        count,
        isToday: i === 0,
      });
    }

    const maxCount = Math.max(1, ...days.map((d) => d.count));
    const totalScheduled = days.reduce((sum, d) => sum + d.count, 0);
    return { days, maxCount, totalScheduled };
  }, [displayedDecks, todayKey, reviewStats.totalDue]);

  return (
    <div className="mx-auto w-full max-w-7xl 2xl:max-w-[1500px] space-y-10 pb-16">
      {/* Active Folder Filter Banner (if selected from sidebar) */}
      {activeFolder && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 backdrop-blur-md"
        >
          <div className="flex items-center gap-3">
            {(() => {
              const color = getFolderColor(activeFolder.color);
              return (
                <span
                  className={cx(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border shadow-2xs',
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
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Filtered Course
                </span>
                <span className="text-xs text-[var(--text-muted)] font-mono">
                  · {displayedDecks.length} study sets
                </span>
              </div>
              <h2 className="font-sans text-xl font-bold text-[var(--text-primary)]">
                {activeFolder.name}
              </h2>
              {activeFolder.description && (
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {activeFolder.description}
                </p>
              )}
            </div>
          </div>

          <button
            onClick={() => onSelectFolder(null)}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/80 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 px-3.5 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-white transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
          >
            <X className="h-3.5 w-3.5" />
            <span>Show all courses</span>
          </button>
        </motion.div>
      )}

      {/* -------------------------------------------------------------------------------------- */}
      {/* Shelf 1: "Due for Review Today" (SRS Priority Hero) */}
      {/* -------------------------------------------------------------------------------------- */}
      <section className="space-y-4">
        {/* Shelf Header: SM-2 Tooltip + Real-time Reviewed Counter (No redundancy with 97) */}
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="font-sans text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Due for Review Today
            </h2>
            <div className="relative group/sm2 inline-flex items-center">
              <span
                tabIndex={0}
                className="cursor-help rounded-md bg-[var(--accent-subtle)] px-2 py-0.5 text-xs font-bold text-[var(--accent-primary)] border border-[var(--accent-primary)]/20 font-mono flex items-center gap-1 focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                title="Scheduling algorithm: SuperMemo 2 (SM-2)"
              >
                SM-2
                <Info className="h-3 w-3 opacity-70" />
              </span>
              <div className="pointer-events-none absolute left-0 bottom-full mb-1.5 hidden w-72 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-muted)] shadow-xl group-hover/sm2:block group-focus-within/sm2:block z-30 leading-relaxed">
                <span className="font-bold text-[var(--text-primary)] block mb-0.5">
                  SuperMemo 2 (SM-2) Scheduling
                </span>
                Spaces your flashcard reviews exponentially based on recall ease factors and repetition intervals.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono text-[var(--text-muted)]">
            <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2.5 py-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              <span>Reviewed today: <strong className="text-[var(--text-primary)]">{todayReviewed}</strong> cards</span>
            </div>
          </div>
        </div>

        {/* Hero Card */}
        {reviewStats.totalDue > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 shadow-sm backdrop-blur-xl space-y-6"
          >
            {/* Ambient corner glow */}
            <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-[var(--accent-glow)] opacity-20 blur-3xl" />

            {/* Top row: Hero Title & Start Button with Estimated Time */}
            <div className="relative flex flex-col md:flex-row md:items-start md:justify-between gap-6">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-500/10 text-amber-500 border border-amber-500/20">
                    <Flame className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--accent-primary)] font-mono">
                    Daily SRS Review Queue
                  </span>
                </div>

                <h3 className="font-sans text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  {reviewStats.totalDue} cards due today{' '}
                  <span className="font-sans font-medium text-slate-500 dark:text-zinc-400 text-xl sm:text-2xl">
                    across {reviewStats.coursesCount} course{reviewStats.coursesCount === 1 ? '' : 's'}
                  </span>
                </h3>

                <p className="text-sm text-slate-600 dark:text-zinc-300 max-w-xl leading-relaxed">
                  Keep your memory retention active. Smarter repetitions mean faster recall and stronger long-term retention.
                </p>
              </div>

              {/* Start Button + Estimated Time next to it */}
              <div className="flex flex-col sm:flex-row md:flex-col items-stretch md:items-end gap-2.5 shrink-0">
                <button
                  onClick={onOpenGlobalSRS}
                  className="px-6 py-3.5 rounded-xl font-bold text-sm transition-all duration-150 bg-zinc-200 hover:bg-zinc-100 active:bg-zinc-300 text-zinc-900 shadow-sm border border-zinc-300/40 flex items-center justify-center gap-2.5 tracking-wide focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] cursor-pointer"
                >
                  <Brain className="h-5 w-5" />
                  <span>Start Daily SRS Review</span>
                </button>

                <div className="flex items-center justify-center md:justify-end gap-1.5 text-xs text-[var(--text-muted)] font-mono">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  <span>Est. finish time: <strong className="text-[var(--text-primary)]">{estimatedTimeStr}</strong></span>
                </div>
              </div>
            </div>

            {/* Stat Blocks (New / Learn / Due): Large, Distinct Shapes & Icons, Clear Labels */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2 border-t border-[var(--border-subtle)]">
              {/* Stat Block 1: New Cards */}
              <div className="flex items-center justify-between rounded-xl border border-sky-500/25 bg-sky-500/10 p-3.5 transition hover:border-sky-500/40">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    {/* Distinct Shape: Diamond ◆ */}
                    <span className="text-[10px] text-sky-400 font-mono">◆</span>
                    <span className="text-xs font-bold text-sky-300 uppercase tracking-wide">
                      New Cards
                    </span>
                  </div>
                  <div className="text-2xl font-black font-mono text-sky-400 tabular-nums">
                    {reviewStats.newCount}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">Unseen & ready to learn</p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/30">
                  <Sparkles className="h-5 w-5" />
                </div>
              </div>

              {/* Stat Block 2: Learning Cards */}
              <div className="flex items-center justify-between rounded-xl border border-amber-500/25 bg-amber-500/10 p-3.5 transition hover:border-amber-500/40">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    {/* Distinct Shape: Circle ● */}
                    <span className="text-[10px] text-amber-400 font-mono">●</span>
                    <span className="text-xs font-bold text-amber-300 uppercase tracking-wide">
                      Learning
                    </span>
                  </div>
                  <div className="text-2xl font-black font-mono text-amber-400 tabular-nums">
                    {reviewStats.learningCount}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">Short-term interval steps</p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
                  <RotateCw className="h-5 w-5" />
                </div>
              </div>

              {/* Stat Block 3: Due Cards */}
              <div className="flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 transition hover:border-emerald-500/40">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    {/* Distinct Shape: Square ■ */}
                    <span className="text-[10px] text-emerald-400 font-mono">■</span>
                    <span className="text-xs font-bold text-emerald-300 uppercase tracking-wide">
                      Due Review
                    </span>
                  </div>
                  <div className="text-2xl font-black font-mono text-emerald-400 tabular-nums">
                    {reviewStats.reviewCount}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">Spaced memory retention</p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  <CalendarCheck className="h-5 w-5" />
                </div>
              </div>
            </div>

            {/* Lightweight 7-Day Review Forecast Bar Chart Widget */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <CalendarCheck className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span className="font-bold text-[var(--text-primary)]">
                    7-Day Review Forecast
                  </span>
                </div>
                <span className="font-mono text-[var(--text-muted)]">
                  {forecast.totalScheduled} cards scheduled this week
                </span>
              </div>

              {/* Forecast Bars Grid */}
              <div className="grid grid-cols-7 gap-2 items-end h-20 pt-2 border-b border-[var(--border-subtle)]/40 pb-2">
                {forecast.days.map((d) => {
                  const heightPct = forecast.maxCount > 0 ? Math.max(8, Math.round((d.count / forecast.maxCount) * 100)) : 8;
                  return (
                    <div
                      key={d.dateStr}
                      className="flex flex-col items-center justify-end h-full gap-1.5 group/bar"
                      title={`${d.label} (${d.dateStr}): ${d.count} cards scheduled`}
                    >
                      <span className="text-[11px] font-mono font-bold text-[var(--text-primary)] tabular-nums">
                        {d.count}
                      </span>
                      <div className="w-full max-w-[28px] h-12 flex items-end">
                        <div
                          style={{ height: `${heightPct}%` }}
                          className={cx(
                            'w-full rounded-md transition-all duration-300',
                            d.isToday
                              ? 'bg-[var(--accent-primary)] shadow-sm shadow-[var(--accent-glow)]'
                              : d.count > 0
                              ? 'bg-slate-300 dark:bg-white/20 group-hover/bar:bg-[var(--accent-primary)]/70'
                              : 'bg-slate-200 dark:bg-white/5',
                          )}
                        />
                      </div>
                      <span
                        className={cx(
                          'text-[10px] font-mono font-semibold',
                          d.isToday ? 'text-[var(--accent-primary)] font-bold' : 'text-[var(--text-muted)]',
                        )}
                      >
                        {d.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </motion.div>
        ) : (
          <div className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white/70 p-6 shadow-xs dark:border-white/[0.08] dark:bg-[var(--bg-surface)]">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-sans text-base font-bold text-slate-900 dark:text-white">
                  You are all caught up for today!
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-300 mt-0.5">
                  0 cards scheduled for review right now. Practice casual flashcards or try the Match game to stay sharp.
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* -------------------------------------------------------------------------------------- */}
      {/* Shelf 2: "Courses & Folders" Shelf */}
      {/* -------------------------------------------------------------------------------------- */}
      {!activeFolderId && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="font-sans text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                Courses & Folders
              </h2>
              <span className="text-xs text-slate-600 dark:text-zinc-300 font-mono">
                ({folders.length})
              </span>
            </div>
            <button
              onClick={onNewFolder}
              className="btn-secondary !py-1.5 !px-3 text-xs font-semibold flex items-center gap-1.5 rounded-xl focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>Add Course</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {folders.map((folder) => {
              const color = getFolderColor(folder.color);
              const folderDecks = decks.filter((d) => d.folderId === folder.id);
              const totalCards = folderDecks.reduce((sum, d) => sum + d.cards.length, 0);

              // Calculate due counts & mature retention across this folder
              let folderDue = 0;
              let matureCount = 0;
              for (const d of folderDecks) {
                const c = deckCounts(d, now);
                folderDue += c.new + c.learning + c.review;
                matureCount += c.mature;
              }
              const maturePct = totalCards ? Math.round((matureCount / totalCards) * 100) : 0;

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
                  className="panel group cursor-pointer p-5 transition-all duration-200 hover:-translate-y-1 hover:border-[var(--accent-primary)]/40 hover:shadow-lg dark:hover:border-white/[0.14] rounded-2xl relative overflow-hidden min-h-[195px] flex flex-col justify-between focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] outline-none"
                >
                  <div>
                    {/* Header: Course Icon, Name, Count & Due Badge */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={cx(
                            'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border shadow-2xs',
                            color.text,
                            color.border,
                            color.bgSubtle,
                          )}
                        >
                          <FolderIcon className="h-5 w-5 fill-current/20" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="font-sans text-base font-bold text-slate-900 dark:text-white truncate group-hover:text-[var(--accent-primary)] transition">
                            {folder.name}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-zinc-300 mt-0.5 font-mono">
                            {folderDecks.length} deck{folderDecks.length === 1 ? '' : 's'} · {totalCards} cards
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-slate-400 dark:text-zinc-500 group-hover:translate-x-1 group-hover:text-[var(--accent-primary)] transition-all shrink-0 mt-1" />
                    </div>

                    {/* Due Badge row */}
                    <div className="mt-2.5 flex items-center gap-2">
                      {folderDue > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 text-[11px] font-bold font-mono text-amber-400">
                          <Flame className="h-3 w-3" />
                          {folderDue} due
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 text-[11px] font-bold font-mono text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          Caught up
                        </span>
                      )}
                    </div>

                    {/* Fallback line when description is empty so cards have normalized height */}
                    <p className="text-xs text-slate-500 dark:text-zinc-300 line-clamp-2 mt-2 min-h-[2rem]">
                      {folder.description || 'Study decks and terms organized for this course.'}
                    </p>
                  </div>

                  {/* Clean Mini Progress Bar with 'Learned' label + Empty Track at 0% */}
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
                    <div className="flex items-center justify-between text-xs">
                      <div
                        className="flex items-center gap-1 text-slate-600 dark:text-zinc-300 font-medium cursor-help"
                        title="Learned cards have an interval over 21 days (SM-2 mature threshold)"
                      >
                        <span>Learned</span>
                        <Info className="h-3 w-3 opacity-60" />
                      </div>
                      <span className="font-bold font-mono text-slate-700 dark:text-zinc-200">
                        {maturePct === 0 ? 'Not started' : `${maturePct}%`}
                      </span>
                    </div>
                    <div className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/[0.06]">
                      {maturePct > 0 && (
                        <div
                          className={cx('h-full rounded-full transition-all duration-500', color.bg)}
                          style={{ width: `${maturePct}%` }}
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Dashed placeholder tile if no folders exist */}
            {folders.length === 0 && (
              <button
                onClick={onNewFolder}
                className="col-span-full flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 p-6 text-center text-slate-400 transition hover:border-[var(--accent-primary)]/40 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-primary)] dark:border-white/[0.08] dark:hover:border-[var(--accent-primary)]/40 dark:hover:bg-white/[0.02] dark:hover:text-[var(--accent-primary)] focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-white/[0.04]">
                  <FolderPlus className="h-5 w-5" />
                </div>
                <p className="text-xs font-bold text-slate-600 dark:text-zinc-300">
                  Create your first course folder
                </p>
              </button>
            )}
          </div>
        </section>
      )}

      {/* -------------------------------------------------------------------------------------- */}
      {/* Shelf 3: "Recent Study Sets" Shelf */}
      {/* -------------------------------------------------------------------------------------- */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="font-sans text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {activeFolder ? `${activeFolder.name} Sets` : 'Recent Study Sets'}
            </h2>
            <span className="text-xs text-slate-600 dark:text-zinc-300 font-mono">
              ({displayedDecks.length})
            </span>
          </div>
          <button
            onClick={onImport}
            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:opacity-85 transition rounded-lg p-1 focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Import CSV</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {displayedDecks.map((deck) => {
            const counts = deckCounts(deck, now);
            const due = counts.new + counts.learning + counts.review;
            const parentFolder = folders.find((f) => f.id === deck.folderId);
            const folderColor = parentFolder ? getFolderColor(parentFolder.color) : null;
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
                className="panel group relative flex flex-col justify-between p-5 cursor-pointer transition-all duration-200 hover:-translate-y-1 hover:border-slate-400/80 hover:shadow-xl dark:hover:border-zinc-700/80 rounded-2xl focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] outline-none"
              >
                <div>
                  {/* Header row: Card count badge & Course Folder tag */}
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="rounded-full bg-slate-100 dark:bg-white/[0.06] px-2.5 py-0.5 text-xs font-bold text-slate-700 dark:text-zinc-200 font-mono">
                        {counts.total} cards
                      </span>

                      {parentFolder && folderColor ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectFolder(parentFolder.id);
                          }}
                          className={cx(
                            'rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider transition hover:opacity-85 flex items-center gap-1 border',
                            folderColor.text,
                            folderColor.border,
                            folderColor.bgSubtle,
                          )}
                        >
                          <FolderIcon className="h-2.5 w-2.5 fill-current/20" />
                          <span>{parentFolder.name}</span>
                        </button>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onAssignFolder(deck);
                          }}
                          className="rounded-full bg-slate-100 dark:bg-white/[0.04] px-2 py-0.5 text-[11px] text-slate-500 hover:text-[var(--accent-primary)] transition"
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
                      className="icon-btn !h-7 !w-7 opacity-50 group-hover:opacity-100 transition focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                      title="Deck Settings"
                      aria-label="Deck settings"
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Title & Truncated Description */}
                  <div className="min-w-0 flex-1 my-1">
                    <h3 className="font-sans text-base sm:text-lg font-bold text-left line-clamp-2 leading-snug group-hover:text-[var(--accent-primary)] transition text-slate-900 dark:text-zinc-100">
                      {deck.name}
                    </h3>
                    {deck.description && (
                      <p className="mt-1 text-xs text-slate-500 dark:text-zinc-300 line-clamp-1 truncate">
                        {deck.description}
                      </p>
                    )}
                  </div>

                  {/* Mini Scannable Progress Cue */}
                  <div className="mt-3 flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                    <span>{maturePct > 0 ? `${maturePct}% mastered` : 'New deck'}</span>
                    <div className="w-16 h-1.5 rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                      {maturePct > 0 && (
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${maturePct}%` }}
                        />
                      )}
                    </div>
                  </div>

                  {/* SM-2 Status Badges */}
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-white/[0.06]">
                    <div className="flex items-center gap-3 text-xs font-mono font-medium">
                      <span className="flex items-center gap-1 text-sky-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                        {counts.new} New
                      </span>
                      <span className="flex items-center gap-1 text-amber-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                        {counts.learning} Learn
                      </span>
                      <span className="flex items-center gap-1 text-emerald-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        {counts.review} Due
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
                    className="flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all duration-150 bg-zinc-200 hover:bg-zinc-100 active:bg-zinc-300 text-zinc-900 shadow-sm border border-zinc-300/40 flex items-center justify-center gap-2 focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                  >
                    <Brain className="h-3.5 w-3.5" />
                    <span>{due > 0 ? `Study ${due} cards` : 'Study set'}</span>
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDeck(deck.id, 'flashcards');
                    }}
                    className="icon-btn !h-8 !w-8 border border-slate-200 dark:border-white/[0.08] focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                    title="Casual Flipcards (Space to flip)"
                    aria-label="Casual Flipcards"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDeck(deck.id, 'match');
                    }}
                    className="icon-btn !h-8 !w-8 border border-slate-200 dark:border-white/[0.08] focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                    title="Match Scatter Game"
                    aria-label="Match Scatter Game"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDeck(deck.id, 'browse');
                    }}
                    className="icon-btn !h-8 !w-8 border border-slate-200 dark:border-white/[0.08] focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                    title="Browse & Edit Cards"
                    aria-label="Browse & Edit Cards"
                  >
                    <Table2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}

          {/* Compact "+ Drop CSV to Add Deck" Card */}
          <button
            onClick={onImport}
            className="group flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[var(--border-subtle)] p-6 text-center transition hover:border-[var(--accent-primary)] hover:bg-[var(--accent-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-[var(--text-muted)] transition group-hover:scale-110 group-hover:bg-[var(--accent-primary)] group-hover:text-[var(--accent-foreground)]">
              <FileUp className="h-6 w-6" />
            </div>
            <div>
              <p className="font-sans font-bold text-sm text-[var(--text-primary)]">
                + Drop CSV to Add Deck
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Gemini Notebook 2-column format
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-primary)]">
              <Sparkles className="h-3 w-3" /> One-drop import
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
