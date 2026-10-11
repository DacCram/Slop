import { useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  CalendarCheck,
  FileUp,
  Flame,
  Folder as FolderIcon,
  Layers,
  LayoutGrid,
  Settings2,
  Sparkles,
  Table2,
  X,
} from 'lucide-react';
import type { AppData, Deck, StudyMode } from '../types';
import { getDeckCounts, getQueueCounts } from '../lib/counts';
import { srsToday } from '../lib/date';
import { calculateStreak } from '../lib/stats';
import { CountBadges } from '../components/CountBadges';
import { FOLDER_COLORS } from '../components/FolderModal';
import { cx } from '../lib/util';

interface LibraryViewProps {
  data: AppData;
  activeFolderId?: string | null;
  onOpen: (deckId: string, mode: StudyMode) => void;
  onSelectFolder?: (folderId: string | null) => void;
  onImport: () => void;
  onSettings: (deckId: string) => void;
  onOpenStudyOptions?: (deck: Deck) => void;
}

const streak = (days: Record<string, number>): number => calculateStreak(days);

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Burning the midnight oil';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function LibraryView({ data, activeFolderId, onOpen, onSelectFolder, onImport, onSettings, onOpenStudyOptions }: LibraryViewProps) {
  const now = Date.now();
  const folders = data.folders ?? [];

  const activeFolder = useMemo(() => {
    return activeFolderId ? folders.find((f) => f.id === activeFolderId) : null;
  }, [folders, activeFolderId]);

  const filteredDecks = useMemo(() => {
    if (!activeFolderId) return data.decks;
    return data.decks.filter((d) => d.folderId === activeFolderId);
  }, [data.decks, activeFolderId]);

  const queueCounts = useMemo(() => {
    return getQueueCounts(filteredDecks, folders, now);
  }, [filteredDecks, folders, now]);

  const rows = useMemo(
    () =>
      filteredDecks.map((d) => {
        const parentFolder = folders.find((f) => f.id === d.folderId);
        return { deck: d, counts: getDeckCounts(d, { folder: parentFolder, allDecksInFolder: data.decks, now }) };
      }),
    [filteredDecks, folders, data.decks, now],
  );

  const totals = {
    due: queueCounts.totalDue,
    cards: queueCounts.total,
  };
  const today = data.stats.days[srsToday()] ?? 0;
  const s = streak(data.stats.days);

  const getColorClass = (colorKey?: string) => {
    return FOLDER_COLORS.find((c) => c.key === colorKey) || FOLDER_COLORS[0];
  };

  return (
    <div className="mx-auto w-full max-w-6xl pb-16">
      {/* Active Folder Filter Banner */}
      {activeFolder && (
        <div className="mb-6 flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-subtle)] text-[var(--accent-primary)] border border-[var(--accent-primary)]/20 shadow-xs">
              <FolderIcon className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Filtered Course
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  · {filteredDecks.length} study sets
                </span>
              </div>
              <h2 className="font-sans text-lg font-bold text-[var(--text-primary)]">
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
            onClick={() => onSelectFolder?.(null)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100/80 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-white transition-colors"
          >
            <X className="h-3.5 w-3.5" />
            <span>Show all</span>
          </button>
        </div>
      )}

      {/* Hero Header with Modern Sans-Serif typography */}
      <div className="mb-8 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-semibold text-[var(--accent-primary)]">{greeting()} 👋</p>
          <h1 className="font-sans mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl text-slate-900 dark:text-white">
            {activeFolder ? activeFolder.name : 'Your Library'}
          </h1>
          <p className="mt-2 text-slate-500 dark:text-slate-400 text-sm">
            {totals.due > 0 ? `${totals.due} card${totals.due === 1 ? '' : 's'} ready to study today.` : 'You are all caught up. 🎉'}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <StatTile icon={<Flame className="h-5 w-5 text-orange-500" />} value={s} label="day streak" />
          <StatTile icon={<CalendarCheck className="h-5 w-5 text-emerald-500" />} value={today} label="reviewed today" />
          <StatTile icon={<Layers className="h-5 w-5 text-[var(--accent-primary)]" />} value={totals.cards} label="total cards" />
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(({ deck, counts }, i) => {
          const due = counts.new + counts.learning + counts.review;
          const learnedPct = counts.total ? Math.round((counts.learned / counts.total) * 100) : 0;
          const maturePct = counts.total ? Math.round((counts.mature / counts.total) * 100) : 0;
          const parentFolder = folders.find((f) => f.id === deck.folderId);
          const folderColor = parentFolder ? getColorClass(parentFolder.color) : null;

          return (
            <motion.div
              key={deck.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
              onClick={() => (onOpenStudyOptions ? onOpenStudyOptions(deck) : onOpen(deck.id, 'review'))}
              className="panel group flex flex-col p-5 cursor-pointer transition-all duration-200 hover:-translate-y-1 hover:border-slate-400/80 hover:shadow-xl dark:hover:border-zinc-700/80"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-md shadow-[var(--accent-glow)]">
                  <Layers className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-sans line-clamp-2 text-left text-lg font-bold leading-tight group-hover:text-[var(--accent-primary)] text-slate-900 dark:text-zinc-100 transition">
                    {deck.name}
                  </h3>
                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {counts.total} cards
                    </span>
                    {parentFolder && (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectFolder?.(parentFolder.id);
                        }}
                        className={cx(
                          'rounded-full px-2 py-0.2 text-[10px] font-bold uppercase tracking-wider',
                          folderColor
                            ? cx(folderColor.text, 'bg-opacity-15')
                            : 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]',
                        )}
                      >
                        {parentFolder.name}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  className="icon-btn -mr-2 -mt-1 !h-9 !w-9"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSettings(deck.id);
                  }}
                  aria-label="Deck settings"
                >
                  <Settings2 className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4">
                <CountBadges newCount={counts.new} learning={counts.learning} review={counts.review} size="sm" />
              </div>

              <div className="mt-4">
                <div className="flex justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span>{learnedPct}% learned</span>
                  <span>{maturePct}% mature</span>
                </div>
                <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-white/[0.06]">
                  <div className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent-subtle)]" style={{ width: `${learnedPct}%` }} />
                  <div className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent-primary)]" style={{ width: `${maturePct}%` }} />
                </div>
              </div>

              <div className="mt-5 flex items-center gap-2">
                <button
                  className="flex-1 py-2.5 px-3 rounded-xl text-xs font-semibold transition-all duration-150 bg-zinc-200 hover:bg-zinc-100 active:bg-zinc-300 text-zinc-900 shadow-sm border border-zinc-300/40 flex items-center justify-center gap-2"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onOpenStudyOptions) onOpenStudyOptions(deck);
                    else onOpen(deck.id, 'review');
                  }}
                >
                  <Brain className="h-4 w-4" />
                  <span>{due > 0 ? `Study ${due}` : 'Study'}</span>
                </button>
                <button
                  className="icon-btn border border-slate-200 dark:border-white/10"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(deck.id, 'flashcards');
                  }}
                  title="Flashcards"
                  aria-label="Flashcards"
                >
                  <BookOpen className="h-4 w-4" />
                </button>
                <button
                  className="icon-btn border border-slate-200 dark:border-white/10"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(deck.id, 'match');
                  }}
                  title="Match"
                  aria-label="Match"
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
                <button
                  className="icon-btn border border-slate-200 dark:border-white/10"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(deck.id, 'browse');
                  }}
                  title="Browse cards"
                  aria-label="Browse cards"
                >
                  <Table2 className="h-4 w-4" />
                </button>
              </div>
            </motion.div>
          );
        })}

        <motion.button
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: rows.length * 0.04 }}
          onClick={onImport}
          className="group flex min-h-[15rem] flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-[var(--border-subtle)] p-6 text-center transition hover:border-[var(--accent-primary)] hover:bg-[var(--accent-subtle)]"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bg-surface)] text-[var(--text-muted)] transition group-hover:scale-110 group-hover:bg-[var(--accent-primary)] group-hover:text-[var(--accent-foreground)]">
            <FileUp className="h-7 w-7" />
          </div>
          <div>
            <p className="font-sans font-bold text-slate-900 dark:text-white">Import a Study Set</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Drop a Gemini Notebook CSV anywhere, or click here</p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-primary)]">
            <Sparkles className="h-3.5 w-3.5" /> Instant preview
          </span>
        </motion.button>
      </div>
    </div>
  );
}

function StatTile({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  return (
    <div className="panel min-w-[6.5rem] px-4 py-3">
      <div className="flex items-center gap-2">
        {icon}
        <span className="font-sans text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">{value}</span>
      </div>
      <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</p>
    </div>
  );
}
