import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpDown,
  BookOpen,
  Brain,
  CalendarCheck,
  FileUp,
  Flame,
  Folder as FolderIcon,
  GripVertical,
  Layers,
  LayoutGrid,
  Search,
  Settings2,
  Sparkles,
  Table2,
  X,
} from 'lucide-react';
import type { AppData, Deck, StudyMode } from '../types';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { getDeckCounts, getQueueCounts } from '../lib/counts';
import { srsToday } from '../lib/date';
import { calculateStreak } from '../lib/stats';
import { COURSE_COLORS, getCourseColor } from '../lib/courseColors';
import { CountBadges } from '../components/CountBadges';
import { ExamReadinessBadge } from '../components/ExamReadinessBadge';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { cx } from '../lib/util';

interface LibraryViewProps {
  data: AppData;
  activeFolderId?: string | null;
  onOpen: (deckId: string, mode: StudyMode) => void;
  onSelectFolder?: (folderId: string | null) => void;
  onImport: () => void;
  onSettings: (deckId: string) => void;
  onOpenStudyOptions?: (deck: Deck) => void;
  onOpenWeakSpots?: () => void;
}

const streak = (days: Record<string, number>): number => calculateStreak(days);

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Burning the midnight oil';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Deterministically generates subtle gradient covers for decks
 * using the non-state course accent palette (terracotta, plum, rose, violet, walnut, teal, graphite).
 * Strictly avoids SRS state colours (sapphire blue, russet amber, forest sage).
 */
function getDeckCoverStyle(deckId: string) {
  let hash = 0;
  for (let i = 0; i < deckId.length; i++) {
    hash = (hash << 5) - hash + deckId.charCodeAt(i);
    hash |= 0;
  }
  const idx1 = Math.abs(hash) % COURSE_COLORS.length;
  const idx2 = (Math.abs(hash >> 3) + 1) % COURSE_COLORS.length;
  const c1 = COURSE_COLORS[idx1];
  const c2 = COURSE_COLORS[idx2];
  return {
    background: `linear-gradient(135deg, ${c1.accent}24 0%, ${c2.accent}12 50%, var(--surface-card) 100%)`,
    accentColor: c1.accent,
    badgeBg: `${c1.accent}18`,
  };
}

