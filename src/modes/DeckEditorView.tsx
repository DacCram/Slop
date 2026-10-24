import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  Download,
  Eye,
  EyeOff,
  ImageIcon,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import type { Deck, Folder, ParsedCard, SRSCard } from '../types';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { FormattedCardText } from '../components/FormattedCardText';
import { AutoResizeTextarea } from '../components/AutoResizeTextarea';
import { BatchSyncModal, type SyncMode } from '../components/BatchSyncModal';
import { compressImageFile } from '../lib/imageUpload';
import { applySmartMerge } from '../lib/sync';
import { cardsToAnkiTSV } from '../lib/csv';
import { exportDeckToCsv, getDeckCsvFilename } from '../lib/backup/export';
import { downloadFile } from '../lib/storage';
import { deckCounts, MATURE_INTERVAL } from '../lib/sm2';
import { srsToday } from '../lib/date';
import { findDuplicateGroups, normalizeText, resolveDuplicates, type DuplicateGroup } from '../lib/duplicates';
import { cx, uid } from '../lib/util';
import { extractAllTags, addTagToCard, removeTagFromCard, normalizeTag } from '../lib/features/tags';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import type { StudySwitcherMode } from '../components/StudyModeSwitcher';

interface DeckEditorViewProps {
  deck: Deck;
  folders: Folder[];
  onDone: () => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
  initialFocusCardId?: string | null;
  focusNonce?: number;
}

type FilterKey = 'all' | 'new' | 'learning' | 'graduated' | 'mature' | 'hidden' | 'duplicates';

