import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Eye,
  Folder as FolderIcon,
  Home,
  Layers,
  PartyPopper,
  Pencil,
  RotateCcw,
  Sparkles,
  Star,
  Undo2,
  Volume2,
} from 'lucide-react';
import type { Deck, Folder, Rating, SRSCard } from '../types';
import { useStore, type UndoToken } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { useHotkeys } from '../hooks/useHotkeys';
import { FaceContent, FlipCard } from '../components/FlipCard';
import { EditCardModal } from '../components/EditCardModal';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { Confetti } from '../components/Confetti';
import { previewLabels, RATING_LABELS } from '../lib/sm2';
import { getFolderCounts, getQueueCounts, findNextQueueItem } from '../lib/counts';
import { speak, ttsSupported } from '../lib/tts';
import { cx } from '../lib/util';
import { resolveSwipeRating } from '../lib/srsSwipe';

export type CardStateFilter = 'all' | 'learned' | 'new';

// Helper to choose next card across decks following canonical SM-2 priority + card state filter + course caps
function findNextGlobalItem(
  decks: Deck[],
  folders: Folder[],
  now: number,
  avoidCardId?: string,
  filter: CardStateFilter = 'all',
): { card: SRSCard; deck: Deck } | null {
  return findNextQueueItem(decks, folders, now, avoidCardId, filter);
}


const RATING_STYLES: Record<Rating, { btn: string; badge: string; hoverRing: string }> = {
  1: {
    btn: 'border-rose-500/25 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25',
    badge: 'bg-rose-500/20 text-rose-700 dark:text-rose-200 border border-rose-500/35',
    hoverRing: 'focus-visible:ring-rose-500',
  },
  2: {
    btn: 'border-amber-500/25 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25',
    badge: 'bg-amber-500/20 text-amber-700 dark:text-amber-200 border border-amber-500/35',
    hoverRing: 'focus-visible:ring-amber-500',
  },
  3: {
    btn: 'border-blue-500/25 bg-blue-500/10 text-blue-600 hover:bg-blue-500/20 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25',
    badge: 'bg-blue-500/20 text-blue-700 dark:text-blue-200 border border-blue-500/35',
    hoverRing: 'focus-visible:ring-blue-500',
  },
  4: {
    btn: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25',
    badge: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-200 border border-emerald-500/35',
    hoverRing: 'focus-visible:ring-emerald-500',
  },
};

const STATE_BADGE = {
  new: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20',
  learning: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20',
  review: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20',
} as const;

const STATE_LABEL = { new: 'New', learning: 'Learning', review: 'Review' } as const;

interface GlobalReviewModeProps {
  decks: Deck[];
  folders: Folder[];
  activeFolderId: string | null;
  onExit: () => void;
  initialCardFilter?: CardStateFilter;
}

