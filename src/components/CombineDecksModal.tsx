import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Folder as FolderIcon,
  FolderPlus,
  Layers,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { Deck, Folder, SRSCard } from '../types';
import { Modal } from './Modal';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { resolveDuplicates } from '../lib/duplicates';
import { findDuplicateDeckGroups, safeDeduplicateDecks } from '../lib/deckDeduplication';
import {
  type DeckSelectionSortMode,
  sortDecksForSelection,
} from '../lib/examSpeedrun';
import { srsToday } from '../lib/date';
import { cx, uid } from '../lib/util';
import { getCourseColor } from '../lib/courseColors';

export interface CombineOptions {
  deduplicate: boolean;
  /** When true, maintains card FSRS/SRS scheduling (stability, difficulty, review intervals, due dates, history). */
  preserveSrs: boolean;
  keepHidden?: boolean;
}

const COMBINE_SORT_MODES: Array<{ id: DeckSelectionSortMode; label: string }> = [
  { id: 'name', label: 'Name 1→9' },
  { id: 'course', label: 'Course Order' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'newest', label: 'Newest' },
];

function computeOrderedDeckIds(
  allDecks: Deck[],
  folders: Folder[],
  mode: DeckSelectionSortMode,
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const folder of folders) {
    const fDecks = allDecks.filter((d) => d.folderId === folder.id);
    const sorted = sortDecksForSelection(fDecks, mode, folder);
    for (const d of sorted) {
      if (!seen.has(d.id)) {
        ids.push(d.id);
        seen.add(d.id);
      }
    }
  }
  const unassigned = allDecks.filter(
    (d) => !d.folderId || !folders.some((f) => f.id === d.folderId),
  );
  for (const d of sortDecksForSelection(unassigned, mode, null)) {
    if (!seen.has(d.id)) {
      ids.push(d.id);
      seen.add(d.id);
    }
  }
  return ids;
}

/**
 * Pure helper that builds deep-cloned SRSCard objects from selected decks,
 * optionally deduplicating matching questions, optionally preserving hidden card status,
 * and either resetting SRS state ("Start fresh as New cards") or preserving existing SRS review progress.
 * Source decks and their card references are never mutated.
 */
export function buildCombinedDeckCards(
  selectedDecks: Deck[],
  options: CombineOptions,
): { cards: SRSCard[]; rawTotal: number; deduplicatedCount: number; hiddenCount: number } {
  const rawCards: SRSCard[] = [];
  for (const deck of selectedDecks) {
    for (const card of deck.cards) {
      rawCards.push({
        ...card,
        tags: card.tags ? [...card.tags] : undefined,
        history: card.history ? card.history.map((h) => ({ ...h })) : undefined,
      });
    }
  }

  const rawTotal = rawCards.length;
  const processed = options.deduplicate
    ? resolveDuplicates(rawCards, 'merge').resolvedCards
    : rawCards;

  const deduplicatedCount = Math.max(0, rawTotal - processed.length);
  const today = srsToday();
  const now = Date.now();
  const shouldKeepHidden = options.keepHidden !== false;

  const cards: SRSCard[] = processed.map((c, idx) => {
    const isHidden = shouldKeepHidden ? Boolean(c.hidden) : false;
    if (options.preserveSrs) {
      return {
        ...c,
        id: uid(),
        hidden: isHidden,
        tags: c.tags ? [...c.tags] : undefined,
        history: c.history ? c.history.map((h) => ({ ...h })) : undefined,
        fsrs: c.fsrs ? { ...c.fsrs } : undefined,
        sm2: c.sm2 ? { ...c.sm2 } : undefined,
        createdAt: now + idx,
      };
    }
    return {
      id: uid(),
      front: c.front,
      back: c.back,
      tags: c.tags ? [...c.tags] : undefined,
      imageUrl: c.imageUrl,
      starred: false,
      hidden: isHidden,
      state: 'new',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: today,
      lapses: 0,
      createdAt: now + idx,
    };
  });

  const hiddenCount = cards.filter((c) => c.hidden).length;

  return { cards, rawTotal, deduplicatedCount, hiddenCount };
}

