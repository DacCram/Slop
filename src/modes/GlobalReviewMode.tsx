import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  Folder as FolderIcon,
  Home,
  Keyboard,
  Layers,
  Minimize2,
  Pencil,
  RotateCcw,
  Shuffle,
  SkipForward,
  Sparkles,
  Star,
  Target,
  Undo2,
  Volume2,
} from 'lucide-react';
import type { Deck, Folder, Rating, SRSCard } from '../types';
import { useStore, type UndoToken } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { useHotkeys } from '../hooks/useHotkeys';
import { FaceContent, FlipCard, getCardDefinitionImage } from '../components/FlipCard';
import { toggleKeyTermHighlight } from '../components/FormattedCardText';
import { EditCardModal } from '../components/EditCardModal';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { previewGradeLabel, previewLabels, RATING_LABELS } from '../lib/sm2';
import { GradeScale } from '../components/GradeScale';
import { useFeatureEnabled } from '../hooks/useFeatureEnabled';
import { getDeckScheduler, sm2EaseToFsrsDifficulty } from '../lib/fsrs';
import { getFolderCounts, getQueueCounts, findNextQueueItem } from '../lib/counts';
import { haptic } from '../lib/haptics';
import { speak, ttsSupported } from '../lib/tts';
import { cx, shouldYieldWheelToScrollableAncestor, shuffle } from '../lib/util';
import { AnimatedMenuIcon, AnimatedFolderIcon, AnimatedCountBadge } from '../components/AnimatedMenuIcon';
import { StudyStopwatch } from '../components/StudyStopwatch';
import { resolveSwipeRating } from '../lib/srsSwipe';
import {
  formatReviewCheckpointBanner,
  getCompletedStudySessions,
  isEndlessReviewEnabled,
  pickEndlessGlobalPracticeItem,
  recordCompletedStudySession,
  REVIEW_CHECKPOINT_INTERVAL,
  setEndlessReviewEnabled,
  shouldFadeKeyboardHints,
  shouldShowReviewCheckpoint,
} from '../lib/studySessions';
import {
  getCardFaceContent,
  compareAnswer,
  isSrsReverseEnabled,
  setSrsReverseEnabled,
  isSrsTypeInEnabled,
  setSrsTypeInEnabled,
} from '../lib/features/srsOptions';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { isClozeText, extractClozeDeletions } from '../lib/cloze';
import { useScrollAffordance } from '../lib/useScrollAffordance';
import { buildCrossDeckMixedQueue } from '../lib/crossDeckReview';

export type CardStateFilter = 'all' | 'learned' | 'new' | 'mixed';

// Helper to choose next card across decks following canonical SM-2 priority + card state filter + course caps
function findNextGlobalItem(
  decks: Deck[],
  folders: Folder[],
  now: number,
  avoidCardId?: string,
  filter: CardStateFilter = 'all',
  shuffleQueue: boolean = false,
  excludedCardIds?: string[],
): { card: SRSCard; deck: Deck } | null {
  if (filter === 'mixed') {
    const excludedSet = excludedCardIds && excludedCardIds.length > 0 ? new Set(excludedCardIds) : null;
    const queue = buildCrossDeckMixedQueue(decks, now);
    const pool = excludedSet
      ? (() => {
          const unskipped = queue.filter((it) => !excludedSet.has(it.card.id));
          return unskipped.length > 0 ? unskipped : queue;
        })()
      : queue;
    const candidate = pool.find((it) => it.card.id !== avoidCardId) ?? pool[0];
    if (candidate) {
      return { card: candidate.card, deck: candidate.deck };
    }
  }
  return findNextQueueItem(decks, folders, now, avoidCardId, filter === 'mixed' ? 'all' : filter, undefined, shuffleQueue, excludedCardIds);
}

const RATING_STYLES: Record<Rating, { btn: string; badge: string; hoverRing: string; isPrimary?: boolean }> = {
  1: {
    btn: 'border border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/18 active:bg-rose-500/22 hover:border-rose-500/35 shadow-2xs',
    badge: 'backdrop-blur-md bg-white/20 dark:bg-white/15 text-[var(--text-primary)] border border-white/25 dark:border-white/20 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.4),0_1px_3px_rgba(0,0,0,0.18)] rounded font-mono font-bold group-hover:bg-white/30 dark:group-hover:bg-white/25 group-hover:border-white/40 transition-all duration-150',
    hoverRing: 'focus-visible:ring-rose-500/40',
  },
  2: {
    btn: 'border border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/18 active:bg-amber-500/22 hover:border-amber-500/35 shadow-2xs',
    badge: 'backdrop-blur-md bg-white/20 dark:bg-white/15 text-[var(--text-primary)] border border-white/25 dark:border-white/20 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.4),0_1px_3px_rgba(0,0,0,0.18)] rounded font-mono font-bold group-hover:bg-white/30 dark:group-hover:bg-white/25 group-hover:border-white/40 transition-all duration-150',
    hoverRing: 'focus-visible:ring-amber-500/40',
  },
  3: {
    btn: 'border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/18 active:bg-sky-500/22 hover:border-sky-500/40 shadow-2xs font-semibold',
    badge: 'backdrop-blur-md bg-white/20 dark:bg-white/15 text-[var(--text-primary)] border border-white/25 dark:border-white/20 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.4),0_1px_3px_rgba(0,0,0,0.18)] rounded font-mono font-bold group-hover:bg-white/30 dark:group-hover:bg-white/25 group-hover:border-white/40 transition-all duration-150',
    hoverRing: 'focus-visible:ring-sky-500/40',
    isPrimary: true,
  },
  4: {
    btn: 'border border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/18 active:bg-emerald-500/22 hover:border-emerald-500/35 shadow-2xs',
    badge: 'backdrop-blur-md bg-white/20 dark:bg-white/15 text-[var(--text-primary)] border border-white/25 dark:border-white/20 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.4),0_1px_3px_rgba(0,0,0,0.18)] rounded font-mono font-bold group-hover:bg-white/30 dark:group-hover:bg-white/25 group-hover:border-white/40 transition-all duration-150',
    hoverRing: 'focus-visible:ring-emerald-500/40',
  },
};


const STATE_BADGE = {
  new: 'pill-new',
  learning: 'pill-learning',
  review: 'pill-review',
} as const;

const STATE_LABEL = { new: 'New', learning: 'Learning', review: 'Review' } as const;

interface GlobalReviewModeProps {
  decks: Deck[];
  folders: Folder[];
  activeFolderId: string | null;
  onExit: () => void;
  initialCardFilter?: CardStateFilter;
  endlessMode?: boolean;
  checkpointInterval?: number;
  initialItemRef?: { cardId: string; deckId: string } | null;
  onActiveItemChange?: (item: { cardId: string; deckId: string } | null) => void;
}