export function DeckEditorView({
  deck,
  folders,
  onDone,
  onSwitchMode: _onSwitchMode,
  initialFocusCardId,
  focusNonce,
}: DeckEditorViewProps) {
  const store = useStore();
  const toast = useToast();
  const [deckName, setDeckName] = useState(deck.name);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [displayLimit, setDisplayLimit] = useState(50);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [safeForSpreadsheets, setSafeForSpreadsheets] = useState(false);
  const [focusNewCardId, setFocusNewCardId] = useState<string | null>(initialFocusCardId ?? null);
  const [highlightedCardId, setHighlightedCardId] = useState<string | null>(initialFocusCardId ?? null);

  const cardIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    deck.cards.forEach((c, idx) => map.set(c.id, idx));
    return map;
  }, [deck.cards]);

  const frontRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());

  // Keep local deckName in sync with deck updates
  useEffect(() => {
    setDeckName(deck.name);
  }, [deck.name]);

  // Sync prop changes when user clicks a search result (handles repeat searches via focusNonce)
  useEffect(() => {
    if (initialFocusCardId) {
      setFocusNewCardId(initialFocusCardId);
      setHighlightedCardId(initialFocusCardId);
      const timer = setTimeout(() => {
        setHighlightedCardId((curr) => (curr === initialFocusCardId ? null : curr));
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [initialFocusCardId, focusNonce]);

  // Close export dropdown on Escape
  useEffect(() => {
    if (!exportOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exportOpen]);

  // Focus, center, and highlight specific card if requested
  useEffect(() => {
    if (!focusNewCardId) return;

    const targetId = focusNewCardId;
    const cardExists = deck.cards.some((c) => c.id === targetId);
    if (!cardExists) {
      setFocusNewCardId(null);
      return;
    }

    // Reset local search so the card is rendered in the list
    if (search) {
      setSearch('');
    }

    // Reset filter if the card would otherwise be filtered out
    const targetCard = deck.cards.find((c) => c.id === targetId);
    if (targetCard && filter !== 'all') {
      if (
        (filter === 'new' && targetCard.state !== 'new') ||
        (filter === 'learning' && targetCard.state !== 'learning') ||
        (filter === 'mature' && (targetCard.state !== 'review' || targetCard.interval < MATURE_INTERVAL)) ||
        filter === 'duplicates'
      ) {
        setFilter('all');
      }
    }

    const targetIdx = cardIndexMap.get(targetId) ?? -1;
    if (targetIdx >= 0) {
      setDisplayLimit((curr) => (curr <= targetIdx ? targetIdx + 25 : curr));
    }

    // Robust multi-pass scroll & center enforcement across the entire Framer Motion transition window (1000ms)
    let attempts = 0;
    const maxAttempts = 20; // 20 * 50ms = 1000ms
    let hasFocused = false;

    const interval = setInterval(() => {
      attempts++;
      const cardRow = document.getElementById(`card-row-${targetId}`);
      const scrollContainer = cardRow?.closest('main') || document.querySelector('main');

      if (cardRow && scrollContainer) {
        const containerRect = scrollContainer.getBoundingClientRect();
        const cardRect = cardRow.getBoundingClientRect();

        const idealScrollTop = Math.max(
          0,
          scrollContainer.scrollTop +
            (cardRect.top - containerRect.top) -
            scrollContainer.clientHeight / 2 +
            cardRect.height / 2,
        );

        const currentOffsetFromCenter = Math.abs(
          (cardRect.top - containerRect.top) -
            (scrollContainer.clientHeight / 2 - cardRect.height / 2),
        );

        // Apply scroll if card is not already centered
        if (currentOffsetFromCenter > 40) {
          if (attempts <= 2) {
            // First 1-2 attempts: smooth scroll
            scrollContainer.scrollTo({
              top: idealScrollTop,
              behavior: 'smooth',
            });
          } else {
            // After 150ms+ (when enter transition settles or if smooth scroll was aborted by reflow):
            // apply direct scrollTop to guarantee instant centering
            scrollContainer.scrollTop = idealScrollTop;
          }
        }

        // Focus front textarea once centered or after animation settles (at ~200ms)
        if (!hasFocused && (currentOffsetFromCenter <= 50 || attempts >= 4)) {
          hasFocused = true;
          const el = frontRefs.current.get(targetId) || cardRow.querySelector('textarea');
          if (el) {
            try {
              el.focus({ preventScroll: true });
            } catch {
              el.focus();
            }
          }
        }
      }

      if (attempts >= maxAttempts) {
        clearInterval(interval);
        setFocusNewCardId(null);
      }
    }, 50);

    return () => {
      clearInterval(interval);
    };
  }, [focusNewCardId, deck.cards, search, filter]);

  // Deck counts & metrics
  const counts = useMemo(() => deckCounts(deck, Date.now()), [deck]);
  const maturePct = counts.total ? Math.round((counts.mature / counts.total) * 100) : 0;
  const dueTotal = counts.new + counts.learning + counts.review;

  // Session snapshot for reverting changes and undeleting cards
  const initialCardsSnapshot = useRef<SRSCard[]>(deck.cards.map((c) => ({ ...c })));
  const [sessionDeletedCards, setSessionDeletedCards] = useState<{ card: SRSCard; originalIndex: number }[]>([]);

  // Track whether any changes occurred this session
  const hasSessionChanges = useMemo(() => {
    if (sessionDeletedCards.length > 0) return true;
    if (deck.cards.length !== initialCardsSnapshot.current.length) return true;
    return deck.cards.some((c, i) => {
      const init = initialCardsSnapshot.current[i];
      if (!init) return true;
      return (
        c.id !== init.id ||
        c.front !== init.front ||
        c.back !== init.back ||
        c.hidden !== init.hidden
      );
    });
  }, [deck.cards, sessionDeletedCards]);

  // Undelete deleted cards from this session
  const handleUndelete = useCallback(
    (cardsToRestore?: SRSCard[]) => {
      const targetCards = cardsToRestore ?? (sessionDeletedCards.length > 0 ? [sessionDeletedCards[0].card] : []);
      if (targetCards.length === 0) return;
      store.restoreCards(deck.id, targetCards);
      const restoredIds = new Set(targetCards.map((c) => c.id));
      setSessionDeletedCards((prev) => prev.filter((item) => !restoredIds.has(item.card.id)));
      toast.push(`Restored ${targetCards.length} card(s)`, { kind: 'success' });
    },
    [deck.id, sessionDeletedCards, store, toast],
  );

  // Revert all edits and undelete all cards from this session
  const handleRevertSession = useCallback(() => {
    store.updateDeckCards(deck.id, initialCardsSnapshot.current.map((c) => ({ ...c })));
    setSessionDeletedCards([]);
    toast.push('Reverted all changes & restored deleted cards from this session', { kind: 'info' });
  }, [deck.id, store, toast]);

  // Toggle card hidden status (hide from study/learn while keeping searchable)
  const handleToggleHidden = useCallback(
    (card: SRSCard) => {
      const nextHidden = !card.hidden;
      store.updateCard(deck.id, card.id, { hidden: nextHidden });
      toast.push(nextHidden ? 'Card hidden from study queue (still searchable)' : 'Card unhidden for study');
    },
    [deck.id, store, toast],
  );

  // Global keyboard shortcut: Ctrl+Z outside of inputs to undelete
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        const tag = document.activeElement?.tagName;
        if (sessionDeletedCards.length > 0 && tag !== 'TEXTAREA' && tag !== 'INPUT') {
          e.preventDefault();
          handleUndelete();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sessionDeletedCards, handleUndelete]);

  // Save deck title on blur or Enter
  const handleTitleBlur = () => {
    const trimmed = deckName.trim();
    if (trimmed && trimmed !== deck.name) {
      store.updateDeckMeta(deck.id, { name: trimmed });
      toast.push('Deck title updated');
    } else {
      setDeckName(deck.name);
    }
  };

  // Add a new card to the deck
  const handleAddCard = useCallback(() => {
    const newCard = store.addCard(deck.id, '', '');
    setFocusNewCardId(newCard.id);
    toast.push('New card added', { duration: 1500 });
  }, [deck.id, store, toast]);

  // Duplicate a card
  const handleDuplicate = useCallback(
    (card: SRSCard) => {
      const index = deck.cards.findIndex((c) => c.id === card.id);
      const clone: SRSCard = {
        ...card,
        id: uid(),
        front: card.front,
        back: card.back,
        hidden: card.hidden,
        createdAt: Date.now(),
        state: 'new',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
      };
      const updated = [...deck.cards];
      updated.splice(index + 1, 0, clone);
      store.updateDeckCards(deck.id, updated);
      setFocusNewCardId(clone.id);
      toast.push('Card duplicated');
    },
    [deck.cards, deck.id, store, toast],
  );

  // Delete card with undo and session tracking
  const handleDelete = useCallback(
    (cardId: string) => {
      const index = deck.cards.findIndex((c) => c.id === cardId);
      const card = deck.cards.find((c) => c.id === cardId);
      if (card) {
        setSessionDeletedCards((prev) => [{ card, originalIndex: index }, ...prev]);
      }
      const removed = store.deleteCards(deck.id, [cardId]);
      toast.push(`Card #${index + 1} deleted`, {
        kind: 'info',
        action: {
          label: 'Undelete',
          onClick: () => handleUndelete(card ? [card] : removed),
        },
      });
    },
    [deck.cards, deck.id, handleUndelete, store, toast],
  );

  // Move card up/down
  const handleMove = useCallback(
    (index: number, direction: -1 | 1) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= deck.cards.length) return;
      const updated = [...deck.cards];
      const [item] = updated.splice(index, 1);
      updated.splice(targetIndex, 0, item);
      store.updateDeckCards(deck.id, updated);
    },
    [deck.cards, deck.id, store],
  );

  // Apply batch sync
  const handleApplySync = (mode: SyncMode, incoming: ParsedCard[], removeMissing = false) => {
    if (mode === 'merge') {
      const res = applySmartMerge(deck.cards, incoming, removeMissing);
      store.updateDeckCards(deck.id, res.cards);
      toast.push(
        `Merged: +${res.diff.added} new, ~${res.diff.updated} updated${
          res.diff.removed > 0 ? `, -${res.diff.removed} removed` : ''
        }`,
      );
    } else if (mode === 'append') {
      store.appendCards(deck.id, incoming);
      toast.push(`Appended ${incoming.length} new cards`);
    } else {
      const freshCards = incoming.map((c) => ({
        id: uid(),
        front: c.front,
        back: c.back,
        tags: c.tags,
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: srsToday(),
        state: 'new' as const,
        createdAt: Date.now(),
      }));
      store.updateDeckCards(deck.id, freshCards);
      toast.push(`Replaced deck with ${incoming.length} cards`);
    }
  };

  // Export functions
  const handleExport = (kind: 'csv' | 'tsv' | 'json') => {
    const filename = getDeckCsvFilename(deck.name);
    const baseName = filename.replace(/\.csv$/i, '');
    if (kind === 'csv') downloadFile(filename, exportDeckToCsv(deck, { safeForSpreadsheets }), 'text/csv;charset=utf-8');
    else if (kind === 'tsv') downloadFile(`${baseName}_anki.txt`, cardsToAnkiTSV(deck.cards), 'text/tab-separated-values;charset=utf-8');
    else downloadFile(`${baseName}.recall.json`, JSON.stringify(deck, null, 2), 'application/json');
    setExportOpen(false);
    toast.push(`Exported ${deck.cards.length} cards`);
  };

  // Duplicate analysis
  const duplicateGroups = useMemo(() => findDuplicateGroups(deck.cards), [deck.cards]);
  const exactDupCount = duplicateGroups.filter((g) => g.type === 'exact').length;
  const conflictDupCount = duplicateGroups.filter((g) => g.type === 'question-only').length;
  const duplicateCardIds = useMemo(() => {
    const set = new Set<string>();
    duplicateGroups.forEach((g) => {
      g.cards.forEach((c) => {
        if (c.id) set.add(c.id);
      });
    });
    return set;
  }, [duplicateGroups]);
  const dupCardsTotal = duplicateCardIds.size;

  const duplicateGroupMap = useMemo(() => {
    const map = new Map<string, DuplicateGroup>();
    duplicateGroups.forEach((g) => {
      g.cards.forEach((c) => {
        if (c.id) map.set(c.id, g);
      });
    });
    return map;
  }, [duplicateGroups]);

  const handleAutoDeduplicate = () => {
    const res = resolveDuplicates(deck.cards, 'keep-first');
    store.updateDeckCards(deck.id, res.resolvedCards);
    toast.push(`Removed ${res.removedIndices.length} duplicate card(s)`);
  };

  const handleMergeDuplicates = () => {
    const res = resolveDuplicates(deck.cards, 'merge');
    store.updateDeckCards(deck.id, res.resolvedCards);
    toast.push(
      `Merged answers for ${res.mergedIndices.length} question(s), removed ${res.removedIndices.length} duplicate(s)`,
    );
  };

  const handleKeepOnlyThisCard = (card: SRSCard) => {
    const norm = normalizeText(card.front);
    const remaining = deck.cards.filter((c) => c.id === card.id || normalizeText(c.front) !== norm);
    store.updateDeckCards(deck.id, remaining);
    toast.push('Kept only this card for this question');
  };

  // Tags list across deck
  const allDeckTags = useMemo(() => extractAllTags(deck.cards), [deck.cards]);

  // Filtered cards list
  const q = search.trim().toLowerCase();
  const hiddenCount = deck.cards.filter((c) => c.hidden).length;

  const filteredCards = useMemo(() => {
    return deck.cards.filter((c) => {
      if (filter === 'new' && c.state !== 'new') return false;
      if (filter === 'learning' && c.state !== 'learning') return false;
      if (filter === 'graduated' && !(c.state === 'review' && c.interval < MATURE_INTERVAL)) return false;
      if (filter === 'mature' && !(c.interval >= MATURE_INTERVAL)) return false;
      if (filter === 'hidden' && !c.hidden) return false;
      if (filter === 'duplicates' && !duplicateCardIds.has(c.id)) return false;
      if (tagFilter && !c.tags?.some((t) => normalizeTag(t) === normalizeTag(tagFilter))) return false;
      if (q && !c.front.toLowerCase().includes(q) && !c.back.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [deck.cards, filter, tagFilter, q, duplicateCardIds]);

  // Reset display limit when filter/search changes
  useEffect(() => {
    setDisplayLimit(50);
  }, [search, filter, tagFilter]);

  // Sliced cards for performant DOM rendering (prevents rendering 5,000+ textareas simultaneously)
  const visibleEditorCards = useMemo(() => {
    return filteredCards.slice(0, displayLimit);
  }, [filteredCards, displayLimit]);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 pb-24">
      {/* ---------------------------------------------------------------------------------- */}
      {/* 1. Header & Controls */}
      {/* ---------------------------------------------------------------------------------- */}
      <div className="panel p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          {/* Left: Exit breadcrumb, session revert, undelete & inline editable title */}
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={onDone}
                className="group inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition"
              >
                <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
                <span>Return to Study</span>
              </button>

              {/* Session Revert / Undelete Controls */}
              {hasSessionChanges && (
                <button
                  type="button"
                  onClick={handleRevertSession}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition shadow-2xs"
                  title="Revert all changes and restore deleted cards from this session"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
                  <span>Revert Session Changes</span>
                </button>
              )}

              {sessionDeletedCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleUndelete()}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] transition shadow-2xs"
                  title="Restore the most recently deleted card (Ctrl+Z)"
                >
                  <Undo2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>Undelete Card ({sessionDeletedCards.length})</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <input
                type="text"
                value={deckName}
                onChange={(e) => setDeckName(e.target.value)}
                onBlur={handleTitleBlur}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  }
                }}
                className="min-w-[280px] sm:min-w-[360px] max-w-xl flex-1 font-sans text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] bg-transparent border-b border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20 focus:outline-none transition py-0.5 rounded-sm"
                placeholder="Deck Title..."
                aria-label="Deck title"
              />
            </div>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {/* Course Folder Dropdown */}
            <div className="relative">
              <select
                value={deck.folderId ?? ''}
                onChange={(e) => {
                  const val = e.target.value || undefined;
                  store.assignDeckToFolder(deck.id, val);
                  toast.push('Course folder updated');
                }}
                className="input !h-9 !py-1 !pl-3 pr-7 text-xs font-semibold"
                aria-label="Assign to course folder"
              >
                <option value="">No Course (Unassigned)</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    📁 {f.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Batch Sync CSV Button */}
            <button
              onClick={() => setSyncModalOpen(true)}
              className="btn-secondary !h-9 !py-1.5 text-xs font-semibold flex items-center gap-1.5"
              title="Import or Sync updated CSV"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>Import / Sync CSV</span>
            </button>

            {/* Export Dropdown */}
            <div className="relative">
              <button
                onClick={() => setExportOpen((o) => !o)}
                className="btn-secondary !h-9 !py-1.5 text-xs font-semibold flex items-center gap-1.5"
                aria-expanded={exportOpen}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export</span>
                <ChevronDown className="h-3 w-3" />
              </button>

              <AnimatePresence>
                {exportOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setExportOpen(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.97 }}
                      className="absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <label className="flex items-center gap-2 px-3 py-2 text-[11px] font-medium text-slate-600 dark:text-zinc-400 border-b border-slate-100 dark:border-white/5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={safeForSpreadsheets}
                          onChange={(e) => setSafeForSpreadsheets(e.target.checked)}
                          className="rounded border-slate-300 text-[var(--accent-primary)] focus:ring-0"
                        />
                        <span>Safe for Spreadsheets</span>
                      </label>
                      <button
                        onClick={() => handleExport('csv')}
                        className="w-full text-left rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-800 transition"
                      >
                        Export as CSV (Gemini format)
                      </button>
                      <button
                        onClick={() => handleExport('tsv')}
                        className="w-full text-left rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-800 transition"
                      >
                        Export as Anki TSV
                      </button>
                      <button
                        onClick={() => handleExport('json')}
                        className="w-full text-left rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-800 transition"
                      >
                        Export JSON (with SRS progress)
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>

            {/* Done / Save Button */}
            <button
              onClick={onDone}
              className="btn-primary !h-9 !px-4 !py-1.5 text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Done</span>
            </button>
          </div>
        </div>

        {/* Card Stats Summary Pill */}
        <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-white/[0.06] text-xs font-mono text-slate-500 dark:text-zinc-400">
          <div className="flex items-center gap-3">
            <span>
              Total:{' '}
              <strong className="text-slate-800 dark:text-zinc-200">
                {hiddenCount > 0
                  ? `${deck.cards.length} cards (${counts.total} active, ${hiddenCount} hidden)`
                  : `${counts.total} ${counts.total === 1 ? 'card' : 'cards'}`}
              </strong>
            </span>
            <span>·</span>
            <span>Mature: <strong className="text-emerald-600 dark:text-emerald-400">{maturePct}%</strong></span>
            <span>·</span>
            <span>Due for Review: <strong className="text-sky-600 dark:text-sky-400">{dueTotal}</strong></span>
            {counts.newTotal > 0 && _onSwitchMode && (
              <>
                <span>·</span>
                <button
                  type="button"
                  data-testid="deck-quick-learn-btn"
                  onClick={() => _onSwitchMode('quick-learn' as any)}
                  className="inline-flex items-center gap-1 font-sans text-xs font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-lg hover:bg-emerald-500/20 transition cursor-pointer"
                  title="Rapid 30s survey over unseen cards"
                >
                  <Zap className="h-3 w-3 text-emerald-400" />
                  <span>Quick-Learn ({counts.newTotal} new)</span>
                </button>
              </>
            )}
          </div>

          <button
            onClick={handleAddCard}
            className="flex items-center gap-1 font-sans text-xs font-bold text-[var(--accent-primary)] hover:opacity-80 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>+ Add Card</span>
          </button>
        </div>
      </div>

      {/* ---------------------------------------------------------------------------------- */}
      {/* 2. Search & Filter Bar */}
      {/* ---------------------------------------------------------------------------------- */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* Search Input */}
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${deck.cards.length} cards...`}
            className="input !h-9 !pl-9 text-xs"
            aria-label="Search cards in deck"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="icon-btn absolute right-1.5 top-1/2 !h-6 !w-6 -translate-y-1/2"
              aria-label="Clear search"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 self-start sm:self-auto overflow-x-auto max-w-full pb-1 sm:pb-0">
          {(
            [
              ['all', `All (${deck.cards.length})`],
              ['new', `New (${counts.newTotal})`],
              ['learning', `Learning (${counts.learningTotal})`],
              ['graduated', `Graduated (${counts.learned})`],
              ['mature', `Mature (${counts.mature})`],
              ...(hiddenCount > 0 ? ([['hidden', `Hidden (${hiddenCount})`]] as [FilterKey, string][]) : []),
              ...(dupCardsTotal > 0 ? ([['duplicates', `Duplicates (${dupCardsTotal})`]] as [FilterKey, string][]) : []),
            ] as [FilterKey, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={cx(
                'rounded-lg px-2.5 py-1 text-xs font-semibold transition',
                filter === key
                  ? key === 'duplicates'
                    ? 'bg-amber-500 text-white shadow-xs'
                    : key === 'hidden'
                    ? 'bg-zinc-700 text-white shadow-xs'
                    : 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-xs'
                  : key === 'duplicates'
                    ? 'border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
                    : key === 'hidden'
                    ? 'border border-zinc-500/30 bg-zinc-500/10 text-zinc-400 hover:bg-zinc-500/20'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Tag Filter Strip (if tags exist in deck) */}
      {isFeatureEnabled('tags') && allDeckTags.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap text-xs font-mono px-1">
          <span className="text-[11px] font-bold text-[var(--text-tertiary)] flex items-center gap-1">
            <Tag className="h-3 w-3" /> Tags:
          </span>
          {tagFilter && (
            <button
              type="button"
              onClick={() => setTagFilter(null)}
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] cursor-pointer"
            >
              All Tags
            </button>
          )}
          {allDeckTags.map(({ tag, count }) => {
            const isSelected = tagFilter === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setTagFilter(isSelected ? null : tag)}
                className={cx(
                  'rounded-full px-2.5 py-0.5 text-[11px] transition cursor-pointer flex items-center gap-1',
                  isSelected
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] font-bold shadow-xs'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--accent)]/40',
                )}
              >
                <span>#{tag}</span>
                <span className="opacity-70 text-[10px]">({count})</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Duplicate Flashcards Alert & Resolution Banner */}
      {duplicateGroups.length > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-amber-800 dark:text-amber-200 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
              <span>
                ⚠ {dupCardsTotal} duplicate cards detected across {duplicateGroups.length} questions ({exactDupCount} exact, {conflictDupCount} conflicting)
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={handleAutoDeduplicate}
                className="btn-secondary !px-3 text-xs font-semibold bg-white/80 dark:bg-zinc-800/80 hover:bg-white dark:hover:bg-zinc-700 border-amber-500/30 text-amber-900 dark:text-amber-100"
              >
                Auto-Deduplicate (Keep First)
              </button>
              <button
                onClick={handleMergeDuplicates}
                className="btn-primary !px-3 text-xs font-semibold shadow-xs"
              >
                Merge Answers
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------------------------- */}
      {/* 3. Inline Card Editor Table / List */}
      {/* ---------------------------------------------------------------------------------- */}
      <div className="space-y-3">
        {filteredCards.length === 0 ? (
          <div className="panel p-10 text-center text-slate-400 dark:text-zinc-500 text-sm">
            {deck.cards.length === 0 ? (
              <div className="space-y-3">
                <p>This deck has no cards yet.</p>
                <button onClick={handleAddCard} className="btn-primary !px-4 !py-2 text-xs">
                  <Plus className="h-4 w-4" /> Add your first card
                </button>
              </div>
            ) : (
              <p>No cards matched your search or filter.</p>
            )}
          </div>
        ) : (
          <>
            {visibleEditorCards.map((card) => {
              const actualIndex = cardIndexMap.get(card.id) ?? 0;
              const isFirst = actualIndex === 0;
              const isLast = actualIndex === deck.cards.length - 1;

              return (
                <CardEditorRow
                  key={card.id}
                  card={card}
                  index={actualIndex + 1}
                  isFirst={isFirst}
                  isLast={isLast}
                  isHighlighted={highlightedCardId === card.id}
                  duplicateGroup={duplicateGroupMap.get(card.id)}
                  onKeepOnlyThis={() => handleKeepOnlyThisCard(card)}
                  frontRef={(el) => {
                    if (el) frontRefs.current.set(card.id, el);
                    else frontRefs.current.delete(card.id);
                  }}
                  onChange={(front, back) => {
                    store.updateCard(deck.id, card.id, { front, back });
                  }}
                  onToggleHidden={() => handleToggleHidden(card)}
                  onDuplicate={() => handleDuplicate(card)}
                  onDelete={() => handleDelete(card.id)}
                  onMoveUp={() => handleMove(actualIndex, -1)}
                  onMoveDown={() => handleMove(actualIndex, 1)}
                  onEnterInBack={() => {
                    handleAddCard();
                  }}
                  onUpdateTags={(tags) => {
                    store.updateCard(deck.id, card.id, { tags });
                  }}
                  onUpdateImageUrl={(imageUrl) => {
                    store.updateCard(deck.id, card.id, { imageUrl });
                  }}
                />
              );
            })}

            {/* Incremental Load More Control */}
            {filteredCards.length > visibleEditorCards.length && (
              <div className="flex justify-center pt-2 pb-1">
                <button
                  type="button"
                  onClick={() => setDisplayLimit((prev) => prev + 50)}
                  className="btn-secondary !px-5 !py-2 text-xs font-semibold shadow-xs"
                >
                  Showing {visibleEditorCards.length} of {filteredCards.length} cards · Load 50 more
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Floating/Docked Add Card Button */}
      <div className="pt-2 flex justify-center">
        <button
          onClick={handleAddCard}
          className="btn-secondary !px-6 !py-2.5 text-xs font-bold flex items-center gap-2 shadow-sm border-dashed"
        >
          <Plus className="h-4 w-4 text-[var(--accent-primary)]" />
          <span>+ Add Another Card (or press Ctrl+Enter in editor)</span>
        </button>
      </div>

      {/* Batch Sync Modal */}
      <BatchSyncModal
        open={syncModalOpen}
        deck={deck}
        onClose={() => setSyncModalOpen(false)}
        onApply={handleApplySync}
      />
    </div>
  );
}

interface CardEditorRowProps {
  card: SRSCard;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  isHighlighted?: boolean;
  duplicateGroup?: DuplicateGroup;
  onKeepOnlyThis?: () => void;
  frontRef: (el: HTMLTextAreaElement | null) => void;
  onChange: (front: string, back: string) => void;
  onToggleHidden: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onEnterInBack: () => void;
  onUpdateTags?: (tags: string[]) => void;
  onUpdateImageUrl?: (imageUrl: string | undefined) => void;
}

function CardEditorRow({
  card,
  index,
  isFirst,
  isLast,
  isHighlighted = false,
  duplicateGroup,
  onKeepOnlyThis,
  frontRef,
  onChange,
  onToggleHidden,
  onDuplicate,
  onDelete,
  onMoveUp,
  onMoveDown,
  onEnterInBack,
  onUpdateTags,
  onUpdateImageUrl,
}: CardEditorRowProps) {
  const [front, setFront] = useState(card.front);
  const [back, setBack] = useState(card.back);
  const [showPreview, setShowPreview] = useState(false);
  const [showImageInput, setShowImageInput] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [showTagInput, setShowTagInput] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setFront(card.front);
  }, [card.front]);

  useEffect(() => {
    setBack(card.back);
  }, [card.back]);

  const handleBlur = () => {
    if (front !== card.front || back !== card.back) {
      onChange(front, back);
    }
  };

  const handlePasteImage = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const file = e.clipboardData?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      e.preventDefault();
      try {
        const dataUrl = await compressImageFile(file);
        onUpdateImageUrl?.(dataUrl);
      } catch (err: unknown) {
        alert(err instanceof Error ? err.message : 'Failed to compress image');
      }
    }
  };

  const handleKeyDownWithBold = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    isBack: boolean,
  ) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B')) {
      const textarea = e.currentTarget;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      if (start !== end) {
        e.preventDefault();
        const currentVal = isBack ? back : front;
        const selected = currentVal.substring(start, end);
        const wrapped = `**${selected}**`;
        const nextVal = currentVal.substring(0, start) + wrapped + currentVal.substring(end);
        if (isBack) {
          setBack(nextVal);
          onChange(front, nextVal);
        } else {
          setFront(nextVal);
          onChange(nextVal, back);
        }
        setTimeout(() => {
          textarea.focus();
          textarea.setSelectionRange(start, start + wrapped.length);
        }, 0);
        return;
      }
    }

    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleBlur();
      onEnterInBack();
    }
  };

  // SRS interval badge
  const srsBadge = useMemo(() => {
    if (card.state === 'new') {
      return (
        <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold text-sky-600 dark:text-sky-400 border border-sky-500/20 font-mono">
          New
        </span>
      );
    }
    if (card.state === 'learning') {
      return (
        <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400 border border-amber-500/20 font-mono">
          Learn
        </span>
      );
    }
    return (
      <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-mono">
        {card.interval}d
      </span>
    );
  }, [card.state, card.interval]);

  return (
    <div
      id={`card-row-${card.id}`}
      className={cx(
        'panel group p-3.5 sm:p-4 transition-all duration-300',
        isHighlighted
          ? 'ring-2 ring-[var(--accent-primary)] ring-offset-2 ring-offset-[var(--bg-app)] shadow-xl shadow-[var(--accent-glow)]/40 border-[var(--accent-primary)]'
          : 'hover:border-slate-300 dark:hover:border-white/20',
      )}
    >
      <div className="flex items-start gap-3">
        {/* Index Handle & Reorder */}
        <div className="flex flex-col items-center gap-1 pt-1.5 shrink-0 select-none">
          <span className="font-mono text-xs font-bold text-slate-400 dark:text-zinc-500 w-6 text-center">
            #{index}
          </span>

          <div className="flex flex-col gap-0.5 opacity-40 group-hover:opacity-100 transition">
            <button
              onClick={onMoveUp}
              disabled={isFirst}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 disabled:opacity-20"
              title="Move card up"
              aria-label="Move card up"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={onMoveDown}
              disabled={isLast}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 disabled:opacity-20"
              title="Move card down"
              aria-label="Move card down"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Front & Back Editable Textareas */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 flex-1 min-w-0">
          {/* Question / Front */}
          <div>
            <div className="flex items-center justify-between mb-1 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                  Question / Front
                </label>
                {duplicateGroup && (
                  <span
                    className={cx(
                      'rounded-full px-2 py-0.5 text-[9px] font-bold font-mono border whitespace-nowrap',
                      duplicateGroup.type === 'exact'
                        ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20'
                        : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
                    )}
                  >
                    Duplicate ({duplicateGroup.type === 'exact' ? 'Exact Match' : 'Question Conflict'})
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isHighlighted && (
                  <span className="rounded-full bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] border border-[var(--accent-primary)]/30 px-2 py-0.5 text-[9px] font-bold font-mono animate-pulse">
                    Search Match
                  </span>
                )}
                {duplicateGroup && onKeepOnlyThis && (
                  <button
                    type="button"
                    onClick={onKeepOnlyThis}
                    className="text-[10px] font-semibold text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300 hover:underline"
                    title="Keep only this card and remove other duplicates with this question"
                  >
                    Keep Only This
                  </button>
                )}
                {card.hidden && (
                  <span className="rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 px-2 py-0.5 text-[9px] font-bold font-mono flex items-center gap-1 select-none">
                    <EyeOff className="h-2.5 w-2.5" />
                    <span>Hidden</span>
                  </span>
                )}
              </div>
            </div>
            <AutoResizeTextarea
              ref={frontRef}
              value={front}
              onChange={(e) => setFront(e.target.value)}
              onBlur={handleBlur}
              onKeyDown={(e) => handleKeyDownWithBold(e, false)}
              minRows={2}
              placeholder="Question / Front... (Enter = newline, Ctrl+Enter = new card, Ctrl+B = bold)"
              className="w-full rounded-xl border border-slate-200 bg-white p-2.5 font-sans text-base sm:text-sm text-slate-900 outline-none focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] caret-[var(--accent-primary)] dark:border-white/[0.08] dark:bg-zinc-900/60 dark:text-zinc-100 whitespace-pre-wrap leading-relaxed shadow-xs"
            />
          </div>

          {/* Answer / Back */}
          <div>
            <div className="flex items-center justify-between mb-1 gap-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 shrink-0">
                Answer / Back
              </label>
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap sm:flex-nowrap justify-end">
                <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500">
                  {`Ease: ${Math.round(card.easeFactor * 100)}%`}
                </span>
                <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500">
                  {`Interval: ${card.interval}d`}
                </span>
                <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500">
                  {`Reps: ${card.reps}`}
                </span>
                {srsBadge}
                {/* Compact Horizontal Action Group */}
                <div className="flex items-center gap-0.5 ml-1">
                  <button
                    type="button"
                    onClick={() => setShowPreview(!showPreview)}
                    className={cx(
                      'p-1 rounded-md transition cursor-pointer',
                      showPreview
                        ? 'text-[var(--accent-primary)] bg-[var(--accent-subtle)] border border-[var(--border-subtle)]'
                        : 'text-slate-400 hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]',
                    )}
                    title={showPreview ? 'Hide formatted preview' : 'Preview card layout & markdown'}
                    aria-label={showPreview ? 'Hide formatted preview' : 'Preview card layout & markdown'}
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onToggleHidden}
                    className={cx(
                      'p-1 rounded-md transition cursor-pointer',
                      card.hidden
                        ? 'text-amber-500 bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25'
                        : 'text-slate-400 hover:text-amber-500 dark:hover:text-amber-400 hover:bg-[var(--surface-subtle)]',
                    )}
                    title={card.hidden ? 'Card is hidden from study (Click to unhide)' : 'Hide from study & learn (searchable)'}
                    aria-label={card.hidden ? 'Unhide card from study' : 'Hide card from study'}
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                  </button>
                  {duplicateGroup && onKeepOnlyThis && (
                    <button
                      onClick={onKeepOnlyThis}
                      className="p-1 rounded-md text-amber-500 hover:text-amber-600 hover:bg-amber-500/10 transition cursor-pointer"
                      title="Keep only this card (remove conflicting cards)"
                      aria-label="Keep only this card"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    onClick={onDuplicate}
                    className="p-1 rounded-md text-slate-400 hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                    title="Duplicate card"
                    aria-label="Duplicate card"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={onDelete}
                    className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition cursor-pointer"
                    title="Delete card"
                    aria-label="Delete card"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
            <AutoResizeTextarea
              value={back}
              onChange={(e) => setBack(e.target.value)}
              onBlur={handleBlur}
              onKeyDown={(e) => handleKeyDownWithBold(e, true)}
              onPaste={handlePasteImage}
              minRows={2}
              placeholder="Answer / Back... (Enter = newline, Ctrl+Enter = new card, Ctrl+B = bold)"
              className="w-full rounded-xl border border-slate-200 bg-white p-2.5 font-sans text-base sm:text-sm text-slate-900 outline-none focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] caret-[var(--accent-primary)] dark:border-white/[0.08] dark:bg-zinc-900/60 dark:text-zinc-100 whitespace-pre-wrap leading-relaxed shadow-xs"
            />
          </div>

          {/* Card Tags & Attached Answer Image Row */}
          <div className="col-span-1 md:col-span-2 flex items-center gap-2 flex-wrap pt-0.5">
            {/* Attached 40x40 Answer Image Thumbnail */}
            {(card.answerImageUrl || card.imageUrl || card.questionImageUrl) && (
              <div className="relative group/thumb shrink-0 inline-flex items-center">
                <img
                  src={card.answerImageUrl || card.imageUrl || card.questionImageUrl}
                  alt="Card reference"
                  className="w-10 h-10 rounded-lg object-cover border border-[var(--border-subtle)] bg-black/20 cursor-pointer shadow-2xs hover:scale-105 transition-transform"
                  onClick={() => window.open(card.answerImageUrl || card.imageUrl || card.questionImageUrl, '_blank')}
                  title="Click to view full answer image in new tab"
                />
                {onUpdateImageUrl && (
                  <button
                    type="button"
                    onClick={() => onUpdateImageUrl(undefined)}
                    className="absolute -top-1 -right-1 p-0.5 rounded-full bg-black/80 hover:bg-rose-600 text-white shadow transition cursor-pointer"
                    title="Remove answer image"
                    aria-label="Remove image"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            )}

            {isFeatureEnabled('tags') && (
              <>
                {(card.tags ?? []).map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] font-mono text-[var(--text-secondary)]"
                  >
                    <span>#{t}</span>
                    {onUpdateTags && (
                      <button
                        type="button"
                        onClick={() => onUpdateTags(removeTagFromCard(card, t).tags ?? [])}
                        className="hover:text-rose-500 transition cursor-pointer ml-0.5"
                        title={`Remove #${t}`}
                        aria-label={`Remove #${t}`}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </span>
                ))}
                {onUpdateTags && (
                  showTagInput ? (
                    <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-0.5 shadow-xs">
                      <input
                        type="text"
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (tagInput.trim()) {
                              const updated = addTagToCard(card, tagInput.trim());
                              onUpdateTags(updated.tags ?? []);
                              setShowTagInput(false);
                              setTagInput('');
                            }
                          } else if (e.key === 'Escape') {
                            setShowTagInput(false);
                          }
                        }}
                        placeholder="Tag name..."
                        className="w-24 text-[11px] bg-transparent border-0 outline-none text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] px-1 font-mono"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (tagInput.trim()) {
                            const updated = addTagToCard(card, tagInput.trim());
                            onUpdateTags(updated.tags ?? []);
                            setShowTagInput(false);
                            setTagInput('');
                          }
                        }}
                        className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-[var(--accent-primary)] text-[var(--accent-foreground)] cursor-pointer"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowTagInput(false)}
                        className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 cursor-pointer"
                        title="Cancel"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setShowTagInput(true);
                        setTagInput('');
                      }}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] border border-dashed border-[var(--border-subtle)] transition cursor-pointer"
                      title="Add tag to card"
                    >
                      <Plus className="h-2.5 w-2.5" />
                      <span>Tag</span>
                    </button>
                  )
                )}
              </>
            )}

            {/* + Image button & input pill (Definition / Answer only) */}
            {!(card.answerImageUrl || card.imageUrl || card.questionImageUrl) && onUpdateImageUrl && (
              <div className="relative inline-flex items-center">
                {showImageInput ? (
                  <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-1 shadow-xs">
                    <input
                      type="url"
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (imageUrlInput.trim()) {
                            onUpdateImageUrl(imageUrlInput.trim());
                            setShowImageInput(false);
                            setImageUrlInput('');
                          }
                        } else if (e.key === 'Escape') {
                          setShowImageInput(false);
                        }
                      }}
                      placeholder="Paste answer image URL..."
                      className="w-36 text-xs bg-transparent border-0 outline-none text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] px-1"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (imageUrlInput.trim()) {
                          onUpdateImageUrl(imageUrlInput.trim());
                          setShowImageInput(false);
                          setImageUrlInput('');
                        }
                      }}
                      disabled={!imageUrlInput.trim()}
                      className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--accent)] text-[var(--accent-foreground)] disabled:opacity-30 cursor-pointer"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                      title="Upload answer image file"
                      aria-label="Upload image file"
                    >
                      <Paperclip className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowImageInput(false)}
                      className="p-0.5 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                      title="Cancel"
                      aria-label="Cancel"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowImageInput(true)}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] border border-dashed border-[var(--border-subtle)] transition cursor-pointer"
                    title="Add image to Definition / Answer"
                  >
                    <ImageIcon className="h-2.5 w-2.5" />
                    <span>Answer Image</span>
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      try {
                        const dataUrl = await compressImageFile(file);
                        onUpdateImageUrl(dataUrl);
                        setShowImageInput(false);
                      } catch (err: unknown) {
                        alert(err instanceof Error ? err.message : 'Failed to compress image');
                      }
                    }
                    if (e.target) e.target.value = '';
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Formatted Card Preview */}
      {showPreview && (
        <div className="mt-3.5 rounded-xl border border-dashed border-slate-300 dark:border-white/15 bg-slate-50/70 dark:bg-zinc-950/40 p-3 sm:p-4 transition">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
              Live Formatted Preview
            </span>
            <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500">
              Markdown, lists & tables rendered
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.06] bg-white/90 dark:bg-zinc-900/60 p-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block mb-1.5">
                Question Front
              </span>
              <FormattedCardText text={front} isAnswer={false} />
            </div>
            <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.06] bg-white/90 dark:bg-zinc-900/60 p-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block mb-1.5">
                Answer Back
              </span>
              <FormattedCardText text={back} isAnswer={true} />
              {(card.answerImageUrl || card.imageUrl || card.questionImageUrl) && (
                <div className="mt-2 flex justify-center">
                  <img
                    src={card.answerImageUrl || card.imageUrl || card.questionImageUrl}
                    alt="Card preview"
                    className="max-h-36 rounded-lg object-contain border border-[var(--border-subtle)]"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