/**
 * Generates a smart suggested title based on selected decks and their course folder.
 */
export function suggestCombinedDeckTitle(selectedDecks: Deck[], folders: Folder[]): string {
  if (selectedDecks.length === 0) return '';
  if (selectedDecks.length === 1) return `${selectedDecks[0].name} (Copy)`;

  const folderIds = Array.from(new Set(selectedDecks.map((d) => d.folderId).filter(Boolean)));
  const sharedFolder =
    folderIds.length === 1 ? folders.find((f) => f.id === folderIds[0]) : undefined;

  const shortNames = selectedDecks.slice(0, 2).map((d) => d.name.trim());
  const suffix = selectedDecks.length > 2 ? ` + ${selectedDecks.length - 2} more` : '';
  const joined = `${shortNames.join(' + ')}${suffix}`;

  if (sharedFolder) {
    return `${sharedFolder.name} Combined: ${joined}`;
  }
  return `Combined: ${joined}`;
}

export interface CombineDecksModalProps {
  open: boolean;
  onClose: () => void;
  initialFolderId?: string | null;
  initialDeckIds?: string[];
  onCreated?: (deckId: string) => void;
}

export function CombineDecksModal({
  open,
  onClose,
  initialFolderId,
  initialDeckIds,
  onCreated,
}: CombineDecksModalProps) {
  const store = useStore();
  const toast = useToast();
  const allDecks = useMemo(
    () => store.decks.filter((d) => !d.isTemporaryExamSet),
    [store.decks],
  );
  const folders = store.folders;

  const [selectedDeckIds, setSelectedDeckIds] = useState<string[]>([]);
  const [sortMode, setSortMode] = useState<DeckSelectionSortMode>('name');
  const [filterQuery, setFilterQuery] = useState('');
  const [orderedDeckIds, setOrderedDeckIds] = useState<string[]>(() =>
    computeOrderedDeckIds(allDecks, folders, 'name'),
  );
  const [filterFolderId, setFilterFolderId] = useState<string | null>(initialFolderId ?? null);
  const [title, setTitle] = useState('');
  const [titleManuallyEdited, setTitleManuallyEdited] = useState(false);
  const [targetFolderId, setTargetFolderId] = useState<string>(initialFolderId ?? '');
  const [creatingNewFolder, setCreatingNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [deduplicate, setDeduplicate] = useState(true);
  const [preserveSrs, setPreserveSrs] = useState(false);
  const [keepHidden, setKeepHidden] = useState(true);
  const submitLockRef = useRef(false);
  const prevOpenRef = useRef(false);

  // Reset modal state only on false -> true open transition
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;

    submitLockRef.current = false;
    setSelectedDeckIds(initialDeckIds && initialDeckIds.length > 0 ? [...initialDeckIds] : []);
    setSortMode('name');
    setFilterQuery('');
    setOrderedDeckIds(computeOrderedDeckIds(allDecks, folders, 'name'));
    setFilterFolderId(initialFolderId ?? null);
    setTitle('');
    setTitleManuallyEdited(false);
    setTargetFolderId(initialFolderId ?? '');
    setCreatingNewFolder(false);
    setNewFolderName('');
    setDeduplicate(true);
    setPreserveSrs(false);
    setKeepHidden(true);
  }, [open, initialFolderId, initialDeckIds, allDecks, folders]);

  const effectiveOrderedIds = useMemo(() => {
    const allIds = new Set(allDecks.map((d) => d.id));
    const result: string[] = [];
    const seen = new Set<string>();
    for (const id of orderedDeckIds) {
      if (allIds.has(id) && !seen.has(id)) {
        result.push(id);
        seen.add(id);
      }
    }
    for (const id of computeOrderedDeckIds(allDecks, folders, sortMode)) {
      if (!seen.has(id)) {
        result.push(id);
        seen.add(id);
      }
    }
    return result;
  }, [allDecks, folders, orderedDeckIds, sortMode]);

  const orderedSelectedDecks = useMemo(() => {
    const selectedSet = new Set(selectedDeckIds);
    const byId = new Map(allDecks.map((d) => [d.id, d]));
    return effectiveOrderedIds
      .filter((id) => selectedSet.has(id))
      .map((id) => byId.get(id))
      .filter((d): d is Deck => Boolean(d));
  }, [effectiveOrderedIds, selectedDeckIds, allDecks]);

  const selectedDecks = orderedSelectedDecks;

  const sourceHiddenCardsCount = useMemo(
    () => selectedDecks.reduce((sum, d) => sum + d.cards.filter((c) => c.hidden).length, 0),
    [selectedDecks],
  );

  const suggestedTitle = useMemo(
    () => suggestCombinedDeckTitle(selectedDecks, folders),
    [selectedDecks, folders],
  );

  // Keep title synced with suggestion until user manually edits
  useEffect(() => {
    if (!titleManuallyEdited) {
      setTitle(suggestedTitle);
    }
  }, [suggestedTitle, titleManuallyEdited]);

  // Auto-select shared folder as target folder when user hasn't picked one yet
  useEffect(() => {
    if (selectedDecks.length === 0) return;
    const folderIds = Array.from(new Set(selectedDecks.map((d) => d.folderId).filter(Boolean)));
    if (folderIds.length === 1 && folderIds[0] && !targetFolderId && !creatingNewFolder) {
      setTargetFolderId(folderIds[0]);
    }
  }, [selectedDecks, targetFolderId, creatingNewFolder]);

  const preview = useMemo(
    () => buildCombinedDeckCards(selectedDecks, { deduplicate, preserveSrs, keepHidden }),
    [selectedDecks, deduplicate, preserveSrs, keepHidden],
  );

  const handleApplySortMode = (nextMode: DeckSelectionSortMode) => {
    setSortMode(nextMode);
    setOrderedDeckIds(computeOrderedDeckIds(allDecks, folders, nextMode));
  };

  const handleMoveDeckInGroup = (deckId: string, groupDecks: Deck[], direction: -1 | 1) => {
    const groupIds = groupDecks.map((d) => d.id);
    const vIdx = groupIds.indexOf(deckId);
    const targetVIdx = vIdx + direction;
    if (vIdx === -1 || targetVIdx < 0 || targetVIdx >= groupIds.length) return;
    const neighborId = groupIds[targetVIdx];

    const currentIds = [...effectiveOrderedIds];
    const fromIdx = currentIds.indexOf(deckId);
    const toIdx = currentIds.indexOf(neighborId);
    if (fromIdx === -1 || toIdx === -1) return;

    currentIds[fromIdx] = neighborId;
    currentIds[toIdx] = deckId;
    setOrderedDeckIds(currentIds);
  };

  // Group decks by folder in `effectiveOrderedIds` order and filter by `filterQuery`
  const groupedDecks = useMemo(() => {
    const groups: Array<{
      folder: Folder | null;
      decks: Deck[];
    }> = [];

    const byId = new Map(allDecks.map((d) => [d.id, d]));
    const orderedAllDecks = effectiveOrderedIds
      .map((id) => byId.get(id))
      .filter((d): d is Deck => Boolean(d));

    const q = filterQuery.trim().toLowerCase();
    const matchesFilter = (d: Deck) => !q || d.name.toLowerCase().includes(q);

    const activeFolders = filterFolderId ? folders.filter((f) => f.id === filterFolderId) : folders;

    for (const folder of activeFolders) {
      const folderDecks = orderedAllDecks.filter(
        (d) => d.folderId === folder.id && matchesFilter(d),
      );
      if (folderDecks.length > 0) {
        groups.push({ folder, decks: folderDecks });
      }
    }

    if (!filterFolderId) {
      const unassigned = orderedAllDecks.filter(
        (d) => (!d.folderId || !folders.some((f) => f.id === d.folderId)) && matchesFilter(d),
      );
      if (unassigned.length > 0) {
        groups.push({ folder: null, decks: unassigned });
      }
    }

    return groups;
  }, [allDecks, effectiveOrderedIds, folders, filterFolderId, filterQuery]);

  const toggleDeck = (deckId: string) => {
    setSelectedDeckIds((prev) =>
      prev.includes(deckId) ? prev.filter((id) => id !== deckId) : [...prev, deckId],
    );
  };

  const toggleAllInGroup = (groupDecks: Deck[]) => {
    const groupIds = groupDecks.map((d) => d.id);
    const allSelected = groupIds.every((id) => selectedDeckIds.includes(id));
    if (allSelected) {
      setSelectedDeckIds((prev) => prev.filter((id) => !groupIds.includes(id)));
    } else {
      setSelectedDeckIds((prev) => Array.from(new Set([...prev, ...groupIds])));
    }
  };

  const duplicateGroups = useMemo(() => findDuplicateDeckGroups(allDecks, folders), [allDecks, folders]);
  const [isDeduplicating, setIsDeduplicating] = useState(false);

  const handleDeduplicateInModal = async () => {
    setIsDeduplicating(true);
    try {
      const res = await safeDeduplicateDecks();
      if (res.success && res.summary.decksRemoved > 0) {
        toast.push(
          `Deduplicated sets: removed ${res.summary.decksRemoved} duplicate sets. Snapshot saved.`,
          { kind: 'success' },
        );
        setSelectedDeckIds([]);
      } else {
        toast.push('No duplicate sets found to merge', { kind: 'info' });
      }
    } catch {
      toast.push('Failed to deduplicate sets', { kind: 'error' });
    } finally {
      setIsDeduplicating(false);
    }
  };

  const handleCombine = () => {
    if (submitLockRef.current) return;
    if (orderedSelectedDecks.length < 2) {
      toast.push('Select at least 2 sets to combine', { kind: 'info' });
      return;
    }

    const finalTitle = (title.trim() || suggestedTitle || 'Combined Study Set').trim();
    submitLockRef.current = true;

    let resolvedFolderId: string | undefined = targetFolderId || undefined;
    if (creatingNewFolder && newFolderName.trim()) {
      const createdFolder = store.addFolder(newFolderName.trim(), 'indigo');
      resolvedFolderId = createdFolder.id;
    }

    const { cards, deduplicatedCount, hiddenCount } = buildCombinedDeckCards(orderedSelectedDecks, {
      deduplicate,
      preserveSrs,
      keepHidden,
    });

    const parsedSeed = cards.map((c) => ({
      front: c.front,
      back: c.back,
      tags: c.tags ? [...c.tags] : [],
    }));

    const createdDeck = store.addDeck(
      finalTitle,
      parsedSeed,
      `Combined from ${orderedSelectedDecks.length} sets`,
      resolvedFolderId,
    );

    // Ensure exact deep-cloned cards (including preserved SRS review state, images) are stored
    store.updateDeckCards(createdDeck.id, cards);

    // If maintaining FSRS / SRS scheduling, preserve FSRS scheduler configuration if any source deck was configured for FSRS
    if (preserveSrs) {
      const fsrsDeck = orderedSelectedDecks.find((d) => d.settings?.scheduler === 'fsrs');
      const hasFsrsCards = cards.some((c) => Boolean(c.fsrs));
      if (fsrsDeck || hasFsrsCards) {
        store.updateDeckMeta(createdDeck.id, {
          settings: {
            scheduler: 'fsrs',
            desiredRetention: fsrsDeck?.settings?.desiredRetention ?? 0.9,
            overrideGlobal: fsrsDeck?.settings?.overrideGlobal ?? true,
          },
        });
      }
    }

    const notes: string[] = [];
    if (deduplicate && deduplicatedCount > 0) {
      notes.push(`${deduplicatedCount} duplicate(s) merged`);
    }
    if (hiddenCount > 0) {
      notes.push(`${hiddenCount} hidden`);
    }
    const noteSuffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
    toast.push(`Created "${finalTitle}" with ${cards.length} cards${noteSuffix}`, {
      kind: 'success',
    });

    onClose();
    onCreated?.(createdDeck.id);
  };

  const canSubmit = selectedDecks.length >= 2 && preview.cards.length > 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Combine Flashcard Sets"
      subtitle="Merge multiple study sets into a brand-new set while keeping all original sets untouched."
      size="lg"
    >
      <div className="space-y-4" data-testid="combine-decks-modal">
        {/* 1. Live Counter & Quick Summary Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <Layers className="h-4 w-4 text-[var(--accent)] shrink-0" />
            <span className="font-mono tabular-nums" data-testid="combine-live-counter">
              {selectedDecks.length} {selectedDecks.length === 1 ? 'set' : 'sets'} selected ·{' '}
              {preview.cards.length} total cards
            </span>
            {deduplicate && preview.deduplicatedCount > 0 && (
              <span className="rounded-full bg-[var(--accent-subtle)] px-2 py-0.5 text-[11px] font-mono text-[var(--accent)]">
                {preview.deduplicatedCount} duplicate{preview.deduplicatedCount === 1 ? '' : 's'} merged
              </span>
            )}
            {preview.hiddenCount > 0 && (
              <span
                data-testid="combine-live-hidden-counter"
                className="rounded-full bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-[11px] font-mono text-amber-600 dark:text-amber-400 tabular-nums"
              >
                {preview.hiddenCount} hidden
              </span>
            )}
          </div>

          {allDecks.length > 1 && (
            <button
              type="button"
              onClick={() => {
                if (selectedDeckIds.length === allDecks.length) {
                  setSelectedDeckIds([]);
                } else {
                  setSelectedDeckIds([...effectiveOrderedIds]);
                }
              }}
              className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
            >
              {selectedDeckIds.length === allDecks.length ? 'Clear selection' : 'Select all sets'}
            </button>
          )}
        </div>

        {/* Duplicate Sets Notice */}
        {duplicateGroups.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
              <span>
                {duplicateGroups.length} duplicate set groups detected across your library.
              </span>
            </div>
            <button
              type="button"
              onClick={handleDeduplicateInModal}
              disabled={isDeduplicating}
              className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-[11px] shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isDeduplicating ? 'Deduplicating...' : 'Deduplicate Sets Now'}
            </button>
          </div>
        )}

        {/* Scope selector when opened from a course folder */}
        {initialFolderId && (
          <div className="flex items-center gap-1.5 pb-1">
            <span className="text-[11px] font-mono text-[var(--text-tertiary)] uppercase tracking-wider mr-1">
              Scope:
            </span>
            <button
              type="button"
              onClick={() => setFilterFolderId(initialFolderId)}
              className={cx(
                'h-7 px-3 rounded-full text-xs font-semibold transition cursor-pointer flex items-center gap-1.5',
                filterFolderId === initialFolderId
                  ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                  : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:text-[var(--text-primary)]',
              )}
            >
              <span>{folders.find((f) => f.id === initialFolderId)?.name || 'This Folder'} Sets</span>
            </button>
            <button
              type="button"
              onClick={() => setFilterFolderId(null)}
              className={cx(
                'h-7 px-3 rounded-full text-xs font-semibold transition cursor-pointer flex items-center gap-1.5',
                filterFolderId === null
                  ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                  : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:text-[var(--text-primary)]',
              )}
            >
              <span>All Courses / All Sets</span>
            </button>
          </div>
        )}

        {/* Search Filter & Sort Mode Pills */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-tertiary)]" />
            <input
              type="text"
              data-testid="combine-decks-filter-input"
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
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {COMBINE_SORT_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`combine-decks-sort-${m.id}`}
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

        {/* 2. Interactive Checklist of Sets Grouped by Course Folder */}
        <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1 scrollbar-thin">
          {groupedDecks.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-secondary)]">
              {filterQuery.trim()
                ? `No flashcard sets match "${filterQuery}".`
                : 'No flashcard sets available to combine yet.'}
            </div>
          ) : (
            groupedDecks.map(({ folder, decks: groupDecks }) => {
              const allInGroupSelected = groupDecks.every((d) => selectedDeckIds.includes(d.id));
              const courseColor = getCourseColor(folder?.color);
              return (
                <div
                  key={folder?.id ?? '__standalone__'}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={cx(
                          'h-2 w-2 rounded-full shrink-0',
                          folder ? courseColor.bg : 'bg-slate-400',
                        )}
                      />
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] truncate">
                        {folder ? folder.name : 'Standalone Sets'}
                      </span>
                      <span className="text-[11px] font-mono text-[var(--text-tertiary)] tabular-nums">
                        ({groupDecks.length})
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleAllInGroup(groupDecks)}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer shrink-0"
                    >
                      {allInGroupSelected ? 'Deselect folder' : 'Select all in folder'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {groupDecks.map((deck, idx) => {
                      const checked = selectedDeckIds.includes(deck.id);
                      const isFirst = idx === 0;
                      const isLast = idx === groupDecks.length - 1;
                      return (
                        <div
                          key={deck.id}
                          className={cx(
                            'flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition',
                            checked
                              ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold shadow-2xs'
                              : 'border-[var(--border-subtle)] bg-[var(--surface-base)]/60 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => toggleDeck(deck.id)}
                            aria-pressed={checked}
                            data-testid={`combine-deck-option-${deck.id}`}
                            className="flex items-center justify-between gap-2 min-w-0 flex-1 text-left cursor-pointer py-0.5"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={cx(
                                  'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition',
                                  checked
                                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
                                    : 'border-[var(--border-strong)] bg-transparent',
                                )}
                              >
                                {checked && <Check className="h-3 w-3 stroke-[3]" />}
                              </span>
                              <span className="truncate">{deck.name}</span>
                            </div>
                            <span className="font-mono text-[11px] text-[var(--text-tertiary)] tabular-nums shrink-0">
                              {deck.cards.length}
                            </span>
                          </button>

                          <div className="inline-flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              data-testid={`combine-deck-move-up-${deck.id}`}
                              disabled={isFirst}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleMoveDeckInGroup(deck.id, groupDecks, -1);
                              }}
                              aria-label={`Move ${deck.name} up`}
                              title="Move set up"
                              className="h-5 w-5 inline-flex items-center justify-center rounded border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                            >
                              <ArrowUp className="h-2.5 w-2.5" />
                            </button>
                            <button
                              type="button"
                              data-testid={`combine-deck-move-down-${deck.id}`}
                              disabled={isLast}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleMoveDeckInGroup(deck.id, groupDecks, 1);
                              }}
                              aria-label={`Move ${deck.name} down`}
                              title="Move set down"
                              className="h-5 w-5 inline-flex items-center justify-center rounded border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                            >
                              <ArrowDown className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 3. New Set Title & Target Course Folder */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="combine-set-title"
              className="block text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5"
            >
              New Set Title
            </label>
            <input
              id="combine-set-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleManuallyEdited(true);
              }}
              placeholder={suggestedTitle || 'e.g. AC113 Combined: Chapter 1 + Chapter 2'}
              className="input !py-2 !text-xs sm:!text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="combine-target-folder"
                className="block text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]"
              >
                Target Course Folder
              </label>
              <button
                type="button"
                onClick={() => setCreatingNewFolder((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
              >
                <FolderPlus className="h-3 w-3" />
                <span>{creatingNewFolder ? 'Choose existing' : 'New folder'}</span>
              </button>
            </div>

            {creatingNewFolder ? (
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New course folder name (e.g. AC116)"
                className="input !py-2 !text-xs sm:!text-sm"
              />
            ) : (
              <div className="relative">
                <FolderIcon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                <select
                  id="combine-target-folder"
                  value={targetFolderId}
                  onChange={(e) => setTargetFolderId(e.target.value)}
                  className="input !pl-8 !py-2 !text-xs sm:!text-sm cursor-pointer"
                >
                  <option value="">Standalone (No course folder)</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* 4. Deduplication, Hidden Cards, and Scheduling Mode Toggles */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setDeduplicate((d) => !d)}
              aria-pressed={deduplicate}
              data-testid="combine-toggle-deduplicate"
              className={cx(
                'flex items-start gap-2.5 rounded-xl border p-3 text-left transition cursor-pointer',
                deduplicate
                  ? 'border-[var(--accent)] bg-[var(--accent-subtle)]/60'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-card)]',
              )}
            >
              <span
                className={cx(
                  'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition',
                  deduplicate
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
                    : 'border-[var(--border-strong)]',
                )}
              >
                {deduplicate && <Check className="h-3 w-3 stroke-[3]" />}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  Deduplicate identical cards
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                  Merges cards with matching normalized question text so you never study duplicates.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setKeepHidden((k) => !k)}
              aria-pressed={keepHidden}
              data-testid="combine-toggle-keep-hidden"
              className={cx(
                'flex items-start gap-2.5 rounded-xl border p-3 text-left transition cursor-pointer',
                keepHidden
                  ? 'border-[var(--accent)] bg-[var(--accent-subtle)]/60'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-card)]',
              )}
            >
              <span
                className={cx(
                  'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition',
                  keepHidden
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
                    : 'border-[var(--border-strong)]',
                )}
              >
                {keepHidden && <Check className="h-3 w-3 stroke-[3]" />}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--text-primary)] flex items-center justify-between gap-1.5">
                  <span>Keep hidden cards hidden</span>
                  {sourceHiddenCardsCount > 0 && (
                    <span className="font-mono text-[10px] rounded-full px-1.5 py-0.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 tabular-nums">
                      {sourceHiddenCardsCount} in source
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                  {keepHidden
                    ? 'Preserves hidden status from source sets so excluded cards stay out of study.'
                    : 'Unhides all cards so every card is active and ready for study in the new set.'}
                </p>
              </div>
            </button>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Scheduling mode</span>
              </div>
              <span className="text-[11px] text-[var(--text-tertiary)] hidden sm:inline">
                Choose review schedule for the combined cards
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => setPreserveSrs(false)}
                aria-pressed={!preserveSrs}
                data-testid="combine-schedule-fresh"
                className={cx(
                  'rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer text-center',
                  !preserveSrs
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-2xs font-bold'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                Start fresh as New cards
              </button>
              <button
                type="button"
                onClick={() => setPreserveSrs(true)}
                aria-pressed={preserveSrs}
                data-testid="combine-schedule-preserve"
                className={cx(
                  'rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer text-center',
                  preserveSrs
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-2xs font-bold'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                Maintain FSRS / SRS scheduling
              </button>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] leading-snug pt-0.5">
              {preserveSrs
                ? 'Maintains all FSRS card stability, difficulty, review intervals, due dates, and study history from the source sets.'
                : 'Resets card intervals, due dates, and stability to day one so you can learn the combined deck from scratch.'}
            </p>
          </div>
        </div>

        {/* 5. Footer Actions */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <div>
            {selectedDecks.length < 2 && (
              <span className="text-[11px] font-mono text-amber-400">
                Select at least 2 sets to combine
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-secondary !py-2 !px-4 !text-xs">
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSubmit}
              onClick={handleCombine}
              data-testid="combine-submit-btn"
              className="btn-primary !py-2 !px-4 !text-xs cursor-pointer"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Create Combined Set ({preview.cards.length} cards)</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
