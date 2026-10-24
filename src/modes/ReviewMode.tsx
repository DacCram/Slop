import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import {
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  Clock,
  Eye,
  Folder,
  Keyboard,
  Layers,
  Library,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  RotateCcw,
  Shuffle,
  Sparkles,
  Star,
  Tag,
  Target,
  Timer,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import type { Deck, Rating, StudyMode } from '../types';
import { useStore, type UndoToken } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { useHotkeys } from '../hooks/useHotkeys';
import { FaceContent, FlipCard, getCardDefinitionImage } from '../components/FlipCard';
import { toggleKeyTermHighlight } from '../components/FormattedCardText';
import { EditCardModal } from '../components/EditCardModal';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { isReviewDue, limitsLeft, nextDueAt, previewLabels, type CardFilter, RATING_LABELS } from '../lib/sm2';
import { getDeckCounts, pickNextDeckCard } from '../lib/counts';
import { formatDuration, formatUntil, srsToday } from '../lib/date';
import { speak, ttsSupported } from '../lib/tts';
import { cx, shuffle } from '../lib/util';
import { StudyModeSwitcher } from '../components/StudyModeSwitcher';
import { resolveSwipeRating } from '../lib/srsSwipe';
import {
  formatReviewCheckpointBanner,
  getCompletedStudySessions,
  isEndlessReviewEnabled,
  pickEndlessPracticeCard,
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
import { filterCardsByTags } from '../lib/features/tags';
import { isClozeText, extractClozeDeletions } from '../lib/cloze';
import { isFeatureEnabled } from '../lib/features/featureSettings';

interface Session {
  start: number;
  reviewed: number;
  counts: Record<Rating, number>;
}

const newSession = (): Session => ({ start: Date.now(), reviewed: 0, counts: { 1: 0, 2: 0, 3: 0, 4: 0 } });

const RATING_STYLES: Record<Rating, { btn: string; badge: string; hoverRing: string; isPrimary?: boolean }> = {
  1: {
    btn: 'border border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 active:bg-rose-500/25 hover:border-rose-500/40 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.4)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.15)]',
    badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30',
    hoverRing: 'focus-visible:ring-rose-500/50',
  },
  2: {
    btn: 'border border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 active:bg-amber-500/25 hover:border-amber-500/40 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.4)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.15)]',
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30',
    hoverRing: 'focus-visible:ring-amber-500/50',
  },
  3: {
    btn: 'border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 active:bg-sky-500/25 hover:border-sky-500/50 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.45)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)] ring-1 ring-sky-500/20 font-bold',
    badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30',
    hoverRing: 'focus-visible:ring-sky-500/50',
    isPrimary: true,
  },
  4: {
    btn: 'border border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 active:bg-emerald-500/25 hover:border-emerald-500/40 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.4)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.15)]',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
    hoverRing: 'focus-visible:ring-emerald-500/50',
  },
};



const STATE_BADGE = {
  new: 'pill-new',
  learning: 'pill-learning',
  review: 'pill-review',
} as const;

const STATE_LABEL = { new: 'New', learning: 'Learning', review: 'Review' } as const;

interface ReviewModeProps {
  deck: Deck;
  sessionLimit?: number;
  tagFilter?: string[];
  scopedCardIds?: string[];
  endlessMode?: boolean;
  checkpointInterval?: number;
  onSwitchMode: (m: StudyMode | 'library') => void;
  onOpenCardInEditor?: (cardId: string) => void;
}

export function ReviewMode({
  deck,
  sessionLimit,
  tagFilter,
  scopedCardIds,
  endlessMode,
  checkpointInterval = REVIEW_CHECKPOINT_INTERVAL,
  onSwitchMode,
  onOpenCardInEditor,
}: ReviewModeProps) {
  const store = useStore();
  const toast = useToast();
  const [now, setNow] = useState(() => Date.now());
  const [activeTagFilter, setActiveTagFilter] = useState<string[] | undefined>(tagFilter);
  const [isEndless, setIsEndless] = useState<boolean>(() =>
    endlessMode !== undefined ? endlessMode : isEndlessReviewEnabled(),
  );
  const [checkpointDismissedAt, setCheckpointDismissedAt] = useState<number>(0);
  const [forceFinished, setForceFinished] = useState<boolean>(false);

  useEffect(() => {
    if (endlessMode !== undefined) {
      setIsEndless(endlessMode);
    }
  }, [endlessMode]);

  useEffect(() => {
    setActiveTagFilter(tagFilter);
  }, [tagFilter]);

  const effectiveSessionLimit = isEndless ? undefined : sessionLimit;

  const parentFolder = deck.folderId ? store.folders.find((f) => f.id === deck.folderId) : undefined;
  const allDecksInFolder = parentFolder ? store.decks.filter((d) => d.folderId === parentFolder.id) : undefined;

  // Base visible cards, optionally filtered by tags & scoped IDs
  const tagFilteredCards = useMemo(() => {
    let visibleCards = deck.cards.filter((c) => !c.hidden);
    if (scopedCardIds && scopedCardIds.length > 0) {
      const scopedSet = new Set(scopedCardIds);
      visibleCards = visibleCards.filter((c) => scopedSet.has(c.id));
    }
    if (!activeTagFilter || activeTagFilter.length === 0) return visibleCards;
    return filterCardsByTags(visibleCards, activeTagFilter);
  }, [deck.cards, scopedCardIds, activeTagFilter]);

  // Construct allowed session cards slice if limit is specified
  const sessionCardIds = useMemo(() => {
    if (!effectiveSessionLimit) return null;
    const today = srsToday(now);
    const dueReviews = tagFilteredCards.filter((c) => isReviewDue(c, today) || c.state === 'learning');
    const newCards = tagFilteredCards.filter((c) => c.state === 'new');
    const queue: string[] = [];

    // 1. All cards where dueDate <= today (or learning)
    for (const c of dueReviews) {
      if (queue.length < effectiveSessionLimit) queue.push(c.id);
    }
    // 2. Then new cards up to selected limit
    for (const c of newCards) {
      if (queue.length < effectiveSessionLimit) queue.push(c.id);
    }
    // If still room, fill with other cards
    if (queue.length < effectiveSessionLimit) {
      for (const c of tagFilteredCards) {
        if (queue.length < effectiveSessionLimit && !queue.includes(c.id)) queue.push(c.id);
      }
    }
    return new Set(queue);
  }, [tagFilteredCards, effectiveSessionLimit, now]);

  const [isShuffled, setIsShuffled] = useState(false);
  const [shuffleNonce, setShuffleNonce] = useState(0);

  const activeDeckSlice = useMemo(() => {
    let cards = sessionCardIds
      ? tagFilteredCards.filter((c) => sessionCardIds.has(c.id))
      : tagFilteredCards;
    if (isShuffled) {
      cards = shuffle(cards);
    }
    return {
      ...deck,
      cards,
    };
  }, [deck, tagFilteredCards, sessionCardIds, isShuffled, shuffleNonce]);

  const [cardFilter, setCardFilter] = useState<CardFilter>('all');
  const [session, setSession] = useState<Session>(newSession);
  const [focusMode, setFocusMode] = useState(false);
  const [sessionsCount, setSessionsCount] = useState(() => getCompletedStudySessions());
  const fadeHints = shouldFadeKeyboardHints(sessionsCount);
  const recordedSessionRef = useRef(false);
  const [currentId, setCurrentId] = useState<string | null>(() => {
    const dueCard = pickNextDeckCard(activeDeckSlice, {
      folder: parentFolder,
      allDecksInFolder,
      now: Date.now(),
      filter: 'all',
    });
    if (dueCard) return dueCard.id;
    if (scopedCardIds && scopedCardIds.length > 0 && activeDeckSlice.cards.length > 0) {
      return activeDeckSlice.cards[0].id;
    }
    if (isEndless) {
      return pickEndlessPracticeCard(activeDeckSlice.cards, undefined, 'all')?.id ?? null;
    }
    return null;
  });
  const [revealed, setRevealed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const undoStack = useRef<{ token: UndoToken; rating: Rating }[]>([]);
  const [shownAt, setShownAt] = useState(0);
  const isDragging = useRef(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragControls = useDragControls();
  const cardContainerRef = useRef<HTMLDivElement>(null);

  // Safety reset: whenever active card changes or card flips, reset drag state immediately
  useEffect(() => {
    setDragOffset({ x: 0, y: 0 });
    isDragging.current = false;
  }, [currentId, revealed]);

  // Global window listeners: ensure drag state always resets cleanly on pointerup, pointercancel, mouseup, blur, etc.
  useEffect(() => {
    const handleGlobalRelease = () => {
      if (isDragging.current || dragOffset.x !== 0 || dragOffset.y !== 0) {
        setDragOffset({ x: 0, y: 0 });
        isDragging.current = false;
      }
    };

    window.addEventListener('pointerup', handleGlobalRelease);
    window.addEventListener('pointercancel', handleGlobalRelease);
    window.addEventListener('mouseup', handleGlobalRelease);
    window.addEventListener('touchend', handleGlobalRelease);
    window.addEventListener('touchcancel', handleGlobalRelease);
    window.addEventListener('blur', handleGlobalRelease);
    window.addEventListener('selectstart', handleGlobalRelease);

    return () => {
      window.removeEventListener('pointerup', handleGlobalRelease);
      window.removeEventListener('pointercancel', handleGlobalRelease);
      window.removeEventListener('mouseup', handleGlobalRelease);
      window.removeEventListener('touchend', handleGlobalRelease);
      window.removeEventListener('touchcancel', handleGlobalRelease);
      window.removeEventListener('blur', handleGlobalRelease);
      window.removeEventListener('selectstart', handleGlobalRelease);
    };
  }, [dragOffset.x, dragOffset.y]);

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

  // SRS-Only card options (Reverse mode & Type-In answer)
  const [isReverse, setIsReverse] = useState(() => isSrsReverseEnabled());
  const [isTypeIn, setIsTypeIn] = useState(() => isSrsTypeInEnabled());
  const [typedAnswer, setTypedAnswer] = useState('');

  // Tick so learning steps become due without user interaction.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);

  const current = useMemo(() => {
    if (!currentId) return null;
    const c = deck.cards.find((card) => card.id === currentId) ?? null;
    if (!c) return null;
    if (cardFilter === 'new' && c.state !== 'new') return null;
    if (cardFilter === 'learned' && c.state === 'new') return null;
    return c;
  }, [currentId, deck.cards, cardFilter]);

  const faceContent = useMemo(() => {
    if (!current) return null;
    return getCardFaceContent(current, isReverse);
  }, [current, isReverse]);

  const handleToggleHighlight = useCallback(
    (textToToggle: string) => {
      if (!current) return;
      const targetField = (isReverse ? !revealed : revealed) ? 'back' : 'front';
      const currentVal = current[targetField];
      const updatedVal = toggleKeyTermHighlight(currentVal, textToToggle);
      if (updatedVal !== currentVal) {
        store.updateCard(deck.id, current.id, { [targetField]: updatedVal });
        toast.push('Key term updated', { kind: 'success' });
      }
    },
    [current, deck.id, revealed, isReverse, store, toast],
  );

  // Record session completion once when user finishes queue
  useEffect(() => {
    if (!current && session.reviewed > 0 && !recordedSessionRef.current) {
      recordedSessionRef.current = true;
      const next = recordCompletedStudySession();
      setSessionsCount(next);
    }
  }, [current, session.reviewed]);

  // Pick a card if current vanished or something became due, respecting session limit and card filter
  useEffect(() => {
    if (forceFinished) {
      if (currentId) setCurrentId(null);
      return;
    }
    if (effectiveSessionLimit && session.reviewed >= effectiveSessionLimit) {
      if (currentId) setCurrentId(null);
      return;
    }
    if (current || editing) return;
    const next =
      pickNextDeckCard(activeDeckSlice, { folder: parentFolder, allDecksInFolder, now, filter: cardFilter }) ??
      (scopedCardIds && scopedCardIds.length > 0 ? activeDeckSlice.cards[0] ?? null : null) ??
      (isEndless ? pickEndlessPracticeCard(activeDeckSlice.cards, undefined, cardFilter) : null);
    if (next) {
      setCurrentId(next.id);
      setRevealed(false);
      setShownAt((n) => n + 1);
    } else if (currentId) {
      setCurrentId(null);
    }
  }, [current, currentId, activeDeckSlice, parentFolder, allDecksInFolder, now, editing, effectiveSessionLimit, session.reviewed, cardFilter, isEndless, forceFinished]);

  // When shuffle is explicitly toggled, pick a fresh card from the newly shuffled slice if card is not yet revealed
  useEffect(() => {
    if (shuffleNonce === 0) return;
    if (editing || revealed) return;
    const next = pickNextDeckCard(activeDeckSlice, {
      folder: parentFolder,
      allDecksInFolder,
      now,
      avoidCardId: currentId ?? undefined,
      filter: cardFilter,
    });
    if (next) {
      setCurrentId(next.id);
      setRevealed(false);
      setShownAt((n) => n + 1);
    }
  }, [shuffleNonce]);

  const counts = useMemo(
    () => getDeckCounts(activeDeckSlice, { folder: parentFolder, allDecksInFolder, now }),
    [activeDeckSlice, parentFolder, allDecksInFolder, now],
  );
  const learnedCount = counts.learning + counts.review;
  const allTotal = counts.new + learnedCount;
  const labels = useMemo(() => {
    if (!current || !revealed) return null;
    const ownerDeck =
      deck.id === 'all' || deck.id.startsWith('folder:') || deck.id.startsWith('virtual:') || deck.id.startsWith('combined:')
        ? store.decks.find((d) => d.cards.some((c) => c.id === current.id)) ?? deck
        : deck;
    return previewLabels(current, Date.now(), {
      deckId: ownerDeck.id,
      scheduler: ownerDeck.settings.scheduler,
      desiredRetention: ownerDeck.settings.desiredRetention,
    });
  }, [current, revealed, deck, store.decks]);

  const reveal = useCallback(() => setRevealed(true), []);

  const rate = useCallback(
    (r: Rating) => {
      if (!current || !revealed) return;
      const t = Date.now();
      const res = store.answerCard(deck.id, current.id, r, t);
      if (!res) return;
      undoStack.current = [...undoStack.current.slice(-49), { token: res.token, rating: r }];
      const nextReviewed = session.reviewed + 1;
      setSession((s) => ({ ...s, reviewed: nextReviewed, counts: { ...s.counts, [r]: s.counts[r] + 1 } }));

      if (effectiveSessionLimit && nextReviewed >= effectiveSessionLimit) {
        setCurrentId(null);
        setRevealed(false);
        setNow(t);
        return;
      }

      const nextDeckSlice = sessionCardIds
        ? { ...res.deck, cards: res.deck.cards.filter((c) => sessionCardIds.has(c.id)) }
        : res.deck;

      const next =
        pickNextDeckCard(nextDeckSlice, {
          folder: parentFolder,
          allDecksInFolder,
          now: t,
          avoidCardId: current.id,
          filter: cardFilter,
        }) ??
        (scopedCardIds && scopedCardIds.length > 0
          ? nextDeckSlice.cards.find((c) => c.id !== current.id) ?? null
          : null) ??
        (isEndless ? pickEndlessPracticeCard(nextDeckSlice.cards, current.id, cardFilter) : null);
      setCurrentId(next?.id ?? null);
      setRevealed(false);
      setTypedAnswer('');
      setShownAt((n) => n + 1);
      setNow(t);
    },
    [current, revealed, store, deck.id, parentFolder, allDecksInFolder, effectiveSessionLimit, session.reviewed, sessionCardIds, cardFilter, isEndless],
  );

  const undo = useCallback(() => {
    const last = undoStack.current.pop();
    if (!last) {
      toast.push('Nothing to undo', { kind: 'info' });
      return;
    }
    store.undoAnswer(last.token);
    setSession((s) => ({
      ...s,
      reviewed: Math.max(0, s.reviewed - 1),
      counts: { ...s.counts, [last.rating]: Math.max(0, s.counts[last.rating] - 1) },
    }));
    setCurrentId(last.token.card.id);
    setRevealed(false);
    setTypedAnswer('');
    setShownAt((n) => n + 1);
    setNow(Date.now());
    toast.push(`Undid “${RATING_LABELS[last.rating]}”`, { kind: 'info' });
  }, [store, toast]);

  const toggleStar = useCallback(() => {
    if (current) store.updateCard(deck.id, current.id, { starred: !current.starred });
  }, [current, store, deck.id]);

  const readAloud = useCallback(() => {
    if (current && faceContent) speak(revealed ? faceContent.answer : faceContent.prompt);
  }, [current, faceContent, revealed]);

  const exitLabel = parentFolder ? parentFolder.name : 'Library';

  const explainWithGemini = useCallback(() => {
    if (!current) return;
    setGeminiModalOpen(true);
  }, [current]);

  const toggleShuffle = useCallback(() => {
    setIsShuffled((prev) => {
      const next = !prev;
      toast.push(next ? 'Shuffle on' : 'Shuffle off', { kind: 'info', duration: 1500 });
      return next;
    });
    setShuffleNonce((n) => n + 1);
  }, [toast]);

  useHotkeys((e) => {
    const k = e.key;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if ((k === 'r' || k === 'R') && plain && !revealed) {
      e.preventDefault();
      toggleShuffle();
      return;
    }
    if (((k === 'u' || k === 'U' || k === 'z' || k === 'Z') && plain) || ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z')) {
      e.preventDefault();
      return undo();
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
    if (!current) return;
    if (k === ' ' || e.code === 'Space') {
      e.preventDefault();
      setRevealed((r) => !r);
      return;
    }
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      e.preventDefault();
      setRevealed((r) => !r);
      return;
    }
    if (k === 'ArrowLeft') {
      e.preventDefault();
      if (!revealed) setRevealed(true);
      else rate(1);
      return;
    }
    if (k === 'ArrowRight') {
      e.preventDefault();
      if (!revealed) setRevealed(true);
      else rate(3);
      return;
    }
    if (k === 'Enter') {
      e.preventDefault();
      if (!revealed) setRevealed(true);
      else rate(3);
      return;
    }
    if (!plain) return;

    const ratingKey =
      k === '1' || e.code === 'Digit1' || e.code === 'Numpad1' ? 1 :
      k === '2' || e.code === 'Digit2' || e.code === 'Numpad2' ? 2 :
      k === '3' || e.code === 'Digit3' || e.code === 'Numpad3' ? 3 :
      k === '4' || e.code === 'Digit4' || e.code === 'Numpad4' ? 4 : null;

    if (revealed && ratingKey !== null) {
      e.preventDefault();
      rate(ratingKey as Rating);
    } else if (k === 'e' || k === 'E' || e.code === 'KeyE') {
      e.preventDefault();
      setEditing(true);
    } else if (k === 's' || k === 'S' || e.code === 'KeyS') {
      toggleStar();
    } else if (k === 't' || k === 'T' || e.code === 'KeyT') {
      readAloud();
    } else if (k === 'g' || k === 'G' || e.code === 'KeyG') {
      e.preventDefault();
      if (revealed) explainWithGemini();
    }
  });

  const remaining = cardFilter === 'new' ? counts.new : cardFilter === 'learned' ? learnedCount : allTotal;
  const initialQueueTotalRef = useRef<number | null>(null);
  if (initialQueueTotalRef.current === null && remaining > 0) {
    initialQueueTotalRef.current = sessionLimit ? Math.min(sessionLimit, remaining) : remaining;
  }
  const initialQueueTotal = initialQueueTotalRef.current ?? (sessionLimit || remaining || 1);
  const totalCards = initialQueueTotal;
  const currentCardNum = totalCards === 0 ? 0 : Math.min(session.reviewed + 1, totalCards);
  const progress = totalCards > 0 ? Math.min(1, session.reviewed / totalCards) : 1;

  const kbdHintClass = cx(
    'kbd hidden sm:inline-flex transition-opacity duration-200',
    fadeHints ? 'opacity-25 hover:opacity-100 focus:opacity-100 group-hover:opacity-100' : 'opacity-90',
  );

  return (
    <div
      className="relative w-full h-full max-h-dvh overflow-x-hidden overflow-y-hidden overscroll-none flex flex-col justify-between bg-[var(--bg-base)] box-border"
      style={{ height: 'var(--visual-viewport-height, 100%)', overscrollBehavior: 'none', touchAction: 'pan-y' }}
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
            className="relative w-full shrink-0 border-b border-[var(--border-subtle)] px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-2 bg-[var(--surface-card)]/80 backdrop-blur-md z-10 box-border min-h-[44px] sm:min-h-[52px] h-auto"
            style={{ paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)', paddingBottom: '0.5rem' }}
          >
            {/* Left: Clean Exit Link & Active Deck Title with room to breathe */}
            <div className="flex items-center gap-2 min-w-0 flex-1 sm:flex-initial">
              <button
                onClick={() => onSwitchMode('library')}
                className="group inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition duration-150 shrink-0 cursor-pointer"
                title={`Exit to ${exitLabel}`}
              >
                <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
                <span className="hidden sm:inline">Exit to {exitLabel}</span>
                <span className="sm:hidden">Exit</span>
              </button>

              <div className="h-3.5 w-px bg-[var(--border-subtle)] shrink-0" aria-hidden="true" />

              <span
                className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate max-w-[150px] sm:max-w-xs md:max-w-md font-serif"
                title={deck.name}
              >
                {deck.name}
              </span>
            </div>

            {/* StudyModeSwitcher (Centered on md+) */}
            <div className="hidden md:flex items-center justify-center flex-1 min-w-0 mx-2">
              <StudyModeSwitcher
                currentMode="review"
                onSelectMode={(m) => onSwitchMode(m === 'edit' ? 'browse' : m)}
                compact
                includeAllGames
              />
            </div>

            {/* Right: Live Queue Counts (Desktop), Card Counter, Edit Set & Focus Mode */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              {/* Live Queue Counts Pill (Desktop) */}
              <div className="hidden sm:flex items-center gap-1 sm:gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2 sm:px-2.5 py-1 text-xs font-mono font-medium">
                <span className="inline-flex items-center gap-1 text-[var(--state-new)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-new)]" />
                  <span className="font-semibold">{counts.new}</span>
                  <span className="hidden sm:inline text-[11px]">New</span>
                </span>
                <span className="text-[var(--text-tertiary)] opacity-60">·</span>
                <span className="inline-flex items-center gap-1 text-[var(--state-learning)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-learning)]" />
                  <span className="font-semibold">{counts.learning}</span>
                  <span className="hidden sm:inline text-[11px]">Learn</span>
                </span>
                <span className="text-[var(--text-tertiary)] opacity-60">·</span>
                <span className="inline-flex items-center gap-1 text-[var(--state-review)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-review)]" />
                  <span className="font-semibold">{counts.review}</span>
                  <span className="hidden sm:inline text-[11px]">Due</span>
                </span>
              </div>

              {/* Card X of Y Counter */}
              <span className="text-xs font-mono font-medium text-[var(--text-secondary)] px-2 sm:px-2.5 py-1 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-subtle)] whitespace-nowrap">
                <span className="sm:hidden">{currentCardNum} / {totalCards}</span>
                <span className="hidden sm:inline">Card {currentCardNum} of {totalCards}</span>
              </span>

              {/* Edit Set Action */}
              <button
                onClick={() => onSwitchMode('browse')}
                className="hidden sm:inline-flex h-8 px-3 rounded-full group items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-secondary)] shadow-2xs hover:border-[var(--border-subtle)] hover:text-[var(--text-primary)] transition cursor-pointer leading-none"
                title="Open Deck Editor"
              >
                <Pencil className="h-3 w-3 text-[var(--accent)] transition-transform group-hover:scale-110" />
                <span className="hidden md:inline">Edit Set</span>
              </button>

              {/* Focus Mode Button */}
              <button
                onClick={() => setFocusMode(true)}
                className="hidden sm:inline-flex h-8 px-3 rounded-full group items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-secondary)] shadow-2xs hover:border-[var(--accent)]/40 hover:text-[var(--text-primary)] transition cursor-pointer shrink-0 leading-none"
                title="Focus mode - hides chrome for distraction-free study (F)"
              >
                <Maximize2 className="h-3.5 w-3.5 text-[var(--accent)] transition-transform group-hover:scale-110" />
                <span className="hidden md:inline">Focus</span>
                <span className={cx(kbdHintClass, 'text-[10px] !px-1')}>F</span>
              </button>
            </div>
          </header>

          {/* Secondary Sleek Horizontally Scrollable Glass Pill Bar */}
          <div className="w-full shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 backdrop-blur-md px-4 sm:px-6 py-2 min-h-[48px] flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 -my-1 w-full">
              {/* Mobile StudyModeSwitcher */}
              <div className="md:hidden shrink-0 mr-1">
                <StudyModeSwitcher
                  currentMode="review"
                  onSelectMode={(m) => onSwitchMode(m === 'edit' ? 'browse' : m)}
                  compact
                />
              </div>

              {/* Live Queue Counts Pill (Visible on mobile in pill strip) */}
              <div className="sm:hidden flex items-center gap-1.5 h-8 px-3 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] text-xs font-mono font-medium shrink-0 leading-none">
                <span className="inline-flex items-center gap-1 text-[var(--state-new)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-new)]" />
                  <span className="font-semibold">{counts.new}</span>
                  <span className="text-[10px]">New</span>
                </span>
                <span className="text-[var(--text-tertiary)] opacity-60">·</span>
                <span className="inline-flex items-center gap-1 text-[var(--state-learning)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-learning)]" />
                  <span className="font-semibold">{counts.learning}</span>
                  <span className="text-[10px]">Learn</span>
                </span>
                <span className="text-[var(--text-tertiary)] opacity-60">·</span>
                <span className="inline-flex items-center gap-1 text-[var(--state-review)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-review)]" />
                  <span className="font-semibold">{counts.review}</span>
                  <span className="text-[10px]">Due</span>
                </span>
              </div>
              {parentFolder && (
                <>
                  <span className="inline-flex h-8 px-3 rounded-full items-center gap-1.5 bg-[var(--surface-card)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] font-semibold shrink-0 leading-none">
                    <Folder className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span className="truncate max-w-[140px]">{parentFolder.name}</span>
                  </span>
                  <div className="h-3.5 w-px bg-[var(--border-subtle)] shrink-0 mx-0.5" aria-hidden="true" />
                </>
              )}

              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] flex items-center gap-1 shrink-0">
                <Layers className="h-3.5 w-3.5" />
                <span>Cards:</span>
              </span>

              <div className="inline-flex items-center rounded-full bg-[var(--surface-card)] p-0.5 border border-[var(--border-subtle)] shadow-2xs shrink-0">
                <button
                  type="button"
                  onClick={() => setCardFilter('all')}
                  className={cx(
                    'inline-flex h-7 px-3 rounded-full items-center gap-1.5 text-xs font-medium leading-none transition cursor-pointer',
                    cardFilter === 'all'
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                  title="Study all cards (learned reviews + new cards)"
                >
                  <span>All</span>
                  <span
                    className={cx(
                      'rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none',
                      cardFilter === 'all'
                        ? 'bg-current/15 text-current'
                        : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]',
                    )}
                  >
                    {allTotal}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setCardFilter('learned')}
                  className={cx(
                    'inline-flex h-7 px-3 rounded-full items-center gap-1.5 text-xs font-medium leading-none transition cursor-pointer',
                    cardFilter === 'learned'
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                  title="Only recap cards that have already been learned (learning + due reviews)"
                >
                  <span>Learned</span>
                  <span
                    className={cx(
                      'rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none',
                      cardFilter === 'learned'
                        ? 'bg-current/15 text-current'
                        : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]',
                    )}
                  >
                    {learnedCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setCardFilter('new')}
                  className={cx(
                    'inline-flex h-7 px-3 rounded-full items-center gap-1.5 text-xs font-medium leading-none transition cursor-pointer',
                    cardFilter === 'new'
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                  title="Only study new unseen cards"
                >
                  <span>New</span>
                  <span
                    className={cx(
                      'rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none',
                      cardFilter === 'new'
                        ? 'bg-current/15 text-current'
                        : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]',
                    )}
                  >
                    {counts.new}
                  </span>
                </button>
              </div>

              {cardFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setCardFilter('all')}
                  className="text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 shrink-0 transition ml-0.5 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Show All Cards</span>
                </button>
              )}

              {activeTagFilter && activeTagFilter.length > 0 && (
                <div
                  data-testid="active-tag-filter-pill"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-subtle)] border border-[var(--accent)]/30 px-3 py-1 text-xs text-[var(--accent)] font-mono shrink-0"
                >
                  <Tag className="h-3 w-3 shrink-0" />
                  <span className="font-semibold">{activeTagFilter.map((t) => '#' + t).join(', ')}</span>
                  <button
                    type="button"
                    onClick={() => setActiveTagFilter(undefined)}
                    className="p-0.5 rounded hover:bg-[var(--accent)]/20 transition cursor-pointer"
                    title="Remove tag filter"
                    aria-label="Remove tag filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              {/* Review Quick Toggles */}
              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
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
                  data-testid="review-endless-toggle"
                  className={cx(
                    'inline-flex h-8 px-3 rounded-full items-center gap-1.5 text-xs font-medium leading-none transition border border-[var(--border-subtle)] cursor-pointer',
                    isEndless
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                      : 'bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]',
                  )}
                  title="Endless · Keep going until I stop"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Endless</span>
                </button>
                <button
                  type="button"
                  onClick={toggleShuffle}
                  data-testid="review-shuffle-button"
                  className={cx(
                    'inline-flex h-8 px-3 rounded-full items-center gap-1.5 text-xs font-medium leading-none transition border border-[var(--border-subtle)] cursor-pointer',
                    isShuffled
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                      : 'bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]',
                  )}
                  title="Toggle shuffle (R)"
                >
                  <Shuffle className="h-3 w-3" />
                  <span>Shuffle</span>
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
                        'inline-flex h-8 px-3 rounded-full items-center gap-1.5 text-xs font-medium leading-none transition border border-[var(--border-subtle)] cursor-pointer',
                        isReverse
                          ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                          : 'bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]',
                      )}
                      title="Reverse mode: Prompt with answer and recall question"
                    >
                      <ArrowLeftRight className="h-3 w-3" />
                      <span>Reverse</span>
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
                        'inline-flex h-8 px-3 rounded-full items-center gap-1.5 text-xs font-medium leading-none transition border border-[var(--border-subtle)] cursor-pointer',
                        isTypeIn
                          ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                          : 'bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]',
                      )}
                      title="Type-in answer mode: type your answer before flipping"
                    >
                      <Keyboard className="h-3 w-3" />
                      <span>Type-In</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* 2. Centered Study Stage (Vertically & Horizontally) */}
      <div className="study-stage-aurora flex-1 min-h-0 w-full px-3 py-1.5 sm:px-6 sm:py-4 flex flex-col justify-between md:justify-center items-center md:gap-4 overflow-hidden box-border">
        {current &&
          shouldShowReviewCheckpoint(session.reviewed, checkpointDismissedAt, checkpointInterval) && (
            <div
              data-testid="review-checkpoint-banner"
              className="w-full max-w-[780px] shrink-0 rounded-2xl border border-[var(--accent)]/35 bg-[var(--surface-card)]/95 px-3.5 py-2.5 shadow-sm backdrop-blur-md flex flex-wrap items-center justify-between gap-2.5 z-20"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                <span>{formatReviewCheckpointBanner(session.reviewed, session.counts)}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="review-checkpoint-keep-going"
                  onClick={() => setCheckpointDismissedAt(session.reviewed)}
                  className="inline-flex h-8 items-center rounded-xl bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-foreground)] transition hover:opacity-95 cursor-pointer"
                >
                  Keep Going
                </button>
                <button
                  type="button"
                  data-testid="review-checkpoint-finish"
                  onClick={() => {
                    setForceFinished(true);
                    setCurrentId(null);
                    setRevealed(false);
                  }}
                  className="inline-flex h-8 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                >
                  Finish Session
                </button>
              </div>
            </div>
          )}
        {current ? (
          <>
            <div className="w-full max-w-[780px] sm:min-h-[420px] sm:h-[min(470px,56vh)] max-sm:w-full max-sm:flex-1 max-sm:h-full max-sm:min-h-0 max-sm:max-h-full max-sm:my-0.5 mx-auto flex flex-col items-center justify-center overflow-hidden box-border">
              {/* Stage layout invariant: md:max-w-2xl md:h-[420px] lg:h-[460px] md:max-h-[520px] */}
              {/* Centered 3D Flashcard Canvas with Tinder Card Stack */}
              <div className="relative w-full max-w-full h-full max-h-full flex-1 min-h-0 flex items-center justify-center overflow-hidden" style={{ touchAction: 'none' }}>
              {/* Stacked Deep Under-Card (Physical Foundation Layer 3) */}
              <div
                className="absolute inset-x-4 sm:inset-x-8 top-3 bottom-0 rounded-2xl sm:rounded-3xl border border-white/10 dark:border-white/[0.08] bg-[var(--surface-card)]/40 dark:bg-[rgba(20,24,34,0.45)] backdrop-blur-md shadow-2xl pointer-events-none transition-transform duration-200"
                style={{
                  transform: `translateY(${Math.max(10, 18 - Math.abs(dragOffset.x) * 0.05)}px) scale(${Math.min(0.98, 0.92 + Math.abs(dragOffset.x) * 0.0003)})`,
                  opacity: Math.min(0.7, 0.35 + Math.abs(dragOffset.x) * 0.002),
                }}
                aria-hidden="true"
              />

              {/* Stacked Under-Card (Physical Glass Layer 2) */}
              <div
                className="absolute inset-x-2 sm:inset-x-4 top-1.5 bottom-0 rounded-2xl sm:rounded-3xl border border-white/15 dark:border-white/12 bg-[var(--surface-card)]/75 dark:bg-[rgba(32,38,52,0.68)] backdrop-blur-xl shadow-xl pointer-events-none transition-transform duration-200 overflow-hidden"
                style={{
                  transform: `translateY(${Math.max(5, 10 - Math.abs(dragOffset.x) * 0.03)}px) scale(${Math.min(1, 0.96 + Math.abs(dragOffset.x) * 0.0003)})`,
                  opacity: Math.min(0.95, 0.6 + Math.abs(dragOffset.x) * 0.0025),
                }}
                aria-hidden="true"
              >
                <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/20 to-transparent" />
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  ref={cardContainerRef}
                  key={`${current.id}-${shownAt}`}
                  className="relative w-full h-full max-h-full flex items-center justify-center cursor-grab active:cursor-grabbing touch-none z-10 will-change-transform transform-gpu"
                  data-swipeable-card="true"
                  style={{
                    touchAction: 'none',
                    rotate: Math.min(Math.max(dragOffset.x * 0.035, -15), 15),
                    y: Math.abs(dragOffset.x) * 0.08,
                  }}
                  initial={{ opacity: 0, y: 16, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -12, scale: 0.98, transition: { duration: 0.12 } }}
                  transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                  drag
                  dragListener={false}
                  dragControls={dragControls}
                  dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
                  dragElastic={0.65}
                  onPointerDown={(e) => {
                    const target = e.target as HTMLElement;
                    if (
                      e.pointerType === 'mouse' &&
                      target.closest(
                        '[data-selectable-text="true"], .select-text, input, textarea, button, a, [role="button"]',
                      )
                    ) {
                      return;
                    }
                    dragControls.start(e);
                  }}
                  onDragStart={() => {
                    isDragging.current = true;
                  }}
                  onDrag={(_, info) => {
                    const clampedX = Math.min(Math.max(info.offset.x, -220), 220);
                    const clampedY = Math.min(Math.max(info.offset.y, -180), 180);
                    setDragOffset({ x: clampedX, y: clampedY });
                  }}
                  onDragEnd={(_, info) => {
                    setDragOffset({ x: 0, y: 0 });
                    setTimeout(() => {
                      isDragging.current = false;
                    }, 100);

                    const rating = resolveSwipeRating(info.offset.x, info.offset.y, 80, info.velocity?.x);
                    if (rating) {
                      if (!revealed) {
                        reveal();
                      }
                      rate(rating);
                    }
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
                  {revealed && Math.abs(dragOffset.x) <= 30 && (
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
                    flipped={revealed}
                    onFlip={() => {
                      if (!isDragging.current) setRevealed((r) => !r);
                    }}
                    onToggleHighlight={handleToggleHighlight}
                    front={
                      <FaceContent
                        label={
                          isReverse ? (
                            <span className="rounded-full bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider">
                              Reverse Prompt
                            </span>
                          ) : (
                            <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wider uppercase', STATE_BADGE[current.state])}>
                              {STATE_LABEL[current.state]}
                            </span>
                          )
                        }
                        topRight={
                          <CardTools
                            starred={!!current.starred}
                            onStar={toggleStar}
                            onSpeak={readAloud}
                            onEdit={() => setEditing(true)}
                          />
                        }
                        text={faceContent?.prompt ?? current.front}
                        imageUrl={isReverse ? getCardDefinitionImage(current) : undefined}
                        isAnswer={isReverse}
                        footer={
                          isTypeIn && !revealed ? (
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
                                      reveal();
                                    }
                                  }}
                                  className="w-full px-3.5 py-2 pr-16 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    reveal();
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
                            <span className="rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] border border-[var(--border-subtle)] uppercase tracking-wider">
                              Original Question
                            </span>
                          ) : (
                            <span className="rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] border border-[var(--border-subtle)] uppercase tracking-wider">
                              Answer
                            </span>
                          )
                        }
                        topRight={
                          <CardTools
                            starred={!!current.starred}
                            onStar={toggleStar}
                            onSpeak={readAloud}
                            onEdit={() => setEditing(true)}
                            onGemini={revealed ? explainWithGemini : undefined}
                          />
                        }
                        top={
                          <p
                            data-selectable-text="true"
                            className="line-clamp-2 text-center text-xs font-medium text-[var(--text-secondary)] border-b border-[var(--border-subtle)] pb-2 px-6 select-text cursor-text"
                            style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
                          >
                            {faceContent?.prompt ?? current.front}
                          </p>
                        }
                        text={faceContent?.answer ?? current.back}
                        imageUrl={!isReverse ? getCardDefinitionImage(current) : undefined}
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
                                    const targetAnswer = isClozeText(current.front)
                                      ? (extractClozeDeletions(current.front)[0]?.answer ?? (faceContent?.answer ?? current.back))
                                      : (faceContent?.answer ?? current.back);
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
                              <span>{`Ease: ${Math.round(current.easeFactor * 100)}%`}</span>
                              <span>{`Interval: ${current.interval}d`}</span>
                              <span>{`Reps: ${current.reps}`}</span>
                            </div>
                          </div>
                        }
                      />
                    }
                  />
                </motion.div>
              </AnimatePresence>
              </div>
            </div>

            {/* 3. Docked Action Bar: grouped directly below the card on desktop */}
            <div
              className="shrink-0 w-full max-w-[620px] mx-auto px-4 pt-1 pb-3 sm:pb-2 md:pb-0 mt-0 bg-[var(--surface-base)]/90 backdrop-blur-md sm:bg-transparent sm:backdrop-blur-none transition-colors flex flex-col items-center justify-center max-sm:w-full"
              style={{ paddingBottom: 'calc(var(--safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.75rem)' }}
            >
              <AnimatePresence mode="wait">
                {!revealed ? (
                  <motion.div
                    key="unrevealed"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.15 }}
                    className="flex items-center justify-center gap-3 w-full max-w-xl mx-auto"
                  >
                    {undoStack.current.length > 0 && (
                      <button
                        className="btn-ghost !h-12 !w-12 shrink-0 !rounded-full !p-0 border border-white/10 dark:border-white/10 bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors touch-manipulation cursor-pointer shadow-md"
                        onClick={undo}
                        title="Undo last rating (U or Z)"
                        aria-label="Undo last rating"
                      >
                        <Undo2 className="h-4 w-4" />
                      </button>
                    )}

                    <button
                      className="w-full max-w-[380px] min-h-[46px] h-12 text-sm sm:text-base font-bold shadow-md flex items-center justify-center gap-2 rounded-full transition-all active:scale-[0.98] touch-manipulation cursor-pointer bg-[var(--accent)] text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] border border-white/10 dark:border-white/10"
                      onClick={reveal}
                    >
                      <Eye className="h-4 w-4" />
                      <span>Show Answer</span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-current/15 border border-current/25 text-current shadow-xs ml-2 hidden sm:inline-flex">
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
                    className="flex items-center gap-2 sm:gap-3 w-full max-w-xl mx-auto"
                  >
                    {undoStack.current.length > 0 && (
                      <button
                        className="btn-ghost !h-12 !w-12 shrink-0 !rounded-full !p-0 border border-white/10 dark:border-white/10 bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors touch-manipulation cursor-pointer shadow-md"
                        onClick={undo}
                        title="Undo last rating (U or Z)"
                        aria-label="Undo last rating"
                      >
                        <Undo2 className="h-4 w-4" />
                      </button>
                    )}

                    <div className="grid grid-cols-4 gap-1.5 sm:gap-3 flex-1">
                      {([1, 2, 3, 4] as Rating[]).map((r) => (
                        <button
                          key={r}
                          onClick={() => rate(r)}
                          className={cx(
                            'relative group flex flex-col items-center justify-center rounded-2xl py-2 sm:py-3 px-1.5 sm:px-3 font-semibold transition-all duration-150 active:scale-95 shadow-sm min-h-[58px] sm:min-h-[64px] touch-manipulation cursor-pointer backdrop-blur-[12px]',
                            RATING_STYLES[r].btn,
                            RATING_STYLES[r].hoverRing,
                          )}
                        >
                          <div className="flex flex-col items-center leading-tight">
                            <span className="text-xs sm:text-sm font-bold font-mono tabular-nums tracking-tight">
                              {labels?.[r] ?? (r === 1 ? '1m' : r === 2 ? '5m' : r === 3 ? '1d' : '4d')}
                            </span>
                            <span className="text-[11px] sm:text-xs font-semibold mt-0.5 opacity-90">
                              {RATING_LABELS[r]}
                            </span>
                          </div>
                          <span className={cx(kbdHintClass, 'absolute top-1.5 right-1.5 !border-current/25 !bg-current/10 !text-current !text-[9px] !px-1 !py-0 font-mono font-bold hidden sm:inline-flex')}>
                            {r}
                          </span>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </>
        ) : (
          <div className="w-full max-w-3xl my-auto">
            <CompletionScreen
              deck={deck}
              session={session}
              now={now}
              cardFilter={cardFilter}
              onSetCardFilter={setCardFilter}
              onSwitchMode={onSwitchMode}
              onUndo={undoStack.current.length ? undo : undefined}
            />
          </div>
        )}
      </div>

      <EditCardModal
        open={editing}
        card={current}
        deckName={deck.name}
        onClose={() => setEditing(false)}
        onSave={(patch) => {
          if (current) store.updateCard(deck.id, current.id, patch);
          setEditing(false);
          toast.push('Card updated');
        }}
        onDelete={() => {
          if (!current) return;
          const removed = store.deleteCards(deck.id, [current.id]);
          setEditing(false);
          setCurrentId(null);
          toast.push('Card deleted', { kind: 'info', action: { label: 'Undo', onClick: () => store.restoreCards(deck.id, removed) } });
        }}
        onOpenEditor={(cardId) => {
          setEditing(false);
          if (onOpenCardInEditor) {
            onOpenCardInEditor(cardId);
          } else {
            onSwitchMode('browse');
          }
        }}
      />

      <GeminiExplainModal
        open={geminiModalOpen}
        onClose={() => setGeminiModalOpen(false)}
        card={current}
        deck={deck}
        folderName={parentFolder?.name}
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

function CompletionScreen({
  deck,
  session,
  now,
  cardFilter = 'all',
  onSetCardFilter,
  onSwitchMode,
  onUndo,
}: {
  deck: Deck;
  session: Session;
  now: number;
  cardFilter?: CardFilter;
  onSetCardFilter?: (f: CardFilter) => void;
  onSwitchMode: (m: StudyMode | 'library') => void;
  onUndo?: () => void;
}) {
  const store = useStore();
  const parentFolder = deck.folderId ? store.folders.find((f) => f.id === deck.folderId) : undefined;
  const allDecksInFolder = parentFolder ? store.decks.filter((d) => d.folderId === parentFolder.id) : undefined;
  const counts = getDeckCounts(deck, { folder: parentFolder, allDecksInFolder, now });
  const learnedCount = counts.learning + counts.review;
  const { reviewLeft } = limitsLeft(deck, srsToday(now));
  const next = nextDueAt(deck, now);
  const total = session.reviewed;
  const correct = (session.counts[3] ?? 0) + (session.counts[4] ?? 0);
  const accuracy = total ? Math.round((correct / total) * 100) : 0;
  const elapsed = now - session.start;
  const newWaiting = counts.new === 0 && counts.newTotal > 0 ? counts.newTotal : 0;
  const reviewsWaiting = reviewLeft === 0 ? counts.reviewDueTotal : 0;

  if (deck.cards.length === 0) {
    return (
      <div className="panel flex w-full flex-col items-center gap-4 px-6 py-14 text-center">
        <BookOpen className="h-12 w-12 text-[var(--accent-primary)]" />
        <h2 className="text-2xl font-bold">This deck is empty</h2>
        <p className="text-slate-500 dark:text-slate-400">Add cards in the browser or import a Gemini CSV.</p>
        <button className="btn-primary" onClick={() => onSwitchMode('browse')}>
          <Plus className="h-4 w-4" /> Add cards
        </button>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      className="panel relative w-full overflow-hidden px-6 py-10 text-center sm:px-10 border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-card"
    >
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]/20 shadow-2xs">
        <Sparkles className="h-7 w-7" />
      </div>
      <h2 className="font-serif text-2xl font-bold tracking-tight sm:text-3xl text-[var(--text-primary)]">
        {cardFilter === 'learned' && counts.new > 0
          ? 'All learned cards recapped'
          : cardFilter === 'new' && learnedCount > 0
          ? 'All new cards studied'
          : counts.learning > 0
          ? `Session paused - ${counts.learning} ${counts.learning === 1 ? 'card' : 'cards'} still learning`
          : total > 0
          ? 'Session complete'
          : 'All caught up'}
      </h2>
      <p className="mt-2 text-sm text-[var(--text-secondary)]">
        {cardFilter === 'learned' && counts.new > 0 ? (
          `You recapped all learned cards. You have ${counts.new} ${counts.new === 1 ? 'new card' : 'new cards'} ready to study.`
        ) : cardFilter === 'new' && learnedCount > 0 ? (
          `You completed all new cards. You have ${learnedCount} ${learnedCount === 1 ? 'learned card' : 'learned cards'} due for review.`
        ) : next ? (
          <>
            Next card due <span className="font-semibold font-mono text-[var(--text-primary)]">{formatUntil(next, now)}</span>
            <span className="text-[var(--text-tertiary)]"> · {new Date(next).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>
          </>
        ) : (
          'No cards are currently scheduled.'
        )}
      </p>

      {/* Switch filter quick buttons */}
      {(cardFilter !== 'all' || counts.new > 0 || learnedCount > 0) && (
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {cardFilter === 'learned' && counts.new > 0 && onSetCardFilter && (
            <button className="btn-primary !py-2.5 !px-5 cursor-pointer" onClick={() => onSetCardFilter('new')}>
              <Layers className="h-4 w-4" /> Study New Cards ({counts.new})
            </button>
          )}
          {cardFilter === 'new' && learnedCount > 0 && onSetCardFilter && (
            <button className="btn-primary !py-2.5 !px-5 cursor-pointer" onClick={() => onSetCardFilter('learned')}>
              <Layers className="h-4 w-4" /> Recap Learned Cards ({learnedCount})
            </button>
          )}
          {cardFilter !== 'all' && onSetCardFilter && (
            <button className="btn-secondary !py-2.5 !px-5 cursor-pointer" onClick={() => onSetCardFilter('all')}>
              <RotateCcw className="h-4 w-4" /> Show All Cards
            </button>
          )}
        </div>
      )}

      {total > 0 && (
        <>
          <div className="mx-auto mt-8 grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat icon={<BookOpen className="h-4 w-4" />} label="Reviewed" value={String(total)} />
            <Stat icon={<Target className="h-4 w-4" />} label="Accuracy" value={`${accuracy}%`} />
            <Stat icon={<Clock className="h-4 w-4" />} label="Time" value={formatDuration(elapsed)} />
            <Stat icon={<Timer className="h-4 w-4" />} label="Per card" value={`${(elapsed / 1000 / total).toFixed(1)}s`} />
          </div>
          <div className="mx-auto mt-6 max-w-xl">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
              {([1, 2, 3, 4] as Rating[]).map((r) =>
                session.counts[r] ? (
                  <div
                    key={r}
                    className={cx(
                      r === 1 && 'bg-rose-500/80',
                      r === 2 && 'bg-[var(--state-learning)]',
                      r === 3 && 'bg-[var(--state-new)]',
                      r === 4 && 'bg-[var(--state-review)]',
                    )}
                    style={{ width: `${(session.counts[r] / total) * 100}%` }}
                  />
                ) : null,
              )}
            </div>
            <div className="mt-2 flex justify-between text-xs font-mono text-[var(--text-tertiary)]">
              {([1, 2, 3, 4] as Rating[]).map((r) => (
                <span key={r}>
                  {RATING_LABELS[r]} · {session.counts[r]}
                </span>
              ))}
            </div>
          </div>
        </>
      )}

      {(newWaiting > 0 || reviewsWaiting > 0) && (
        <div className="mx-auto mt-8 max-w-xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--accent-subtle)] p-4 text-sm">
          <p className="font-semibold text-[var(--accent)]">Daily limit reached</p>
          <p className="mt-1 text-[var(--text-secondary)]">
            {newWaiting > 0 && `${newWaiting} new card${newWaiting === 1 ? '' : 's'} waiting. `}
            {reviewsWaiting > 0 && `${reviewsWaiting} review${reviewsWaiting === 1 ? '' : 's'} over the limit.`}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {newWaiting > 0 && (
              <button className="btn-secondary !py-2 text-xs" onClick={() => store.extendLimits(deck.id, 'new', 10)}>
                <Plus className="h-4 w-4" /> Study 10 more new cards
              </button>
            )}
            {reviewsWaiting > 0 && (
              <button className="btn-secondary !py-2 text-xs" onClick={() => store.extendLimits(deck.id, 'review', 50)}>
                <Plus className="h-4 w-4" /> 50 more reviews
              </button>
            )}
          </div>
        </div>
      )}

      <div className="mt-8 flex flex-wrap justify-center gap-2">
        <button className="btn-primary cursor-pointer" onClick={() => onSwitchMode('library')}>
          <Library className="h-4 w-4" /> All decks
        </button>
        <button className="btn-secondary cursor-pointer" onClick={() => onSwitchMode('flashcards')}>
          <BookOpen className="h-4 w-4" /> Flashcards
        </button>
        <button className="btn-secondary cursor-pointer" onClick={() => onSwitchMode('match')}>
          <LayoutGrid className="h-4 w-4" /> Play Match
        </button>
        {onUndo && (
          <button className="btn-ghost cursor-pointer" onClick={onUndo}>
            <Undo2 className="h-4 w-4" /> Undo last
          </button>
        )}
      </div>
    </motion.div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]/70 p-3 shadow-2xs">
      <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[var(--text-primary)]">{value}</div>
    </div>
  );
}