export function GlobalReviewMode({ decks, folders, activeFolderId, onExit, initialCardFilter }: GlobalReviewModeProps) {
  const store = useStore();
  const toast = useToast();
  const [flipped, setFlipped] = useState(false);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [sessionStart] = useState(() => Date.now());
  const [historyTokens, setHistoryTokens] = useState<UndoToken[]>([]);
  const [editing, setEditing] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [shownAt, setShownAt] = useState(0);

  // Selected folders for review: ['all'] or array of folder IDs (and optionally '__unassigned__')
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>(() => {
    if (activeFolderId) return [activeFolderId];
    return ['all'];
  });

  const prevActiveFolderIdRef = useRef(activeFolderId);
  useEffect(() => {
    if (prevActiveFolderIdRef.current !== activeFolderId) {
      prevActiveFolderIdRef.current = activeFolderId;
      setSelectedFolderIds(activeFolderId ? [activeFolderId] : ['all']);
    }
  }, [activeFolderId]);

  const isAllSelected = selectedFolderIds.includes('all');

  // Compute due counts per folder using unified counts engine
  const folderCounts = useMemo(() => {
    const list = decks && decks.length ? decks : store.decks;
    const countsMap: Record<string, number> = {};

    for (const f of folders) {
      countsMap[f.id] = getFolderCounts(f, list, now).totalDue;
    }

    const unassignedDecks = list.filter((d) => !d.folderId);
    countsMap['all'] = getQueueCounts(list, folders, now).totalDue;
    countsMap['__unassigned__'] = getQueueCounts(unassignedDecks, [], now).totalDue;
    return countsMap;
  }, [decks, store.decks, folders, now]);

  const hasUnassignedDecks = useMemo(() => {
    const list = decks && decks.length ? decks : store.decks;
    return list.some((d) => !d.folderId);
  }, [decks, store.decks]);

  // Filter decks according to folder toggle selection
  const activeDecks = useMemo(() => {
    const list = decks && decks.length ? decks : store.decks;
    if (isAllSelected) return list;
    return list.filter((d) => {
      if (d.folderId && selectedFolderIds.includes(d.folderId)) return true;
      if (!d.folderId && selectedFolderIds.includes('__unassigned__')) return true;
      return false;
    });
  }, [decks, store.decks, isAllSelected, selectedFolderIds]);

  const handleToggleFolder = useCallback(
    (folderId: string) => {
      setSelectedFolderIds((prev) => {
        if (prev.includes('all')) {
          return [folderId];
        }
        if (prev.includes(folderId)) {
          const next = prev.filter((id) => id !== folderId);
          return next.length > 0 ? next : ['all'];
        }
        const next = [...prev, folderId];
        const allKnownIds = [...folders.map((f) => f.id), ...(hasUnassignedDecks ? ['__unassigned__'] : [])];
        if (allKnownIds.length > 0 && allKnownIds.every((id) => next.includes(id))) {
          return ['all'];
        }
        return next;
      });
    },
    [folders, hasUnassignedDecks],
  );

  const handleSelectAllFolders = useCallback(() => {
    setSelectedFolderIds(['all']);
  }, []);

  // Card state filter: 'all' | 'learned' | 'new'
  const [cardFilter, setCardFilter] = useState<CardStateFilter>(initialCardFilter || 'all');

  // Track the currently active card/deck in explicit state so it is NEVER preempted during review or on flip
  const [activeItemRef, setActiveItemRef] = useState<{ cardId: string; deckId: string } | null>(() => {
    const list = decks && decks.length ? decks : store.decks;
    const filtered = activeFolderId ? list.filter((d) => d.folderId === activeFolderId) : list;
    const initial = findNextGlobalItem(filtered, folders, Date.now(), undefined, initialCardFilter || 'all');
    return initial ? { cardId: initial.card.id, deckId: initial.deck.id } : null;
  });

  // Look up current card strictly from activeDecks and matching the cardFilter
  const currentItem = useMemo<{ card: SRSCard; deck: Deck } | null>(() => {
    if (!activeItemRef) return null;
    const deck = activeDecks.find((d) => d.id === activeItemRef.deckId) ?? null;
    if (!deck) return null;
    const card = deck.cards.find((c) => c.id === activeItemRef.cardId) ?? null;
    if (!card) return null;
    if (cardFilter === 'new' && card.state !== 'new') return null;
    if (cardFilter === 'learned' && card.state === 'new') return null;
    return { card, deck };
  }, [activeDecks, activeItemRef, cardFilter]);

  // Aggregate pending counts across all relevant decks and by card type using unified counts engine
  const aggregateCounts = useMemo(() => {
    const c = getQueueCounts(activeDecks, folders, now);
    const learned = c.learning + c.review;
    const allTotal = c.totalDue;
    const total = cardFilter === 'new' ? c.new : cardFilter === 'learned' ? learned : allTotal;
    return { new: c.new, learning: c.learning, review: c.review, learned, total, allTotal };
  }, [activeDecks, folders, now, cardFilter]);

  // Tick so learning steps become due without user interaction when waiting / idle
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);

  // Pick a card ONLY if nothing is currently active (e.g. idle or current card was removed / filtered out)
  useEffect(() => {
    if (currentItem || editing) return;
    const next = findNextGlobalItem(activeDecks, folders, now, undefined, cardFilter);
    if (next) {
      setActiveItemRef({ cardId: next.card.id, deckId: next.deck.id });
      setFlipped(false);
      setShownAt((n) => n + 1);
    } else if (activeItemRef) {
      setActiveItemRef(null);
    }
  }, [currentItem, activeItemRef, activeDecks, folders, now, editing, cardFilter]);

  const isDragging = useRef(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

  // Flip card helper - preserves current active card
  const handleFlip = useCallback(() => {
    if (isDragging.current) return;
    setFlipped((f) => !f);
  }, []);

  // Answer card helper - ONLY switches to next card AFTER rating/categorizing
  const handleAnswer = useCallback(
    (rating: Rating) => {
      if (!currentItem || !flipped) return;
      const t = Date.now();
      const res = store.answerCard(currentItem.deck.id, currentItem.card.id, rating, t);
      if (res) {
        setHistoryTokens((prev) => [res.token, ...prev]);
        setSessionReviewed((c) => c + 1);
        setFlipped(false);
        setNow(t);

        // Advance to next card now that current has been categorized
        const updatedDecks = activeDecks.map((d) => (d.id === res.deck.id ? res.deck : d));
        const next = findNextGlobalItem(updatedDecks, folders, t, currentItem.card.id, cardFilter);
        if (next) {
          setActiveItemRef({ cardId: next.card.id, deckId: next.deck.id });
          setShownAt((n) => n + 1);
        } else {
          setActiveItemRef(null);
        }
      }
    },
    [currentItem, flipped, store, activeDecks, folders, cardFilter],
  );

  const handleUndo = useCallback(() => {
    const [token, ...rest] = historyTokens;
    if (!token) return;
    store.undoAnswer(token);
    setHistoryTokens(rest);
    setSessionReviewed((c) => Math.max(0, c - 1));
    setActiveItemRef({ cardId: token.card.id, deckId: token.deckId });
    setFlipped(false);
    setShownAt((n) => n + 1);
    setNow(Date.now());
    toast.push('Undid last rating', { kind: 'info' });
  }, [historyTokens, store, toast]);

  const toggleStar = useCallback(() => {
    if (currentItem) {
      store.updateCard(currentItem.deck.id, currentItem.card.id, { starred: !currentItem.card.starred });
    }
  }, [currentItem, store]);

  const readAloud = useCallback(() => {
    if (currentItem) {
      speak(flipped ? currentItem.card.back : currentItem.card.front);
    }
  }, [currentItem, flipped]);

  const explainWithGemini = useCallback(() => {
    if (!currentItem) return;
    setGeminiModalOpen(true);
  }, [currentItem]);

  // Keyboard navigation
  useHotkeys((e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    const k = e.key;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;

    if ((k === 'u' || k === 'U') && plain) return handleUndo();
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
      e.preventDefault();
      return handleUndo();
    }

    if (!currentItem) return;

    if (k === ' ' || e.code === 'Space') {
      e.preventDefault();
      handleFlip();
      return;
    }

    if (k === 'Enter') {
      e.preventDefault();
      if (!flipped) setFlipped(true);
      else handleAnswer(3);
      return;
    }

    if (!plain) return;

    const ratingKey =
      k === '1' || e.code === 'Digit1' || e.code === 'Numpad1' ? 1 :
      k === '2' || e.code === 'Digit2' || e.code === 'Numpad2' ? 2 :
      k === '3' || e.code === 'Digit3' || e.code === 'Numpad3' ? 3 :
      k === '4' || e.code === 'Digit4' || e.code === 'Numpad4' ? 4 : null;

    if (flipped && ratingKey !== null) {
      e.preventDefault();
      handleAnswer(ratingKey as Rating);
    } else if (k === 'e' || k === 'E' || e.code === 'KeyE') {
      e.preventDefault();
      setEditing(true);
    } else if (k === 's' || k === 'S' || e.code === 'KeyS') {
      toggleStar();
    } else if (k === 't' || k === 'T' || e.code === 'KeyT') {
      readAloud();
    } else if (k === 'g' || k === 'G' || e.code === 'KeyG') {
      e.preventDefault();
      if (flipped) explainWithGemini();
    }
  });

  const intervals = useMemo(() => {
    if (!currentItem) return null;
    return previewLabels(currentItem.card, now);
  }, [currentItem, now]);

  const activeFolder = useMemo(() => {
    if (isAllSelected || selectedFolderIds.length !== 1) return null;
    return folders.find((f) => f.id === selectedFolderIds[0]) ?? null;
  }, [isAllSelected, selectedFolderIds, folders]);

  const exitLabel = useMemo(() => {
    if (activeFolder) return activeFolder.name;
    return 'Dashboard';
  }, [activeFolder]);

  const renderFolderToggleBar = () => (
    <div className="w-full shrink-0 border-b border-slate-200/80 dark:border-white/[0.08] bg-slate-100/60 dark:bg-zinc-950/40 px-4 sm:px-8 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
      {/* Folder Selection Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5 min-w-0 flex-1">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mr-1.5 flex items-center gap-1 shrink-0">
          <FolderIcon className="h-3.5 w-3.5" />
          Recap:
        </span>

        {/* "All Folders" Pill */}
        <button
          type="button"
          onClick={handleSelectAllFolders}
          className={cx(
            'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition border shrink-0 cursor-pointer',
            isAllSelected
              ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] border-transparent shadow-xs font-bold'
              : 'bg-white/80 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:border-slate-300 dark:hover:border-white/20',
          )}
          title="Recap all folders and study sets"
        >
          <span>All Folders</span>
          <span
            className={cx(
              'rounded-md px-1.5 py-0.2 text-[10px] font-mono font-bold',
              isAllSelected
                ? '!bg-current/15 !text-current'
                : 'bg-slate-200/60 dark:bg-white/10 text-slate-500 dark:text-zinc-400',
            )}
          >
            {folderCounts['all'] ?? 0}
          </span>
        </button>

        {/* Folder Pills */}
        {folders.map((folder) => {
          const isSelected = !isAllSelected && selectedFolderIds.includes(folder.id);
          const dueCount = folderCounts[folder.id] ?? 0;
          return (
            <button
              key={folder.id}
              type="button"
              onClick={() => handleToggleFolder(folder.id)}
              className={cx(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition border shrink-0 cursor-pointer',
                isSelected
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] border-transparent shadow-xs font-bold'
                  : 'bg-white/80 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:border-slate-300 dark:hover:border-white/20',
              )}
              title={`Toggle ${folder.name} (${dueCount} due)`}
            >
              <span className="truncate max-w-[140px]">{folder.name}</span>
              <span
                className={cx(
                  'rounded-md px-1.5 py-0.2 text-[10px] font-mono font-bold',
                  isSelected
                    ? '!bg-current/15 !text-current'
                    : 'bg-slate-200/60 dark:bg-white/10 text-slate-500 dark:text-zinc-400',
                )}
              >
                {dueCount}
              </span>
            </button>
          );
        })}

        {/* Unassigned Decks Pill */}
        {hasUnassignedDecks && (
          <button
            type="button"
            onClick={() => handleToggleFolder('__unassigned__')}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition border shrink-0 cursor-pointer',
              !isAllSelected && selectedFolderIds.includes('__unassigned__')
                ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] border-transparent shadow-xs font-bold'
                : 'bg-white/80 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:border-slate-300 dark:hover:border-white/20',
            )}
            title="Decks not assigned to any folder"
          >
            <span>Other</span>
            <span
              className={cx(
                'rounded-md px-1.5 py-0.2 text-[10px] font-mono font-bold',
                !isAllSelected && selectedFolderIds.includes('__unassigned__')
                  ? '!bg-current/15 !text-current'
                  : 'bg-slate-200/60 dark:bg-white/10 text-slate-500 dark:text-zinc-400',
              )}
            >
              {folderCounts['__unassigned__'] ?? 0}
            </span>
          </button>
        )}

        {/* Quick Reset action when filtered */}
        {!isAllSelected && (
          <button
            type="button"
            onClick={handleSelectAllFolders}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200 flex items-center gap-1 shrink-0 transition ml-1 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Show All Folders</span>
          </button>
        )}
      </div>

      {/* SEPARATE TOGGLE: Learned vs New Cards */}
      <div className="flex items-center gap-1.5 shrink-0 pl-2 sm:border-l sm:border-slate-300/80 sm:dark:border-white/15">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1 shrink-0">
          <Layers className="h-3.5 w-3.5" />
          Cards:
        </span>
        <div className="inline-flex items-center rounded-lg bg-slate-200/70 dark:bg-zinc-900 p-0.5 border border-slate-300/60 dark:border-white/10 shadow-2xs">
          <button
            type="button"
            onClick={() => setCardFilter('all')}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer',
              cardFilter === 'all'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-xs font-bold'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100',
            )}
            title="Study all cards (learned reviews + new cards)"
          >
            <span>All</span>
            <span
              className={cx(
                'rounded px-1.5 py-0.2 text-[10px] font-mono font-bold',
                cardFilter === 'all'
                  ? 'bg-current/15 text-current'
                  : 'bg-slate-300/60 dark:bg-white/10 text-slate-600 dark:text-zinc-400',
              )}
            >
              {aggregateCounts.allTotal}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setCardFilter('learned')}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer',
              cardFilter === 'learned'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-xs font-bold'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100',
            )}
            title="Only recap cards that have already been learned (learning + due reviews)"
          >
            <span>Learned</span>
            <span
              className={cx(
                'rounded px-1.5 py-0.2 text-[10px] font-mono font-bold',
                cardFilter === 'learned'
                  ? 'bg-current/15 text-current'
                  : 'bg-slate-300/60 dark:bg-white/10 text-slate-600 dark:text-zinc-400',
              )}
            >
              {aggregateCounts.learned}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setCardFilter('new')}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer',
              cardFilter === 'new'
                ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-xs font-bold'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100',
            )}
            title="Only study new unseen cards"
          >
            <span>New</span>
            <span
              className={cx(
                'rounded px-1.5 py-0.2 text-[10px] font-mono font-bold',
                cardFilter === 'new'
                  ? 'bg-current/15 text-current'
                  : 'bg-slate-300/60 dark:bg-white/10 text-slate-600 dark:text-zinc-400',
              )}
            >
              {aggregateCounts.new}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  // When all due cards are finished:
  if (!currentItem) {
    const elapsedMinutes = Math.max(1, Math.round((Date.now() - sessionStart) / 60000));
    return (
      <div className="flex-1 flex flex-col h-full w-full overflow-hidden bg-[var(--bg-app)]">
        {/* Header */}
        <header className="relative w-full shrink-0 border-b border-slate-200 dark:border-white/[0.06] px-6 sm:px-8 py-3 flex items-center justify-between bg-[var(--bg-surface)]/60 backdrop-blur-md z-10">
          <button
            onClick={onExit}
            className="group inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition duration-150 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
            <span>Exit to {exitLabel}</span>
          </button>
          <div className="text-xs font-mono font-medium text-slate-500 dark:text-zinc-400 px-2 py-1 rounded-md bg-slate-100/60 dark:bg-zinc-900/40 border border-slate-200/80 dark:border-white/[0.06]">
            Session Completed
          </div>
        </header>

        {renderFolderToggleBar()}

        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center overflow-y-auto">
          <div className="relative mx-auto flex max-w-xl flex-col items-center justify-center py-8 text-center">
            {sessionReviewed > 0 && <Confetti count={100} />}
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-xl shadow-[var(--accent-glow)]">
              <PartyPopper className="h-8 w-8" />
            </div>

            <h2 className="font-sans text-3xl font-extrabold tracking-tight text-slate-900 dark:text-zinc-100 mt-6">
              {cardFilter === 'learned' && aggregateCounts.new > 0
                ? 'All learned cards recapped!'
                : cardFilter === 'new' && aggregateCounts.learned > 0
                ? 'All new cards studied!'
                : !isAllSelected
                ? 'All caught up for this selection!'
                : 'Congratulations! You are all caught up!'}
            </h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-zinc-400 max-w-md">
              {cardFilter === 'learned' && aggregateCounts.new > 0
                ? `You recapped all ${sessionReviewed} learned cards. You have ${aggregateCounts.new} new cards ready to study.`
                : cardFilter === 'new' && aggregateCounts.learned > 0
                ? `You studied ${sessionReviewed} new cards. You have ${aggregateCounts.learned} learned cards due for review.`
                : sessionReviewed > 0
                ? `You reviewed ${sessionReviewed} cards in ${elapsedMinutes} min.`
                : !isAllSelected
                ? 'There are no cards due for review in the selected folder(s).'
                : 'There are no cards due for review across your study sets at this time.'}
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {cardFilter === 'learned' && aggregateCounts.new > 0 && (
                <button onClick={() => setCardFilter('new')} className="btn-primary !px-6 !py-2.5 cursor-pointer">
                  <Layers className="h-4 w-4" />
                  <span>Study New Cards ({aggregateCounts.new})</span>
                </button>
              )}
              {cardFilter === 'new' && aggregateCounts.learned > 0 && (
                <button onClick={() => setCardFilter('learned')} className="btn-primary !px-6 !py-2.5 cursor-pointer">
                  <Layers className="h-4 w-4" />
                  <span>Recap Learned Cards ({aggregateCounts.learned})</span>
                </button>
              )}
              {cardFilter !== 'all' && (
                <button onClick={() => setCardFilter('all')} className="btn-secondary !px-6 !py-2.5 cursor-pointer">
                  <RotateCcw className="h-4 w-4" />
                  <span>Show All Cards</span>
                </button>
              )}
              {!isAllSelected && (folderCounts['all'] ?? 0) > 0 && (
                <button onClick={handleSelectAllFolders} className="btn-primary !px-6 !py-2.5 cursor-pointer">
                  <FolderIcon className="h-4 w-4" />
                  <span>Recap All Folders ({folderCounts['all']} due)</span>
                </button>
              )}
              <button
                onClick={onExit}
                className="btn-secondary !px-6 !py-2.5 cursor-pointer"
              >
                <Home className="h-4 w-4" />
                <span>Return to Dashboard</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const remaining = aggregateCounts.total;
  const totalCards = sessionReviewed + remaining;
  const currentCardNum = Math.min(sessionReviewed + 1, Math.max(1, totalCards));
  const progress = totalCards > 0 ? sessionReviewed / totalCards : 1;

  return (
    <div className="flex-1 flex flex-col h-full w-full overflow-hidden bg-[var(--bg-app)]">
      {/* 1. Top Session Bar (Pinned to Top) */}
      <header className="relative w-full shrink-0 border-b border-slate-200 dark:border-white/[0.06] px-6 sm:px-8 py-3 flex items-center justify-between bg-[var(--bg-surface)]/60 backdrop-blur-md z-10">
        {/* Sleek 2px Animated Progress Line spanning top of study stage */}
        <div className="absolute top-0 left-0 right-0 h-[2px] w-full overflow-hidden bg-slate-200 dark:bg-white/[0.08]">
          <motion.div
            className="h-full bg-[var(--accent-primary)] shadow-[0_0_8px_var(--accent-glow)]"
            initial={false}
            animate={{ width: `${Math.round(progress * 100)}%` }}
            transition={{ type: 'spring', stiffness: 140, damping: 22 }}
          />
        </div>

        {/* Left: Clean Breadcrumb Link */}
        <button
          onClick={onExit}
          className="group inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition duration-150 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
          <span>Exit to {exitLabel}</span>
        </button>

        {/* Center: Interactive Segmented Session Pill alongside compact Card X of Y counter */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          <div className="flex items-center rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-100/80 dark:bg-zinc-900/60 p-0.5 text-xs font-mono">
            <button
              type="button"
              onClick={() => setCardFilter(cardFilter === 'new' ? 'all' : 'new')}
              className={cx(
                'flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition cursor-pointer',
                cardFilter === 'new'
                  ? 'bg-sky-500 text-white shadow-xs font-bold'
                  : 'text-sky-600 dark:text-sky-400 bg-sky-500/10 hover:bg-sky-500/20',
              )}
              title="Click to toggle only New cards"
            >
              <span className={cx('h-1.5 w-1.5 rounded-full', cardFilter === 'new' ? 'bg-white' : 'bg-sky-500')} />
              {aggregateCounts.new} New
            </button>
            <button
              type="button"
              onClick={() => setCardFilter(cardFilter === 'learned' ? 'all' : 'learned')}
              className={cx(
                'flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition cursor-pointer',
                cardFilter === 'learned'
                  ? 'bg-amber-500 text-white shadow-xs font-bold'
                  : 'text-amber-600 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20',
              )}
              title="Click to toggle only Learned cards"
            >
              <span className={cx('h-1.5 w-1.5 rounded-full', cardFilter === 'learned' ? 'bg-white' : 'bg-amber-500')} />
              {aggregateCounts.learning} Learn
            </button>
            <button
              type="button"
              onClick={() => setCardFilter(cardFilter === 'learned' ? 'all' : 'learned')}
              className={cx(
                'flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition cursor-pointer',
                cardFilter === 'learned'
                  ? 'bg-emerald-500 text-white shadow-xs font-bold'
                  : 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20',
              )}
              title="Click to toggle only Due review cards"
            >
              <span className={cx('h-1.5 w-1.5 rounded-full', cardFilter === 'learned' ? 'bg-white' : 'bg-emerald-500')} />
              {aggregateCounts.review} Due
            </button>
          </div>

          <span className="text-xs font-mono font-medium text-slate-500 dark:text-zinc-400 px-2 py-1 rounded-md bg-slate-100/60 dark:bg-zinc-900/40 border border-slate-200/80 dark:border-white/[0.06]">
            Card {currentCardNum} of {totalCards}
          </span>
        </div>

        {/* Right: Deck Name Context */}
        <div className="flex items-center justify-end">
          <span className="text-xs font-medium text-slate-400 dark:text-zinc-500 truncate max-w-[140px]" title={currentItem.deck.name}>
            {currentItem.deck.name}
          </span>
        </div>
      </header>

      {/* Recap Folders Toggle Bar */}
      {renderFolderToggleBar()}

      {/* 2. Centered Study Stage (Vertically & Horizontally) */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-6 sm:py-8 overflow-y-auto scrollbar-thin">
        <div className="w-full max-w-3xl flex flex-col items-center gap-6">
          <div className="w-full flex justify-center">
            <AnimatePresence mode="wait">
              <motion.div
                key={`${currentItem.card.id}-${shownAt}`}
                className="relative w-full flex justify-center cursor-grab active:cursor-grabbing touch-pan-y"
                initial={{ opacity: 0, y: 16, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -12, scale: 0.98, transition: { duration: 0.12 } }}
                transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                drag
                dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
                dragElastic={0.65}
                onDragStart={() => {
                  isDragging.current = true;
                }}
                onDrag={(_, info) => {
                  setDragOffset({ x: info.offset.x, y: info.offset.y });
                }}
                onDragEnd={(_, info) => {
                  setDragOffset({ x: 0, y: 0 });
                  setTimeout(() => {
                    isDragging.current = false;
                  }, 100);

                  if (!flipped) {
                    if (info.offset.y < -50 || Math.abs(info.offset.x) > 60) {
                      handleFlip();
                    }
                  } else {
                    const rating = resolveSwipeRating(info.offset.x, info.offset.y);
                    if (rating) {
                      handleAnswer(rating);
                    }
                  }
                }}
              >
                {/* Visual gesture feedback overlay when swiping a revealed card */}
                {flipped && (
                  <AnimatePresence>
                    {dragOffset.x < -40 && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                        className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 z-30 rounded-2xl bg-rose-500/90 text-white font-bold px-4 py-2 text-sm shadow-xl flex items-center gap-1.5"
                      >
                        <span>Again (1)</span>
                      </motion.div>
                    )}
                    {dragOffset.x > 40 && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                        className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 z-30 rounded-2xl bg-blue-500/90 text-white font-bold px-4 py-2 text-sm shadow-xl flex items-center gap-1.5"
                      >
                        <span>Good (3)</span>
                      </motion.div>
                    )}
                    {dragOffset.y < -40 && Math.abs(dragOffset.x) <= 40 && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                        className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 rounded-2xl bg-emerald-500/90 text-white font-bold px-4 py-2 text-sm shadow-xl flex items-center gap-1.5"
                      >
                        <span>Easy (4)</span>
                      </motion.div>
                    )}
                    {dragOffset.y > 40 && Math.abs(dragOffset.x) <= 40 && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                        className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-30 rounded-2xl bg-amber-500/90 text-white font-bold px-4 py-2 text-sm shadow-xl flex items-center gap-1.5"
                      >
                        <span>Hard (2)</span>
                      </motion.div>
                    )}
                  </AnimatePresence>
                )}

                <FlipCard
                  flipped={flipped}
                  onFlip={handleFlip}
                  front={
                    <FaceContent
                      label={
                        <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wider uppercase', STATE_BADGE[currentItem.card.state])}>
                          {STATE_LABEL[currentItem.card.state]}
                        </span>
                      }
                      topRight={
                        <CardTools
                          starred={!!currentItem.card.starred}
                          onStar={toggleStar}
                          onSpeak={readAloud}
                          onEdit={() => setEditing(true)}
                        />
                      }
                      text={currentItem.card.front}
                      isAnswer={false}
                    />
                  }
                  back={
                    <FaceContent
                      label={
                        <span className="rounded-full bg-zinc-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-400 border border-slate-200 dark:border-white/[0.08] uppercase tracking-wider">
                          Answer
                        </span>
                      }
                      topRight={
                        <CardTools
                          starred={!!currentItem.card.starred}
                          onStar={toggleStar}
                          onSpeak={readAloud}
                          onEdit={() => setEditing(true)}
                          onGemini={flipped ? explainWithGemini : undefined}
                        />
                      }
                      top={
                        <p className="line-clamp-2 text-center text-xs font-medium text-slate-500 dark:text-zinc-400 border-b border-slate-200 dark:border-white/[0.06] pb-2 px-6">
                          {currentItem.card.front}
                        </p>
                      }
                      text={currentItem.card.back}
                      isAnswer={true}
                      footer={
                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 dark:text-zinc-500 px-2">
                          <span>Ease {Math.round(currentItem.card.easeFactor * 100)}%</span>
                          <span>Interval: {currentItem.card.interval}d</span>
                          <span>Reps: {currentItem.card.reps}</span>
                        </div>
                      }
                    />
                  }
                />
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Docked Action Bar: directly below the flashcard (thumb-reachable on mobile) */}
          <div className="w-full max-w-3xl px-2 sticky bottom-0 z-20 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 bg-[var(--bg-app)]/90 backdrop-blur-md sm:bg-transparent sm:backdrop-blur-none transition-colors">
          <AnimatePresence mode="wait">
            {!flipped ? (
              <motion.div
                key="unrevealed"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.15 }}
                className="flex items-center gap-3"
              >
                {historyTokens.length > 0 && (
                  <button
                    className="btn-ghost !h-12 !w-12 shrink-0 !rounded-xl !p-0 border border-slate-200 dark:border-white/15 bg-white/50 dark:bg-white/[0.04] hover:bg-white dark:hover:bg-white/10 hover:border-slate-300 dark:hover:border-white/25 flex items-center justify-center text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100 transition-colors touch-manipulation"
                    onClick={handleUndo}
                    title="Undo last rating (U)"
                    aria-label="Undo last rating"
                  >
                    <Undo2 className="h-4 w-4" />
                  </button>
                )}

                <button
                  className="btn-primary flex-1 min-h-[48px] !h-12 text-sm sm:text-base font-semibold shadow-lg shadow-[var(--accent-glow)] flex items-center justify-center gap-2 rounded-xl transition-transform active:scale-[0.99] touch-manipulation"
                  onClick={handleFlip}
                >
                  <Eye className="h-4 w-4" />
                  <span>Show Answer</span>
                  <span className="kbd !border-current/30 !bg-current/10 !text-current !ml-2 text-xs font-bold hidden sm:inline-flex">
                    Space
                  </span>
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="revealed"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.15 }}
                className="flex items-center gap-2 sm:gap-3"
              >
                {historyTokens.length > 0 && (
                  <button
                    className="btn-ghost !h-14 !w-12 shrink-0 !rounded-xl !p-0 border border-slate-200 dark:border-white/15 bg-white/50 dark:bg-white/[0.04] hover:bg-white dark:hover:bg-white/10 hover:border-slate-300 dark:hover:border-white/25 flex items-center justify-center text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100 transition-colors touch-manipulation"
                    onClick={handleUndo}
                    title="Undo last rating (U)"
                    aria-label="Undo last rating"
                  >
                    <Undo2 className="h-4 w-4" />
                  </button>
                )}

                <div className="grid grid-cols-4 gap-2 sm:gap-3 flex-1">
                  {([1, 2, 3, 4] as Rating[]).map((r) => (
                    <button
                      key={r}
                      onClick={() => handleAnswer(r)}
                      className={cx(
                        'group flex flex-col items-center justify-center gap-1 rounded-xl border py-2 px-1 font-semibold transition-all duration-150 active:scale-95 shadow-sm min-h-[48px] touch-manipulation',
                        RATING_STYLES[r].btn,
                        RATING_STYLES[r].hoverRing,
                      )}
                    >
                      <span className={cx('rounded-full px-2 py-0.5 text-[10px] sm:text-[11px] font-bold tabular-nums', RATING_STYLES[r].badge)}>
                        {intervals?.[r] ?? (r === 1 ? '1m' : r === 2 ? '5m' : r === 3 ? '1d' : '4d')}
                      </span>
                      <div className="flex items-center gap-1">
                        <span className="text-xs sm:text-sm font-bold tracking-tight">{RATING_LABELS[r]}</span>
                        <span className="kbd !border-current/30 !bg-current/10 !text-current !text-[10px] !px-1.5 !py-0 font-bold opacity-90 group-hover:opacity-100 hidden sm:inline-flex">
                          {r}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>

      <EditCardModal
        open={editing}
        card={currentItem.card}
        onClose={() => setEditing(false)}
        onSave={(patch) => {
          store.updateCard(currentItem.deck.id, currentItem.card.id, patch);
          setEditing(false);
          toast.push('Card updated');
        }}
        onDelete={() => {
          const removed = store.deleteCards(currentItem.deck.id, [currentItem.card.id]);
          setEditing(false);
          setFlipped(false);
          toast.push('Card deleted', { kind: 'info', action: { label: 'Undo', onClick: () => store.restoreCards(currentItem.deck.id, removed) } });
        }}
      />

      <GeminiExplainModal
        open={geminiModalOpen}
        onClose={() => setGeminiModalOpen(false)}
        card={currentItem?.card ?? null}
        deck={currentItem?.deck}
        folderName={activeFolder?.name}
      />
    </div>
  );
}

function CardTools({
  starred,
  onStar,
  onSpeak,
  onEdit,
  onGemini,
}: {
  starred: boolean;
  onStar: () => void;
  onSpeak: () => void;
  onEdit: () => void;
  onGemini?: () => void;
}) {
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };
  return (
    <>
      {onGemini && (
        <button
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all active:scale-95 shadow-xs text-sky-600 hover:text-sky-700 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 dark:text-sky-300 dark:hover:text-sky-200 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 dark:border-sky-400/30"
          onClick={stop(onGemini)}
          aria-label="Explain with Gemini (G)"
          title="Explain with Gemini (G)"
        >
          <Sparkles className="h-3.5 w-3.5 text-sky-500 dark:text-sky-300" />
          <span className="hidden sm:inline">Explain with Gemini</span>
          <span className="sm:hidden">Explain</span>
          <span className="kbd !border-current/30 !bg-current/10 !text-current !text-[10px] !px-1 !py-0 font-bold ml-0.5">
            G
          </span>
        </button>
      )}

      {ttsSupported() && (
        <button className="icon-btn" onClick={stop(onSpeak)} aria-label="Read aloud (T)" title="Read aloud (T)">
          <Volume2 className="h-4 w-4" />
        </button>
      )}
      <button className="icon-btn" onClick={stop(onEdit)} aria-label="Edit card (E)" title="Edit card (E)">
        <Pencil className="h-4 w-4" />
      </button>
      <button
        className={cx('icon-btn', starred && '!text-amber-400')}
        onClick={stop(onStar)}
        aria-label={starred ? 'Unstar (S)' : 'Star (S)'}
        title={starred ? 'Unstar (S)' : 'Star (S)'}
      >
        <Star className="h-4 w-4" fill={starred ? 'currentColor' : 'none'} />
      </button>
    </>
  );
}