export function GlobalReviewMode({
  decks,
  folders,
  activeFolderId,
  onExit,
  initialCardFilter,
  endlessMode,
  checkpointInterval = REVIEW_CHECKPOINT_INTERVAL,
  initialItemRef,
  onActiveItemChange,
}: GlobalReviewModeProps) {
  const store = useStore();
  const toast = useToast();
  const [flipped, setFlipped] = useState(false);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [sessionCounts, setSessionCounts] = useState<Record<Rating, number>>({ 1: 0, 2: 0, 3: 0, 4: 0 });
  const [sessionStart] = useState(() => Date.now());
  const [focusMode, setFocusMode] = useState(false);
  const [sessionsCount, setSessionsCount] = useState(() => getCompletedStudySessions());
  const fadeHints = shouldFadeKeyboardHints(sessionsCount);
  const recordedSessionRef = useRef(false);
  const [historyTokens, setHistoryTokens] = useState<{ token: UndoToken; rating: Rating }[]>([]);
  const [editing, setEditing] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [shownAt, setShownAt] = useState(0);
  const [isEndless, setIsEndless] = useState<boolean>(() =>
    endlessMode !== undefined ? endlessMode : isEndlessReviewEnabled(),
  );
  const [checkpointDismissedAt, setCheckpointDismissedAt] = useState<number>(0);
  const [forceFinished, setForceFinished] = useState<boolean>(false);
  const {
    containerRef: secondaryBarRef,
    canScrollRight: showSecondaryRightCue,
  } = useScrollAffordance<HTMLDivElement>(`${folders.length}:${isEndless}`);
  const scrollSecondaryBar = (delta: number) => {
    secondaryBarRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  useEffect(() => {
    if (endlessMode !== undefined) {
      setIsEndless(endlessMode);
    }
  }, [endlessMode]);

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
  const [isShuffled, setIsShuffled] = useState(false);
  const [shuffleNonce, setShuffleNonce] = useState(0);
  const [skippedCardIds, setSkippedCardIds] = useState<string[]>([]);

  const toggleShuffle = useCallback(() => {
    setIsShuffled((prev) => {
      const next = !prev;
      toast.push(next ? 'Shuffle on' : 'Shuffle off', { kind: 'info', duration: 1500 });
      return next;
    });
    setShuffleNonce((n) => n + 1);
  }, [toast]);

  const effectiveDecks = useMemo(() => {
    if (!isShuffled) return activeDecks;
    return activeDecks.map((d) => ({
      ...d,
      cards: shuffle(d.cards),
    }));
  }, [activeDecks, isShuffled, shuffleNonce]);

  // Track the currently active card/deck in explicit state so it is NEVER preempted during review or on flip
  const [activeItemRef, setActiveItemRef] = useState<{ cardId: string; deckId: string } | null>(() => {
    const list = decks && decks.length ? decks : store.decks;
    const filtered = activeFolderId ? list.filter((d) => d.folderId === activeFolderId) : list;
    if (initialItemRef) {
      const targetDeck = filtered.find((d) => d.id === initialItemRef.deckId);
      if (targetDeck?.cards.some((c) => c.id === initialItemRef.cardId)) {
        return initialItemRef;
      }
    }
    const initial =
      findNextGlobalItem(filtered, folders, Date.now(), undefined, initialCardFilter || 'all') ??
      (isEndless ? pickEndlessGlobalPracticeItem(filtered, undefined, (initialCardFilter === 'mixed' ? 'all' : initialCardFilter) || 'all') : null);
    return initial ? { cardId: initial.card.id, deckId: initial.deck.id } : null;
  });

  useEffect(() => {
    onActiveItemChange?.(activeItemRef);
  }, [activeItemRef, onActiveItemChange]);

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

  // SRS-Only study options (Reverse mode & Type-In answer)
  const [isReverse, setIsReverse] = useState(() => isSrsReverseEnabled());
  const [isTypeIn, setIsTypeIn] = useState(() => isSrsTypeInEnabled());
  const [typedAnswer, setTypedAnswer] = useState('');

  const faceContent = useMemo(() => {
    if (!currentItem) return null;
    return getCardFaceContent(currentItem.card, isReverse);
  }, [currentItem, isReverse]);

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
    if (forceFinished) {
      if (activeItemRef) setActiveItemRef(null);
      return;
    }
    if (currentItem || editing) return;
    const next =
      findNextGlobalItem(effectiveDecks, folders, now, undefined, cardFilter, isShuffled, skippedCardIds) ??
      (isEndless ? pickEndlessGlobalPracticeItem(effectiveDecks, undefined, cardFilter === 'mixed' ? 'all' : cardFilter) : null);
    if (next) {
      setActiveItemRef({ cardId: next.card.id, deckId: next.deck.id });
      setFlipped(false);
      setShownAt((n) => n + 1);
    } else if (activeItemRef) {
      setActiveItemRef(null);
    }
  }, [currentItem, activeItemRef, effectiveDecks, folders, now, editing, cardFilter, isEndless, forceFinished, isShuffled, skippedCardIds]);

  // When shuffle is explicitly toggled, pick a fresh card from the newly shuffled slice if unrevealed
  useEffect(() => {
    if (shuffleNonce === 0) return;
    if (editing || flipped) return;
    const next = findNextGlobalItem(effectiveDecks, folders, now, activeItemRef?.cardId, cardFilter, isShuffled, skippedCardIds);
    if (next) {
      setActiveItemRef({ cardId: next.card.id, deckId: next.deck.id });
      setFlipped(false);
      setShownAt((n) => n + 1);
    }
  }, [shuffleNonce, isShuffled, skippedCardIds]);

  // Record session completion once when user finishes queue
  useEffect(() => {
    if (!currentItem && sessionReviewed > 0 && !recordedSessionRef.current) {
      recordedSessionRef.current = true;
      const next = recordCompletedStudySession();
      setSessionsCount(next);
    }
  }, [currentItem, sessionReviewed]);

  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevDocOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevDocOverflow;
    };
  }, []);

  const mountedRef = useRef(true);
  const isDragging = useRef(false);
  const lastDragAt = useRef(0);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const dragRafRef = useRef<number | null>(null);
  const activePointerRef = useRef<{ id: number; startX: number; startY: number; lastX: number; lastY: number } | null>(null);
  const snapResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeAnswerHandlerRef = useRef<(r: Rating) => void>(() => {});
  const dragResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragControls = useDragControls();
  const cardContainerRef = useRef<HTMLDivElement>(null);

  const cancelDragRaf = useCallback(() => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
  }, []);

  const resetCardPosition = useCallback(
    (animateSnap = false) => {
      cancelDragRaf();
      activePointerRef.current = null;
      dragOffsetRef.current = { x: 0, y: 0 };
      setDragOffset({ x: 0, y: 0 });
      const el = cardContainerRef.current;
      if (el) {
        if (snapResetTimerRef.current) {
          clearTimeout(snapResetTimerRef.current);
          snapResetTimerRef.current = null;
        }
        if (animateSnap) {
          el.style.transition = 'transform 150ms cubic-bezier(0.22, 1, 0.36, 1)';
          el.style.transform = '';
          snapResetTimerRef.current = setTimeout(() => {
            if (el) el.style.transition = '';
            snapResetTimerRef.current = null;
          }, 160);
        } else {
          el.style.transition = '';
          el.style.transform = '';
        }
      }
    },
    [cancelDragRaf],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelDragRaf();
      if (dragResetTimerRef.current) {
        clearTimeout(dragResetTimerRef.current);
        dragResetTimerRef.current = null;
      }
      if (snapResetTimerRef.current) {
        clearTimeout(snapResetTimerRef.current);
        snapResetTimerRef.current = null;
      }
    };
  }, [cancelDragRaf]);

  const handleToggleHighlight = useCallback(
    (textToToggle: string) => {
      if (!currentItem) return;
      const targetField = flipped ? 'back' : 'front';
      const currentVal = currentItem.card[targetField];
      const updatedVal = toggleKeyTermHighlight(currentVal, textToToggle);
      if (updatedVal !== currentVal) {
        store.updateCard(currentItem.deck.id, currentItem.card.id, { [targetField]: updatedVal });
        toast.push('Key term updated', { kind: 'success' });
      }
    },
    [currentItem, flipped, store, toast],
  );

  // Safety reset: whenever active card changes or card flips, reset drag state immediately
  useEffect(() => {
    resetCardPosition(false);
    isDragging.current = false;
  }, [currentItem?.card.id, flipped, resetCardPosition]);

  // Global window listeners: bound once, drives smooth pointer drag and guarantees clean snap-back to (0, 0)
  useEffect(() => {
    const handleGlobalMove = (ev: PointerEvent) => {
      const active = activePointerRef.current;
      if (!active || ev.pointerId !== active.id) return;
      active.lastX = ev.clientX;
      active.lastY = ev.clientY;
      const rawDx = ev.clientX - active.startX;
      const rawDy = ev.clientY - active.startY;
      if (Math.hypot(rawDx, rawDy) > 8) {
        isDragging.current = true;
        lastDragAt.current = Date.now();
      }
      if (!isDragging.current) return;

      const clampedX = Math.min(Math.max(rawDx, -220), 220);
      const clampedY = Math.min(Math.max(rawDy, -160), 160);
      const rot = Math.min(Math.max(clampedX * 0.035, -12), 12);
      const el = cardContainerRef.current;
      if (el) {
        el.style.transition = 'none';
        el.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0) rotate(${rot.toFixed(2)}deg)`;
      }
      dragOffsetRef.current = { x: clampedX, y: clampedY };
      if (dragRafRef.current === null) {
        dragRafRef.current = requestAnimationFrame(() => {
          dragRafRef.current = null;
          if (!mountedRef.current) return;
          const qx = Math.round(dragOffsetRef.current.x / 6) * 6;
          const qy = Math.round(dragOffsetRef.current.y / 6) * 6;
          setDragOffset((prev) => (prev.x === qx && prev.y === qy ? prev : { x: qx, y: qy }));
        });
      }
    };

    const handleGlobalRelease = (ev?: Event) => {
      const active = activePointerRef.current;
      const wasDragging = isDragging.current;
      if (!active && !wasDragging && dragOffsetRef.current.x === 0 && dragOffsetRef.current.y === 0) {
        return;
      }

      let rawDx = dragOffsetRef.current.x;
      let rawDy = dragOffsetRef.current.y;
      if (active && ev instanceof PointerEvent && ev.type === 'pointerup') {
        rawDx = ev.clientX - active.startX;
        rawDy = ev.clientY - active.startY;
      } else if (active) {
        rawDx = active.lastX - active.startX;
        rawDy = active.lastY - active.startY;
      }

      const isCancel = ev?.type === 'pointercancel' || ev?.type === 'touchcancel' || ev?.type === 'blur';
      const rating = !isCancel && wasDragging ? resolveSwipeRating(rawDx, rawDy, 80) : null;

      resetCardPosition(!rating && wasDragging);

      if (wasDragging) {
        lastDragAt.current = Date.now();
        if (dragResetTimerRef.current) clearTimeout(dragResetTimerRef.current);
        dragResetTimerRef.current = setTimeout(() => {
          if (mountedRef.current) isDragging.current = false;
        }, 80);
      } else {
        isDragging.current = false;
      }

      if (rating) {
        swipeAnswerHandlerRef.current(rating);
      }
    };

    window.addEventListener('pointermove', handleGlobalMove, { passive: true });
    window.addEventListener('pointerup', handleGlobalRelease, { passive: true });
    window.addEventListener('pointercancel', handleGlobalRelease, { passive: true });
    window.addEventListener('mouseup', handleGlobalRelease, { passive: true });
    window.addEventListener('touchend', handleGlobalRelease, { passive: true });
    window.addEventListener('touchcancel', handleGlobalRelease, { passive: true });
    window.addEventListener('blur', handleGlobalRelease);
    window.addEventListener('selectstart', handleGlobalRelease);

    return () => {
      window.removeEventListener('pointermove', handleGlobalMove);
      window.removeEventListener('pointerup', handleGlobalRelease);
      window.removeEventListener('pointercancel', handleGlobalRelease);
      window.removeEventListener('mouseup', handleGlobalRelease);
      window.removeEventListener('touchend', handleGlobalRelease);
      window.removeEventListener('touchcancel', handleGlobalRelease);
      window.removeEventListener('blur', handleGlobalRelease);
      window.removeEventListener('selectstart', handleGlobalRelease);
    };
  }, [resetCardPosition]);

  // Flip card helper - preserves current active card
  const handleFlip = useCallback(() => {
    if (isDragging.current || Date.now() - lastDragAt.current < 120) return;
    haptic('light');
    setFlipped((f) => !f);
  }, []);

  // Answer card helper - ONLY switches to next card AFTER rating/categorizing
  const gradeSliderOn = useFeatureEnabled('gradeSlider');
  const gradeSubmitRef = useRef<(() => void) | null>(null);
  const registerGradeSubmit = useCallback((fn: (() => void) | null) => {
    gradeSubmitRef.current = fn;
  }, []);

  const handleAnswer = useCallback(
    (rating: Rating, force = false, grade?: number) => {
      if (!currentItem || (!flipped && !force)) return;
      haptic(rating === 1 ? 'warning' : rating === 2 ? 'light' : rating === 4 ? 'success' : 'medium');
      const t = Date.now();
      const res = store.answerCard(currentItem.deck.id, currentItem.card.id, rating, t, grade);
      if (res) {
        setHistoryTokens((prev) => [{ token: res.token, rating }, ...prev]);
        setSessionReviewed((c) => c + 1);
        setSessionCounts((prev) => ({ ...prev, [rating]: (prev[rating] ?? 0) + 1 }));
        setFlipped(false);
        setTypedAnswer('');
        setNow(t);

        // Advance to next card now that current has been categorized
        const updatedDecks = activeDecks.map((d) => (d.id === res.deck.id ? res.deck : d));
        const decksToQuery = isShuffled
          ? updatedDecks.map((d) => ({ ...d, cards: shuffle(d.cards) }))
          : updatedDecks;
        const next =
          findNextGlobalItem(decksToQuery, folders, t, currentItem.card.id, cardFilter, isShuffled, skippedCardIds) ??
          (isEndless ? pickEndlessGlobalPracticeItem(decksToQuery, currentItem.card.id, cardFilter === 'mixed' ? 'all' : cardFilter) : null);
        if (next) {
          setActiveItemRef({ cardId: next.card.id, deckId: next.deck.id });
          setShownAt((n) => n + 1);
        } else {
          setActiveItemRef(null);
        }
      }
    },
    [currentItem, flipped, store, activeDecks, folders, cardFilter, isShuffled, isEndless, skippedCardIds],
  );

  swipeAnswerHandlerRef.current = (r: Rating) => {
    handleAnswer(r, true);
  };

  const handleSkip = useCallback(() => {
    if (!currentItem) return;
    haptic('light');
    const nextSkipped = [...skippedCardIds, currentItem.card.id];
    setSkippedCardIds(nextSkipped);
    const t = Date.now();
    const decksToQuery = isShuffled
      ? activeDecks.map((d) => ({ ...d, cards: shuffle(d.cards) }))
      : activeDecks;
    const next =
      findNextGlobalItem(decksToQuery, folders, t, currentItem.card.id, cardFilter, isShuffled, nextSkipped) ??
      (isEndless ? pickEndlessGlobalPracticeItem(decksToQuery, currentItem.card.id, cardFilter === 'mixed' ? 'all' : cardFilter) : null);
    if (next && next.card.id !== currentItem.card.id) {
      setActiveItemRef({ cardId: next.card.id, deckId: next.deck.id });
      setFlipped(false);
      setTypedAnswer('');
      setShownAt((n) => n + 1);
      toast.push('Card skipped to end of session', { kind: 'info' });
    } else {
      toast.push('No other cards in queue to skip to', { kind: 'info' });
    }
  }, [currentItem, skippedCardIds, isShuffled, activeDecks, folders, cardFilter, isEndless, toast]);

  const handleUndo = useCallback(() => {
    const [last, ...rest] = historyTokens;
    if (!last) return;
    haptic('light');
    store.undoAnswer(last.token);
    setHistoryTokens(rest);
    setSessionReviewed((c) => Math.max(0, c - 1));
    setSessionCounts((prev) => ({ ...prev, [last.rating]: Math.max(0, (prev[last.rating] ?? 0) - 1) }));
    setActiveItemRef({ cardId: last.token.card.id, deckId: last.token.deckId });
    setFlipped(false);
    setTypedAnswer('');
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
    if (currentItem && faceContent) {
      speak(flipped ? faceContent.answer : faceContent.prompt);
    }
  }, [currentItem, faceContent, flipped]);

  const explainWithGemini = useCallback(() => {
    if (!currentItem) return;
    setGeminiModalOpen(true);
  }, [currentItem]);

  // Keyboard navigation
  useHotkeys((e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    const k = e.key;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;

    if ((k === 'r' || k === 'R') && plain && !flipped) {
      e.preventDefault();
      toggleShuffle();
      return;
    }

    if ((k === 's' || k === 'S') && plain) {
      e.preventDefault();
      handleSkip();
      return;
    }

    if (((k === 'u' || k === 'U' || k === 'z' || k === 'Z') && plain) || ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z')) {
      e.preventDefault();
      return handleUndo();
    }
    if ((k === 'f' || k === 'F') && plain) {
      e.preventDefault();
      setFocusMode((m) => !m);
      return;
    }
    if (k === 'Escape' && focusMode) {
      e.preventDefault();
      setFocusMode(false);
      return;
    }

    if (!currentItem) return;

    if (k === ' ' || e.code === 'Space') {
      e.preventDefault();
      isDragging.current = false;
      lastDragAt.current = 0;
      haptic('light');
      setFlipped((f) => !f);
      return;
    }

    if (k === 'ArrowUp' || k === 'ArrowDown') {
      e.preventDefault();
      isDragging.current = false;
      lastDragAt.current = 0;
      haptic('light');
      setFlipped((f) => !f);
      return;
    }

    if (k === 'ArrowLeft') {
      e.preventDefault();
      if (!flipped) setFlipped(true);
      else handleAnswer(1);
      return;
    }

    if (k === 'ArrowRight') {
      e.preventDefault();
      if (!flipped) setFlipped(true);
      else handleAnswer(3);
      return;
    }

    if (k === 'Enter') {
      e.preventDefault();
      if (!flipped) setFlipped(true);
      else if (gradeSliderOn && gradeSubmitRef.current) gradeSubmitRef.current();
      else handleAnswer(3);
      return;
    }

    if (!plain) return;

    const ratingKey =
      k === '1' || e.code === 'Digit1' || e.code === 'Numpad1' ? 1 :
      k === '2' || e.code === 'Digit2' || e.code === 'Numpad2' ? 2 :
      k === '3' || e.code === 'Digit3' || e.code === 'Numpad3' ? 3 :
      k === '4' || e.code === 'Digit4' || e.code === 'Numpad4' ? 4 : null;

    if (ratingKey !== null) {
      e.preventDefault();
      handleAnswer(ratingKey as Rating, true);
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
    return previewLabels(currentItem.card, now, {
      deckId: currentItem.deck.id,
      scheduler: currentItem.deck.settings.scheduler,
      desiredRetention: currentItem.deck.settings.desiredRetention,
    });
  }, [currentItem, now]);

  const previewForGrade = useCallback(
    (g: number) =>
      currentItem
        ? previewGradeLabel(currentItem.card, g, Date.now(), {
            deckId: currentItem.deck.id,
            scheduler: currentItem.deck.settings.scheduler,
            desiredRetention: currentItem.deck.settings.desiredRetention,
          })
        : '',
    [currentItem],
  );

  const activeFolder = useMemo(() => {
    if (isAllSelected || selectedFolderIds.length !== 1) return null;
    return folders.find((f) => f.id === selectedFolderIds[0]) ?? null;
  }, [isAllSelected, selectedFolderIds, folders]);

  const exitLabel = useMemo(() => {
    if (activeFolder) return activeFolder.name;
    return 'Dashboard';
  }, [activeFolder]);

  const lastWheelTime = useRef(0);
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (shouldYieldWheelToScrollableAncestor(e.target, e.deltaX, e.deltaY, e.currentTarget)) return;
      const nowTime = performance.now();
      if (nowTime - lastWheelTime.current < 200) return;
      const absX = Math.abs(e.deltaX);
      const absY = Math.abs(e.deltaY);
      if (absX > 16 || absY > 16) {
        lastWheelTime.current = nowTime;
        setFlipped((f) => {
          if (!f) {
            setShownAt(Date.now());
            return true;
          }
          return false;
        });
      }
    },
    [],
  );

  const renderFolderToggleBar = () => (
    <div
      data-testid="global-review-secondary-bar"
      className="relative w-full shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 backdrop-blur-md flex items-center"
    >
      <div
        ref={secondaryBarRef}
        className="flex-1 min-w-0 px-2 sm:px-6 py-1 sm:py-1.5 min-h-[38px] sm:min-h-[46px] flex items-center justify-between gap-1 sm:gap-4 text-xs overflow-x-auto no-scrollbar"
      >
        <div className="flex items-center justify-between w-full gap-1 sm:gap-3">
          {/* 1. State Filter Pills (All / Due / New) */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <div className="inline-flex items-center rounded-full bg-[var(--surface-card)] p-0.5 border border-[var(--border-subtle)] shadow-2xs shrink-0">
              <button
                type="button"
                data-testid="review-filter-all"
                onClick={() => setCardFilter('all')}
                className={cx(
                  'menu-item-interactive inline-flex h-7 sm:h-8 px-1.5 sm:px-3 rounded-full items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold leading-none transition cursor-pointer whitespace-nowrap',
                  cardFilter === 'all'
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-xs font-bold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
                title="Study all cards (learned reviews + new cards)"
              >
                <AnimatedMenuIcon type="layers" className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                <span className="hidden sm:inline">All</span>
                <span className="sm:hidden">All</span>
                <AnimatedCountBadge
                  count={aggregateCounts.allTotal}
                  className={cx(
                    'rounded-full px-1 sm:px-1.5 py-0.5 text-[10px] sm:text-xs font-mono font-bold leading-none',
                    cardFilter === 'all'
                      ? 'bg-current/15 text-current'
                      : 'bg-[var(--surface-subtle)] text-[var(--text-tertiary)]',
                  )}
                />
              </button>
              <button
                type="button"
                data-testid="review-filter-due"
                onClick={() => setCardFilter('learned')}
                className={cx(
                  'menu-item-interactive inline-flex h-7 sm:h-8 px-1.5 sm:px-3 rounded-full items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold leading-none transition cursor-pointer whitespace-nowrap',
                  cardFilter === 'learned'
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-xs font-bold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
                title="Only recap cards that have already been learned (learning + due reviews)"
              >
                <AnimatedMenuIcon type="watch" className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                <span className="hidden sm:inline">Due</span>
                <span className="sm:hidden">Due</span>
                <AnimatedCountBadge
                  count={aggregateCounts.learned}
                  className={cx(
                    'rounded-full px-1 sm:px-1.5 py-0.5 text-[10px] sm:text-xs font-mono font-bold leading-none',
                    cardFilter === 'learned'
                      ? 'bg-current/15 text-current'
                      : 'bg-[var(--surface-subtle)] text-[var(--text-tertiary)]',
                  )}
                />
              </button>
              <button
                type="button"
                data-testid="review-filter-new"
                onClick={() => setCardFilter('new')}
                className={cx(
                  'menu-item-interactive inline-flex h-7 sm:h-8 px-1.5 sm:px-3 rounded-full items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold leading-none transition cursor-pointer whitespace-nowrap',
                  cardFilter === 'new'
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-xs font-bold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
                title="Only study new unseen cards"
              >
                <AnimatedMenuIcon type="sparkles" className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                <span className="hidden sm:inline">New</span>
                <span className="sm:hidden">New</span>
                <AnimatedCountBadge
                  count={aggregateCounts.new}
                  className={cx(
                    'rounded-full px-1 sm:px-1.5 py-0.5 text-[10px] sm:text-xs font-mono font-bold leading-none',
                    cardFilter === 'new'
                      ? 'bg-current/15 text-current'
                      : 'bg-[var(--surface-subtle)] text-[var(--text-tertiary)]',
                  )}
                />
              </button>
            </div>
          </div>

        {/* 2. PC Original Horizontal Folder Selection Pills (hidden on mobile, spacious horizontal recap strip on PC) */}
        {folders.length > 0 && (
          <div className="hidden sm:flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar py-0.5 flex-1 min-w-0 justify-center">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] inline-flex items-center gap-1 shrink-0">
              <AnimatedFolderIcon className="h-3.5 w-3.5" />
              <span>Recap:</span>
            </span>

            {/* "All Folders" Pill */}
            <button
              type="button"
              onClick={handleSelectAllFolders}
              className={cx(
                'menu-item-interactive inline-flex h-8 px-3 rounded-full items-center gap-1.5 text-xs font-medium leading-none transition border shrink-0 cursor-pointer',
                isAllSelected
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] border-transparent shadow-xs font-bold'
                  : 'bg-[var(--surface-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
              title="Recap all folders and study sets"
            >
              <AnimatedFolderIcon className="h-3.5 w-3.5 shrink-0" />
              <span>All Folders</span>
              <AnimatedCountBadge
                count={folderCounts['all'] ?? 0}
                className={cx(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none',
                  isAllSelected
                    ? 'bg-current/15 text-current'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-tertiary)]',
                )}
              />
            </button>

            {/* Individual Folder Pills */}
            {folders.map((folder) => {
              const isSelected = !isAllSelected && selectedFolderIds.includes(folder.id);
              const dueCount = folderCounts[folder.id] ?? 0;
              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => handleToggleFolder(folder.id)}
                  className={cx(
                    'menu-item-interactive inline-flex h-8 px-3 rounded-full items-center gap-1.5 text-xs font-medium leading-none transition border shrink-0 cursor-pointer',
                    isSelected
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] border-transparent shadow-xs font-bold'
                      : 'bg-[var(--surface-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                  title={`Toggle ${folder.name} (${dueCount} due)`}
                >
                  <AnimatedFolderIcon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate max-w-[120px]">{folder.name}</span>
                  <AnimatedCountBadge
                    count={dueCount}
                    className={cx(
                      'rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none',
                      isSelected
                        ? 'bg-current/15 text-current'
                        : 'bg-[var(--surface-subtle)] text-[var(--text-tertiary)]',
                    )}
                  />
                </button>
              );
            })}

            {/* Unassigned Decks Pill */}
            {hasUnassignedDecks && (
              <button
                type="button"
                onClick={() => handleToggleFolder('__unassigned__')}
                className={cx(
                  'menu-item-interactive inline-flex h-8 px-3 rounded-full items-center gap-1.5 text-xs font-medium leading-none transition border shrink-0 cursor-pointer',
                  !isAllSelected && selectedFolderIds.includes('__unassigned__')
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] border-transparent shadow-xs font-bold'
                    : 'bg-[var(--surface-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
                title="Decks not assigned to any folder"
              >
                <span>Other</span>
                <AnimatedCountBadge
                  count={folderCounts['__unassigned__'] ?? 0}
                  className={cx(
                    'rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none',
                    !isAllSelected && selectedFolderIds.includes('__unassigned__')
                      ? 'bg-current/15 text-current'
                      : 'bg-[var(--surface-subtle)] text-[var(--text-tertiary)]',
                  )}
                />
              </button>
            )}

            {/* Show All Reset */}
            {!isAllSelected && (
              <button
                type="button"
                onClick={handleSelectAllFolders}
                className="inline-flex h-8 px-2.5 rounded-full items-center gap-1 text-xs font-semibold text-[var(--accent-primary)] hover:underline shrink-0 cursor-pointer"
                title="Select all folders"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Show All</span>
              </button>
            )}
          </div>
        )}

        {/* 3. Review Quick Toggles */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleShuffle}
            data-testid="global-review-shuffle-button"
            className={cx(
              'menu-item-interactive inline-flex h-7 w-7 sm:h-8 sm:w-auto sm:px-3 rounded-full items-center justify-center gap-1.5 text-xs font-semibold leading-none transition border border-[var(--border-subtle)] cursor-pointer shrink-0',
              isShuffled
                ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                : 'bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]',
            )}
            title="Toggle shuffle (R)"
            aria-label="Shuffle"
          >
            <AnimatedMenuIcon icon={Shuffle} type="shuffle" className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
            <span className="hidden sm:inline">Shuffle</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsEndless((prev) => {
                const next = !prev;
                setEndlessReviewEnabled(next);
                if (next) setForceFinished(false);
                toast.push(
                  next ? 'Endless review on · Keep going until you stop' : 'Endless review off',
                  { kind: 'info', duration: 1500 },
                );
                return next;
              });
            }}
            data-testid="global-review-endless-toggle"
            className={cx(
              'menu-item-interactive inline-flex h-7 w-7 sm:h-8 sm:w-auto sm:px-3 rounded-full items-center justify-center gap-1.5 text-xs font-semibold leading-none transition border border-[var(--border-subtle)] cursor-pointer shrink-0',
              isEndless
                ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                : 'bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]',
            )}
            title="Endless · Keep going until I stop"
            aria-label="Endless Review"
          >
            <AnimatedMenuIcon type="endless" className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
            <span className="hidden sm:inline">Endless</span>
          </button>
          {isFeatureEnabled('srsOptions') && (
            <>
              <button
                type="button"
                onClick={() => {
                  setIsReverse((prev) => {
                    const next = !prev;
                    setSrsReverseEnabled(next);
                    return next;
                  });
                }}
                className={cx(
                  'menu-item-interactive inline-flex h-7 w-7 sm:h-8 sm:w-auto sm:px-3 rounded-full items-center justify-center gap-1.5 text-xs font-semibold leading-none transition border border-[var(--border-subtle)] cursor-pointer shrink-0',
                  isReverse
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                    : 'bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]',
                )}
                title="Reverse mode: Prompt with answer and recall question"
                aria-label="Reverse Mode"
              >
                <AnimatedMenuIcon icon={ArrowLeftRight} type="reverse" className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                <span className="hidden sm:inline">Reverse</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsTypeIn((prev) => {
                    const next = !prev;
                    setSrsTypeInEnabled(next);
                    return next;
                  });
                }}
                className={cx(
                  'menu-item-interactive inline-flex h-7 w-7 sm:h-8 sm:w-auto sm:px-3 rounded-full items-center justify-center gap-1.5 text-xs font-semibold leading-none transition border border-[var(--border-subtle)] cursor-pointer shrink-0',
                  isTypeIn
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                    : 'bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]',
                )}
                title="Type-in answer mode: type your answer before flipping"
                aria-label="Type-in Mode"
              >
                <AnimatedMenuIcon icon={Keyboard} type="keyboard" className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                <span className="hidden sm:inline">Type-In</span>
              </button>
            </>
          )}
        </div>
        </div>
      </div>
      {showSecondaryRightCue && (
        <button
          type="button"
          onClick={() => scrollSecondaryBar(140)}
          aria-label="More review options"
          className="sm:hidden shrink-0 h-8 w-8 mr-1 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition z-10 cursor-pointer"
        >
          <ChevronRight className="h-4 w-4 shrink-0" />
        </button>
      )}
    </div>
  );

  // When all due cards are finished:
  if (!currentItem) {
    const elapsedMinutes = Math.max(1, Math.round((Date.now() - sessionStart) / 60000));
    return (
      <div
        className="relative w-full h-full max-h-dvh overflow-hidden overscroll-none flex flex-col justify-between bg-[var(--bg-base)] box-border"
        style={{ height: 'var(--visual-viewport-height, 100%)', overscrollBehavior: 'none' }}
      >
        {/* Header */}
        <header
          className="relative w-full shrink-0 border-b border-[var(--border-subtle)] px-4 sm:px-8 py-2 flex items-center justify-between app-header-surface bg-[var(--bg-base)] z-10 box-border min-h-[48px] md:h-[56px] md:min-h-[56px]"
          style={{ paddingTop: 'var(--safe-top, env(safe-area-inset-top, 0px))', paddingBottom: '0.5rem' }}
        >
          <button
            onClick={onExit}
            className="menu-item-interactive group inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition duration-150 cursor-pointer"
          >
            <AnimatedMenuIcon icon={ArrowLeft} type="chevron" className="h-3.5 w-3.5" />
            <span>Exit to {exitLabel}</span>
          </button>
          <div className="text-xs font-mono font-medium text-[var(--text-secondary)] px-2 py-1 rounded-md bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
            Session Completed
          </div>
        </header>

        {renderFolderToggleBar()}

        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center overflow-y-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="panel relative mx-auto flex max-w-xl w-full flex-col items-center justify-center p-8 sm:p-10 text-center border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-card rounded-2xl"
          >
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]/20 shadow-2xs">
              <Sparkles className="h-7 w-7" />
            </div>

            <h2 className="font-serif text-2xl font-bold tracking-tight sm:text-3xl text-[var(--text-primary)]">
              {cardFilter === 'learned' && aggregateCounts.new > 0
                ? 'All learned cards recapped'
                : cardFilter === 'new' && aggregateCounts.learned > 0
                ? 'All new cards studied'
                : !isAllSelected
                ? 'All caught up for this selection'
                : 'Session complete'}
            </h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)] max-w-md">
              {cardFilter === 'learned' && aggregateCounts.new > 0
                ? `You recapped all ${sessionReviewed} ${sessionReviewed === 1 ? 'learned card' : 'learned cards'}. You have ${aggregateCounts.new} ${aggregateCounts.new === 1 ? 'new card' : 'new cards'} ready to study.`
                : cardFilter === 'new' && aggregateCounts.learned > 0
                ? `You studied ${sessionReviewed} ${sessionReviewed === 1 ? 'new card' : 'new cards'}. You have ${aggregateCounts.learned} ${aggregateCounts.learned === 1 ? 'learned card' : 'learned cards'} due for review.`
                : sessionReviewed > 0
                ? `You reviewed ${sessionReviewed} ${sessionReviewed === 1 ? 'card' : 'cards'} in ${elapsedMinutes} min.`
                : !isAllSelected
                ? 'There are no cards due for review in the selected folder(s).'
                : 'There are no cards due for review across your study sets at this time.'}
            </p>

            {sessionReviewed > 0 && (
              <div className="mx-auto mt-6 grid w-full grid-cols-2 gap-3 max-w-sm">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]/70 p-3 shadow-2xs">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                    <Target className="h-3.5 w-3.5" />
                    Reviewed
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[var(--text-primary)]">{sessionReviewed}</div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]/70 p-3 shadow-2xs">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                    <Clock className="h-3.5 w-3.5" />
                    Duration
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[var(--text-primary)]">{elapsedMinutes}m</div>
                </div>
              </div>
            )}

            <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5">
              {cardFilter === 'learned' && aggregateCounts.new > 0 && (
                <button onClick={() => setCardFilter('new')} className="btn-primary !px-5 !py-2.5 cursor-pointer">
                  <Layers className="h-4 w-4" />
                  <span>Study New Cards ({aggregateCounts.new})</span>
                </button>
              )}
              {cardFilter === 'new' && aggregateCounts.learned > 0 && (
                <button onClick={() => setCardFilter('learned')} className="btn-primary !px-5 !py-2.5 cursor-pointer">
                  <Layers className="h-4 w-4" />
                  <span>Recap Learned Cards ({aggregateCounts.learned})</span>
                </button>
              )}
              {cardFilter !== 'all' && (
                <button onClick={() => setCardFilter('all')} className="btn-secondary !px-5 !py-2.5 cursor-pointer">
                  <RotateCcw className="h-4 w-4" />
                  <span>Show All Cards</span>
                </button>
              )}
              {!isAllSelected && (folderCounts['all'] ?? 0) > 0 && (
                <button onClick={handleSelectAllFolders} className="btn-primary !px-5 !py-2.5 cursor-pointer">
                  <FolderIcon className="h-4 w-4" />
                  <span>Recap All Folders ({folderCounts['all']} due)</span>
                </button>
              )}
              <button
                onClick={onExit}
                className="btn-secondary !px-5 !py-2.5 cursor-pointer"
              >
                <Home className="h-4 w-4" />
                <span>Return to Dashboard</span>
              </button>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  const remaining = aggregateCounts.total;
  const totalCards = sessionReviewed + remaining;
  const progress = totalCards > 0 ? sessionReviewed / totalCards : 1;

  const kbdHintClass = cx(
    'kbd hidden sm:inline-flex transition-opacity duration-200',
    fadeHints ? 'opacity-25 hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-100' : 'opacity-90',
  );

  return (
    <div
      className="relative w-full h-full max-h-dvh overflow-x-hidden overflow-y-hidden overscroll-none flex flex-col justify-between bg-[var(--bg-base)] box-border"
      style={{ height: 'var(--visual-viewport-height, 100%)', overscrollBehavior: 'none', touchAction: 'pan-y' }}
      onWheel={handleWheel}
    >
      {/* Sleek 2px Animated Progress Line spanning top of study stage (stays visible in focus mode) */}
      <div className="absolute top-0 left-0 right-0 h-[2px] w-full overflow-hidden bg-slate-200 dark:bg-white/[0.08] z-30">
        <motion.div
          className="h-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent-glow)]"
          initial={false}
          animate={{ width: `${Math.round(progress * 100)}%` }}
          transition={{ type: 'spring', stiffness: 140, damping: 22 }}
        />
      </div>

      {/* Focus Mode Exit Floating Pill */}
      {focusMode && (
        <div
          className="absolute right-4 z-40"
          style={{ top: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)' }}
        >
          <button
            onClick={() => setFocusMode(false)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/90 backdrop-blur-md px-3 py-1 text-xs font-medium text-[var(--text-secondary)] shadow-sm hover:text-[var(--text-primary)] hover:border-[var(--accent)]/40 transition-all opacity-40 hover:opacity-100 cursor-pointer"
            title="Exit focus mode (F or Esc)"
          >
            <Minimize2 className="h-3 w-3" />
            <span>Exit focus</span>
            <span className={cx(kbdHintClass, 'text-[10px] !px-1')}>F</span>
          </button>
        </div>
      )}

      {/* 1. Top Session Bar (Hidden in Focus Mode) */}
      {!focusMode && (
        <>
          <header
            className="relative w-full shrink-0 border-b border-[var(--border-subtle)] px-4 sm:px-6 py-2 flex items-center justify-between gap-3 bg-[var(--surface-card)]/80 backdrop-blur-md z-10 box-border min-h-[48px] md:h-[56px] md:min-h-[56px]"
            style={{ paddingTop: 'var(--header-pad-top, var(--safe-top, env(safe-area-inset-top, 0px)))', paddingBottom: '0.5rem' }}
          >
            {/* Left: Clean Exit Link & Active Deck Title with room to breathe */}
            <div className="flex items-center gap-2 min-w-0 flex-1 sm:flex-initial">
              <button
                onClick={onExit}
                className="menu-item-interactive group inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition duration-150 shrink-0 cursor-pointer"
                title={`Exit to ${exitLabel}`}
              >
                <AnimatedMenuIcon icon={ArrowLeft} type="exit" className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Exit to {exitLabel}</span>
                <span className="sm:hidden">Exit</span>
              </button>

              <div className="h-3.5 w-px bg-[var(--border-subtle)] shrink-0" aria-hidden="true" />

              {cardFilter === 'mixed' && (
                <span className="text-[10px] uppercase font-bold font-mono text-purple-400 bg-purple-500/10 border border-purple-500/25 px-2 py-0.5 rounded-full shrink-0">
                  All Decks
                </span>
              )}

              <span
                className="menu-item-interactive inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate min-w-0 sm:max-w-xs md:max-w-md font-serif"
                title={currentItem.deck.name}
              >
                <AnimatedFolderIcon className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span className="truncate">{currentItem.deck.name}</span>
              </span>
            </div>

            {/* Right: on mobile, compact folder selector dropdown [📁 All (69) v]; on desktop/PC, stopwatch, remaining counter & Focus */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              <StudyStopwatch paused={!currentItem} compact />
              {/* Mobile Only: Compact proportional folder selector pill */}
              {folders.length > 0 ? (
                <div className="sm:hidden relative inline-flex items-center shrink-0">
                  <div className="inline-flex items-center gap-1 h-8 px-2.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[11px] font-semibold text-[var(--text-primary)] shadow-2xs">
                    <AnimatedFolderIcon className="h-3 w-3 shrink-0 text-[var(--text-secondary)]" />
                    <span className="font-semibold text-[var(--text-primary)] truncate max-w-[92px]">
                      {isAllSelected
                        ? `All (${folderCounts['all'] ?? 0})`
                        : !selectedFolderIds[0] || selectedFolderIds[0] === 'all'
                        ? `All (${folderCounts['all'] ?? 0})`
                        : selectedFolderIds[0] === '__unassigned__'
                        ? `Other (${folderCounts['__unassigned__'] ?? 0})`
                        : `${folders.find((f) => f.id === selectedFolderIds[0])?.name ?? 'Folder'} (${folderCounts[selectedFolderIds[0]] ?? 0})`}
                    </span>
                    <ChevronDown className="h-3 w-3 text-[var(--text-tertiary)] shrink-0" />
                  </div>
                  <select
                    data-testid="global-mobile-folder-select"
                    value={isAllSelected ? 'all' : selectedFolderIds[0] || 'all'}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'all') handleSelectAllFolders();
                      else handleToggleFolder(val);
                    }}
                    className="absolute -inset-y-1 inset-x-0 opacity-0 cursor-pointer w-full min-h-[38px]"
                    aria-label="Filter by folder"
                  >
                    <option value="all">All ({folderCounts['all'] ?? 0})</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({folderCounts[f.id] ?? 0})
                      </option>
                    ))}
                    {hasUnassignedDecks && (
                      <option value="__unassigned__">Other ({folderCounts['__unassigned__'] ?? 0})</option>
                    )}
                  </select>
                </div>
              ) : (
                <span className="sm:hidden menu-item-interactive inline-flex h-8 px-3 rounded-full items-center gap-1.5 text-xs font-mono font-medium text-[var(--text-secondary)] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] whitespace-nowrap leading-none">
                  <AnimatedMenuIcon type="clock" className="h-3 w-3 shrink-0" />
                  <span>{remaining} remaining</span>
                </span>
              )}

              {/* Desktop / PC Only: Remaining Counter */}
              <span className="hidden sm:inline-flex menu-item-interactive h-8 px-3 rounded-full items-center gap-1.5 text-xs font-mono font-medium text-[var(--text-secondary)] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] whitespace-nowrap leading-none">
                <AnimatedMenuIcon type="clock" className="h-3 w-3 shrink-0" />
                <span>
                  {sessionReviewed > 0
                    ? `${remaining} remaining of ${totalCards} attempted`
                    : `${remaining} remaining`}
                </span>
              </span>

              {/* Focus Mode Button */}
              <button
                onClick={() => setFocusMode(true)}
                className="menu-item-interactive hidden sm:inline-flex h-8 px-3 rounded-full group items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-secondary)] shadow-2xs hover:border-[var(--accent)]/40 hover:text-[var(--text-primary)] transition cursor-pointer shrink-0 leading-none"
                title="Focus mode - hides chrome for distraction-free study (F)"
              >
                <AnimatedMenuIcon type="focus" className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                <span className="hidden md:inline">Focus</span>
                <span className={cx(kbdHintClass, 'text-[10px] !px-1')}>F</span>
              </button>
            </div>
          </header>

          {/* Recap Folders Toggle Bar */}
          {renderFolderToggleBar()}
        </>
      )}

      {/* 2. Centered Study Stage (Vertically & Horizontally) */}
      <div className="study-stage-aurora flex-1 min-h-0 w-full px-3 py-1 sm:px-6 sm:py-3 flex flex-col justify-between sm:justify-center items-center gap-2 sm:gap-6 overflow-visible box-border">
        {currentItem &&
          shouldShowReviewCheckpoint(sessionReviewed, checkpointDismissedAt, checkpointInterval) && (
            <div
              data-testid="review-checkpoint-banner"
              className="w-full max-w-[780px] shrink-0 rounded-2xl border border-[var(--accent)]/35 bg-[var(--surface-card)]/95 px-3.5 py-2.5 shadow-sm backdrop-blur-md flex flex-wrap items-center justify-between gap-2.5 z-20"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                <span>{formatReviewCheckpointBanner(sessionReviewed, sessionCounts)}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="review-checkpoint-keep-going"
                  onClick={() => setCheckpointDismissedAt(sessionReviewed)}
                  className="inline-flex h-11 sm:h-8 items-center rounded-xl bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-foreground)] transition hover:opacity-95 cursor-pointer"
                >
                  Keep Going
                </button>
                <button
                  type="button"
                  data-testid="review-checkpoint-finish"
                  onClick={() => {
                    setForceFinished(true);
                    setActiveItemRef(null);
                    setFlipped(false);
                  }}
                  className="inline-flex h-11 sm:h-8 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                >
                  Finish Session
                </button>
              </div>
            </div>
          )}
        <div className="w-full max-w-[780px] sm:min-h-[440px] sm:h-[min(500px,62vh)] max-sm:w-full max-sm:flex-1 max-sm:h-full max-sm:min-h-0 max-sm:my-1 mx-auto flex flex-col items-center justify-center overflow-visible box-border">
          {/* Stage layout invariant: md:max-w-2xl md:h-[420px] lg:h-[460px] md:max-h-[520px] */}
          {/* Centered 3D Flashcard Canvas with Tinder Card Stack */}
          <div className="relative w-full max-w-full h-full max-h-full flex-1 min-h-0 flex items-center justify-center overflow-visible" style={{ touchAction: 'none' }}>
            {/* Stacked Deep Under-Card (Physical Foundation Layer 3) */}
            <div
              className="absolute inset-x-4 sm:inset-x-8 top-3 bottom-0 z-0 rounded-2xl sm:rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-2xl pointer-events-none transition-transform duration-200"
              style={{
                transform: `translateY(${Math.max(10, 18 - Math.abs(dragOffset.x) * 0.05)}px) scale(${Math.min(0.98, 0.92 + Math.abs(dragOffset.x) * 0.0003)})`,
                opacity: Math.min(0.7, 0.35 + Math.abs(dragOffset.x) * 0.002),
              }}
              aria-hidden="true"
            />

            {/* Stacked Under-Card (Physical Glass Layer 2) */}
            <div
              className="absolute inset-x-2 sm:inset-x-4 top-1.5 bottom-0 z-0 rounded-2xl sm:rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-xl pointer-events-none transition-transform duration-200 overflow-hidden"
              style={{
                transform: `translateY(${Math.max(5, 10 - Math.abs(dragOffset.x) * 0.03)}px) scale(${Math.min(1, 0.96 + Math.abs(dragOffset.x) * 0.0003)})`,
                opacity: Math.min(0.95, 0.6 + Math.abs(dragOffset.x) * 0.0025),
              }}
              aria-hidden="true"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/20 to-transparent" />
            </div>

            <motion.div
              ref={cardContainerRef}
              key={`${currentItem.card.id}-${shownAt}`}
              className="relative w-full h-full max-h-full flex items-center justify-center cursor-grab active:cursor-grabbing touch-none z-10"
              data-swipeable-card="true"
              style={{
                touchAction: 'none',
              }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.14 }}
              drag={false}
              dragSnapToOrigin
              dragMomentum={false}
              dragListener={false}
              dragControls={dragControls}
              dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
              dragElastic={0.65}
              onKeyDownCapture={(e) => {
                if (e.key === ' ' || e.code === 'Space' || e.key === 'Enter') {
                  isDragging.current = false;
                  lastDragAt.current = 0;
                }
              }}
              onPointerDown={(e) => {
                const target = e.target as HTMLElement | null;
                const blockedInteractive = target?.closest(
                  'input, textarea, select, button, a, [role="button"]:not([class*="preserve-3d"])',
                );
                const blockedMouseText =
                  e.pointerType === 'mouse' && target?.closest('[data-selectable-text="true"], .select-text');
                if (blockedInteractive || blockedMouseText) {
                  return;
                }
                if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return;
                if (snapResetTimerRef.current) {
                  clearTimeout(snapResetTimerRef.current);
                  snapResetTimerRef.current = null;
                }
                if (cardContainerRef.current) {
                  cardContainerRef.current.style.transition = 'none';
                  cardContainerRef.current.style.transform = '';
                }
                activePointerRef.current = {
                  id: e.pointerId,
                  startX: e.clientX,
                  startY: e.clientY,
                  lastX: e.clientX,
                  lastY: e.clientY,
                };
              }}
              onPointerCancel={() => {
                resetCardPosition(false);
                isDragging.current = false;
                lastDragAt.current = 0;
              }}
            >
                {/* Centralized selection toolbar in FlipCard: Copy text and Copied! bridge */}

                {/* Floating luminous feedback badges while dragging */}
                {Math.abs(dragOffset.x) > 20 && (
                  <>
                    {dragOffset.x > 20 && (
                      <div
                        style={{ opacity: Math.min(1, (dragOffset.x - 20) / 60) }}
                        className="pointer-events-none absolute top-4 left-4 z-30 rounded-2xl bg-emerald-500/90 text-white font-bold px-3.5 py-1.5 text-xs sm:text-sm shadow-xl flex items-center gap-1.5 backdrop-blur-md border border-white/20 whitespace-nowrap"
                      >
                        <span>Know it · Good -&gt;</span>
                      </div>
                    )}
                    {dragOffset.x < -20 && (
                      <div
                        style={{ opacity: Math.min(1, (-dragOffset.x - 20) / 60) }}
                        className="pointer-events-none absolute top-4 right-4 z-30 rounded-2xl bg-rose-500/90 text-white font-bold px-3.5 py-1.5 text-xs sm:text-sm shadow-xl flex items-center gap-1.5 backdrop-blur-md border border-white/20 whitespace-nowrap"
                      >
                        <span>&lt;- Still learning · Again</span>
                      </div>
                    )}
                  </>
                )}
                {Math.abs(dragOffset.x) <= 30 && (
                  <>
                    {dragOffset.y < -40 && (
                      <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 rounded-2xl bg-[var(--state-review)] text-white font-bold px-4 py-2 text-sm shadow-xl flex items-center gap-1.5 backdrop-blur-md">
                        <span>Easy (4)</span>
                      </div>
                    )}
                    {dragOffset.y > 40 && (
                      <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-30 rounded-2xl bg-[var(--state-learning)] text-white font-bold px-4 py-2 text-sm shadow-xl flex items-center gap-1.5 backdrop-blur-md">
                        <span>Hard (2)</span>
                      </div>
                    )}
                  </>
                )}

                <FlipCard
                  flipped={flipped}
                  onFlip={handleFlip}
                  onToggleHighlight={handleToggleHighlight}
                  front={
                    <FaceContent
                      label={
                        isReverse ? (
                          <span className="inline-flex items-center justify-center h-6 rounded-full bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30 px-2.5 text-[11px] font-semibold uppercase tracking-wider leading-none">
                            Reverse Prompt
                          </span>
                        ) : (
                          <span className={cx('inline-flex items-center justify-center h-6 rounded-full px-2.5 text-[11px] font-semibold tracking-wider uppercase leading-none', STATE_BADGE[currentItem.card.state])}>
                            {STATE_LABEL[currentItem.card.state]}
                          </span>
                        )
                      }
                      topRight={undefined}
                      text={faceContent?.prompt ?? currentItem.card.front}
                      imageUrl={isReverse ? getCardDefinitionImage(currentItem.card) : undefined}
                      isAnswer={isReverse}
                      footer={
                        isTypeIn && !flipped ? (
                          <div
                            className="w-full pt-2"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                          >
                            <div className="relative flex items-center">
                              <input
                                type="text"
                                placeholder="Type answer to check..."
                                value={typedAnswer}
                                onChange={(e) => setTypedAnswer(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleFlip();
                                  }
                                }}
                                className="w-full px-3.5 py-2 pr-16 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleFlip();
                                }}
                                className="absolute right-1.5 px-2.5 py-1 rounded-lg bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] text-xs font-semibold shadow-2xs cursor-pointer"
                              >
                                Check
                              </button>
                            </div>
                          </div>
                        ) : undefined
                      }
                    />
                  }
                  back={
                    <FaceContent
                      label={
                        isReverse ? (
                          <span className="inline-flex items-center justify-center h-6 rounded-full bg-[var(--surface-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] border border-[var(--border-subtle)] uppercase tracking-wider leading-none">
                            Original Question
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center h-6 rounded-full bg-[var(--surface-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] border border-[var(--border-subtle)] uppercase tracking-wider leading-none">
                            Answer
                          </span>
                        )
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
                        <div className="w-full border-b border-[var(--border-subtle)] pb-2.5 px-3 sm:px-6 mb-1">
                          <p
                            data-selectable-text="true"
                            className="text-center text-xs font-medium text-[var(--text-secondary)] select-text cursor-text leading-relaxed break-words"
                            style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
                          >
                            {faceContent?.prompt ?? currentItem.card.front}
                          </p>
                        </div>
                      }
                      text={faceContent?.answer ?? currentItem.card.back}
                      imageUrl={!isReverse ? getCardDefinitionImage(currentItem.card) : undefined}
                      isAnswer={!isReverse}
                      footer={
                        <div className="space-y-2">
                          {isTypeIn && (
                            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 p-2.5 text-left text-xs space-y-1">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-[var(--text-secondary)] uppercase tracking-wider text-[10px]">
                                  Your Typed Answer
                                </span>
                                {(() => {
                                  const targetAnswer = isClozeText(currentItem.card.front)
                                    ? (extractClozeDeletions(currentItem.card.front)[0]?.answer ?? (faceContent?.answer ?? currentItem.card.back))
                                    : (faceContent?.answer ?? currentItem.card.back);
                                  const comp = compareAnswer(typedAnswer, targetAnswer);
                                  if (comp.isExactMatch) {
                                    return (
                                      <span className="inline-flex items-center gap-1 font-bold text-[var(--state-review)] bg-[var(--state-review-subtle)] px-2 py-0.5 rounded border border-[var(--state-review)]/30 text-[11px]">
                                        Exact match! 🎯
                                      </span>
                                    );
                                  }
                                  if (comp.isCloseMatch) {
                                    return (
                                      <span className="inline-flex items-center gap-1 font-bold text-[var(--state-learning)] bg-[var(--state-learning-subtle)] px-2 py-0.5 rounded border border-[var(--state-learning)]/30 text-[11px]">
                                        Close ({Math.round(comp.similarityScore * 100)}%) ⚡
                                      </span>
                                    );
                                  }
                                  return (
                                    <span className="inline-flex items-center gap-1 font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/30 text-[11px]">
                                      Check answer ✍️
                                    </span>
                                  );
                                })()}
                              </div>
                              <p className="font-mono text-xs text-[var(--text-primary)] break-words">
                                {typedAnswer || <em className="text-[var(--text-secondary)]">No answer typed</em>}
                              </p>
                            </div>
                          )}
                          <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-tertiary)] px-2">
                            {getDeckScheduler(currentItem.deck.id, currentItem.deck.settings) === 'fsrs' ? (
                              <span>{`Stability: ${currentItem.card.fsrs?.stability ? `${currentItem.card.fsrs.stability}d` : `${currentItem.card.interval}d`} · Difficulty: ${currentItem.card.fsrs?.difficulty ? currentItem.card.fsrs.difficulty.toFixed(1) : sm2EaseToFsrsDifficulty(currentItem.card.easeFactor).toFixed(1)}`}</span>
                            ) : (
                              <span>{`Ease: ${Math.round(currentItem.card.easeFactor * 100)}%`}</span>
                            )}
                            <span>{`Interval: ${currentItem.card.interval}d`}</span>
                            <span>{`Reps: ${currentItem.card.reps}`}</span>
                          </div>
                        </div>
                      }
                    />
                  }
                />
              </motion.div>
          </div>
        </div>

        {/* 3. Docked Action Bar: grouped directly below the card on desktop */}
        <div
          className="relative z-20 shrink-0 w-full max-w-[620px] mx-auto px-4 pt-1 sm:pt-2 max-sm:mt-auto sm:mt-5 md:mt-6 max-sm:mb-2 sm:mb-2 bg-[var(--surface-base)]/90 backdrop-blur-md sm:bg-transparent sm:backdrop-blur-none transition-colors flex flex-col items-center justify-center max-sm:w-full"
          style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 0.375rem)' }}
        >
          <AnimatePresence mode="wait">
            {!flipped ? (
              <motion.div
                key="unrevealed"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.15 }}
                className="flex items-center justify-center gap-2 sm:gap-3 w-full max-w-xl mx-auto"
              >
                <button
                  type="button"
                  disabled={historyTokens.length === 0}
                  onClick={handleUndo}
                  className={cx(
                    'menu-item-interactive btn-ghost !h-11 !w-11 sm:!h-12 sm:!w-12 shrink-0 !rounded-full !p-0 border border-white/10 dark:border-white/10 bg-[var(--surface-card)] flex items-center justify-center transition-colors touch-manipulation shadow-md',
                    historyTokens.length > 0
                      ? 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
                      : 'opacity-30 cursor-not-allowed pointer-events-none text-[var(--text-muted)]',
                  )}
                  title={historyTokens.length > 0 ? "Undo last rating (U or Z)" : "Nothing to undo"}
                  aria-label="Undo last rating"
                >
                  <AnimatedMenuIcon icon={Undo2} type="undo" className="h-4 w-4" />
                </button>

                <button
                  className="menu-item-interactive w-full max-w-[380px] min-h-[46px] h-12 text-sm sm:text-base font-bold shadow-md flex items-center justify-center gap-2 rounded-full transition-all active:scale-[0.98] touch-manipulation cursor-pointer bg-[var(--accent)] text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] border border-white/10 dark:border-white/10"
                  onClick={handleFlip}
                >
                  <AnimatedMenuIcon icon={Eye} type="eye" className="h-4 w-4" />
                  <span>Show Answer</span>
                </button>

                <button
                  type="button"
                  onClick={handleSkip}
                  className="menu-item-interactive btn-ghost !h-11 !w-11 sm:!h-12 sm:!w-12 shrink-0 !rounded-full !p-0 border border-white/10 dark:border-white/10 bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors touch-manipulation cursor-pointer shadow-md"
                  title="Skip card to end of session (S)"
                  aria-label="Skip card to end of session"
                >
                  <AnimatedMenuIcon icon={SkipForward} type="skip" className="h-4 w-4" />
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="revealed"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.15 }}
                className="flex items-center gap-2 sm:gap-3 w-full max-w-xl mx-auto"
              >
                <button
                  type="button"
                  disabled={historyTokens.length === 0}
                  onClick={handleUndo}
                  className={cx(
                    'menu-item-interactive btn-ghost !h-11 !w-11 sm:!h-12 sm:!w-12 shrink-0 !rounded-full !p-0 border border-white/10 dark:border-white/10 bg-[var(--surface-card)] flex items-center justify-center transition-colors touch-manipulation shadow-md',
                    historyTokens.length > 0
                      ? 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
                      : 'opacity-30 cursor-not-allowed pointer-events-none text-[var(--text-muted)]',
                  )}
                  title={historyTokens.length > 0 ? "Undo last rating (U or Z)" : "Nothing to undo"}
                  aria-label="Undo last rating"
                >
                  <AnimatedMenuIcon icon={Undo2} type="undo" className="h-4 w-4" />
                </button>

                {gradeSliderOn ? (
                  <GradeScale
                    key={currentItem?.card.id ?? 'none'}
                    labels={intervals}
                    previewFor={previewForGrade}
                    registerSubmit={registerGradeSubmit}
                    onRate={(r, g) => handleAnswer(r, false, g)}
                  />
                ) : (
                <div className="grid grid-cols-4 gap-1.5 sm:gap-3 flex-1">
                  {([1, 2, 3, 4] as Rating[]).map((r) => (
                    <button
                      key={r}
                      onClick={() => handleAnswer(r)}
                      className={cx(
                        'relative group flex flex-col items-center justify-center rounded-2xl py-2 sm:py-3 px-1.5 sm:px-3 font-semibold transition-all duration-150 active:scale-95 shadow-sm min-h-[58px] sm:min-h-[64px] touch-manipulation cursor-pointer backdrop-blur-[12px]',
                        RATING_STYLES[r].btn,
                        RATING_STYLES[r].hoverRing,
                      )}
                    >
                      <div className="flex flex-col items-center leading-tight">
                        <span className="text-xs sm:text-sm font-bold font-mono tabular-nums tracking-tight">
                          {intervals?.[r] ?? (r === 1 ? '1m' : r === 2 ? '5m' : r === 3 ? '1d' : '4d')}
                        </span>
                        <span className="text-[11px] sm:text-xs font-bold mt-0.5 opacity-95">
                          {RATING_LABELS[r]}
                        </span>
                      </div>
                      <span
                        className={cx(
                          'hidden sm:inline-flex absolute top-1.5 right-1.5 items-center justify-center text-[9px] sm:text-[10px] font-mono font-bold px-1.5 py-0.5 rounded leading-none select-none',
                          RATING_STYLES[r].badge,
                        )}
                        title={`Rating key: ${r}`}
                        aria-hidden="true"
                      >
                        {r}
                      </span>
                    </button>
                  ))}
                </div>
                )}

                <button
                  type="button"
                  onClick={handleSkip}
                  className="menu-item-interactive btn-ghost !h-11 !w-11 sm:!h-12 sm:!w-12 shrink-0 !rounded-full !p-0 border border-white/10 dark:border-white/10 bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors touch-manipulation cursor-pointer shadow-md"
                  title="Skip card to end of session (S)"
                  aria-label="Skip card to end of session"
                >
                  <AnimatedMenuIcon icon={SkipForward} type="skip" className="h-4 w-4" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <EditCardModal
        open={editing}
        card={currentItem.card}
        deckName={currentItem.deck.name}
        onClose={() => setEditing(false)}
        onSave={(patch) => {
          store.updateCard(currentItem.deck.id, currentItem.card.id, patch);
          if (patch.hidden) {
            setActiveItemRef(null);
          }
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
          className="btn-ai"
          onClick={stop(onGemini)}
          aria-label="Explain with Gemini (G)"
          title="Explain with Gemini (G)"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Explain with Gemini</span>
          <span className="sm:hidden">Explain</span>
          <span className="kbd hidden sm:inline-flex">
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
