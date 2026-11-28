import { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  Folder as FolderIcon,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import type { Deck, Folder } from '../types';
import {
  type FolderExamConfig,
  saveFolderExamConfig,
  clearFolderExamConfig,
  calculateFolderExamMetrics,
} from '../lib/examCountdown';
import {
  type DeckSelectionSortMode,
  buildExamSpeedrunCards,
  createTemporaryExamSetDeck,
  getExamSpeedrunProgress,
  loadExamSpeedrunConfig,
  resetExamSpeedrunProgress,
  saveExamSpeedrunConfig,
  sortDecksForSelection,
} from '../lib/examSpeedrun';
import { clearCasualModeState } from '../lib/casualMode';
import { srsToday } from '../lib/date';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { cx } from '../lib/util';

export interface ExamCountdownModalProps {
  open: boolean;
  folder: Folder;
  decks: Deck[];
  initialConfig?: FolderExamConfig | null;
  onClose: () => void;
  onSaved: (config: FolderExamConfig | null) => void;
  onLaunchSpeedrun?: (folderId: string) => void;
  onStartSpeedrun?: (tempDeck: Deck) => void;
}

const SORT_MODES: Array<{ id: DeckSelectionSortMode; label: string }> = [
  { id: 'name', label: 'Name 1→9' },
  { id: 'course', label: 'Course Order' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'newest', label: 'Newest' },
];

export function ExamCountdownModal({
  open,
  folder,
  decks,
  initialConfig,
  onClose,
  onSaved,
  onLaunchSpeedrun,
  onStartSpeedrun,
}: ExamCountdownModalProps) {
  useBodyScrollLock(open);

  const existingTempDeck = useMemo(
    () => decks.find((d) => d.folderId === folder.id && d.isTemporaryExamSet),
    [decks, folder.id],
  );

  // Filter out any existing temporary exam set so it never merges into itself
  const folderDecks = useMemo(
    () => decks.filter((d) => d.folderId === folder.id && !d.isTemporaryExamSet),
    [decks, folder.id],
  );

  const [examName, setExamName] = useState(
    initialConfig?.examName || `${folder.name} Final Exam`,
  );
  const [targetDate, setTargetDate] = useState(
    initialConfig?.targetDate || '',
  );
  const [sortMode, setSortMode] = useState<DeckSelectionSortMode>('name');
  const [filterQuery, setFilterQuery] = useState('');
  const [orderedDeckIds, setOrderedDeckIds] = useState<string[]>(() =>
    sortDecksForSelection(folderDecks, 'name', folder).map((d) => d.id),
  );
  const [selectedDeckIds, setSelectedDeckIds] = useState<string[]>(() => {
    const sortedIds = sortDecksForSelection(folderDecks, 'name', folder).map((d) => d.id);
    if (initialConfig?.selectedDeckIds && initialConfig.selectedDeckIds.length > 0) {
      const valid = initialConfig.selectedDeckIds.filter((id) => sortedIds.includes(id));
      if (valid.length > 0) return valid;
    }
    return sortedIds;
  });
  const [speedrunShuffle, setSpeedrunShuffle] = useState<boolean>(
    () => loadExamSpeedrunConfig(folder.id)?.autoShuffle ?? true,
  );
  const [speedrunDedup, setSpeedrunDedup] = useState<boolean>(
    () => loadExamSpeedrunConfig(folder.id)?.deduplicate ?? true,
  );

  useEffect(() => {
    if (open) {
      setExamName(initialConfig?.examName || `${folder.name} Final Exam`);
      setTargetDate(initialConfig?.targetDate || '');
      setSortMode('name');
      setFilterQuery('');
      const sortedIds = sortDecksForSelection(folderDecks, 'name', folder).map((d) => d.id);
      setOrderedDeckIds(sortedIds);

      const validSet = new Set(sortedIds);
      const initialSelected =
        initialConfig?.selectedDeckIds && initialConfig.selectedDeckIds.length > 0
          ? initialConfig.selectedDeckIds.filter((id) => validSet.has(id))
          : sortedIds;
      setSelectedDeckIds(initialSelected.length > 0 ? initialSelected : sortedIds);

      const savedRun = loadExamSpeedrunConfig(folder.id);
      setSpeedrunShuffle(savedRun?.autoShuffle ?? true);
      setSpeedrunDedup(savedRun?.deduplicate ?? true);
    }
  }, [open, folder, folderDecks, initialConfig]);

  // Esc key to close
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const orderedDecks = useMemo(() => {
    const byId = new Map(folderDecks.map((d) => [d.id, d]));
    const result: Deck[] = [];
    const seen = new Set<string>();
    for (const id of orderedDeckIds) {
      const d = byId.get(id);
      if (d && !seen.has(id)) {
        result.push(d);
        seen.add(id);
      }
    }
    for (const d of sortDecksForSelection(folderDecks, sortMode, folder)) {
      if (!seen.has(d.id)) {
        result.push(d);
        seen.add(d.id);
      }
    }
    return result;
  }, [folderDecks, orderedDeckIds, sortMode, folder]);

  const filteredOrderedDecks = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return orderedDecks;
    return orderedDecks.filter((d) => d.name.toLowerCase().includes(q));
  }, [orderedDecks, filterQuery]);

  const orderedSelectedDeckIds = useMemo(() => {
    const selectedSet = new Set(selectedDeckIds);
    return orderedDecks.map((d) => d.id).filter((id) => selectedSet.has(id));
  }, [orderedDecks, selectedDeckIds]);

  const previewConfig: FolderExamConfig | null = useMemo(() => {
    if (!targetDate) return null;
    return {
      folderId: folder.id,
      examName: examName.trim() || `${folder.name} Exam`,
      targetDate,
      selectedDeckIds: orderedSelectedDeckIds,
    };
  }, [examName, folder.id, folder.name, orderedSelectedDeckIds, targetDate]);

  const metrics = useMemo(() => {
    if (!previewConfig) return null;
    return calculateFolderExamMetrics(previewConfig, folderDecks);
  }, [folderDecks, previewConfig]);

  const effectiveSpeedrunDeckIds = useMemo(
    () => (orderedSelectedDeckIds.length > 0 ? orderedSelectedDeckIds : orderedDecks.map((d) => d.id)),
    [orderedSelectedDeckIds, orderedDecks],
  );

  const speedrunPool = useMemo(
    () =>
      buildExamSpeedrunCards(folderDecks, folder.id, {
        deckIds: effectiveSpeedrunDeckIds,
        deduplicate: speedrunDedup,
      }),
    [folderDecks, folder.id, effectiveSpeedrunDeckIds, speedrunDedup],
  );

  const speedrunProgress = useMemo(
    () =>
      getExamSpeedrunProgress(decks, folder.id, {
        deckIds: effectiveSpeedrunDeckIds,
        deduplicate: speedrunDedup,
      }),
    [decks, folder.id, effectiveSpeedrunDeckIds, speedrunDedup, open],
  );

  const handleApplySortMode = (nextMode: DeckSelectionSortMode) => {
    setSortMode(nextMode);
    const sorted = sortDecksForSelection(folderDecks, nextMode, folder);
    setOrderedDeckIds(sorted.map((d) => d.id));
  };

  const handleMoveDeck = (deckId: string, direction: -1 | 1) => {
    const visibleIds = filteredOrderedDecks.map((d) => d.id);
    const vIdx = visibleIds.indexOf(deckId);
    const targetVIdx = vIdx + direction;
    if (vIdx === -1 || targetVIdx < 0 || targetVIdx >= visibleIds.length) return;
    const neighborId = visibleIds[targetVIdx];

    const currentIds = orderedDecks.map((d) => d.id);
    const fromIdx = currentIds.indexOf(deckId);
    const toIdx = currentIds.indexOf(neighborId);
    if (fromIdx === -1 || toIdx === -1) return;

    const next = [...currentIds];
    next[fromIdx] = neighborId;
    next[toIdx] = deckId;
    setOrderedDeckIds(next);
  };

  const launchSpeedrunSession = (resetProgressFirst: boolean) => {
    if (orderedSelectedDeckIds.length === 0 || speedrunPool.totalIncluded === 0) return;

    const resolvedExamDate =
      (targetDate && targetDate.trim()) ||
      initialConfig?.targetDate ||
      folder.examCountdown?.targetDate ||
      folder.settings?.examDate;

    const { deck: tempDeck } = createTemporaryExamSetDeck(folder, decks, {
      deduplicate: speedrunDedup,
      selectedDeckIds: orderedSelectedDeckIds,
      examDate: resolvedExamDate,
      existingDeckId: existingTempDeck?.id,
    });

    saveExamSpeedrunConfig({
      folderId: folder.id,
      deckIds: orderedSelectedDeckIds,
      autoShuffle: speedrunShuffle,
      deduplicate: speedrunDedup,
      startedAt: resetProgressFirst
        ? Date.now()
        : (loadExamSpeedrunConfig(folder.id)?.startedAt ?? Date.now()),
      examDate: resolvedExamDate,
    });

    if (resetProgressFirst) {
      resetExamSpeedrunProgress(folder.id);
      clearCasualModeState(tempDeck.id);
    }

    onClose();
    onStartSpeedrun?.(tempDeck);
    onLaunchSpeedrun?.(folder.id);
  };

  if (!open) return null;

  const handleToggleDeck = (id: string) => {
    setSelectedDeckIds((prev) =>
      prev.includes(id) ? prev.filter((dId) => dId !== id) : [...prev, id],
    );
  };

  const handleSelectAll = () => {
    setSelectedDeckIds(orderedDecks.map((d) => d.id));
  };

  const handleDeselectAll = () => {
    setSelectedDeckIds([]);
  };

  const handleSave = () => {
    if (!targetDate) return;
    const config: FolderExamConfig = {
      folderId: folder.id,
      examName: examName.trim() || `${folder.name} Exam`,
      targetDate,
      selectedDeckIds:
        orderedSelectedDeckIds.length > 0
          ? orderedSelectedDeckIds
          : orderedDecks.map((d) => d.id),
    };
    saveFolderExamConfig(config);
    onSaved(config);
    onClose();
  };

  const handleClear = () => {
    clearFolderExamConfig(folder.id);
    onSaved(null);
    onClose();
  };

  const minDate = srsToday();

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="exam-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-md"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 8 }}
          transition={{ duration: 0.18 }}
          className="relative w-full max-w-lg rounded-2xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xl p-5 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-subtle)] text-[var(--accent)] border border-stone-200 dark:border-stone-800">
                <Calendar className="h-5 w-5" />
              </span>
              <div>
                <h2 id="exam-modal-title" className="text-base sm:text-lg font-bold tracking-tight text-[var(--text-primary)]">
                  Course Exam Countdown
                </h2>
                <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1">
                  <FolderIcon className="h-3 w-3" />
                  <span>{folder.name}</span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 rounded-md transition duration-150 cursor-pointer"
              aria-label="Close dialog"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Active Temporary Exam Set Banner */}
          {existingTempDeck && (
            <div
              data-testid="existing-temp-exam-set-banner"
              className="rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-subtle)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-[var(--text-primary)] truncate">
                  Active Temporary Set: {existingTempDeck.name}
                </div>
                <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                  {existingTempDeck.cards.filter((c) => !c.hidden).length} active cards
                  {existingTempDeck.expiresAfterDate
                    ? ` · Auto-deletes after ${existingTempDeck.expiresAfterDate}`
                    : ''}
                </div>
              </div>
              <button
                type="button"
                data-testid="open-existing-temp-exam-set-btn"
                onClick={() => launchSpeedrunSession(false)}
                className="rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] transition duration-150 cursor-pointer shrink-0"
              >
                Update &amp; Open Set
              </button>
            </div>
          )}

          {/* Form */}
          <div className="space-y-3.5">
            {/* Exam Name */}
            <div>
              <label htmlFor="exam-name-input" className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono mb-1">
                Exam Title
              </label>
              <input
                id="exam-name-input"
                type="text"
                value={examName}
                onChange={(e) => setExamName(e.target.value)}
                placeholder="e.g. AC116 Audit Final Exam"
                className="w-full h-10 px-3 rounded-md border border-stone-200 dark:border-stone-800 bg-[var(--bg-inset)] text-sm font-medium text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-stone-900 dark:focus:ring-stone-100"
              />
            </div>

            {/* Target Date */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="exam-date-input" className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                  Target Exam Date
                </label>
                <span className="text-[10px] text-[var(--text-muted)] font-mono">
                  YYYY-MM-DD · Temp set auto-deletes day after exam
                </span>
              </div>
              <input
                id="exam-date-input"
                type="date"
                min={minDate}
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full h-11 px-3 rounded-md border border-stone-200 dark:border-stone-800 bg-[var(--bg-inset)] text-sm font-medium text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-stone-900 dark:focus:ring-stone-100"
              />
            </div>

            {/* Included Decks with Natural Sort, Filter & Up/Down Reordering */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                  Study Sets &amp; Merge Order ({orderedSelectedDeckIds.length}/{folderDecks.length})
                </span>
                <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--accent)]">
                  <button type="button" onClick={handleSelectAll} className="hover:underline cursor-pointer">
                    All
                  </button>
                  <span className="text-[var(--border-subtle)]">·</span>
                  <button type="button" onClick={handleDeselectAll} className="hover:underline cursor-pointer">
                    None
                  </button>
                </div>
              </div>

              {/* Filter Input & Sort Mode Buttons */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    data-testid="exam-speedrun-filter-input"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder="Filter sets by name..."
                    className="w-full h-8 pl-8 pr-7 rounded-md border border-stone-200 dark:border-stone-800 bg-[var(--bg-inset)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-stone-900 dark:focus:ring-stone-100"
                  />
                  {filterQuery && (
                    <button
                      type="button"
                      onClick={() => setFilterQuery('')}
                      aria-label="Clear filter"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {SORT_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`exam-speedrun-sort-${m.id}`}
                      onClick={() => handleApplySortMode(m.id)}
                      className={cx(
                        'h-7 px-2 rounded-md text-[10px] font-mono font-semibold border transition duration-150 cursor-pointer',
                        sortMode === m.id
                          ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)]'
                          : 'border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-44 overflow-y-auto space-y-1 rounded-md border border-stone-200 dark:border-stone-800 bg-[var(--bg-inset)] p-1.5 scrollbar-thin">
                {filteredOrderedDecks.length === 0 ? (
                  <div className="py-4 text-center text-xs text-[var(--text-muted)]">
                    No study sets match &ldquo;{filterQuery}&rdquo;
                  </div>
                ) : (
                  filteredOrderedDecks.map((deck, idx) => {
                    const isChecked = selectedDeckIds.includes(deck.id);
                    const isFirst = idx === 0;
                    const isLast = idx === filteredOrderedDecks.length - 1;
                    return (
                      <div
                        key={deck.id}
                        data-testid={`exam-speedrun-deck-row-${deck.id}`}
                        className={cx(
                          'flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-xs transition duration-150',
                          isChecked
                            ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]',
                        )}
                      >
                        <label className="flex items-center gap-2 truncate min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleDeck(deck.id)}
                            className="rounded border-stone-300 dark:border-stone-700 text-[var(--accent)] focus:ring-[var(--accent)] cursor-pointer"
                          />
                          <span className="truncate">{deck.name}</span>
                        </label>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                            {deck.cards.length} cards
                          </span>
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              data-testid={`exam-speedrun-move-up-${deck.id}`}
                              disabled={isFirst}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleMoveDeck(deck.id, -1);
                              }}
                              aria-label={`Move ${deck.name} up`}
                              title="Move set up"
                              className="h-6 w-6 inline-flex items-center justify-center rounded border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              data-testid={`exam-speedrun-move-down-${deck.id}`}
                              disabled={isLast}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleMoveDeck(deck.id, 1);
                              }}
                              aria-label={`Move ${deck.name} down`}
                              title="Move set down"
                              className="h-6 w-6 inline-flex items-center justify-center rounded border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Live Calculation Preview Banner */}
            {metrics && (
              <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--accent-subtle)]/40 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between font-bold">
                  <span className="flex items-center gap-1.5 text-[var(--accent)]">
                    <Sparkles className="h-4 w-4" />
                    <span>Exam Readiness Projection</span>
                  </span>
                  <span className="font-mono text-sm text-[var(--text-primary)]">
                    {metrics.daysRemaining} Days Left
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center font-mono">
                  <div className="p-2 rounded-md bg-[var(--surface-card)] border border-stone-200 dark:border-stone-800">
                    <div className="text-base font-bold text-[var(--text-primary)]">{metrics.totalCards}</div>
                    <div className="text-[9px] text-[var(--text-muted)] uppercase">Total Cards</div>
                  </div>
                  <div className="p-2 rounded-md bg-[var(--surface-card)] border border-stone-200 dark:border-stone-800">
                    <div className="text-base font-bold text-emerald-500">{metrics.coveragePercent}%</div>
                    <div className="text-[9px] text-[var(--text-muted)] uppercase">Covered</div>
                  </div>
                  <div className="p-2 rounded-md bg-[var(--surface-card)] border border-stone-200 dark:border-stone-800">
                    <div className="text-base font-bold text-amber-500">
                      {metrics.requiredDailyPace}
                    </div>
                    <div className="text-[9px] text-[var(--text-muted)] uppercase">New/Day Req</div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <TrendingUp className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>
                    Need ~{metrics.requiredDailyPace} cards/day to reach 100% maturity before the exam.
                  </span>
                </div>
              </div>
            )}

            {/* Temporary Exam Speedrun (Stored Temporary Set — No SRS Schedule Impact) */}
            {(onLaunchSpeedrun || onStartSpeedrun) && (
              <div
                data-testid="exam-speedrun-section"
                className="rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-base)] p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                      <Zap className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Temporary Exam Speedrun Set (No SRS Schedule Tracking)</span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Creates a temporary merged set in your chosen set order. Zero SRS schedule impact, hidden cards stay hidden, auto-deleted the day after your exam.
                    </p>
                  </div>
                  <span className="rounded-md border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--text-primary)]">
                    {speedrunPool.totalIncluded} cards
                    {speedrunPool.skippedHiddenCount > 0 && ` · ${speedrunPool.skippedHiddenCount} hidden`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="exam-speedrun-shuffle-toggle"
                      checked={speedrunShuffle}
                      onChange={(e) => setSpeedrunShuffle(e.target.checked)}
                      className="rounded border-stone-300 accent-[var(--accent)] cursor-pointer"
                    />
                    <span>Shuffle order</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="exam-speedrun-dedup-toggle"
                      checked={speedrunDedup}
                      onChange={(e) => setSpeedrunDedup(e.target.checked)}
                      className="rounded border-stone-300 accent-[var(--accent)] cursor-pointer"
                    />
                    <span>
                      Skip duplicate questions
                      {speedrunPool.skippedDuplicateCount > 0
                        ? ` (${speedrunPool.skippedDuplicateCount})`
                        : ''}
                    </span>
                  </label>
                </div>

                {speedrunProgress.knownCount > 0 && speedrunProgress.remainingCount > 0 ? (
                  <div className="space-y-2 pt-0.5">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
                      <span>Current Speedrun Progress</span>
                      <span>
                        {speedrunProgress.knownCount}/{speedrunProgress.totalCount} known · {speedrunProgress.remainingCount} left
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
                      <div
                        className="h-full bg-[var(--accent)] transition-all duration-200"
                        style={{
                          width: `${Math.round((speedrunProgress.knownCount / Math.max(1, speedrunProgress.totalCount)) * 100)}%`,
                        }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        data-testid="exam-speedrun-resume-btn"
                        disabled={orderedSelectedDeckIds.length === 0 || speedrunPool.totalIncluded === 0}
                        onClick={() => launchSpeedrunSession(false)}
                        className="btn-primary text-xs px-3 py-2 flex-1 min-w-[140px] flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Resume ({speedrunProgress.remainingCount} left)</span>
                      </button>
                      <button
                        type="button"
                        data-testid="exam-speedrun-reset-btn"
                        disabled={orderedSelectedDeckIds.length === 0 || speedrunPool.totalIncluded === 0}
                        onClick={() => launchSpeedrunSession(true)}
                        className="btn-secondary text-xs px-3 py-2 flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset &amp; Start Fresh</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="exam-speedrun-start-btn"
                    disabled={orderedSelectedDeckIds.length === 0 || speedrunPool.totalIncluded === 0}
                    onClick={() => launchSpeedrunSession(true)}
                    className="btn-primary w-full text-xs px-3.5 py-2.5 flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    <span>
                      Create &amp; Launch Temporary Speedrun Set ({speedrunPool.totalIncluded} {speedrunPool.totalIncluded === 1 ? 'card' : 'cards'})
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-between pt-2 border-t border-stone-200 dark:border-stone-800">
            {initialConfig ? (
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300 transition cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Remove Target</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary text-xs px-3.5 py-2 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={!targetDate || orderedSelectedDeckIds.length === 0}
                className="btn-primary text-xs px-4 py-2 flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Check className="h-4 w-4" />
                <span>Save Exam Target</span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
