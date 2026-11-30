import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import {
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  ChevronRight,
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
  SkipForward,
  Sparkles,
  Star,
  Tag,
  Target,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import type { Deck, Rating, SRSCard, StudyMode } from '../types';
import { useStore, type UndoToken } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { useHotkeys } from '../hooks/useHotkeys';
import { FaceContent, FlipCard, getCardDefinitionImage } from '../components/FlipCard';
import { FormattedCardText, toggleKeyTermHighlight } from '../components/FormattedCardText';
import { EditCardModal } from '../components/EditCardModal';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { Modal } from '../components/Modal';
import { checkWrittenAnswer, cleanQuestionTerm } from '../lib/studyQuestions';
import { isReviewDue, limitsLeft, dailyFor, nextDueAt, previewGradeLabel, previewLabels, type CardFilter, RATING_LABELS } from '../lib/sm2';
import { GradeScale } from '../components/GradeScale';
import { CardMemoryInfo } from '../components/CardMemoryInfo';
import { useFeatureEnabled } from '../hooks/useFeatureEnabled';
import { getDeckScheduler } from '../lib/fsrs';
import { getDeckCounts, pickNextDeckCard } from '../lib/counts';
import { formatDays, formatUntil, srsToday } from '../lib/date';
import { haptic } from '../lib/haptics';
import { speak, ttsSupported } from '../lib/tts';
import { cx, mulberry32, shouldYieldWheelToScrollableAncestor, shuffle } from '../lib/util';
import { AnimatedMenuIcon, AnimatedCountBadge } from '../components/AnimatedMenuIcon';
import { StudyModeSwitcher } from '../components/StudyModeSwitcher';
import { StudyStopwatch } from '../components/StudyStopwatch';
import { useScrollAffordance } from '../lib/useScrollAffordance';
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

function countCardsDueTomorrow(deck: Deck, now: number): number {
  const tomorrowDay = srsToday(now + 86400000);
  return deck.cards.filter((c) => c.dueDate && c.dueDate.startsWith(tomorrowDay)).length;
}

interface ReviewModeProps {
  deck: Deck;
  sessionLimit?: number;
  tagFilter?: string[];
  scopedCardIds?: string[];
  scopeLabel?: string;
  onResetLimits?: () => void;
  endlessMode?: boolean;
  checkpointInterval?: number;
  onSwitchMode: (m: StudyMode | 'library' | 'folder') => void;
  onOpenCardInEditor?: (cardId: string) => void;
  parentFolderId?: string | null;
  onExitToFolder?: () => void;
  initialCardId?: string | null;
  onActiveCardChange?: (cardId: string | null) => void;
}

export function ReviewMode({
  deck,
  sessionLimit,
  tagFilter,
  scopedCardIds,
  scopeLabel,
  onResetLimits,
  endlessMode,
  checkpointInterval = REVIEW_CHECKPOINT_INTERVAL,
  onSwitchMode,
  onOpenCardInEditor,
  parentFolderId,
  onExitToFolder,
  initialCardId,
  onActiveCardChange,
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
  const {
    containerRef: secondaryBarRef,
    canScrollRight: showSecondaryRightCue,
  } = useScrollAffordance<HTMLDivElement>(`${deck.id}:${activeTagFilter?.join(',') ?? ''}:${isEndless}`);
  const scrollSecondaryBar = (delta: number) => {
    secondaryBarRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  useEffect(() => {
    if (endlessMode !== undefined) {
      setIsEndless(endlessMode);
    }
  }, [endlessMode]);

  useEffect(() => {
    setActiveTagFilter(tagFilter);
  }, [tagFilter]);

  const effectiveSessionLimit = isEndless ? undefined : sessionLimit;

  const resolvedFolderId = deck.folderId || parentFolderId;
  const parentFolder = resolvedFolderId ? store.folders.find((f) => f.id === resolvedFolderId) : undefined;
  const allDecksInFolder = parentFolder ? store.decks.filter((d) => d.folderId === parentFolder.id) : undefined;

  // Derive live deck from store so undos, updates, and card hidings reflect immediately
  const liveDeck = useMemo(() => {
    if (deck.id === 'all') {
      return {
        ...deck,
        cards: store.decks.flatMap((d) => d.cards),
      };
    }
    if (deck.id.startsWith('folder:')) {
      const fid = deck.id.slice('folder:'.length);
      const folder = store.folders.find((f) => f.id === fid);
      const folderDecks = store.decks.filter(
        (d) => d.folderId === fid || (folder?.deckIds && folder.deckIds.includes(d.id)),
      );
      return {
        ...deck,
        cards: (folderDecks.length > 0 ? folderDecks : store.decks).flatMap((d) => d.cards),
      };
    }
    return store.getDeck(deck.id) ?? deck;
  }, [deck, store.decks, store.folders]);

  // Base visible cards, optionally filtered by tags & scoped IDs
  const tagFilteredCards = useMemo(() => {
    let visibleCards = liveDeck.cards.filter((c) => !c.hidden);
    if (scopedCardIds && scopedCardIds.length > 0) {
      const scopedSet = new Set(scopedCardIds);
      visibleCards = visibleCards.filter((c) => scopedSet.has(c.id));
    }
    if (!activeTagFilter || activeTagFilter.length === 0) return visibleCards;
    return filterCardsByTags(visibleCards, activeTagFilter);
  }, [liveDeck.cards, scopedCardIds, activeTagFilter]);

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

  const [shuffleSeed, setShuffleSeed] = useState<number | null>(null);
  const lastShuffleSeedRef = useRef<number | null>(null);
  const isShuffled = shuffleSeed !== null;

  const orderCardsForSession = useCallback((cards: SRSCard[], seed: number | null) => {
    return seed === null ? cards : shuffle(cards, mulberry32(seed));
  }, []);

  const baseSessionCards = useMemo(() => {
    return sessionCardIds
      ? tagFilteredCards.filter((c) => sessionCardIds.has(c.id))
      : tagFilteredCards;
  }, [tagFilteredCards, sessionCardIds]);

  const activeDeckSlice = useMemo(() => {
    return {
      ...liveDeck,
      cards: orderCardsForSession(baseSessionCards, shuffleSeed),
    };
  }, [liveDeck, baseSessionCards, shuffleSeed, orderCardsForSession]);

  const [cardFilter, setCardFilter] = useState<CardFilter>('all');
  const [skippedCardIds, setSkippedCardIds] = useState<string[]>([]);
  const [session, setSession] = useState<Session>(newSession);
  const [focusMode, setFocusMode] = useState(false);
  const [sessionsCount, setSessionsCount] = useState(() => getCompletedStudySessions());
  const fadeHints = shouldFadeKeyboardHints(sessionsCount);
  const recordedSessionRef = useRef(false);
  const [currentId, setCurrentId] = useState<string | null>(() => {
    if (initialCardId && activeDeckSlice.cards.some((c) => c.id === initialCardId)) {
      return initialCardId;
    }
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

  useEffect(() => {
    onActiveCardChange?.(currentId);
  }, [currentId, onActiveCardChange]);
  const [revealed, setRevealed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const undoStack = useRef<{ token: UndoToken; rating: Rating }[]>([]);
  const [shownAt, setShownAt] = useState(0);
  const isDragging = useRef(false);
  const lastDragAt = useRef(0);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const dragRafRef = useRef<number | null>(null);
  const activePointerRef = useRef<{ id: number; startX: number; startY: number; lastX: number; lastY: number } | null>(null);
  const snapResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeRateHandlerRef = useRef<(r: Rating) => void>(() => {});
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

  // Safety reset: whenever active card changes or card flips, reset drag state immediately
  useEffect(() => {
    resetCardPosition(false);
    isDragging.current = false;
  }, [currentId, revealed, resetCardPosition]);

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
      // Rubber-band the visual movement so the card (and its rounded corners) stays on screen;
      // swipe thresholds still use the real finger distance.
      const band = (d: number, limit: number) => Math.sign(d) * limit * (1 - Math.exp(-Math.abs(d) / limit));
      const visX = band(rawDx, 150);
      const visY = band(rawDy, 56);
      const rot = Math.min(Math.max(visX * 0.04, -8), 8);
      const el = cardContainerRef.current;
      if (el) {
        el.style.transition = 'none';
        el.style.transform = `translate3d(${Math.round(visX)}px, ${Math.round(visY)}px, 0) rotate(${rot.toFixed(2)}deg)`;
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
        swipeRateHandlerRef.current(rating);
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
  const [gradeConsequence, setGradeConsequence] = useState<{
    prevInterval: number;
    nextInterval: number;
    prevEase: number;
    nextEase: number;
    prevStability?: number;
    nextStability?: number;
    rating: Rating;
  } | null>(null);

  const activeScheduler = useMemo(() => {
    return getDeckScheduler(deck.id, deck.settings);
  }, [deck.id, deck.settings]);

  const mountedRef = useRef(true);
  const pendingAdvanceRef = useRef<(() => void) | null>(null);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showExitModal, setShowExitModal] = useState(false);

  const flushPendingAdvance = useCallback(() => {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    if (pendingAdvanceRef.current) {
      const fn = pendingAdvanceRef.current;
      pendingAdvanceRef.current = null;
      if (mountedRef.current) fn();
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelDragRaf();
      if (advanceTimerRef.current) {
        clearTimeout(advanceTimerRef.current);
        advanceTimerRef.current = null;
      }
      if (dragResetTimerRef.current) {
        clearTimeout(dragResetTimerRef.current);
        dragResetTimerRef.current = null;
      }
      if (snapResetTimerRef.current) {
        clearTimeout(snapResetTimerRef.current);
        snapResetTimerRef.current = null;
      }
      pendingAdvanceRef.current = null;
    };
  }, [cancelDragRaf]);

  useEffect(() => {
    if (focusMode) {
      document.body.classList.add('review-focus-active');
    } else {
      document.body.classList.remove('review-focus-active');
    }
    return () => {
      document.body.classList.remove('review-focus-active');
    };
  }, [focusMode]);

  // Tick so learning steps become due without user interaction.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);

  const current = useMemo(() => {
    if (!currentId) return null;
    const c = (activeDeckSlice?.cards ?? liveDeck.cards).find((card) => card.id === currentId) ?? null;
    if (!c) return null;
    if (c.hidden) return null;
    if (cardFilter === 'new' && c.state !== 'new') return null;
    if (cardFilter === 'learned' && c.state === 'new') return null;
    return c;
  }, [currentId, activeDeckSlice?.cards, liveDeck.cards, cardFilter]);

  const faceContent = useMemo(() => {
    if (!current) return null;
    return getCardFaceContent(current, isReverse);
  }, [current, isReverse]);

  const targetAnswer = useMemo(() => {
    if (!current) return '';
    if (isClozeText(current.front)) {
      return extractClozeDeletions(current.front)[0]?.answer ?? (faceContent?.answer ?? current.back);
    }
    if (isReverse) {
      return cleanQuestionTerm(faceContent?.answer ?? current.front);
    }
    return faceContent?.answer ?? current.back;
  }, [current, faceContent?.answer, isReverse]);

  const alternateAnswers = useMemo(() => {
    if (!current || !isReverse) return undefined;
    const full = (faceContent?.answer ?? current.front).trim();
    return targetAnswer.toLowerCase() !== full.toLowerCase() ? [full] : undefined;
  }, [current, faceContent?.answer, isReverse, targetAnswer]);

  const writtenResult = useMemo(() => {
    if (!current || !isTypeIn || !typedAnswer.trim()) return null;
    return checkWrittenAnswer(typedAnswer, targetAnswer, alternateAnswers);
  }, [current, isTypeIn, typedAnswer, targetAnswer, alternateAnswers]);

  const suggestedRating: Rating | null = useMemo(() => {
    if (!writtenResult) return null;
    if (writtenResult.status === 'correct' || writtenResult.status === 'close') return 3;
    if (writtenResult.status === 'partial') return 2;
    return 1;
  }, [writtenResult]);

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
      pickNextDeckCard(activeDeckSlice, { folder: parentFolder, allDecksInFolder, now, filter: cardFilter, shuffle: isShuffled, excludedCardIds: skippedCardIds }) ??
      (scopedCardIds && scopedCardIds.length > 0 ? activeDeckSlice.cards[0] ?? null : null) ??
      (isEndless ? pickEndlessPracticeCard(activeDeckSlice.cards, undefined, cardFilter) : null);
    if (next) {
      setCurrentId(next.id);
      setRevealed(false);
      setShownAt((n) => n + 1);
    } else if (currentId) {
      setCurrentId(null);
    }
  }, [current, currentId, activeDeckSlice, parentFolder, allDecksInFolder, now, editing, effectiveSessionLimit, session.reviewed, cardFilter, isEndless, forceFinished, isShuffled, skippedCardIds]);

  const counts = useMemo(
    () => getDeckCounts(activeDeckSlice, { folder: parentFolder, allDecksInFolder, now }),
    [activeDeckSlice, parentFolder, allDecksInFolder, now],
  );
  const learnedCount = (counts.learning || 0) + (counts.review || 0);
  const allTotal = (counts.new || 0) + learnedCount;
  const previewOpts = useMemo(() => {
    if (!current) return null;
    const ownerDeck =
      deck.id === 'all' || deck.id.startsWith('folder:') || deck.id.startsWith('virtual:') || deck.id.startsWith('combined:')
        ? store.decks.find((d) => d.cards.some((c) => c.id === current.id)) ?? deck
        : deck;
    return {
      deckId: ownerDeck.id,
      scheduler: ownerDeck.settings.scheduler,
      desiredRetention: ownerDeck.settings.desiredRetention,
    };
  }, [current, deck, store.decks]);
  const labels = useMemo(() => {
    if (!current || !previewOpts) return null;
    return previewLabels(current, Date.now(), previewOpts);
  }, [current, previewOpts]);
  const gradeSliderOn = useFeatureEnabled('gradeSlider');
  const gradeSubmitRef = useRef<(() => void) | null>(null);
  const registerGradeSubmit = useCallback((fn: (() => void) | null) => {
    gradeSubmitRef.current = fn;
  }, []);
  const previewForGrade = useCallback(
    (g: number) => (current && previewOpts ? previewGradeLabel(current, g, Date.now(), previewOpts) : ''),
    [current, previewOpts],
  );

  const reveal = useCallback(() => {
    flushPendingAdvance();
    haptic('light');
    setRevealed(true);
  }, [flushPendingAdvance]);

  const rate = useCallback(
    (r: Rating, force = false, immediate = false, grade?: number) => {
      flushPendingAdvance();
      if (!current || (!revealed && !force)) return;
      haptic(r === 1 ? 'warning' : r === 2 ? 'light' : r === 4 ? 'success' : 'medium');
      const t = Date.now();
      const res = store.answerCard(deck.id, current.id, r, t, grade);
      if (!res) return;
      undoStack.current = [...undoStack.current.slice(-49), { token: res.token, rating: r }];
      const nextReviewed = session.reviewed + 1;
      setSession((s) => ({ ...s, reviewed: nextReviewed, counts: { ...s.counts, [r]: s.counts[r] + 1 } }));

      const updatedCard = res.deck.cards.find((c) => c.id === current.id);
      const prevInterval = current.interval ?? 0;
      const nextInterval = updatedCard?.interval ?? 0;
      const prevEase = Math.round((current.easeFactor ?? 2.5) * 100);
      const nextEase = Math.round((updatedCard?.easeFactor ?? 2.5) * 100);

      const doAdvance = () => {
        setGradeConsequence(null);

        if (effectiveSessionLimit && nextReviewed >= effectiveSessionLimit) {
          setCurrentId(null);
          setRevealed(false);
          setNow(t);
          return;
        }

        const baseNextCards = sessionCardIds
          ? res.deck.cards.filter((c) => sessionCardIds.has(c.id))
          : res.deck.cards;
        const nextDeckSlice = {
          ...res.deck,
          cards: orderCardsForSession(baseNextCards, shuffleSeed),
        };

        const next =
          pickNextDeckCard(nextDeckSlice, {
            folder: parentFolder,
            allDecksInFolder,
            now: t,
            avoidCardId: current.id,
            filter: cardFilter,
            shuffle: isShuffled,
            excludedCardIds: skippedCardIds,
          }) ??
          (scopedCardIds && scopedCardIds.length > 0
            ? nextDeckSlice.cards.find((c) => c.id !== current.id && !skippedCardIds.includes(c.id)) ??
              nextDeckSlice.cards.find((c) => c.id !== current.id) ?? null
            : null) ??
          (isEndless ? pickEndlessPracticeCard(nextDeckSlice.cards, current.id, cardFilter) : null);
        setCurrentId(next?.id ?? null);
        setRevealed(false);
        setTypedAnswer('');
        setShownAt((n) => n + 1);
        setNow(t);
      };

      if (immediate) {
        doAdvance();
        return;
      }

      setGradeConsequence({
        prevInterval,
        nextInterval,
        prevEase,
        nextEase,
        prevStability: current.fsrs?.stability,
        nextStability: updatedCard?.fsrs?.stability,
        rating: r,
      });

      pendingAdvanceRef.current = doAdvance;
      advanceTimerRef.current = setTimeout(() => {
        flushPendingAdvance();
      }, 700);
    },
    [flushPendingAdvance, current, revealed, store, deck.id, parentFolder, allDecksInFolder, effectiveSessionLimit, session.reviewed, sessionCardIds, cardFilter, isEndless, isShuffled, shuffleSeed, orderCardsForSession, skippedCardIds],
  );

  swipeRateHandlerRef.current = (rating: Rating) => {
    rate(rating, true, true);
  };

  const handleSkip = useCallback(() => {
    if (!current) return;
    haptic('light');
    const nextSkipped = [...skippedCardIds, current.id];
    setSkippedCardIds(nextSkipped);
    const t = Date.now();
    const nextDeckSlice = sessionCardIds
      ? { ...activeDeckSlice, cards: activeDeckSlice.cards.filter((c) => sessionCardIds.has(c.id)) }
      : activeDeckSlice;
    const next =
      pickNextDeckCard(nextDeckSlice, {
        folder: parentFolder,
        allDecksInFolder,
        now: t,
        avoidCardId: current.id,
        filter: cardFilter,
        shuffle: isShuffled,
        excludedCardIds: nextSkipped,
      }) ??
      (scopedCardIds && scopedCardIds.length > 0
        ? nextDeckSlice.cards.find((c) => c.id !== current.id && !nextSkipped.includes(c.id)) ??
          nextDeckSlice.cards.find((c) => c.id !== current.id) ?? null
        : null) ??
      (isEndless ? pickEndlessPracticeCard(nextDeckSlice.cards, current.id, cardFilter) : null);

    if (next && next.id !== current.id) {
      setCurrentId(next.id);
      setRevealed(false);
      setTypedAnswer('');
      setShownAt((n) => n + 1);
      toast.push('Card skipped to end of session', { kind: 'info' });
    } else {
      toast.push('No other cards in queue to skip to', { kind: 'info' });
    }
  }, [current, skippedCardIds, activeDeckSlice, sessionCardIds, parentFolder, allDecksInFolder, cardFilter, isShuffled, scopedCardIds, isEndless, toast]);

  const undo = useCallback(() => {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    pendingAdvanceRef.current = null;
    setGradeConsequence(null);
    const last = undoStack.current.pop();
    if (!last) {
      toast.push('Nothing to undo', { kind: 'info' });
      return;
    }
    haptic('light');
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

  const handleResumeAfterExtend = useCallback(
    (kind: 'new' | 'review', amount: number) => {
      store.extendLimits(deck.id, kind, amount);
      const t = Date.now();
      setNow(t);
      if (kind === 'new' && cardFilter === 'learned') {
        setCardFilter('all');
      }

      const isFolder = deck.id.startsWith('folder:');
      const isAll = deck.id === 'all';
      const targetDeckId = isFolder
        ? (allDecksInFolder ?? store.decks).find(
            (dk) =>
              dk.folderId === deck.folderId &&
              dk.cards.some((c) => !c.hidden && c.state === (kind === 'new' ? 'new' : 'review')),
          )?.id ?? deck.id
        : isAll
        ? store.decks.find((dk) =>
            dk.cards.some((c) => !c.hidden && c.state === (kind === 'new' ? 'new' : 'review')),
          )?.id ?? deck.id
        : deck.id;

      const d = dailyFor(deck, srsToday(t));
      const nextDaily = {
        ...d,
        newBonus: d.newBonus + (kind === 'new' ? amount : 0),
        reviewBonus: d.reviewBonus + (kind === 'review' ? amount : 0),
      };
      const patchedDeck: Deck = {
        ...deck,
        daily: nextDaily,
      };
      const patchedFolderDecks = (allDecksInFolder ?? [deck]).map((dk) => {
        if (dk.id === targetDeckId || dk.id === deck.id) {
          const dkDaily = dailyFor(dk, srsToday(t));
          return {
            ...dk,
            daily: {
              ...dkDaily,
              newBonus: dkDaily.newBonus + (kind === 'new' ? amount : 0),
              reviewBonus: dkDaily.reviewBonus + (kind === 'review' ? amount : 0),
            },
          };
        }
        return dk;
      });

      const next = pickNextDeckCard(patchedDeck, {
        folder: parentFolder,
        allDecksInFolder: patchedFolderDecks,
        now: t,
        filter: cardFilter === 'learned' && kind === 'new' ? 'all' : cardFilter,
      });
      if (next) {
        setCurrentId(next.id);
        setRevealed(false);
        setForceFinished(false);
      }
      toast.push(`Added ${amount} more ${kind} cards`);
    },
    [deck, parentFolder, allDecksInFolder, cardFilter, store, toast],
  );

  const readAloud = useCallback(() => {
    if (current && faceContent) speak(revealed ? faceContent.answer : faceContent.prompt);
  }, [current, faceContent, revealed]);

  const exitLabel = parentFolder ? parentFolder.name : 'Library';

  const explainWithGemini = useCallback(() => {
    if (!current) return;
    setGeminiModalOpen(true);
  }, [current]);

  const toggleShuffle = useCallback(() => {
    flushPendingAdvance();
    let nextSeed: number | null = null;
    if (shuffleSeed === null) {
      nextSeed = ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0) || 1;
      if (nextSeed === lastShuffleSeedRef.current) {
        nextSeed = ((nextSeed + 1) >>> 0) || 1;
      }
      lastShuffleSeedRef.current = nextSeed;
    }
    setShuffleSeed(nextSeed);

    const nextShuffled = nextSeed !== null;
    const nextDeckSlice = {
      ...liveDeck,
      cards: orderCardsForSession(baseSessionCards, nextSeed),
    };
    const next =
      pickNextDeckCard(nextDeckSlice, {
        folder: parentFolder,
        allDecksInFolder,
        now,
        avoidCardId: nextShuffled ? (currentId ?? undefined) : undefined,
        filter: cardFilter,
        shuffle: nextShuffled,
        excludedCardIds: skippedCardIds,
      }) ??
      (scopedCardIds && scopedCardIds.length > 0 ? nextDeckSlice.cards[0] ?? null : null) ??
      (isEndless ? pickEndlessPracticeCard(nextDeckSlice.cards, nextShuffled ? (currentId ?? undefined) : undefined, cardFilter) : null);

    if (next) {
      setCurrentId(next.id);
      setRevealed(false);
      setTypedAnswer('');
      setShownAt((n) => n + 1);
    }
    toast.push(nextShuffled ? 'Shuffle on' : 'Shuffle off', { kind: 'info', duration: 1500 });
  }, [
    flushPendingAdvance,
    shuffleSeed,
    liveDeck,
    baseSessionCards,
    orderCardsForSession,
    parentFolder,
    allDecksInFolder,
    now,
    currentId,
    cardFilter,
    skippedCardIds,
    scopedCardIds,
    isEndless,
    toast,
  ]);

  useHotkeys((e) => {
    flushPendingAdvance();
    const k = e.key;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if ((k === 'r' || k === 'R') && plain && !revealed) {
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
      isDragging.current = false;
      lastDragAt.current = 0;
      setRevealed((r) => !r);
      return;
    }
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      e.preventDefault();
      isDragging.current = false;
      lastDragAt.current = 0;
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
      else if (gradeSliderOn && gradeSubmitRef.current) gradeSubmitRef.current();
      else rate(suggestedRating ?? 3);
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
      rate(ratingKey as Rating, true);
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
  const progress = totalCards > 0 ? Math.min(1, session.reviewed / totalCards) : 1;

  const kbdHintClass = cx(
    'kbd hidden sm:inline-flex transition-opacity duration-200',
    fadeHints ? 'opacity-25 hover:opacity-100 focus:opacity-100 group-hover:opacity-100' : 'opacity-90',
  );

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
        setRevealed((r) => {
          if (!r) {
            setShownAt(Date.now());
            return true;
          }
          return false;
        });
      }
    },
    [],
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
            className="relative w-full shrink-0 border-b border-[var(--border-subtle)] px-2.5 sm:px-6 py-2 flex items-center justify-between gap-1.5 sm:gap-2 app-header-surface bg-[var(--bg-base)] z-10 box-border min-h-[48px] md:h-[56px] md:min-h-[56px]"
            style={{ paddingTop: 'var(--header-pad-top, var(--safe-top, env(safe-area-inset-top, 0px)))', paddingBottom: '0.5rem' }}
          >
            {/* Left: Clean Exit Link & Active Deck Title */}
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 justify-start">
              <button
                type="button"
                data-testid="review-exit-button"
                onClick={() => {
                  if (session.reviewed > 0 && current) {
                    setShowExitModal(true);
                  } else if (parentFolder) {
                    if (onExitToFolder) onExitToFolder();
                    else onSwitchMode('folder');
                  } else {
                    onSwitchMode('library');
                  }
                }}
                className="menu-item-interactive group inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center gap-1 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition duration-150 shrink-0 cursor-pointer"
                title={`Exit to ${exitLabel}`}
              >
                <AnimatedMenuIcon icon={ArrowLeft} type="chevron" className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Exit to {exitLabel}</span>
                <span className="sm:hidden">Exit</span>
              </button>

              <div className="h-3.5 w-px bg-[var(--border-subtle)] shrink-0" aria-hidden="true" />

              <span
                className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate min-w-0 sm:max-w-xs md:max-w-md font-serif"
                title={deck.name}
              >
                {deck.name}
              </span>
            </div>

            {/* StudyModeSwitcher (Centered on desktop, right-aligned compact on mobile) */}
            <div className="flex items-center justify-end sm:justify-center flex-initial sm:flex-1 min-w-0">
              <StudyModeSwitcher
                currentMode="review"
                onSelectMode={(m) => onSwitchMode(m === 'edit' ? 'browse' : m)}
                compact
                includeAllGames
              />
            </div>

            {/* Right: Stopwatch, Card Counter & Focus Mode */}
            <div className="flex items-center gap-1.5 sm:gap-2 justify-end shrink-0 lg:flex-1 lg:min-w-max">
              <StudyStopwatch paused={!current} compact />
              <span
                className="hidden sm:inline-flex text-xs font-mono font-medium text-[var(--text-secondary)] px-2.5 py-1 rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)] whitespace-nowrap"
                title={`${remaining} remaining in queue`}
              >
                <span className="xl:hidden">{remaining} left</span>
                <span className="hidden xl:inline">{remaining} remaining in queue</span>
              </span>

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

          {/* Secondary Sleek Glass Pill Bar: Cards First -> Shuffle/Toggles -> Modes */}
          <div className="relative w-full shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 backdrop-blur-md flex items-center">
            <div
              ref={secondaryBarRef}
              className="edge-fade-x flex-1 min-w-0 px-2 sm:px-6 py-1 sm:py-1.5 min-h-[38px] sm:min-h-[44px] flex items-center justify-between gap-1 sm:gap-3 text-xs overflow-x-auto no-scrollbar"
            >
              <div className="flex items-center justify-between w-full gap-1 sm:gap-2">
              {/* 1. Cards filter comes FIRST in the bar */}
              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                <div className="inline-flex items-center rounded-full bg-[var(--surface-card)] p-0.5 border border-[var(--border-subtle)] shadow-2xs shrink-0">
                  <button
                    type="button"
                    data-testid="review-filter-all"
                    onClick={() => setCardFilter('all')}
                    className={cx(
                      'menu-item-interactive inline-flex h-7 sm:h-8 px-1.5 sm:px-3 rounded-full items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold leading-none transition cursor-pointer whitespace-nowrap',
                      cardFilter === 'all'
                        ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                    title="queue total = due + learning + new"
                  >
                    <AnimatedMenuIcon type="layers" className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                    <span>All</span>
                    <AnimatedCountBadge
                      count={allTotal}
                      className={cx(
                        'rounded-full px-1 sm:px-1.5 py-0.5 text-[10px] sm:text-xs font-mono font-bold leading-none',
                        cardFilter === 'all'
                          ? 'bg-current/15 text-current'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]',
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
                        ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                    title={`Due: ${counts.review} due for review + ${counts.learning} in within-session re-learning`}
                  >
                    <AnimatedMenuIcon type="watch" className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                    <span className="hidden sm:inline">Due</span>
                    <span className="sm:hidden">Due</span>
                    <AnimatedCountBadge
                      count={learnedCount}
                      className={cx(
                        'rounded-full px-1 sm:px-1.5 py-0.5 text-[10px] sm:text-xs font-mono font-bold leading-none',
                        cardFilter === 'learned'
                          ? 'bg-current/15 text-current'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]',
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
                        ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs font-bold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                    title="Only study new unseen cards"
                  >
                    <AnimatedMenuIcon type="sparkles" className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
                    <span>New</span>
                    <AnimatedCountBadge
                      count={counts.new}
                      className={cx(
                        'rounded-full px-1 sm:px-1.5 py-0.5 text-[10px] sm:text-xs font-mono font-bold leading-none',
                        cardFilter === 'new'
                          ? 'bg-current/15 text-current'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]',
                      )}
                    />
                  </button>
                </div>
              </div>

              {activeTagFilter && activeTagFilter.length > 0 && (
                <div
                  data-testid="active-tag-filter-pill"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)]/15 border border-[var(--accent)]/30 px-2.5 py-1 text-xs text-[var(--accent)] font-mono shrink-0"
                >
                  <Tag className="h-3.5 w-3.5 shrink-0" />
                  <span className="font-semibold">{activeTagFilter.map((t) => '#' + t).join(', ')}</span>
                  <button
                    type="button"
                    onClick={() => setActiveTagFilter(undefined)}
                    className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-2 sm:p-0.5 rounded hover:bg-[var(--accent)]/20 transition cursor-pointer"
                    title="Remove tag filter"
                    aria-label="Remove tag filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              {/* 2. Followed by Shuffle, Endless, Reverse, Type-In */}
              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  data-testid="review-shuffle-button"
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
                  data-testid="review-endless-toggle"
                  data-endless-on={isEndless ? 'true' : 'false'}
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
        </>
      )}

      {/* 2. Centered Study Stage (Vertically & Horizontally) */}
      <div className="study-stage-aurora flex-1 min-h-0 w-full px-3 py-1 sm:px-6 sm:py-3 flex flex-col justify-between sm:justify-center items-center gap-2 sm:gap-6 overflow-visible box-border">
        {scopedCardIds && scopedCardIds.length > 0 && (
          <div
            data-testid="review-scope-banner"
            className="w-full max-w-[780px] shrink-0 rounded-2xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 shadow-xs backdrop-blur-md flex flex-wrap items-center justify-between gap-2.5 z-20 text-xs font-medium text-amber-950 dark:text-amber-200"
          >
            <div className="flex items-center gap-2">
              <Target className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <strong>{scopeLabel || 'Scoped Session'}:</strong> Studying {scopedCardIds.length} prioritized cards (ease &lt; 220%, high lapses, or recent misses).
              </span>
            </div>
            {onResetLimits && (
              <button
                type="button"
                onClick={onResetLimits}
                className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 underline hover:no-underline cursor-pointer shrink-0"
              >
                Study all cards
              </button>
            )}
          </div>
        )}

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
                  className="inline-flex h-11 sm:h-8 items-center rounded-xl bg-[var(--accent)] px-3 text-xs font-bold text-[var(--accent-foreground)] transition hover:opacity-95 cursor-pointer"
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
                  className="inline-flex h-11 sm:h-8 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                >
                  Finish Session
                </button>
              </div>
            </div>
          )}
        {current ? (
          <>
            <div className="w-full max-w-[780px] sm:min-h-[440px] sm:h-[min(500px,62vh)] max-sm:w-full max-sm:flex-1 max-sm:h-full max-sm:min-h-0 max-sm:my-1 mx-auto flex flex-col items-center justify-center overflow-visible box-border">
              {/* Stage layout invariant: md:max-w-2xl md:h-[420px] lg:h-[460px] md:max-h-[520px] */}
              {/* Centered 3D Flashcard Canvas with Tinder Card Stack */}
              <div className="relative w-full max-w-full h-full max-h-full flex-1 min-h-0 flex items-center justify-center overflow-visible" style={{ touchAction: 'pan-y' }}>
              {/* Stacked Deep Under-Card (Physical Foundation Layer 3) - kept cleanly inside container bounds */}
              <div
                className="absolute inset-x-4 sm:inset-x-8 top-3 bottom-2 z-0 rounded-2xl sm:rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-2xl pointer-events-none transition-transform duration-200"
                style={{
                  transform: `translateY(${Math.max(3, 8 - Math.abs(dragOffset.x) * 0.04)}px) scale(${Math.min(0.98, 0.92 + Math.abs(dragOffset.x) * 0.0003)})`,
                  opacity: Math.min(0.7, 0.35 + Math.abs(dragOffset.x) * 0.002) * Math.max(0, 1 - Math.abs(dragOffset.y) / 30),
                }}
                aria-hidden="true"
              />

              {/* Stacked Under-Card (Physical Glass Layer 2) - kept cleanly inside container bounds */}
              <div
                className="absolute inset-x-2 sm:inset-x-4 top-1.5 bottom-1 z-0 rounded-2xl sm:rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-xl pointer-events-none transition-transform duration-200 overflow-hidden"
                style={{
                  transform: `translateY(${Math.max(2, 5 - Math.abs(dragOffset.x) * 0.02)}px) scale(${Math.min(1, 0.96 + Math.abs(dragOffset.x) * 0.0003)})`,
                  opacity: Math.min(0.95, 0.6 + Math.abs(dragOffset.x) * 0.0025) * Math.max(0, 1 - Math.abs(dragOffset.y) / 30),
                }}
                aria-hidden="true"
              >
                <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/20 to-transparent" />
              </div>

              <motion.div
                ref={cardContainerRef}
                key={`${current.id}-${shownAt}`}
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
                        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 rounded-full bg-emerald-600/95 text-white border border-white/20 font-bold px-4 py-2 text-sm shadow-xl flex items-center gap-1.5 backdrop-blur-md">
                          <span>Easy (4)</span>
                        </div>
                      )}
                      {dragOffset.y > 40 && (
                        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 rounded-full bg-amber-600/95 text-white border border-white/20 font-bold px-4 py-2 text-sm shadow-xl flex items-center gap-1.5 backdrop-blur-md">
                          <span>Hard (2)</span>
                        </div>
                      )}
                    </>
                  )}

                  <FlipCard
                    flipped={revealed}
                    onFlip={() => {
                      if (!isDragging.current && Date.now() - lastDragAt.current > 120) {
                        setRevealed((r) => !r);
                      }
                    }}
                    onToggleHighlight={handleToggleHighlight}
                    front={
                      <FaceContent
                        label={
                          isReverse ? (
                            <span className="inline-flex items-center justify-center h-6 rounded-full bg-purple-500/20 text-purple-950 dark:text-purple-200 border border-purple-600/40 px-2.5 text-[11px] font-semibold uppercase tracking-wider leading-none">
                              Definition
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center justify-center h-6 rounded-full bg-[var(--surface-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] border border-[var(--border-subtle)] uppercase tracking-wider leading-none">
                                Question
                              </span>
                              <span className={cx('inline-flex items-center justify-center h-6 rounded-full px-2.5 text-[11px] font-semibold tracking-wider uppercase leading-none', STATE_BADGE[current.state])}>
                                {STATE_LABEL[current.state]}
                              </span>
                            </div>
                          )
                        }
                        topRight={undefined}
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
                            <span className="inline-flex items-center justify-center h-6 rounded-full bg-[var(--surface-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] border border-[var(--border-subtle)] uppercase tracking-wider leading-none">
                              Term (Recall)
                            </span>
                          ) : (
                            <span className="inline-flex items-center justify-center h-6 rounded-full bg-[var(--surface-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] border border-[var(--border-subtle)] uppercase tracking-wider leading-none">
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
                          !isReverse ? (
                            <div className="w-full border-b border-[var(--border-subtle)] pb-2.5 px-3 sm:px-6 mb-1">
                              <p
                                data-selectable-text="true"
                                className="text-center text-xs font-medium text-[var(--text-secondary)] select-text cursor-text leading-relaxed break-words"
                                style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
                              >
                                {faceContent?.prompt ?? current.front}
                              </p>
                            </div>
                          ) : undefined
                        }
                        text={faceContent?.answer ?? current.back}
                        imageUrl={!isReverse ? getCardDefinitionImage(current) : undefined}
                        isAnswer={!isReverse}
                        footer={
                          <div className="space-y-2">
                            {isTypeIn && (
                              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 p-3 text-left text-xs space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-[var(--text-secondary)] uppercase tracking-wider text-[10px]">
                                    Your Typed Answer
                                  </span>
                                  {(() => {
                                    if (!typedAnswer.trim()) {
                                      return (
                                        <span className="text-[11px] text-[var(--text-secondary)] font-medium">
                                          No answer typed
                                        </span>
                                      );
                                    }
                                    if (!writtenResult) return null;
                                    if (writtenResult.status === 'correct') {
                                      return (
                                        <span className="inline-flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30 text-[11px]">
                                          Correct! 🎯
                                        </span>
                                      );
                                    }
                                    if (writtenResult.status === 'close') {
                                      return (
                                        <span className="inline-flex items-center gap-1 font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30 text-[11px]">
                                          Close enough ⚡
                                        </span>
                                      );
                                    }
                                    if (writtenResult.status === 'partial') {
                                      return (
                                        <span className="inline-flex items-center gap-1 font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30 text-[11px]">
                                          Partially correct ({Math.round(writtenResult.earnedRatio * 100)}%) ⚖️
                                        </span>
                                      );
                                    }
                                    return (
                                      <span className="inline-flex items-center gap-1 font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/30 text-[11px]">
                                        Incorrect ✍️
                                      </span>
                                    );
                                  })()}
                                </div>
                                <p className="font-mono text-xs text-[var(--text-primary)] break-words">
                                  {typedAnswer || <em className="text-[var(--text-secondary)]">No answer typed</em>}
                                </p>
                                {writtenResult?.feedbackText && (
                                  <div className="text-xs text-amber-300 font-medium pt-0.5">
                                    {writtenResult.feedbackText}
                                  </div>
                                )}
                                <div className="pt-2 border-t border-[var(--border-subtle)]/70">
                                  <span className="block font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider text-[10px] mb-0.5">
                                    Expected Answer
                                  </span>
                                  <div className="text-xs text-[var(--text-primary)] break-words">
                                    <FormattedCardText text={targetAnswer} />
                                  </div>
                                </div>
                              </div>
                            )}
                            <CardMemoryInfo card={current} scheduler={activeScheduler === 'fsrs' ? 'fsrs' : 'sm2'} />
                          </div>
                        }
                      />
                    }
                  />

                  {gradeConsequence && (
                    <div
                      data-testid="review-grade-consequence"
                      className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center justify-center gap-1.5 sm:gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] backdrop-blur-md px-3.5 sm:px-5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-[var(--text-primary)] shadow-md animate-in fade-in max-w-[92%] whitespace-nowrap truncate"
                    >
                      <span>
                        Next review in <strong className="font-semibold">{formatDays(Math.max(gradeConsequence.nextInterval, 0.01))}</strong>
                      </span>
                    </div>
                  )}
                </motion.div>
              </div>
            </div>

            {/* 3. Docked Action Bar: grouped directly below the card on desktop */}
            <div
              className="relative z-20 shrink-0 w-full max-w-[620px] mx-auto px-4 pt-1 sm:pt-2 max-sm:mt-auto sm:mt-5 md:mt-6 max-sm:mb-2 sm:mb-2 bg-[var(--surface-base)]/90 backdrop-blur-md sm:bg-transparent sm:backdrop-blur-none transition-colors flex flex-col items-center justify-center max-sm:w-full"
              style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 0.375rem)' }}
            >
              <AnimatePresence mode="sync">
                {!revealed ? (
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
                      disabled={undoStack.current.length === 0}
                      onClick={undo}
                      className={cx(
                        'menu-item-interactive btn-ghost !h-11 !w-11 sm:!h-12 sm:!w-12 shrink-0 !rounded-full !p-0 border border-white/10 dark:border-white/10 bg-[var(--surface-card)] flex items-center justify-center transition-colors touch-manipulation shadow-md',
                        undoStack.current.length > 0
                          ? 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
                          : 'opacity-30 cursor-not-allowed pointer-events-none text-[var(--text-muted)]',
                      )}
                      title={undoStack.current.length > 0 ? "Undo last rating (U or Z)" : "Nothing to undo"}
                      aria-label="Undo last rating"
                    >
                      <AnimatedMenuIcon icon={Undo2} type="undo" className="h-4 w-4" />
                    </button>

                    <button
                      className="menu-item-interactive w-full max-w-[380px] min-h-[46px] h-12 text-sm sm:text-base font-bold shadow-md flex items-center justify-center gap-2 rounded-full transition-all active:scale-[0.98] touch-manipulation cursor-pointer bg-[var(--accent)] text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] border border-white/10 dark:border-white/10"
                      onClick={reveal}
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
                    className="flex flex-col items-center gap-2 w-full max-w-xl mx-auto"
                  >
                    {isTypeIn && suggestedRating && (
                      <div className="text-center text-[11px] text-[var(--text-secondary)]">
                        Suggested: <strong className="text-emerald-400 font-bold">{RATING_LABELS[suggestedRating]}</strong> · Press Enter or choose any grade
                      </div>
                    )}
                    <div className="flex items-center gap-2 sm:gap-3 w-full">
                      <button
                        type="button"
                        disabled={undoStack.current.length === 0}
                        onClick={undo}
                        className={cx(
                          'menu-item-interactive btn-ghost !h-11 !w-11 sm:!h-12 sm:!w-12 shrink-0 !rounded-full !p-0 border border-white/10 dark:border-white/10 bg-[var(--surface-card)] flex items-center justify-center transition-colors touch-manipulation shadow-md',
                          undoStack.current.length > 0
                            ? 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
                            : 'opacity-30 cursor-not-allowed pointer-events-none text-[var(--text-muted)]',
                        )}
                        title={undoStack.current.length > 0 ? "Undo last rating (U or Z)" : "Nothing to undo"}
                        aria-label="Undo last rating"
                      >
                        <AnimatedMenuIcon icon={Undo2} type="undo" className="h-4 w-4" />
                      </button>

                      {gradeSliderOn ? (
                        <GradeScale
                          key={current?.id ?? 'none'}
                          labels={labels}
                          previewFor={previewForGrade}
                          initial={isTypeIn ? suggestedRating : null}
                          registerSubmit={registerGradeSubmit}
                          onRate={(r, g) => rate(r, false, false, g)}
                        />
                      ) : (
                      <div className="grid grid-cols-4 gap-1.5 sm:gap-3 flex-1">
                        {([1, 2, 3, 4] as Rating[]).map((r) => (
                          <button
                            key={r}
                            onClick={() => rate(r)}
                            className={cx(
                              'relative group flex flex-col items-center justify-center rounded-2xl py-2 sm:py-3 px-1.5 sm:px-3 font-semibold transition-all duration-150 active:scale-95 shadow-sm min-h-[58px] sm:min-h-[64px] touch-manipulation cursor-pointer backdrop-blur-[12px]',
                              RATING_STYLES[r].btn,
                              RATING_STYLES[r].hoverRing,
                              isTypeIn && suggestedRating === r && 'ring-2 ring-emerald-500/80 shadow-md',
                            )}
                          >
                          <div className="flex flex-col items-center leading-tight">
                            <span className="text-xs sm:text-sm font-bold font-mono tabular-nums tracking-tight">
                              {labels?.[r] ?? (r === 1 ? '1m' : r === 2 ? '5m' : r === 3 ? '1d' : '4d')}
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
              parentFolderId={parentFolderId}
              onExitToFolder={onExitToFolder}
              onUndo={undoStack.current.length ? undo : undefined}
              onResume={handleResumeAfterExtend}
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
          if (current) {
            store.updateCard(deck.id, current.id, patch);
            if (patch.hidden) {
              setCurrentId(null);
            }
          }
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

      {showExitModal && (
        <Modal
          open={showExitModal}
          onClose={() => setShowExitModal(false)}
          title="Review Session Summary"
          subtitle="Your progress and ratings are saved."
          footer={
            <div className="flex items-center justify-between w-full flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowExitModal(false)}
                className="btn-secondary !h-11 sm:!h-9 !px-3 text-xs cursor-pointer"
              >
                Keep Reviewing
              </button>
              <div className="flex items-center gap-2">
                {parentFolder && (
                  <button
                    type="button"
                    data-testid="review-confirm-exit-library-btn"
                    onClick={() => {
                      setShowExitModal(false);
                      onSwitchMode('library');
                    }}
                    className="btn-secondary !h-11 sm:!h-9 !px-3 text-xs cursor-pointer"
                  >
                    All Decks
                  </button>
                )}
                <button
                  type="button"
                  data-testid="review-confirm-exit-btn"
                  onClick={() => {
                    setShowExitModal(false);
                    if (parentFolder) {
                      if (onExitToFolder) onExitToFolder();
                      else onSwitchMode('folder');
                    } else {
                      onSwitchMode('library');
                    }
                  }}
                  className="btn-primary !h-11 sm:!h-9 !px-4 text-xs font-semibold cursor-pointer"
                >
                  {parentFolder ? `Exit to ${parentFolder.name}` : 'Exit to Dashboard'}
                </button>
              </div>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Reviewed</div>
                <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">{session.reviewed}</div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Again (Lapses)</div>
                <div className="text-sm font-bold text-rose-400 tabular-nums">{session.counts[1]}</div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Due Tomorrow</div>
                <div className="text-sm font-bold text-sky-400 tabular-nums">{countCardsDueTomorrow(deck, now)}</div>
              </div>
            </div>
          </div>
        </Modal>
      )}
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

function CompletionScreen({
  deck,
  session,
  now,
  cardFilter = 'all',
  onSetCardFilter,
  onSwitchMode,
  parentFolderId,
  onExitToFolder,
  onUndo,
  onResume,
}: {
  deck: Deck;
  session: Session;
  now: number;
  cardFilter?: CardFilter;
  onSetCardFilter?: (f: CardFilter) => void;
  onSwitchMode: (m: StudyMode | 'library' | 'folder') => void;
  parentFolderId?: string | null;
  onExitToFolder?: () => void;
  onUndo?: () => void;
  onResume?: (kind: 'new' | 'review', amount: number) => void;
}) {
  const store = useStore();
  const resolvedFolderId = deck.folderId || parentFolderId;
  const parentFolder = resolvedFolderId ? store.folders.find((f) => f.id === resolvedFolderId) : undefined;
  const allDecksInFolder = parentFolder ? store.decks.filter((d) => d.folderId === parentFolder.id) : undefined;
  const counts = getDeckCounts(deck, { folder: parentFolder, allDecksInFolder, now });
  const learnedCount = counts.learning + counts.review;
  const { reviewLeft } = limitsLeft(deck, srsToday(now));
  const next = nextDueAt(deck, now);
  const total = session.reviewed;
  const correct = (session.counts[3] ?? 0) + (session.counts[4] ?? 0);
  const accuracy = total ? Math.round((correct / total) * 100) : 0;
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

  const headline =
    cardFilter === 'learned' && counts.new > 0
      ? 'All learned cards recapped'
      : cardFilter === 'new' && learnedCount > 0
      ? 'All new cards studied'
      : counts.learning > 0
      ? `Session paused · ${counts.learning} ${counts.learning === 1 ? 'card' : 'cards'} still learning`
      : total > 0
      ? 'Queue complete · Session complete'
      : newWaiting > 0
      ? (counts.started === 0 ? 'New set ready to study' : 'Daily limit reached')
      : 'Queue complete · All caught up';

  const subline =
    cardFilter === 'learned' && counts.new > 0
      ? `You recapped all learned cards. ${counts.new} ${counts.new === 1 ? 'new card is' : 'new cards are'} ready.`
      : cardFilter === 'new' && learnedCount > 0
      ? `You completed all new cards. ${learnedCount} ${learnedCount === 1 ? 'learned card is' : 'learned cards are'} due.`
      : newWaiting > 0 && total === 0
      ? counts.started === 0
        ? `You haven't started this set yet (${newWaiting} new ${newWaiting === 1 ? 'card' : 'cards'} waiting). Daily limit for this course was reached.`
        : `Daily limit reached for this course (${newWaiting} new ${newWaiting === 1 ? 'card' : 'cards'} waiting).`
      : null;

  const ringPct = total > 0 ? accuracy : 100;
  const ringR = 34;
  const ringC = 2 * Math.PI * ringR;
  const circleBtn =
    'menu-item-interactive group flex flex-col items-center gap-1.5 cursor-pointer outline-none';
  const circleFace =
    'inline-flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition group-hover:text-[var(--text-primary)] group-hover:scale-105 group-active:scale-95 group-focus-visible:ring-2 group-focus-visible:ring-[var(--accent)]';

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      data-testid="review-completion"
      className="relative w-full overflow-hidden rounded-[32px] border border-[var(--border-subtle)] bg-[var(--surface-card)]/90 px-5 py-8 text-center shadow-card backdrop-blur-2xl sm:px-10 sm:py-10"
    >
      {/* Result ring */}
      <div className="mx-auto mb-5 relative h-[84px] w-[84px]">
        <svg viewBox="0 0 84 84" className="absolute inset-0 -rotate-90" aria-hidden>
          <circle cx="42" cy="42" r={ringR} fill="none" stroke="var(--border-subtle)" strokeWidth="6" />
          <circle
            cx="42"
            cy="42"
            r={ringR}
            fill="none"
            stroke={total > 0 ? (accuracy >= 80 ? 'rgb(16 185 129)' : accuracy >= 60 ? 'rgb(56 189 248)' : 'rgb(245 158 11)') : 'var(--accent)'}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={ringC}
            strokeDashoffset={ringC * (1 - ringPct / 100)}
            style={{ transition: 'stroke-dashoffset 700ms cubic-bezier(0.22,1,0.36,1)' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {total > 0 ? (
            <>
              <span className="font-mono text-xl font-bold tabular-nums text-[var(--text-primary)]">{accuracy}%</span>
              <span className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">recall</span>
            </>
          ) : counts.started === 0 && newWaiting > 0 ? (
            <Layers className="h-7 w-7 text-[var(--accent)]" />
          ) : (
            <Sparkles className="h-7 w-7 text-[var(--accent)]" />
          )}
        </div>
      </div>

      <h2 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl text-[var(--text-primary)]">{headline}</h2>
      {subline && <p className="mx-auto mt-2 max-w-lg text-sm text-[var(--text-secondary)]">{subline}</p>}
      {!subline && (
        <p className="mt-3">
          {next ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/60 px-3 py-1 text-xs text-[var(--text-secondary)]">
              <Clock className="h-3.5 w-3.5" />
              Next card {formatUntil(next, now)}
              <span className="text-[var(--text-tertiary)]">
                · {new Date(next).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
              </span>
            </span>
          ) : (
            <span className="text-sm text-[var(--text-secondary)]">No cards are currently scheduled.</span>
          )}
        </p>
      )}

      {/* Session breakdown */}
      {total > 0 && (
        <div className="mx-auto mt-7 max-w-xl">
          <div className="grid grid-cols-4 gap-2">
            {[
              { label: 'Reviewed', value: String(total) },
              { label: 'Again', value: String(session.counts[1] ?? 0) },
              { label: 'Due Tomorrow', value: String(countCardsDueTomorrow(deck, now)) },
              { label: 'Accuracy', value: `${accuracy}%` },
            ].map((st) => (
              <div key={st.label} className="rounded-2xl bg-[var(--surface-subtle)]/50 px-2 py-2.5">
                <div className="font-mono text-lg font-bold tabular-nums text-[var(--text-primary)]">{st.value}</div>
                <div className="text-[10px] text-[var(--text-tertiary)] leading-tight">{st.label}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-[var(--surface-subtle)]">
            {([1, 2, 3, 4] as Rating[]).map((r) =>
              session.counts[r] ? (
                <div
                  key={r}
                  className={cx(
                    r === 1 && 'bg-rose-500/85',
                    r === 2 && 'bg-amber-500/85',
                    r === 3 && 'bg-sky-400/85',
                    r === 4 && 'bg-emerald-500/85',
                  )}
                  style={{ width: `${(session.counts[r] / total) * 100}%` }}
                />
              ) : null,
            )}
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] font-mono text-[var(--text-tertiary)]">
            {([1, 2, 3, 4] as Rating[]).map((r) => (
              <span key={r}>
                {RATING_LABELS[r]} · {session.counts[r]}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Filter shortcuts */}
      {cardFilter !== 'all' && (
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {cardFilter === 'learned' && counts.new > 0 && onSetCardFilter && (
            <button className="btn-primary !rounded-full !py-2.5 !px-5 cursor-pointer" onClick={() => onSetCardFilter('new')}>
              <Layers className="h-4 w-4" /> Study New Cards ({counts.new})
            </button>
          )}
          {cardFilter === 'new' && learnedCount > 0 && onSetCardFilter && (
            <button className="btn-primary !rounded-full !py-2.5 !px-5 cursor-pointer" onClick={() => onSetCardFilter('learned')}>
              <Layers className="h-4 w-4" /> Recap Learned Cards ({learnedCount})
            </button>
          )}
          {onSetCardFilter && (
            <button className="btn-secondary !rounded-full !py-2.5 !px-5 cursor-pointer" onClick={() => onSetCardFilter('all')}>
              <RotateCcw className="h-4 w-4" /> Show All Cards
            </button>
          )}
        </div>
      )}

      {/* Over-the-limit extensions */}
      {(newWaiting > 0 || reviewsWaiting > 0) && (
        <div className="mx-auto mt-6 max-w-xl rounded-3xl border border-[var(--border-subtle)] bg-[var(--accent-subtle)] p-4 text-sm">
          <p className="font-semibold text-[var(--accent)]">
            {counts.started === 0 && newWaiting > 0 ? 'Ready to Start Studying' : 'Daily limit reached'}
          </p>
          <p className="mt-1 text-[var(--text-secondary)]">
            {newWaiting > 0 && `${newWaiting} new card${newWaiting === 1 ? '' : 's'} waiting. `}
            {reviewsWaiting > 0 && `${reviewsWaiting} review${reviewsWaiting === 1 ? '' : 's'} over the limit.`}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {newWaiting > 0 && (
              <>
                <button
                  type="button"
                  data-testid="study-more-new-cards-btn"
                  className="btn-primary !rounded-full !py-2 px-4 text-xs font-semibold cursor-pointer shadow-xs"
                  onClick={() => (onResume ? onResume('new', Math.min(10, newWaiting)) : store.extendLimits(deck.id, 'new', Math.min(10, newWaiting)))}
                >
                  <Plus className="h-4 w-4" /> Study {Math.min(10, newWaiting)} new {Math.min(10, newWaiting) === 1 ? 'card' : 'cards'}
                </button>
                {newWaiting > 10 && (
                  <button
                    type="button"
                    data-testid="study-all-new-cards-btn"
                    className="btn-secondary !rounded-full !py-2 px-4 text-xs font-semibold cursor-pointer"
                    onClick={() => (onResume ? onResume('new', newWaiting) : store.extendLimits(deck.id, 'new', newWaiting))}
                  >
                    <Layers className="h-4 w-4" /> Study all {newWaiting} new cards
                  </button>
                )}
              </>
            )}
            {reviewsWaiting > 0 && (
              <button
                type="button"
                className="btn-secondary !rounded-full !py-2 text-xs cursor-pointer"
                onClick={() => (onResume ? onResume('review', 50) : store.extendLimits(deck.id, 'review', 50))}
              >
                <Plus className="h-4 w-4" /> 50 more reviews
              </button>
            )}
          </div>
        </div>
      )}

      {/* Primary way back, then everything else as circles */}
      <div className="mt-8 flex flex-col items-center gap-5">
        <button
          type="button"
          data-testid="completion-primary-back"
          className="menu-item-interactive inline-flex h-12 items-center gap-2 rounded-full bg-[var(--accent)] px-6 text-sm font-bold text-[var(--accent-foreground)] shadow-md transition hover:opacity-95 active:scale-[0.98] cursor-pointer"
          onClick={() => {
            if (parentFolder) {
              if (onExitToFolder) onExitToFolder();
              else onSwitchMode('folder');
            } else {
              onSwitchMode('library');
            }
          }}
        >
          {parentFolder ? <Folder className="h-4 w-4" /> : <Library className="h-4 w-4" />}
          {parentFolder ? `Back to ${parentFolder.name}` : 'Back to Library'}
        </button>

        <div className="flex flex-wrap items-start justify-center gap-x-5 gap-y-3">
          {parentFolder && (
            <button type="button" className={circleBtn} onClick={() => onSwitchMode('library')} aria-label="All decks">
              <span className={circleFace}><Library className="h-[18px] w-[18px]" /></span>
              <span className="text-[11px] text-[var(--text-tertiary)]">All decks</span>
            </button>
          )}
          <button type="button" className={circleBtn} onClick={() => onSwitchMode('learn')} aria-label="Learn">
            <span className={circleFace}><Sparkles className="h-[18px] w-[18px] text-indigo-400" /></span>
            <span className="text-[11px] text-[var(--text-tertiary)]">Learn</span>
          </button>
          <button type="button" className={circleBtn} onClick={() => onSwitchMode('flashcards')} aria-label="Flashcards">
            <span className={circleFace}><BookOpen className="h-[18px] w-[18px] text-sky-400" /></span>
            <span className="text-[11px] text-[var(--text-tertiary)]">Flashcards</span>
          </button>
          <button type="button" className={circleBtn} onClick={() => onSwitchMode('match')} aria-label="Play Match">
            <span className={circleFace}><LayoutGrid className="h-[18px] w-[18px] text-amber-400" /></span>
            <span className="text-[11px] text-[var(--text-tertiary)]">Play Match</span>
          </button>
          {onUndo && (
            <button type="button" className={circleBtn} onClick={onUndo} aria-label="Undo last">
              <span className={circleFace}><Undo2 className="h-[18px] w-[18px]" /></span>
              <span className="text-[11px] text-[var(--text-tertiary)]">Undo last</span>
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}

