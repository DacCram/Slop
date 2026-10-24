import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Folder as FolderIcon, FolderPlus, Layers, Sparkles } from 'lucide-react';
import type { Deck, Folder, SRSCard } from '../types';
import { Modal } from './Modal';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { resolveDuplicates } from '../lib/duplicates';
import { findDuplicateDeckGroups, safeDeduplicateDecks } from '../lib/deckDeduplication';
import { srsToday } from '../lib/date';
import { cx, uid } from '../lib/util';
import { getCourseColor } from '../lib/courseColors';

export interface CombineOptions {
  deduplicate: boolean;
  preserveSrs: boolean;
}

/**
 * Pure helper that builds deep-cloned SRSCard objects from selected decks,
 * optionally deduplicating matching questions and either resetting SRS state
 * ("Start fresh as New cards") or preserving existing SRS review progress.
 * Source decks and their card references are never mutated.
 */
export function buildCombinedDeckCards(
  selectedDecks: Deck[],
  options: CombineOptions,
): { cards: SRSCard[]; rawTotal: number; deduplicatedCount: number } {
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

  const cards: SRSCard[] = processed.map((c, idx) => {
    if (options.preserveSrs) {
      return {
        ...c,
        id: uid(),
        tags: c.tags ? [...c.tags] : undefined,
        history: c.history ? c.history.map((h) => ({ ...h })) : undefined,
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
      hidden: false,
      state: 'new',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: today,
      lapses: 0,
      createdAt: now + idx,
    };
  });

  return { cards, rawTotal, deduplicatedCount };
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
  const allDecks = store.decks;
  const folders = store.folders;

  const [selectedDeckIds, setSelectedDeckIds] = useState<string[]>([]);
  const [filterFolderId, setFilterFolderId] = useState<string | null>(initialFolderId ?? null);
  const [title, setTitle] = useState('');
  const [titleManuallyEdited, setTitleManuallyEdited] = useState(false);
  const [targetFolderId, setTargetFolderId] = useState<string>(initialFolderId ?? '');
  const [creatingNewFolder, setCreatingNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [deduplicate, setDeduplicate] = useState(true);
  const [preserveSrs, setPreserveSrs] = useState(false);
  const submitLockRef = useRef(false);
  const prevOpenRef = useRef(false);

  // Reset modal state only on false -> true open transition
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;

    submitLockRef.current = false;
    setSelectedDeckIds(initialDeckIds && initialDeckIds.length > 0 ? [...initialDeckIds] : []);
    setFilterFolderId(initialFolderId ?? null);
    setTitle('');
    setTitleManuallyEdited(false);
    setTargetFolderId(initialFolderId ?? '');
    setCreatingNewFolder(false);
    setNewFolderName('');
    setDeduplicate(true);
    setPreserveSrs(false);
  }, [open, initialFolderId, initialDeckIds]);

  const selectedDecks = useMemo(
    () =>
      selectedDeckIds
        .map((id) => allDecks.find((d) => d.id === id))
        .filter((d): d is Deck => Boolean(d)),
    [selectedDeckIds, allDecks],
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
    () => buildCombinedDeckCards(selectedDecks, { deduplicate, preserveSrs }),
    [selectedDecks, deduplicate, preserveSrs],
  );

  // Group decks by folder for clean scanning and "Select all in folder" pills
  const groupedDecks = useMemo(() => {
    const groups: Array<{
      folder: Folder | null;
      decks: Deck[];
    }> = [];

    const activeFolders = filterFolderId ? folders.filter((f) => f.id === filterFolderId) : folders;

    for (const folder of activeFolders) {
      const folderDecks = allDecks.filter((d) => d.folderId === folder.id);
      if (folderDecks.length > 0) {
        groups.push({ folder, decks: folderDecks });
      }
    }

    if (!filterFolderId) {
      const unassigned = allDecks.filter(
        (d) => !d.folderId || !folders.some((f) => f.id === d.folderId),
      );
      if (unassigned.length > 0) {
        groups.push({ folder: null, decks: unassigned });
      }
    }

    return groups;
  }, [allDecks, folders, filterFolderId]);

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
    if (selectedDecks.length < 2) {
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

    const { cards, deduplicatedCount } = buildCombinedDeckCards(selectedDecks, {
      deduplicate,
      preserveSrs,
    });

    const parsedSeed = cards.map((c) => ({
      front: c.front,
      back: c.back,
      tags: c.tags ? [...c.tags] : [],
    }));

    const createdDeck = store.addDeck(
      finalTitle,
      parsedSeed,
      `Combined from ${selectedDecks.length} sets`,
      resolvedFolderId,
    );

    // Ensure exact deep-cloned cards (including preserved SRS review state, images) are stored
    store.updateDeckCards(createdDeck.id, cards);

    const dedupNote =
      deduplicate && deduplicatedCount > 0 ? ` (${deduplicatedCount} duplicate(s) merged)` : '';
    toast.push(`Created "${finalTitle}" with ${cards.length} cards${dedupNote}`, {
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
      <div className="space-y-5" data-testid="combine-decks-modal">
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
          </div>

          {allDecks.length > 1 && (
            <button
              type="button"
              onClick={() => {
                if (selectedDeckIds.length === allDecks.length) {
                  setSelectedDeckIds([]);
                } else {
                  setSelectedDeckIds(allDecks.map((d) => d.id));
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

        {/* 2. Interactive Checklist of Sets Grouped by Course Folder */}
        <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1 scrollbar-thin">
          {groupedDecks.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-secondary)]">
              No flashcard sets available to combine yet.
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
                    {groupDecks.map((deck) => {
                      const checked = selectedDeckIds.includes(deck.id);
                      return (
                        <button
                          key={deck.id}
                          type="button"
                          onClick={() => toggleDeck(deck.id)}
                          aria-pressed={checked}
                          data-testid={`combine-deck-option-${deck.id}`}
                          className={cx(
                            'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition cursor-pointer',
                            checked
                              ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold shadow-2xs'
                              : 'border-[var(--border-subtle)] bg-[var(--surface-base)]/60 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                          )}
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

        {/* 4. Deduplication & Scheduling Mode Toggles */}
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

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 space-y-1.5">
            <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Scheduling mode</span>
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
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-2xs'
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
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-2xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                Preserve SRS progress
              </button>
            </div>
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