export function LibraryView({
  data,
  activeFolderId,
  onOpen,
  onSelectFolder,
  onImport,
  onSettings,
  onOpenStudyOptions,
  onOpenWeakSpots,
}: LibraryViewProps) {
  const store = useStore();
  const toast = useToast();
  const now = Date.now();
  const folders = data.folders ?? [];

  // Search, Sort & Drag State
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'due' | 'name' | 'cards' | 'learned'>('due');
  const [draggingDeckId, setDraggingDeckId] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  const activeFolder = useMemo(() => {
    return activeFolderId ? folders.find((f) => f.id === activeFolderId) : null;
  }, [folders, activeFolderId]);

  // Deck counting
  const allDecks = data.decks;
  const queueCounts = useMemo(() => {
    return getQueueCounts(allDecks, folders, now);
  }, [allDecks, folders, now]);

  // Compute counts per deck
  const deckRows = useMemo(
    () =>
      allDecks.map((d) => {
        const parentFolder = folders.find((f) => f.id === d.folderId);
        return {
          deck: d,
          parentFolder,
          counts: getDeckCounts(d, { folder: parentFolder, allDecksInFolder: allDecks, now }),
        };
      }),
    [allDecks, folders, now],
  );

  // Filter by active folder & search query
  const filteredRows = useMemo(() => {
    return deckRows.filter(({ deck }) => {
      if (activeFolderId && deck.folderId !== activeFolderId) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = deck.name.toLowerCase().includes(q);
        const matchDesc = deck.description?.toLowerCase().includes(q);
        const matchCards = deck.cards.some(
          (c) => c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q),
        );
        return matchName || matchDesc || matchCards;
      }
      return true;
    });
  }, [deckRows, activeFolderId, searchQuery]);

  // Sort rows
  const sortedRows = useMemo(() => {
    const list = [...filteredRows];
    switch (sortBy) {
      case 'due':
        return list.sort((a, b) => {
          const dueA = a.counts.new + a.counts.learning + a.counts.review;
          const dueB = b.counts.new + b.counts.learning + b.counts.review;
          return dueB - dueA;
        });
      case 'name':
        return list.sort((a, b) => a.deck.name.localeCompare(b.deck.name));
      case 'cards':
        return list.sort((a, b) => b.counts.total - a.counts.total);
      case 'learned':
        return list.sort((a, b) => b.counts.learned - a.counts.learned);
      default:
        return list;
    }
  }, [filteredRows, sortBy]);

  const totals = {
    due: queueCounts.totalDue,
    cards: queueCounts.total,
  };
  const today = data.stats.days[srsToday()] ?? 0;
  const s = streak(data.stats.days);

  // Handle Drag & Drop to Folders
  const handleDropOnFolder = (folderId: string | null) => {
    if (!draggingDeckId) return;
    const targetDeck = allDecks.find((d) => d.id === draggingDeckId);
    if (!targetDeck) return;

    store.assignDeckToFolder(draggingDeckId, folderId ?? undefined);
    const folderName = folderId ? folders.find((f) => f.id === folderId)?.name : 'Standalone';
    toast.push(`Moved "${targetDeck.name}" to ${folderName}`, { kind: 'success' });
    setDraggingDeckId(null);
    setDragOverFolderId(null);
  };

  return (
    <div className="mx-auto w-full max-w-6xl pb-16 px-4 sm:px-6">
      {/* 1. Header & Quick Statistics */}
      <div className="mb-6 flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">{greeting()}</p>
          <h1 className="font-sans mt-1 text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
            {activeFolder ? activeFolder.name : 'Study Library'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)]">
            {totals.due > 0 ? `${totals.due} cards ready to study today` : 'All caught up · 0 cards due today'}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <StatTile icon={<Flame className="h-4 w-4 text-orange-500" />} value={`${s}d`} label="streak" />
          <StatTile icon={<CalendarCheck className="h-4 w-4 text-[var(--state-review)]" />} value={`${today}`} label="reviewed today" />
          <StatTile icon={<Layers className="h-4 w-4 text-[var(--accent)]" />} value={`${totals.cards}`} label="total cards" />
        </div>
      </div>

      {/* 2. Folder Navigation & Drag Drop Dropzones */}
      <div className="mb-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 shadow-card">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]/60 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
            <FolderIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Course Folders</span>
            {draggingDeckId && (
              <span className="ml-2 font-mono text-[11px] text-[var(--accent)] animate-pulse">
                Drop card onto a folder to organize
              </span>
            )}
          </div>
          {activeFolder && (
            <button
              onClick={() => onSelectFolder?.(null)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
            >
              <X className="h-3 w-3" />
              <span>Show all sets</span>
            </button>
          )}
        </div>

        <div className="mt-2.5 flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {/* All Sets Pill */}
          <button
            onClick={() => onSelectFolder?.(null)}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              setDragOverFolderId('all');
            }}
            onDragLeave={() => {
              if (dragOverFolderId === 'all') setDragOverFolderId(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              handleDropOnFolder(null);
            }}
            className={cx(
              'inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition shrink-0',
              activeFolderId === null || activeFolderId === undefined
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                : 'border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]',
              dragOverFolderId === 'all' && '!border-[var(--accent)] !bg-[var(--accent-subtle)] ring-2 ring-[var(--accent)]',
            )}
          >
            <span>All Sets</span>
            <span className="font-mono text-[11px] tabular-nums opacity-80">({allDecks.length})</span>
          </button>

          {/* Individual Folder Pills */}
          {folders.map((f) => {
            const fColor = getCourseColor(f.color);
            const count = allDecks.filter((d) => d.folderId === f.id).length;
            const isSelected = activeFolderId === f.id;
            const isDropTarget = dragOverFolderId === f.id;

            return (
              <button
                key={f.id}
                onClick={() => onSelectFolder?.(isSelected ? null : f.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                }}
                onDragEnter={(e) => {
                  e.preventDefault();
                  setDragOverFolderId(f.id);
                }}
                onDragLeave={() => {
                  if (dragOverFolderId === f.id) setDragOverFolderId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropOnFolder(f.id);
                }}
                className={cx(
                  'inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition shrink-0',
                  isSelected
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]',
                  isDropTarget && '!border-[var(--accent)] !bg-[var(--accent-subtle)] ring-2 ring-[var(--accent)]',
                )}
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: fColor.accent }}
                />
                <span>{f.name}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-80">({count})</span>
              </button>
            );
          })}
        </div>

        {/* Selected Course Exam Readiness Banner */}
        {(() => {
          const selectedFolder = folders.find((f) => f.id === activeFolderId);
          if (!selectedFolder?.settings?.examDate) return null;
          const folderCards = allDecks
            .filter((d) => d.folderId === selectedFolder.id)
            .flatMap((d) => d.cards);
          return (
            <ExamReadinessBadge
              folder={selectedFolder}
              cards={folderCards}
              className="mt-4"
            />
          );
        })()}
      </div>

      {/* 3. Search & Sort Controls Toolbar */}
      <div className="mb-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        {/* Search Input */}
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-tertiary)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search study sets or card content..."
            className="input !pl-9.5 !pr-9 !py-2 !text-xs sm:!text-sm min-h-[40px]"
            aria-label="Search study sets"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Sort Selector */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <ArrowUpDown className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
            <span className="hidden sm:inline">Sort:</span>
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="input !w-auto !py-1.5 !px-3 !text-xs min-h-[40px] cursor-pointer"
            aria-label="Sort study sets by"
          >
            <option value="due">Most Due</option>
            <option value="name">Name (A–Z)</option>
            <option value="cards">Total Cards</option>
            <option value="learned">Most Learned</option>
          </select>

          {onOpenWeakSpots && isFeatureEnabled('weakSpots') && (
            <button
              type="button"
              onClick={onOpenWeakSpots}
              className="btn-secondary min-h-[40px] px-3 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 border-amber-500/30 flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-amber-500 shrink-0"
              title="View memory leeches and hardest cards"
            >
              <Flame className="h-4 w-4 text-amber-500" />
              <span className="hidden sm:inline">Weak spots</span>
            </button>
          )}
        </div>
      </div>

      {/* 4. Deck Grid */}
      {sortedRows.length === 0 ? (
        <div className="panel flex flex-col items-center justify-center p-12 text-center">
          <Layers className="h-10 w-10 text-[var(--text-tertiary)] mb-3" />
          <h3 className="font-sans text-base font-bold text-[var(--text-primary)]">
            {searchQuery ? `No decks match "${searchQuery}"` : 'Your library is quiet'}
          </h3>
          <p className="mt-1 text-xs text-[var(--text-secondary)] max-w-sm">
            {searchQuery
              ? 'Try searching for different keywords or clear the filter.'
              : 'Create a deck or paste CSV questions from NotebookLM to begin spaced repetition.'}
          </p>
          {searchQuery ? (
            <button onClick={() => setSearchQuery('')} className="btn-secondary mt-4 !py-1.5 !px-3 text-xs">
              Clear search
            </button>
          ) : (
            <button onClick={onImport} className="btn-primary mt-4 !py-1.5 !px-3 text-xs">
              <FileUp className="h-3.5 w-3.5" /> Import deck
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence>
            {sortedRows.map(({ deck, parentFolder, counts }, i) => {
              const due = counts.new + counts.learning + counts.review;
              const learnedPct = counts.total ? Math.round((counts.learned / counts.total) * 100) : 0;
              const hasProgress = counts.learned > 0 || counts.review > 0 || counts.learning > 0;
              const coverStyle = getDeckCoverStyle(deck.id);
              const folderColor = parentFolder ? getCourseColor(parentFolder.color) : null;
              const isDraggingThis = draggingDeckId === deck.id;

              return (
                <motion.div
                  key={deck.id}
                  layout
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: isDraggingThis ? 0.5 : 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ delay: i * 0.03, duration: 0.2 }}
                  draggable
                  onDragStart={(e: any) => {
                    if (e.dataTransfer) {
                      e.dataTransfer.setData('text/plain', deck.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }
                    setDraggingDeckId(deck.id);
                  }}
                  onDragEnd={() => setDraggingDeckId(null)}
                  onClick={() => (onOpenStudyOptions ? onOpenStudyOptions(deck) : onOpen(deck.id, 'review'))}
                  className={cx(
                    'panel group flex flex-col overflow-hidden cursor-pointer transition-all duration-200 hover:-translate-y-1 hover:shadow-xl select-none',
                    isDraggingThis && 'ring-2 ring-[var(--accent)]',
                  )}
                >
                  {/* Subtle Generated Gradient Cover (Non-State Palette) */}
                  <div
                    className="h-20 w-full relative overflow-hidden border-b border-[var(--border-subtle)]/70 flex items-end justify-between p-3.5"
                    style={{ background: coverStyle.background }}
                  >
                    {/* Top glass light catch */}
                    <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

                    {/* Drag Handle & Icon */}
                    <div className="flex items-center gap-1.5">
                      <div
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)]/40 shadow-xs"
                        style={{ backgroundColor: coverStyle.badgeBg, color: coverStyle.accentColor }}
                        title="Drag to organize into a folder"
                      >
                        <Layers className="h-4 w-4" />
                      </div>
                      <GripVertical className="h-3.5 w-3.5 text-[var(--text-tertiary)] opacity-40 group-hover:opacity-100 transition" />
                    </div>

                    {/* Folder Badge & Settings */}
                    <div className="flex items-center gap-1.5">
                      {parentFolder && (
                        <span
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectFolder?.(parentFolder.id);
                          }}
                          className={cx(
                            'rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider border',
                            folderColor ? cx(folderColor.text, folderColor.border, folderColor.bgSubtle) : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
                          )}
                        >
                          {parentFolder.name}
                        </span>
                      )}
                      <button
                        className="icon-btn !h-7 !w-7 !min-h-[28px] !min-w-[28px] !rounded-lg bg-[var(--surface-card)]/80 hover:bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSettings(deck.id);
                        }}
                        aria-label="Deck settings"
                        title="Deck settings"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="flex-1 p-4 sm:p-5 flex flex-col justify-between">
                    <div>
                      <h3 className="font-serif text-base sm:text-lg font-bold text-[var(--text-primary)] leading-snug line-clamp-2 group-hover:text-[var(--accent)] transition min-h-[2.5rem]">
                        {deck.name}
                      </h3>
                      <p className="mt-1 font-mono text-xs text-[var(--text-tertiary)] tabular-nums truncate line-clamp-1 min-h-[1.125rem]">
                        {deck.description ? deck.description : `${counts.total} cards total`}
                      </p>

                      {/* State Counters */}
                      <div className="mt-3.5">
                        <CountBadges newCount={counts.new} learning={counts.learning} review={counts.review} size="sm" />
                      </div>

                      {/* Clear Progress Bar with Consistent Card Units */}
                      <div className="mt-4 space-y-1.5">
                        <div className="flex justify-between font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                          <span>{hasProgress ? `${counts.learned} of ${counts.total} cards learned` : 'Not started'}</span>
                          <span className="font-semibold">{hasProgress ? `${learnedPct}%` : '0%'}</span>
                        </div>
                        <div className="relative h-1 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                          {hasProgress && (
                            <div
                              className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)] transition-all duration-300"
                              style={{ width: `${learnedPct}%` }}
                            />
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Bottom Action Controls */}
                    <div className="mt-5 flex items-center gap-2 pt-3 border-t border-[var(--border-subtle)]/60">
                      <button
                        className="btn-primary flex-1 !min-h-[38px] !py-1.5 !px-3 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpenStudyOptions) onOpenStudyOptions(deck);
                          else onOpen(deck.id, 'review');
                        }}
                      >
                        <Brain className="h-3.5 w-3.5" />
                        <span>{due > 0 ? `Study ${due} cards` : 'Study all'}</span>
                      </button>
                      <button
                        className="btn-secondary !min-h-[38px] !h-[38px] !w-[38px] !p-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen(deck.id, 'flashcards');
                        }}
                        title="Casual Flashcards"
                        aria-label="Casual Flashcards"
                      >
                        <BookOpen className="h-4 w-4" />
                      </button>
                      <button
                        className="btn-secondary !min-h-[38px] !h-[38px] !w-[38px] !p-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen(deck.id, 'match');
                        }}
                        title="Match game"
                        aria-label="Match game"
                      >
                        <LayoutGrid className="h-4 w-4" />
                      </button>
                      <button
                        className="btn-secondary !min-h-[38px] !h-[38px] !w-[38px] !p-0"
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
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          {/* Import Study Set Card */}
          <motion.button
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: sortedRows.length * 0.03 }}
            onClick={onImport}
            className="group flex min-h-[16rem] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[var(--border-subtle)] p-6 text-center transition hover:border-[var(--accent)] hover:bg-[var(--surface-elevated)]"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--text-secondary)] transition group-hover:scale-105 group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-foreground)]">
              <FileUp className="h-6 w-6" />
            </div>
            <div>
              <p className="font-sans font-bold text-sm text-[var(--text-primary)]">Import a Study Set</p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">Drop Gemini CSV or NotebookLM text</p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-primary)]">
              <Sparkles className="h-3 w-3" /> Lossless parser
            </span>
          </motion.button>
        </div>
      )}
    </div>
  );
}

function StatTile({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return (
    <div className="panel min-w-[5.5rem] px-3.5 py-2.5">
      <div className="flex items-center gap-1.5">
        {icon}
        <span className="font-mono text-base sm:text-lg font-bold tabular-nums text-[var(--text-primary)]">{value}</span>
      </div>
      <p className="mt-0.5 font-sans text-[11px] font-medium text-[var(--text-secondary)] capitalize">{label}</p>
    </div>
  );
}
