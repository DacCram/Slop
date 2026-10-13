import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  Edit3,
  ExternalLink,
  FileUp,
  Flame,
  Folder as FolderIcon,
  Layers,
  LayoutGrid,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Table2,
  X,
} from 'lucide-react';
import type { AppData, Deck, Folder, SRSCard, StudyMode } from '../types';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { getDeckCounts } from '../lib/counts';
import { getCourseColor } from '../lib/courseColors';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { EditCardModal } from '../components/EditCardModal';
import { ExamReadinessBadge } from '../components/ExamReadinessBadge';
import { cx } from '../lib/util';

export interface LibraryViewProps {
  data: AppData;
  activeFolderId?: string | null;
  onOpen: (deckId: string, mode: StudyMode, cardId?: string) => void;
  onSelectFolder?: (folderId: string | null) => void;
  onNewFolder?: () => void;
  onImport: () => void;
  onSettings: (deckId: string) => void;
  onOpenStudyOptions?: (deck: Deck) => void;
  onOpenWeakSpots?: () => void;
}

export function LibraryView({
  data,
  activeFolderId,
  onOpen,
  onSelectFolder,
  onNewFolder,
  onImport,
  onSettings,
  onOpenStudyOptions,
  onOpenWeakSpots,
}: LibraryViewProps) {
  const store = useStore();
  const toast = useToast();
  const now = Date.now();
  const folders = data.folders ?? [];
  const allDecks = data.decks;

  // Search, Sort, View Mode & Drag State
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'due' | 'mastery' | 'cards' | 'name'>('due');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [draggingDeckId, setDraggingDeckId] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  // Edit Card Modal state for deep card search results
  const [editingCard, setEditingCard] = useState<{
    card: SRSCard;
    deckId: string;
    deckName: string;
  } | null>(null);

  const activeFolder = useMemo(() => {
    return activeFolderId ? folders.find((f) => f.id === activeFolderId) : null;
  }, [folders, activeFolderId]);

  // Deck rows with individual counts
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

  // Precompute course folder metrics for the Bento Shelf Strip
  const courseFolderMetrics = useMemo(() => {
    return folders.map((folder) => {
      const folderDecks = allDecks.filter((d) => d.folderId === folder.id);
      const totalCards = folderDecks.reduce((sum, d) => sum + d.cards.length, 0);
      let totalDue = 0;
      let learnedOrMature = 0;
      folderDecks.forEach((deck) => {
        const counts = getDeckCounts(deck, { folder, allDecksInFolder: allDecks, now });
        totalDue += counts.totalDue;
        learnedOrMature += counts.mature + counts.learning;
      });
      const masteryPct = totalCards > 0 ? Math.round((learnedOrMature / totalCards) * 100) : 0;
      const courseColor = getCourseColor(folder.color);
      return {
        folder,
        decksCount: folderDecks.length,
        totalCards,
        totalDue,
        masteryPct,
        courseColor,
      };
    });
  }, [folders, allDecks, now]);

  // Filter decks by active course & search query
  const filteredRows = useMemo(() => {
    return deckRows.filter(({ deck }) => {
      if (activeFolderId && deck.folderId !== activeFolderId) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = deck.name.toLowerCase().includes(q);
        const matchDesc = deck.description?.toLowerCase().includes(q);
        const matchCards = deck.cards.some(
          (c) =>
            c.front.toLowerCase().includes(q) ||
            c.back.toLowerCase().includes(q) ||
            c.tags?.some((t) => t.toLowerCase().includes(q)),
        );
        return matchName || matchDesc || matchCards;
      }
      return true;
    });
  }, [deckRows, activeFolderId, searchQuery]);

  // Sort deck rows
  const sortedRows = useMemo(() => {
    const list = [...filteredRows];
    switch (sortBy) {
      case 'due':
        return list.sort((a, b) => b.counts.totalDue - a.counts.totalDue);
      case 'mastery':
        return list.sort((a, b) => {
          const pctA = a.counts.total > 0 ? a.counts.learned / a.counts.total : 0;
          const pctB = b.counts.total > 0 ? b.counts.learned / b.counts.total : 0;
          return pctB - pctA;
        });
      case 'cards':
        return list.sort((a, b) => b.counts.total - a.counts.total);
      case 'name':
        return list.sort((a, b) => a.deck.name.localeCompare(b.deck.name));
      default:
        return list;
    }
  }, [filteredRows, sortBy]);

  // Deep Card Search Results (matches inside flashcards)
  const matchingCards = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase().trim();
    const results: Array<{ card: SRSCard; deck: Deck; folder?: Folder }> = [];
    const targetDecks = activeFolderId
      ? allDecks.filter((d) => d.folderId === activeFolderId)
      : allDecks;

    for (const deck of targetDecks) {
      const folder = folders.find((f) => f.id === deck.folderId);
      for (const card of deck.cards) {
        const matchFront = card.front.toLowerCase().includes(q);
        const matchBack = card.back.toLowerCase().includes(q);
        const matchTags = card.tags?.some((t) => t.toLowerCase().includes(q));
        if (matchFront || matchBack || matchTags) {
          results.push({ card, deck, folder });
        }
      }
    }
    return results;
  }, [allDecks, folders, activeFolderId, searchQuery]);

  // Compute header summary
  const displayedDecksCount = activeFolderId
    ? allDecks.filter((d) => d.folderId === activeFolderId).length
    : allDecks.length;
  const displayedCardsCount = useMemo(() => {
    const targetDecks = activeFolderId
      ? allDecks.filter((d) => d.folderId === activeFolderId)
      : allDecks;
    return targetDecks.reduce((sum, d) => sum + d.cards.length, 0);
  }, [allDecks, activeFolderId]);
  const displayedDueCount = useMemo(() => {
    return filteredRows.reduce((sum, r) => sum + r.counts.totalDue, 0);
  }, [filteredRows]);

  // Handle Drag & Drop of decks onto folder pills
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

  // Card update handler for deep search modal
  const handleSaveCard = (patch: { front: string; back: string; tags: string[] }) => {
    if (!editingCard) return;
    store.updateCard(editingCard.deckId, editingCard.card.id, patch);
    toast.push('Card updated', { kind: 'success' });
    setEditingCard(null);
  };

  const handleDeleteCard = () => {
    if (!editingCard) return;
    store.deleteCards(editingCard.deckId, [editingCard.card.id]);
    toast.push('Card deleted', { kind: 'info' });
    setEditingCard(null);
  };

  return (
    <div className="mx-auto w-full max-w-7xl 2xl:max-w-[1500px] space-y-4 pb-16">
      {/* -------------------------------------------------------------------------------------- */}
      {/* 1. UNIFIED LIBRARY COMMAND HEADER                                                       */}
      {/* -------------------------------------------------------------------------------------- */}
      <div className="space-y-3">
        {/* Top line: micro-label, title & right-aligned mono summary */}
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1.5 px-0.5">
          <div className="flex items-baseline gap-2.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--accent)] font-semibold">
              Study Library
            </span>
            <span className="text-[10px] text-[var(--text-tertiary)] font-mono">/</span>
            <h1 className="font-sans text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
              {activeFolder ? activeFolder.name : 'All Decks'}
            </h1>
          </div>

          <div className="text-xs font-mono text-[var(--text-secondary)]">
            <span className="tabular-nums font-semibold text-[var(--text-primary)]">
              {displayedDecksCount}
            </span>{' '}
            {displayedDecksCount === 1 ? 'set' : 'sets'} ·{' '}
            <span className="tabular-nums font-semibold text-[var(--text-primary)]">
              {displayedCardsCount}
            </span>{' '}
            cards ·{' '}
            <span className="tabular-nums font-semibold text-[var(--state-review)]">
              {displayedDueCount}
            </span>{' '}
            due today
          </div>
        </div>

        {/* Course Bento Shelf Strip */}
        {folders.length > 0 && (
          <div className="flex items-center gap-3 overflow-x-auto pb-1.5 scrollbar-thin">
            {/* All Courses / All Sets Bento Card */}
            <button
              type="button"
              onClick={() => onSelectFolder?.(null)}
              className={cx(
                'group relative flex items-center justify-between gap-3 min-w-[190px] sm:min-w-[210px] rounded-2xl border p-3.5 transition-all text-left cursor-pointer shrink-0',
                activeFolderId === null || activeFolderId === undefined
                  ? 'border-[var(--accent)] bg-[var(--surface-elevated)] ring-1 ring-[var(--accent)] shadow-md'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)]',
              )}
            >
              <div className="flex flex-col min-w-0">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--accent)] font-bold">
                  All Courses
                </span>
                <span className="font-sans text-sm font-bold text-[var(--text-primary)] truncate mt-0.5">
                  All Sets
                </span>
                <span className="text-[11px] font-mono text-[var(--text-secondary)] mt-1 tabular-nums">
                  {allDecks.length} decks · {allDecks.reduce((s, d) => s + d.cards.length, 0)} cards
                </span>
              </div>
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <span
                  className={cx(
                    'rounded-full px-2 py-0.5 text-[10px] font-bold font-mono',
                    displayedDueCount > 0
                      ? 'bg-[var(--state-review)]/15 text-[var(--state-review)] border border-[var(--state-review)]/30'
                      : 'bg-[var(--surface-subtle)] text-[var(--text-tertiary)]',
                  )}
                >
                  {displayedDueCount} due
                </span>
              </div>
            </button>

            {/* Individual Course Bento Cards */}
            {courseFolderMetrics.map(({ folder, decksCount, totalCards, totalDue, masteryPct, courseColor }) => {
              const isSelected = activeFolderId === folder.id;
              const radius = 13;
              const circumference = 2 * Math.PI * radius;
              const strokeDashoffset = circumference * (1 - masteryPct / 100);

              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => onSelectFolder?.(isSelected ? null : folder.id)}
                  className={cx(
                    'group relative flex items-center justify-between gap-3 min-w-[210px] sm:min-w-[230px] rounded-2xl border p-3.5 transition-all text-left cursor-pointer shrink-0',
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--surface-elevated)] ring-1 ring-[var(--accent)] shadow-md'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)]',
                  )}
                >
                  <div className="flex flex-col min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: courseColor.accent }}
                      />
                      <span className="text-[10px] font-mono uppercase tracking-wider font-bold truncate" style={{ color: courseColor.accent }}>
                        {folder.name}
                      </span>
                    </div>
                    <span className="font-sans text-sm font-bold text-[var(--text-primary)] truncate mt-0.5" title={folder.description || folder.name}>
                      {folder.description || folder.name}
                    </span>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
                        {decksCount} {decksCount === 1 ? 'deck' : 'decks'} · {totalCards} cards
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {/* Circular SVG Mastery Progress Ring */}
                    <div className="relative flex items-center justify-center">
                      <svg className="w-8 h-8 -rotate-90 shrink-0" viewBox="0 0 32 32">
                        <circle
                          cx="16"
                          cy="16"
                          r={radius}
                          className="stroke-[var(--surface-inset)]"
                          strokeWidth="3"
                          fill="none"
                        />
                        <circle
                          cx="16"
                          cy="16"
                          r={radius}
                          className="transition-all duration-500"
                          stroke={masteryPct > 0 ? courseColor.accent : 'transparent'}
                          strokeWidth="3"
                          strokeDasharray={circumference}
                          strokeDashoffset={strokeDashoffset}
                          strokeLinecap="round"
                          fill="none"
                        />
                      </svg>
                      <span className="absolute font-mono text-[9px] font-bold text-[var(--text-primary)]">
                        {masteryPct}%
                      </span>
                    </div>

                    {/* Due count pill */}
                    <span
                      className={cx(
                        'rounded-full px-2 py-0.5 text-[10px] font-bold font-mono',
                        totalDue > 0
                          ? 'bg-[var(--state-review)]/15 text-[var(--state-review)] border border-[var(--state-review)]/30'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-tertiary)]',
                      )}
                    >
                      {totalDue} due
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Unified Glass Control Bar */}
        <div className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5 sm:p-3 shadow-card flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Liquid glass top specular line */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

          {/* Left: Segmented Course filter pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 scrollbar-none shrink-0">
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
                'inline-flex min-h-[32px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-semibold transition shrink-0 cursor-pointer',
                activeFolderId === null || activeFolderId === undefined
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]',
                dragOverFolderId === 'all' && '!border-[var(--accent)] !bg-[var(--accent-subtle)] ring-2 ring-[var(--accent)]',
              )}
            >
              <span>All Sets</span>
              <span className="font-mono text-[11px] tabular-nums opacity-80">
                ({allDecks.length})
              </span>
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
                    'inline-flex min-h-[32px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-semibold transition shrink-0 cursor-pointer',
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]',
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

            {/* + New Course button */}
            {onNewFolder && (
              <button
                onClick={onNewFolder}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-dashed border-[var(--border-subtle)] bg-transparent hover:bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition shrink-0 cursor-pointer"
                title="Create a new course folder"
              >
                <Plus className="h-3 w-3" />
                <span>New Course</span>
              </button>
            )}
          </div>

          {/* Right: Instant Search, Sort, View Toggle, Weak Spots, Import CSV */}
          <div className="flex items-center gap-2 flex-wrap lg:flex-nowrap justify-between lg:justify-end">
            {/* Search Input */}
            <div className="relative flex-1 lg:w-56 min-w-[160px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search decks & cards..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] min-h-[34px]"
                aria-label="Search study sets or cards"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition"
                  aria-label="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Sort Selector */}
            <div className="flex items-center gap-1 shrink-0">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] py-1.5 px-2.5 text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none min-h-[34px] cursor-pointer"
                aria-label="Sort study sets by"
              >
                <option value="due">Most Due</option>
                <option value="mastery">Mastery %</option>
                <option value="cards">Total Cards</option>
                <option value="name">Alphabetical</option>
              </select>
            </div>

            {/* View Mode Toggle: Grid vs Table */}
            <div className="inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={cx(
                  'p-1.5 rounded-lg transition cursor-pointer',
                  viewMode === 'grid'
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]',
                )}
                title="Grid View"
                aria-label="Grid View"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={cx(
                  'p-1.5 rounded-lg transition cursor-pointer',
                  viewMode === 'table'
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]',
                )}
                title="Compact Table View"
                aria-label="Compact Table View"
              >
                <Table2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Weak spots pill */}
            {onOpenWeakSpots && isFeatureEnabled('weakSpots') && (
              <button
                type="button"
                onClick={onOpenWeakSpots}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition shrink-0 cursor-pointer"
                title="View memory leeches and hardest cards"
              >
                <Flame className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">Weak spots</span>
              </button>
            )}

            {/* + Import CSV button */}
            <button
              onClick={onImport}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 px-3 py-1 text-xs font-bold text-[var(--accent)] transition shrink-0 cursor-pointer"
              title="Import cards from CSV or NotebookLM"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Import CSV</span>
            </button>
          </div>
        </div>

        {/* Selected Course Exam Readiness Banner (if configured) */}
        {(() => {
          const selectedFolder = folders.find((f) => f.id === activeFolderId);
          if (!selectedFolder?.settings?.examDate) return null;
          const folderCards = allDecks
            .filter((d) => d.folderId === selectedFolder.id)
            .flatMap((d) => d.cards);
          return (
            <ExamReadinessBadge folder={selectedFolder} cards={folderCards} className="mt-2" />
          );
        })()}
      </div>

      {/* -------------------------------------------------------------------------------------- */}
      {/* 2. DECKS: GRID VIEW OR COMPACT TABLE VIEW                                              */}
      {/* -------------------------------------------------------------------------------------- */}
      {sortedRows.length === 0 && matchingCards.length === 0 ? (
        <div className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-12 text-center shadow-card space-y-3">
          <Layers className="mx-auto h-10 w-10 text-[var(--text-tertiary)]" />
          <h3 className="font-sans text-base font-bold text-[var(--text-primary)]">
            {searchQuery ? `No decks or flashcards match "${searchQuery}"` : 'Your library is quiet'}
          </h3>
          <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
            {searchQuery
              ? 'Try searching for different keywords or clear the filter.'
              : 'Create a deck or paste CSV questions from NotebookLM to begin spaced repetition.'}
          </p>
          {searchQuery ? (
            <button
              onClick={() => setSearchQuery('')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition cursor-pointer"
            >
              Clear search
            </button>
          ) : (
            <button
              onClick={onImport}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent)] bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--accent-foreground)] transition cursor-pointer"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Import deck</span>
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        /* GRID VIEW */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          <AnimatePresence>
            {sortedRows.map(({ deck, parentFolder, counts }, i) => {
              const due = counts.totalDue;
              const courseColor = parentFolder ? getCourseColor(parentFolder.color) : null;
              const maturePct =
                counts.total > 0 ? Math.round((counts.mature / counts.total) * 100) : 0;
              const learnedPct =
                counts.total > 0 ? Math.round((counts.learned / counts.total) * 100) : 0;
              const hasProgress = counts.learned > 0 || counts.review > 0 || counts.learning > 0;
              const isDraggingThis = draggingDeckId === deck.id;

              // Proportions for multi-segment progress bar (Learned & Learning ONLY)
              const learnedBarPct =
                counts.total > 0 ? (counts.learned / counts.total) * 100 : 0;
              const learningBarPct =
                counts.total > 0 ? (counts.learning / counts.total) * 100 : 0;

              return (
                <motion.div
                  key={deck.id}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: isDraggingThis ? 0.4 : 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ delay: i * 0.02, duration: 0.18 }}
                  draggable
                  onDragStart={(e: any) => {
                    if (e.dataTransfer) {
                      e.dataTransfer.setData('text/plain', deck.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }
                    setDraggingDeckId(deck.id);
                  }}
                  onDragEnd={() => setDraggingDeckId(null)}
                  onClick={() =>
                    onOpenStudyOptions ? onOpenStudyOptions(deck) : onOpen(deck.id, 'review')
                  }
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (onOpenStudyOptions) onOpenStudyOptions(deck);
                      else onOpen(deck.id, 'review');
                    }
                  }}
                  className={cx(
                    'group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] backdrop-blur-xl p-4 sm:p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated hover:border-[var(--border-strong)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] select-none',
                    isDraggingThis && 'ring-2 ring-[var(--accent)]',
                  )}
                >
                  {/* Subtle liquid glass specular reflection */}
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

                  <div>
                    {/* Top bar: Course badge on left, card count + mastery % on right */}
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {parentFolder && courseColor ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectFolder?.(parentFolder.id);
                            }}
                            className={cx(
                              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider transition hover:opacity-85 border',
                              courseColor.text,
                              courseColor.border,
                              courseColor.bgSubtle,
                            )}
                          >
                            <FolderIcon className="h-2.5 w-2.5 fill-current/20" />
                            <span>{parentFolder.name}</span>
                          </button>
                        ) : (
                          <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] border border-[var(--border-subtle)]">
                            Standalone
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
                          {counts.total} cards · {hasProgress ? (maturePct > 0 ? maturePct : learnedPct) : 0}%
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSettings(deck.id);
                          }}
                          className="p-1 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                          title="Deck Settings"
                          aria-label="Deck settings"
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Title + 1-line description */}
                    <div className="min-w-0 flex-1 my-1">
                      <h3 className="font-sans text-base sm:text-lg font-bold text-left line-clamp-2 leading-snug group-hover:text-[var(--accent)] transition text-[var(--text-primary)] min-h-[2.5rem]">
                        {deck.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)] line-clamp-1 truncate min-h-[1.125rem]">
                        {deck.description || '\u00A0'}
                      </p>
                    </div>

                    {/* Multi-segment progress bar: Learned & Learning ONLY (Unstarted is empty track) */}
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
                    <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5">
                      <div className="grid grid-cols-3 gap-1 text-center font-mono">
                        <div className="flex flex-col items-center">
                          <span className="text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] font-bold">
                            NEW
                          </span>
                          <span className="text-sm font-bold tabular-nums text-sky-500 dark:text-sky-400 mt-0.5">
                            {counts.new}
                          </span>
                        </div>
                        <div className="flex flex-col items-center border-x border-[var(--border-subtle)]">
                          <span className="text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] font-bold">
                            LEARN
                          </span>
                          <span className="text-sm font-bold tabular-nums text-amber-500 dark:text-amber-400 mt-0.5">
                            {counts.learning}
                          </span>
                        </div>
                        <div className="flex flex-col items-center">
                          <span className="text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] font-bold">
                            DUE
                          </span>
                          <span className="text-sm font-bold tabular-nums text-emerald-500 dark:text-emerald-400 mt-0.5">
                            {counts.review}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Translucent Liquid Glass Action Buttons at bottom of card */}
                  <div className="mt-4 flex items-center gap-2 pt-3 border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onOpenStudyOptions) onOpenStudyOptions(deck);
                        else onOpen(deck.id, 'review');
                      }}
                      className="flex-1 min-h-[38px] py-1.5 px-3 rounded-xl text-xs font-bold transition-all duration-150 btn-primary flex items-center justify-center gap-2 focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                    >
                      <Brain className="h-3.5 w-3.5" />
                      <span>{due > 0 ? `Study ${due}` : 'Study'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(deck.id, 'flashcards');
                      }}
                      className="icon-btn !min-h-[38px] !h-[38px] !w-[38px] !rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-white/20 transition cursor-pointer"
                      title="Casual Flashcards (Space to flip)"
                      aria-label="Casual Flashcards"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(deck.id, 'match');
                      }}
                      className="icon-btn !min-h-[38px] !h-[38px] !w-[38px] !rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-white/20 transition cursor-pointer"
                      title="Match Scatter Game"
                      aria-label="Match Scatter Game"
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(deck.id, 'browse');
                      }}
                      className="icon-btn !min-h-[38px] !h-[38px] !w-[38px] !rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-white/20 transition cursor-pointer"
                      title="Browse & Edit Cards"
                      aria-label="Browse & Edit Cards"
                    >
                      <Table2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          {/* "+ Drop CSV to Add Deck" Card */}
          <button
            onClick={onImport}
            className="group flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-6 text-center transition hover:border-[var(--accent)] hover:bg-[var(--accent-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-card)] text-[var(--text-secondary)] transition group-hover:scale-110 group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-foreground)] shadow-xs">
              <FileUp className="h-5 w-5" />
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
      ) : (
        /* COMPACT TABLE VIEW */
        <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-card">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] select-none">
                  <th className="py-3 px-4 font-semibold">Deck Name</th>
                  <th className="py-3 px-3 font-semibold">Course</th>
                  <th className="py-3 px-2.5 font-semibold text-center">New</th>
                  <th className="py-3 px-2.5 font-semibold text-center">Learn</th>
                  <th className="py-3 px-2.5 font-semibold text-center">Due</th>
                  <th className="py-3 px-4 font-semibold min-w-[120px]">Mastery</th>
                  <th className="py-3 px-4 font-semibold text-right min-w-[200px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {sortedRows.map(({ deck, parentFolder, counts }) => {
                  const due = counts.totalDue;
                  const courseColor = parentFolder ? getCourseColor(parentFolder.color) : null;
                  const masteryPct =
                    counts.total > 0 ? Math.round((counts.learned / counts.total) * 100) : 0;

                  return (
                    <tr
                      key={deck.id}
                      onClick={() =>
                        onOpenStudyOptions ? onOpenStudyOptions(deck) : onOpen(deck.id, 'review')
                      }
                      className="group hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                    >
                      {/* Deck Name & Description */}
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-sans font-bold text-sm text-[var(--text-primary)] group-hover:text-[var(--accent)] transition truncate">
                          {deck.name}
                        </div>
                        {deck.description && (
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {deck.description}
                          </div>
                        )}
                      </td>

                      {/* Course Badge */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        {parentFolder && courseColor ? (
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectFolder?.(parentFolder.id);
                            }}
                            className={cx(
                              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider border cursor-pointer',
                              courseColor.text,
                              courseColor.border,
                              courseColor.bgSubtle,
                            )}
                          >
                            {parentFolder.name}
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-[var(--text-tertiary)] uppercase">
                            Standalone
                          </span>
                        )}
                      </td>

                      {/* New Count */}
                      <td className="py-3 px-2.5 text-center font-mono font-semibold tabular-nums text-sky-500 dark:text-sky-400">
                        {counts.new}
                      </td>

                      {/* Learn Count */}
                      <td className="py-3 px-2.5 text-center font-mono font-semibold tabular-nums text-amber-500 dark:text-amber-400">
                        {counts.learning}
                      </td>

                      {/* Due Count */}
                      <td className="py-3 px-2.5 text-center font-mono font-bold tabular-nums text-emerald-500 dark:text-emerald-400">
                        {counts.review}
                      </td>

                      {/* Mastery Progress Bar */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                              style={{ width: `${masteryPct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                            {masteryPct}%
                          </span>
                        </div>
                      </td>

                      {/* 1-Click Launch Buttons */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenStudyOptions) onOpenStudyOptions(deck);
                              else onOpen(deck.id, 'review');
                            }}
                            className="btn-primary !min-h-[30px] !py-1 !px-2.5 text-xs font-semibold cursor-pointer"
                          >
                            <Brain className="h-3 w-3" />
                            <span>{due > 0 ? `Study ${due}` : 'Study'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(deck.id, 'flashcards');
                            }}
                            className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                            title="Casual Flashcards"
                            aria-label="Casual Flashcards"
                          >
                            <BookOpen className="h-3 w-3" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(deck.id, 'match');
                            }}
                            className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                            title="Match Game"
                            aria-label="Match Game"
                          >
                            <LayoutGrid className="h-3 w-3" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(deck.id, 'browse');
                            }}
                            className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                            title="Browse & Edit Cards"
                            aria-label="Browse & Edit Cards"
                          >
                            <Table2 className="h-3 w-3" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSettings(deck.id);
                            }}
                            className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                            title="Deck Settings"
                            aria-label="Deck Settings"
                          >
                            <Settings2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------------------------- */}
      {/* 3. DEEP CARD SEARCH RESULTS (Matches inside flashcards)                                */}
      {/* -------------------------------------------------------------------------------------- */}
      {matchingCards.length > 0 && (
        <section className="space-y-3 pt-6 border-t border-[var(--border-subtle)]">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--accent)] font-semibold">
                Flashcard Matches
              </span>
              <h2 className="font-sans text-sm sm:text-base font-bold text-[var(--text-primary)]">
                Matching Flashcards ({matchingCards.length})
              </h2>
            </div>
            {matchingCards.length > 50 && (
              <span className="text-xs font-mono text-[var(--text-tertiary)]">
                Showing top 50 of {matchingCards.length}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {matchingCards.slice(0, 50).map(({ card, deck, folder }) => {
              const courseColor = folder ? getCourseColor(folder.color) : null;

              return (
                <div
                  key={`${deck.id}-${card.id}`}
                  className="group relative flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5 sm:p-4 shadow-card hover:border-[var(--accent)]/40 transition space-y-2.5"
                >
                  {/* Top card metadata: Course/Deck tag & State */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {folder && courseColor ? (
                        <span
                          className={cx(
                            'rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider border truncate',
                            courseColor.text,
                            courseColor.border,
                            courseColor.bgSubtle,
                          )}
                        >
                          {folder.name}
                        </span>
                      ) : null}
                      <span className="text-[11px] font-mono text-[var(--text-secondary)] truncate">
                        {deck.name}
                      </span>
                    </div>

                    <div className="text-[10px] font-mono text-[var(--text-tertiary)] tabular-nums shrink-0">
                      Reps: {card.reps} · {card.interval}d
                    </div>
                  </div>

                  {/* Question & Answer Preview */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--text-primary)] line-clamp-2 leading-snug">
                      <span className="font-mono text-[10px] text-[var(--text-tertiary)] uppercase mr-1">
                        Q:
                      </span>
                      {card.front}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-snug pl-2 border-l border-[var(--border-subtle)]">
                      <span className="font-mono text-[10px] text-[var(--text-tertiary)] uppercase mr-1">
                        A:
                      </span>
                      {card.back}
                    </div>
                  </div>

                  {/* Actions: Edit card & Open in Browse */}
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingCard({
                          card,
                          deckId: deck.id,
                          deckName: deck.name,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                      title="Edit this card directly"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Edit card</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpen(deck.id, 'browse', card.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                      title="Open in deck card browser"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>Open in Browse</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* -------------------------------------------------------------------------------------- */}
      {/* 4. EDIT CARD MODAL FOR DIRECT EDITING                                                   */}
      {/* -------------------------------------------------------------------------------------- */}
      {editingCard && (
        <EditCardModal
          open={!!editingCard}
          card={editingCard.card}
          deckName={editingCard.deckName}
          onClose={() => setEditingCard(null)}
          onSave={handleSaveCard}
          onDelete={handleDeleteCard}
          onOpenEditor={() => {
            const { deckId, card } = editingCard;
            setEditingCard(null);
            onOpen(deckId, 'browse', card.id);
          }}
        />
      )}
    </div>
  );
}
