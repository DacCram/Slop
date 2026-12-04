import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { ArrowLeft, ArrowLeftRight, ChevronLeft, ChevronRight, Eye, EyeOff, Layers, PartyPopper, Pencil, Repeat, RotateCcw, Search, Shuffle, Sparkles, Star, Undo2, Volume2, VolumeX } from 'lucide-react';
import type { Deck, StudyMode } from '../types';
import { readSetting, writeSetting } from '../lib/repo';
import { clearCasualModeState, getCasualHiddenCardIds, saveCasualHiddenCardIds } from '../lib/casualMode';
import {
  buildExamSpeedrunCards,
  getExamSpeedrunFolderId,
  isExamSpeedrunDeckId,
  loadExamSpeedrunConfig,
} from '../lib/examSpeedrun';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { useHotkeys } from '../hooks/useHotkeys';
import { FaceContent, FlipCard } from '../components/FlipCard';
import { EditCardModal } from '../components/EditCardModal';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { speak, stopSpeaking, ttsSupported } from '../lib/tts';
import { clamp, cx, mulberry32, shouldYieldWheelToScrollableAncestor, shuffle } from '../lib/util';
import { toggleKeyTermHighlight } from '../components/FormattedCardText';
import { StudyModeSwitcher } from '../components/StudyModeSwitcher';
import { StudyStopwatch } from '../components/StudyStopwatch';

interface FlashcardModeProps {
  deck: Deck;
  sessionLimit?: number;
  scopedCardIds?: string[];
  scopeLabel?: string;
  onSwitchMode?: (m: StudyMode | 'library' | 'folder') => void;
  onOpenCardInEditor?: (cardId: string) => void;
  initialCardId?: string | null;
  focusNonce?: number;
  onResetLimits?: () => void;
  onOpenCommandPalette?: () => void;
  parentFolderId?: string | null;
  onExitToFolder?: () => void;
}

export const SWIPE_THRESHOLD_PX = 90;
export const FLIP_DURATION_MS = 120;
export const WHEEL_LOCK_MS = 165;
export const EXIT_OFFSET_X = 290;
export const EXIT_ARC_LIFT_Y = 34;
export const EXIT_ROTATION_DEG = 8.5;
export const ENTER_ARC_DROP_Y = 22;
export const ENTER_ROTATION_DEG = 5.5;
export const TRACK_SLIDER_THRESHOLD = 60;

export function getSwipeNavigation(offsetX: number, threshold = SWIPE_THRESHOLD_PX): number {
  if (offsetX < -threshold) return 1;
  if (offsetX > threshold) return -1;
  return 0;
}

export const WHEEL_NOTCH_PX = 100;
export const WHEEL_ACCUM_STEP_PX = 80;

export function getNextCardIndex(currentIndex: number, delta: number, total: number, endless = false): number {
  if (total === 0) return 0;
  if (endless) {
    return (((currentIndex + delta) % total) + total) % total;
  }
  return clamp(currentIndex + delta, 0, total);
}

export function FlashcardMode({
  deck,
  sessionLimit,
  scopedCardIds,
  scopeLabel: _scopeLabel,
  onSwitchMode,
  onOpenCardInEditor,
  initialCardId,
  focusNonce,
  onResetLimits,
  onOpenCommandPalette,
  parentFolderId,
  onExitToFolder,
}: FlashcardModeProps) {
  const store = useStore();
  const toast = useToast();
  const isSpeedrun = isExamSpeedrunDeckId(deck.id);
  const speedrunFolderId = getExamSpeedrunFolderId(deck.id);
  const speedrunConfig = useMemo(
    () => (speedrunFolderId ? loadExamSpeedrunConfig(speedrunFolderId) : null),
    [speedrunFolderId, deck.id],
  );
  const resolvedFolderId = deck.folderId || speedrunFolderId || parentFolderId;
  const parentFolder = resolvedFolderId ? store.folders.find((f) => f.id === resolvedFolderId) : undefined;
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [direction, setDirection] = useState(1);
  const [shuffleSeed, setShuffleSeed] = useState<number | null>(() => {
    if (isExamSpeedrunDeckId(deck.id)) {
      const fid = getExamSpeedrunFolderId(deck.id);
      const cfg = fid ? loadExamSpeedrunConfig(fid) : null;
      return cfg?.autoShuffle === false ? null : (Date.now() >>> 0);
    }
    return null;
  });
  const [speedrunElapsedSec, setSpeedrunElapsedSec] = useState(0);
  const [starredOnly, setStarredOnly] = useState(false);
  const [backFirst, setBackFirst] = useState(false);
  const [unlimited, setUnlimited] = useState(false);
  const [endless, setEndless] = useState<boolean>(() => readSetting('recall.casual.endless') === 'true');
  const [casualHiddenCardIds, setCasualHiddenCardIds] = useState<Set<string>>(() => getCasualHiddenCardIds(deck.id));
  const [unhideAll, setUnhideAll] = useState(false);
  const [knownCardIds, setKnownCardIds] = useState<Set<string>>(() => new Set(getCasualHiddenCardIds(deck.id)));
  const [reviewAgainCardIds, setReviewAgainCardIds] = useState<Set<string>>(() => new Set());
  const [seenCardIds, setSeenCardIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const saved = getCasualHiddenCardIds(deck.id);
    setCasualHiddenCardIds(saved);
    setKnownCardIds(new Set(saved));
    if (isSpeedrun) {
      setSpeedrunElapsedSec(0);
      setShuffleSeed(speedrunConfig?.autoShuffle === false ? null : (Date.now() >>> 0));
    }
  }, [deck.id, isSpeedrun, speedrunConfig?.autoShuffle]);

  useEffect(() => {
    if (!isSpeedrun) return;
    const id = window.setInterval(() => {
      setSpeedrunElapsedSec((sec) => sec + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isSpeedrun]);

  useEffect(() => {
    const handleReset = (e: Event) => {
      const customEvt = e as CustomEvent<{ deckId?: string }>;
      if (!customEvt.detail?.deckId || customEvt.detail.deckId === deck.id) {
        setCasualHiddenCardIds(new Set());
        setKnownCardIds(new Set());
        setUnhideAll(false);
      }
    };
    window.addEventListener('recall:casual-reset', handleReset);
    return () => window.removeEventListener('recall:casual-reset', handleReset);
  }, [deck.id]);
  const [customMissedSubsetIds, setCustomMissedSubsetIds] = useState<string[] | null>(null);
  const undoStackRef = useRef<
    Array<{
      cardId: string;
      prevIndex: number;
      wasCasualHidden: boolean;
      wasKnown: boolean;
      wasReviewAgain: boolean;
      actionLabel: 'Know' | 'Review again';
    }>
  >([]);
  const [canUndo, setCanUndo] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [hiddenDismissedId, setHiddenDismissedId] = useState<string | null>(null);
  const dragged = useRef(false);
  const mountedRef = useRef(true);
  const dragResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragX = useMotionValue(0);
  const dragY = useTransform(dragX, (x) => Math.abs(x) * 0.12);
  const dragRotateZ = useTransform(dragX, (x) => x * 0.035);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (dragResetTimerRef.current) {
        clearTimeout(dragResetTimerRef.current);
        dragResetTimerRef.current = null;
      }
    };
  }, []);

  const liveDeck = useMemo(() => {
    if (isSpeedrun && speedrunFolderId) {
      const result = buildExamSpeedrunCards(store.decks, speedrunFolderId, {
        deckIds: speedrunConfig?.deckIds,
        deduplicate: speedrunConfig?.deduplicate ?? true,
      });
      return {
        ...deck,
        cards: result.cards.length > 0 ? result.cards : deck.cards,
      };
    }
    if (deck.id.startsWith('folder:')) {
      const fid = deck.id.slice('folder:'.length);
      const memberDecks = store.decks.filter((d) => d.folderId === fid);
      const combinedCards = memberDecks.flatMap((d) => d.cards);
      return {
        ...deck,
        cards: combinedCards,
      };
    }
    if (deck.id === 'all') {
      const combinedCards = store.decks.flatMap((d) => d.cards);
      return {
        ...deck,
        cards: combinedCards,
      };
    }
    return store.decks.find((d) => d.id === deck.id) || deck;
  }, [deck, store.decks]);

  const starredCount = useMemo(() => liveDeck.cards.filter((c) => c.starred).length, [liveDeck.cards]);

  const order = useMemo(() => {
    let base = liveDeck.cards.filter(
      (c) =>
        (!starredOnly || c.starred || (c.id === initialCardId && c.id !== hiddenDismissedId)) &&
        (!c.hidden || (c.id === initialCardId && c.id !== hiddenDismissedId)) &&
        (unhideAll || !casualHiddenCardIds.has(c.id) || (c.id === initialCardId && c.id !== hiddenDismissedId)),
    );
    if (customMissedSubsetIds && customMissedSubsetIds.length > 0) {
      const set = new Set(customMissedSubsetIds);
      base = base.filter((c) => set.has(c.id));
    } else if (!unlimited) {
      if (scopedCardIds && scopedCardIds.length > 0) {
        const set = new Set(scopedCardIds);
        if (initialCardId && initialCardId !== hiddenDismissedId) set.add(initialCardId);
        base = base.filter((c) => set.has(c.id));
      } else if (sessionLimit && sessionLimit > 0) {
        if (!initialCardId || base.findIndex((c) => c.id === initialCardId) < sessionLimit) {
          base = base.slice(0, sessionLimit);
        } else {
          const target = base.find((c) => c.id === initialCardId);
          base = base.slice(0, sessionLimit);
          if (target && !base.some((c) => c.id === initialCardId)) {
            base.push(target);
          }
        }
      }
    }
    return shuffleSeed === null ? base : shuffle(base, mulberry32(shuffleSeed));
  }, [liveDeck.cards, starredOnly, shuffleSeed, sessionLimit, scopedCardIds, initialCardId, hiddenDismissedId, unlimited, customMissedSubsetIds, unhideAll, casualHiddenCardIds]);

  const total = order.length;
  const seenInViewCount = useMemo(
    () => order.reduce((acc, c) => (seenCardIds.has(c.id) ? acc + 1 : acc), 0),
    [order, seenCardIds],
  );
  const finished = total > 0 && index >= total;
  const card = !finished ? order[clamp(index, 0, Math.max(0, total - 1))] : undefined;

  const prevIndex = useMemo(() => {
    if (total <= 1) return -1;
    if (endless) return (index - 1 + total) % total;
    return index > 0 ? index - 1 : -1;
  }, [index, total, endless]);

  const nextIndex = useMemo(() => {
    if (total <= 1) return -1;
    if (endless) return (index + 1) % total;
    return index < total - 1 ? index + 1 : -1;
  }, [index, total, endless]);

  // Keep index valid when the list shrinks (e.g. unstarring in starred-only view).
  useEffect(() => {
    if (index > total && total > 0) setIndex(total);
  }, [index, total]);

  // Jump to specific card when requested (e.g. from global search)
  const lastNavigatedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialCardId) return;
    const navKey = `${initialCardId}-${focusNonce ?? 0}`;
    if (lastNavigatedRef.current === navKey) return;
    lastNavigatedRef.current = navKey;

    if (starredOnly) setStarredOnly(false);
    if (shuffleSeed !== null) setShuffleSeed(null);

    const targetIdx = order.findIndex((c) => c.id === initialCardId);
    if (targetIdx !== -1) {
      setIndex(targetIdx);
      setFlipped(false);
    } else {
      const deckIdx = deck.cards.findIndex((c) => c.id === initialCardId);
      if (deckIdx !== -1) {
        setIndex(Math.min(deckIdx, Math.max(0, order.length - 1)));
        setFlipped(false);
      }
    }
  }, [initialCardId, focusNonce, order, deck.cards]);

  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevDocOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevDocOverflow;
      stopSpeaking();
    };
  }, []);

  const go = useCallback(
    (delta: number) => {
      if (total === 0 || delta === 0) return;
      setDirection(delta > 0 ? 1 : -1);
      setFlipped(false);
      setIndex((i) => getNextCardIndex(i, delta, total, endless));
      stopSpeaking();
      setSpeaking(false);
    },
    [total, endless],
  );

  const lastWheelTime = useRef(0);
  const wheelAccumRef = useRef(0);
  const wheelDirRef = useRef(0);
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (shouldYieldWheelToScrollableAncestor(e.target, e.deltaX, e.deltaY, e.currentTarget)) return;
      const now = performance.now();
      const modeScale = e.deltaMode === 1 ? 33.33 : e.deltaMode === 2 ? 100 : 1;
      const rawX = e.deltaX * modeScale;
      const rawY = e.deltaY * modeScale;
      const dominantDelta = Math.abs(rawX) > Math.abs(rawY) ? rawX : rawY;
      const absDelta = Math.abs(dominantDelta);
      if (absDelta < 6) return;

      const dir = dominantDelta > 0 ? 1 : -1;
      const elapsed = now - lastWheelTime.current;
      const isHoveringCard =
        e.target instanceof Element && Boolean(e.target.closest('[data-swipeable-card="true"]'));

      // Enforce cooldown in the same direction so smooth-scroll tail events or DPI-scaled
      // single notches (e.g. 150px at 150% Windows scale) never fire multiple actions on one scroll.
      if (elapsed < WHEEL_LOCK_MS && dir === wheelDirRef.current) {
        return;
      }

      const triggerWheelAction = () => {
        if (isHoveringCard) {
          setFlipped((f) => !f);
        } else {
          go(dir);
        }
      };

      // Discrete mouse wheel notch (>= 45px) or clear trackpad flick (>= 16px): trigger 1 action.
      if (absDelta >= 16) {
        lastWheelTime.current = now;
        wheelDirRef.current = dir;
        wheelAccumRef.current = 0;
        triggerWheelAction();
        return;
      }

      // Tiny sub-16px trackpad micro-deltas: accumulate until WHEEL_ACCUM_STEP_PX is reached.
      if (dir !== wheelDirRef.current) {
        wheelDirRef.current = dir;
        wheelAccumRef.current = dominantDelta;
        return;
      }

      wheelAccumRef.current += dominantDelta;
      if (Math.abs(wheelAccumRef.current) >= WHEEL_ACCUM_STEP_PX) {
        wheelAccumRef.current = 0;
        lastWheelTime.current = now;
        triggerWheelAction();
      }
    },
    [go],
  );

  useEffect(() => {
    if (card) {
      setSeenCardIds((prev) => {
        if (prev.has(card.id)) return prev;
        const next = new Set(prev);
        next.add(card.id);
        return next;
      });
    }
  }, [card]);

  const handleMarkKnow = useCallback(() => {
    if (!card) return;
    const cardId = card.id;
    undoStackRef.current.push({
      cardId,
      prevIndex: index,
      wasCasualHidden: casualHiddenCardIds.has(cardId),
      wasKnown: knownCardIds.has(cardId),
      wasReviewAgain: reviewAgainCardIds.has(cardId),
      actionLabel: 'Know',
    });
    setCanUndo(true);

    const nextHidden = new Set(casualHiddenCardIds);
    nextHidden.add(cardId);
    setCasualHiddenCardIds(nextHidden);
    saveCasualHiddenCardIds(deck.id, nextHidden);

    setKnownCardIds((prev) => new Set(prev).add(cardId));
    setReviewAgainCardIds((prev) => {
      if (!prev.has(cardId)) return prev;
      const next = new Set(prev);
      next.delete(cardId);
      return next;
    });

    toast.push('Card marked as known and hidden in casual mode', { kind: 'success', duration: 1200 });

    if (unhideAll) {
      go(1);
    } else {
      setDirection(1);
      setFlipped(false);
      stopSpeaking();
      setSpeaking(false);
      setIndex((i) => {
        const remaining = total - 1;
        if (remaining <= 0) return 0;
        if (i >= remaining) return endless ? 0 : remaining;
        return i;
      });
    }
  }, [card, index, casualHiddenCardIds, knownCardIds, reviewAgainCardIds, deck.id, unhideAll, go, total, endless, toast]);

  const handleMarkReviewAgain = useCallback(() => {
    if (!card) return;
    const cardId = card.id;
    undoStackRef.current.push({
      cardId,
      prevIndex: index,
      wasCasualHidden: casualHiddenCardIds.has(cardId),
      wasKnown: knownCardIds.has(cardId),
      wasReviewAgain: reviewAgainCardIds.has(cardId),
      actionLabel: 'Review again',
    });
    setCanUndo(true);

    if (casualHiddenCardIds.has(cardId)) {
      const nextHidden = new Set(casualHiddenCardIds);
      nextHidden.delete(cardId);
      setCasualHiddenCardIds(nextHidden);
      saveCasualHiddenCardIds(deck.id, nextHidden);
    }
    setReviewAgainCardIds((prev) => new Set(prev).add(cardId));
    setKnownCardIds((prev) => {
      if (!prev.has(cardId)) return prev;
      const next = new Set(prev);
      next.delete(cardId);
      return next;
    });
    go(1);
  }, [card, index, casualHiddenCardIds, knownCardIds, reviewAgainCardIds, deck.id, go]);

  const handleUndo = useCallback(() => {
    const entry = undoStackRef.current.pop();
    setCanUndo(undoStackRef.current.length > 0);
    if (!entry) {
      toast.push('Nothing to undo', { kind: 'info', duration: 1200 });
      return;
    }

    setCasualHiddenCardIds((prev) => {
      const next = new Set(prev);
      if (entry.wasCasualHidden) next.add(entry.cardId);
      else next.delete(entry.cardId);
      saveCasualHiddenCardIds(deck.id, next);
      return next;
    });

    setKnownCardIds((prev) => {
      const next = new Set(prev);
      if (entry.wasKnown) next.add(entry.cardId);
      else next.delete(entry.cardId);
      return next;
    });

    setReviewAgainCardIds((prev) => {
      const next = new Set(prev);
      if (entry.wasReviewAgain) next.add(entry.cardId);
      else next.delete(entry.cardId);
      return next;
    });

    setDirection(-1);
    setFlipped(false);
    stopSpeaking();
    setSpeaking(false);
    setIndex(Math.max(0, entry.prevIndex));
    toast.push(`Undid "${entry.actionLabel}"`, { kind: 'info', duration: 1400 });
  }, [deck.id, toast]);

  const restart = (reshuffle = false) => {
    if (reshuffle) setShuffleSeed(Date.now() >>> 0);
    setCustomMissedSubsetIds(null);
    setSeenCardIds(new Set());
    setDirection(1);
    setIndex(0);
    setFlipped(false);
  };

  const toggleShuffle = () => {
    setShuffleSeed((s) => (s === null ? Date.now() >>> 0 : null));
    setIndex(0);
    setFlipped(false);
    toast.push(shuffleSeed === null ? 'Shuffle on' : 'Shuffle off', { kind: 'info', duration: 1500 });
  };

  const resolveCardDeckId = useCallback(
    (cardId: string): string => {
      if (!isSpeedrun && !deck.id.startsWith('folder:') && deck.id !== 'all') {
        return deck.id;
      }
      return store.decks.find((d) => d.cards.some((c) => c.id === cardId))?.id ?? deck.id;
    },
    [deck.id, isSpeedrun, store.decks],
  );

  const toggleStar = () => {
    if (card) store.updateCard(resolveCardDeckId(card.id), card.id, { starred: !card.starred });
  };

  const handleToggleHighlight = useCallback(
    (textToToggle: string) => {
      if (!card) return;
      const targetField = (backFirst ? !flipped : flipped) ? 'back' : 'front';
      const currentVal = card[targetField];
      const updatedVal = toggleKeyTermHighlight(currentVal, textToToggle);
      if (updatedVal !== currentVal) {
        store.updateCard(resolveCardDeckId(card.id), card.id, { [targetField]: updatedVal });
        toast.push('Key term updated', { kind: 'success' });
      }
    },
    [card, flipped, backFirst, resolveCardDeckId, store, toast],
  );

  const showingBack = flipped !== backFirst;
  const readAloud = () => {
    if (!card) return;
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    setSpeaking(true);
    speak(showingBack ? card.back : card.front, () => setSpeaking(false));
  };

  const explainWithGemini = useCallback(() => {
    if (!card) return;
    setGeminiModalOpen(true);
  }, [card]);

  const handleScrubberChange = useCallback(
    (e: React.PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) => {
      if (total <= 1) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const clickX = clamp(e.clientX - rect.left, 0, rect.width);
      const targetIdx = clamp(Math.round((clickX / rect.width) * (total - 1)), 0, total - 1);
      setDirection(targetIdx >= index ? 1 : -1);
      setIndex(targetIdx);
      setFlipped(false);
    },
    [total, index],
  );

  useHotkeys((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' || e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (card) {
        setFlipped((f) => !f);
      }
      return;
    }
    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault();
        go(1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        go(-1);
        break;
      case 's':
      case 'S':
        toggleStar();
        break;
      case 't':
      case 'T':
        readAloud();
        break;
      case 'r':
      case 'R':
        toggleShuffle();
        break;
      case 'e':
      case 'E':
        if (card) setEditing(true);
        break;
      case '1':
        if (card) {
          e.preventDefault();
          handleMarkReviewAgain();
        }
        break;
      case '2':
      case '4':
      case 'k':
      case 'K':
        if (card) {
          e.preventDefault();
          handleMarkKnow();
        }
        break;
      case 'g':
      case 'G':
        e.preventDefault();
        if (showingBack) explainWithGemini();
        break;
      case 'z':
      case 'Z':
        e.preventDefault();
        handleUndo();
        break;
    }
  });

  const frontText = card ? (backFirst ? card.back : card.front) : '';
  const backText = card ? (backFirst ? card.front : card.back) : '';

  const renderTools = (isAnswerSide: boolean) =>
    card && (
      <>
        {isAnswerSide && (
          <button
            className="btn-ai"
            onClick={(e) => {
              e.stopPropagation();
              explainWithGemini();
            }}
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
          <button
            className={cx('icon-btn !h-9 !w-9', speaking && '!text-[var(--accent)]')}
            onClick={(e) => {
              e.stopPropagation();
              readAloud();
            }}
            aria-label="Read aloud (T)"
            title="Read aloud (T)"
          >
            {speaking ? <VolumeX className="h-[18px] w-[18px]" /> : <Volume2 className="h-[18px] w-[18px]" />}
          </button>
        )}
        <button
          className="icon-btn !h-9 !w-9"
          onClick={(e) => {
            e.stopPropagation();
            setEditing(true);
          }}
          aria-label="Edit card (E)"
          title="Edit card (E)"
        >
          <Pencil className="h-[18px] w-[18px]" />
        </button>
        <button
          className={cx('icon-btn !h-9 !w-9', card.starred && '!text-amber-500 dark:!text-amber-400')}
          onClick={(e) => {
            e.stopPropagation();
            toggleStar();
          }}
          aria-label={card.starred ? 'Unstar (S)' : 'Star (S)'}
          title={card.starred ? 'Unstar (S)' : 'Star (S)'}
        >
          <Star className="h-[18px] w-[18px]" fill={card.starred ? 'currentColor' : 'none'} />
        </button>
      </>
    );

  return (
    <div
      className="relative w-full h-full max-h-dvh overflow-x-hidden overflow-y-hidden overscroll-none flex flex-col justify-between bg-[var(--bg-base)] box-border"
      style={{ height: 'var(--visual-viewport-height, 100%)', overscrollBehavior: 'none', touchAction: 'pan-y' }}
      onWheel={handleWheel}
    >
      {/* 1. Top Session Bar (Pinned to Top) */}
      <header
        className="relative w-full shrink-0 border-b border-[var(--border-subtle)] px-2 sm:px-6 py-2 flex items-center justify-between gap-1 sm:gap-3 app-header-surface bg-[var(--bg-base)] z-10 box-border min-h-[48px] md:h-[56px] md:min-h-[56px] max-w-full"
        style={{ paddingTop: 'var(--header-pad-top, var(--safe-top, env(safe-area-inset-top, 0px)))', paddingBottom: '0.5rem' }}
      >
        {/* Left: Exit breadcrumb + Deck Name */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1 sm:flex-initial">
          {onSwitchMode && (
            <button
              onClick={() => {
                if (parentFolder) {
                  if (onExitToFolder) onExitToFolder();
                  else onSwitchMode('folder');
                } else {
                  onSwitchMode('library');
                }
              }}
              className="group inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition duration-150 cursor-pointer shrink-0"
              title={parentFolder ? `Exit to ${parentFolder.name}` : 'Exit to Library'}
            >
              <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
              <span className="hidden sm:inline">Exit to {parentFolder ? parentFolder.name : 'Library'}</span>
              <span className="sm:hidden">Exit</span>
            </button>
          )}

          <div className="hidden sm:block h-3.5 w-px bg-[var(--border-subtle)] shrink-0" aria-hidden="true" />

          <span
            className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate min-w-0 max-w-[110px] sm:max-w-[180px] font-serif"
            title={deck.name}
          >
            {deck.name}
          </span>
        </div>

        {/* Center: StudyModeSwitcher (Prominent on desktop, dedicated sub-bar on mobile) */}
        {onSwitchMode && (
          <div className="hidden sm:flex items-center justify-center flex-1 min-w-0 mx-1 sm:mx-2">
            <StudyModeSwitcher
              currentMode="flashcards"
              onSelectMode={(m) => onSwitchMode(m === 'edit' ? 'browse' : m)}
              compact
            />
          </div>
        )}

        {/* Right: Study options chips */}
        <div className="flex items-center justify-end gap-0.5 sm:gap-2 shrink-0 py-0.5">
          <StudyStopwatch paused={finished} compact />
          {onOpenCommandPalette && (
            <button
              onClick={onOpenCommandPalette}
              className="inline-flex items-center justify-center h-7 w-7 sm:h-8 sm:w-8 rounded-full sm:rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] border border-[var(--border-subtle)] transition active:scale-95 cursor-pointer shrink-0"
              title="Search cards & deck (Ctrl+K)"
              aria-label="Search cards and deck"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          )}
          <ToggleChip active={shuffleSeed !== null} onClick={toggleShuffle} icon={<Shuffle className="h-3.5 w-3.5" />} label="Shuffle" hint="R" />
          <ToggleChip
            active={starredOnly}
            onClick={() => {
              if (!starredOnly && starredCount === 0) {
                toast.push('Star some cards first (press S on a card)', { kind: 'info' });
                return;
              }
              setStarredOnly((s) => !s);
              setIndex(0);
              setFlipped(false);
            }}
            icon={<Star className="h-3.5 w-3.5" fill={starredOnly ? 'currentColor' : 'none'} />}
            label={`Starred (${starredCount})`}
          />
          <ToggleChip
            active={backFirst}
            onClick={() => {
              setBackFirst((b) => !b);
              setFlipped(false);
            }}
            icon={<ArrowLeftRight className="h-3.5 w-3.5" />}
            label={backFirst ? 'Answer first' : 'Question first'}
          />
          <ToggleChip
            active={endless}
            onClick={() => {
              setEndless((e) => {
                const next = !e;
                writeSetting('recall.casual.endless', next ? 'true' : 'false');
                return next;
              });
            }}
            icon={<Repeat className="h-3.5 w-3.5" />}
            label="Endless"
          />
          <ToggleChip
            active={unhideAll}
            onClick={() => {
              if (!unhideAll && casualHiddenCardIds.size === 0) {
                toast.push('No hidden cards in casual mode', { kind: 'info' });
                return;
              }
              const next = !unhideAll;
              setUnhideAll(next);
              toast.push(next ? 'Unhiding all cards' : 'Hiding known cards', { kind: 'info' });
            }}
            icon={unhideAll ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            label={unhideAll ? 'Unhidden (All)' : `Unhide (${casualHiddenCardIds.size})`}
          />
        </div>
      </header>

      {/* Mobile Compact Mode Switcher Sub-Bar */}
      {onSwitchMode && (
        <div className="flex sm:hidden items-center justify-center px-2 py-0.5 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/40 shrink-0 min-h-[36px]">
          <StudyModeSwitcher
            currentMode="flashcards"
            onSelectMode={(m) => onSwitchMode(m === 'edit' ? 'browse' : m)}
            compact
          />
        </div>
      )}

      {/* 2. Centered Study Stage (Vertically & Horizontally, never hidden under top bar on mobile) */}
      <div
        className="study-stage-aurora flex-1 min-h-0 w-full px-2 sm:px-6 py-1 sm:py-3 flex flex-col justify-start sm:justify-center items-center gap-1 sm:gap-4 overflow-y-auto sm:overflow-visible box-border"
        style={{ overscrollBehavior: 'none' }}
      >
        {total === 0 ? (
          <div className="panel w-full max-w-xl px-6 py-16 text-center text-sm font-medium text-[var(--text-secondary)]">
            <p>
              {!unhideAll && casualHiddenCardIds.size > 0
                ? 'All cards in this set are marked as known and hidden in casual mode.'
                : 'No cards to show in this view.'}
            </p>
            {(starredOnly || !unlimited || (!unhideAll && casualHiddenCardIds.size > 0)) && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {isSpeedrun && casualHiddenCardIds.size > 0 && (
                  <button
                    type="button"
                    data-testid="speedrun-reset-run-btn"
                    className="btn-primary"
                    onClick={() => {
                      clearCasualModeState(deck.id);
                      setSeenCardIds(new Set());
                      setReviewAgainCardIds(new Set());
                      setSpeedrunElapsedSec(0);
                      setShuffleSeed(Date.now() >>> 0);
                      setIndex(0);
                      setFlipped(false);
                    }}
                  >
                    <RotateCcw className="h-4 w-4" /> Speedrun cleared in {Math.floor(speedrunElapsedSec / 60)}:{String(speedrunElapsedSec % 60).padStart(2, '0')} — Run again
                  </button>
                )}
                {!unhideAll && casualHiddenCardIds.size > 0 && (
                  <button
                    type="button"
                    data-testid="casual-empty-unhide-all-btn"
                    className="btn-primary"
                    onClick={() => {
                      setUnhideAll(true);
                      setIndex(0);
                    }}
                  >
                    Unhide all ({casualHiddenCardIds.size} cards)
                  </button>
                )}
                {starredOnly && (
                  <button
                    className="btn-secondary"
                    onClick={() => {
                      setStarredOnly(false);
                      setIndex(0);
                    }}
                  >
                    Show all cards
                  </button>
                )}
                {deck.cards.length > 0 && !unlimited && (
                  <button
                    className="btn-primary"
                    onClick={() => {
                      setUnlimited(true);
                      if (onResetLimits) onResetLimits();
                      setIndex(0);
                    }}
                  >
                    Study all {deck.cards.length} cards
                  </button>
                )}
              </div>
            )}
          </div>
        ) : finished ? (
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="panel w-full max-w-xl px-6 py-14 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--accent-foreground)] shadow-md shadow-[var(--accent-glow)]">
              <PartyPopper className="h-8 w-8" />
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Nice work! You went through all {total} cards.</h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">Keep the momentum going.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <button className="btn-primary" onClick={() => restart(false)}>
                <RotateCcw className="h-4 w-4" /> Restart
              </button>
              <button className="btn-secondary" onClick={() => restart(true)}>
                <Shuffle className="h-4 w-4" /> Shuffle & restart
              </button>
              {reviewAgainCardIds.size > 0 && (
                <button
                  className="btn-secondary"
                  data-testid="flashcard-review-missed"
                  onClick={() => {
                    setCustomMissedSubsetIds(Array.from(reviewAgainCardIds));
                    setIndex(0);
                    setFlipped(false);
                  }}
                >
                  <RotateCcw className="h-4 w-4 text-amber-400" /> Study {reviewAgainCardIds.size} marked for review
                </button>
              )}
              {starredCount > 0 && !starredOnly && (
                <button
                  className="btn-secondary"
                  onClick={() => {
                    setStarredOnly(true);
                    restart(false);
                  }}
                >
                  <Star className="h-4 w-4 text-amber-400" /> Study {starredCount} starred
                </button>
              )}
              {onSwitchMode && (
                <button
                  className="btn-secondary"
                  onClick={() => onSwitchMode('review')}
                >
                  <Layers className="h-4 w-4 text-indigo-400" /> Switch to Spaced Repetition (Review)
                </button>
              )}
              {deck.cards.length > total && (
                <button
                  className="btn-secondary"
                  onClick={() => {
                    setUnlimited(true);
                    setStarredOnly(false);
                    if (onResetLimits) onResetLimits();
                    restart(false);
                  }}
                >
                  <Layers className="h-4 w-4" /> Study all {deck.cards.length} cards
                </button>
              )}
              {onOpenCommandPalette && (
                <button className="btn-ghost" onClick={onOpenCommandPalette}>
                  <Search className="h-4 w-4" /> Find card<span className="hidden sm:inline"> (Ctrl+K)</span>
                </button>
              )}
              {canUndo && (
                <button
                  type="button"
                  data-testid="casual-finished-undo-btn"
                  className="btn-secondary"
                  onClick={handleUndo}
                >
                  <Undo2 className="h-4 w-4" /> Undo last
                </button>
              )}
              <button className="btn-ghost" onClick={() => go(-1)}>
                <ChevronLeft className="h-4 w-4" /> Back
              </button>
            </div>
          </motion.div>
        ) : (
          card && (
            <>
              <div className="w-full max-w-[780px] shrink-0 mx-auto px-2 mb-1 sm:mb-2 pt-0.5 sm:pt-0 flex items-center justify-between gap-2 text-[11px] sm:text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                <span data-testid="casual-seen-counter" className="truncate">
                  <span className="sm:hidden">
                    {seenInViewCount}/{total} · {Math.max(0, total - seenInViewCount)} left
                  </span>
                  <span className="hidden sm:inline">
                    Seen: {seenInViewCount} of {total} · {Math.max(0, total - seenInViewCount)} remaining
                  </span>
                </span>
                {isSpeedrun && (
                  <span
                    data-testid="flashcard-speedrun-hud"
                    className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--text-primary)] shrink-0"
                  >
                    <span>
                      {Math.floor(speedrunElapsedSec / 60)}:{String(speedrunElapsedSec % 60).padStart(2, '0')}
                    </span>
                    <span className="text-[var(--text-muted)]">· No SRS</span>
                  </span>
                )}
                <span data-testid="casual-self-grading-stats" className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid="casual-known-filter-btn"
                    disabled={knownCardIds.size === 0 && !unhideAll}
                    onClick={() => {
                      const isViewingKnownSubset =
                        customMissedSubsetIds !== null &&
                        knownCardIds.size > 0 &&
                        customMissedSubsetIds.length === knownCardIds.size &&
                        customMissedSubsetIds.every((id) => knownCardIds.has(id));
                      if (isViewingKnownSubset) {
                        setCustomMissedSubsetIds(null);
                        setUnhideAll(false);
                        setIndex(0);
                        setFlipped(false);
                        toast.push('Showing remaining cards', { kind: 'info', duration: 1200 });
                        return;
                      }
                      if (knownCardIds.size === 0) return;
                      setUnhideAll(true);
                      setCustomMissedSubsetIds(Array.from(knownCardIds));
                      setIndex(0);
                      setFlipped(false);
                      toast.push(`Showing ${knownCardIds.size} known ${knownCardIds.size === 1 ? 'card' : 'cards'}`, { kind: 'info', duration: 1400 });
                    }}
                    title={knownCardIds.size > 0 ? 'Click to review cards marked as Known' : 'No cards marked as Known yet'}
                    className={cx(
                      'inline-flex items-center rounded-full px-2 py-0.5 transition-colors duration-150',
                      knownCardIds.size > 0
                        ? 'cursor-pointer hover:bg-emerald-500/15 hover:text-emerald-600 dark:hover:text-emerald-300'
                        : 'opacity-70 cursor-default',
                      customMissedSubsetIds !== null &&
                        knownCardIds.size > 0 &&
                        customMissedSubsetIds.length === knownCardIds.size &&
                        customMissedSubsetIds.every((id) => knownCardIds.has(id)) &&
                        'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold ring-1 ring-emerald-500/30',
                    )}
                  >
                    <span className="sm:hidden">Know: </span>
                    <span className="hidden sm:inline">Known: </span>
                    {knownCardIds.size}
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    data-testid="casual-review-again-filter-btn"
                    disabled={reviewAgainCardIds.size === 0 && customMissedSubsetIds === null}
                    onClick={() => {
                      const isViewingReviewAgainSubset =
                        customMissedSubsetIds !== null &&
                        reviewAgainCardIds.size > 0 &&
                        customMissedSubsetIds.length === reviewAgainCardIds.size &&
                        customMissedSubsetIds.every((id) => reviewAgainCardIds.has(id));
                      if (isViewingReviewAgainSubset) {
                        setCustomMissedSubsetIds(null);
                        setIndex(0);
                        setFlipped(false);
                        toast.push('Showing all cards', { kind: 'info', duration: 1200 });
                        return;
                      }
                      if (reviewAgainCardIds.size === 0) return;
                      setCustomMissedSubsetIds(Array.from(reviewAgainCardIds));
                      setIndex(0);
                      setFlipped(false);
                      toast.push(`Reviewing ${reviewAgainCardIds.size} ${reviewAgainCardIds.size === 1 ? 'card' : 'cards'} marked for review`, { kind: 'info', duration: 1400 });
                    }}
                    title={reviewAgainCardIds.size > 0 ? 'Click to open cards marked Review again' : 'No cards marked Review again yet'}
                    className={cx(
                      'inline-flex items-center rounded-full px-2 py-0.5 transition-colors duration-150',
                      reviewAgainCardIds.size > 0
                        ? 'text-amber-600 dark:text-amber-400 font-semibold cursor-pointer hover:bg-amber-500/15'
                        : 'opacity-70 cursor-default',
                      customMissedSubsetIds !== null &&
                        reviewAgainCardIds.size > 0 &&
                        customMissedSubsetIds.length === reviewAgainCardIds.size &&
                        customMissedSubsetIds.every((id) => reviewAgainCardIds.has(id)) &&
                        'bg-amber-500/15 ring-1 ring-amber-500/35',
                    )}
                  >
                    <span className="sm:hidden">Again: </span>
                    <span className="hidden sm:inline">Review again: </span>
                    {reviewAgainCardIds.size}
                  </button>
                </span>
              </div>
              <div className="w-full max-w-[780px] sm:min-h-[420px] sm:h-[min(470px,56vh)] max-sm:w-full max-sm:h-[min(440px,56dvh)] max-sm:min-h-[240px] max-sm:max-h-full max-sm:my-0.5 mx-auto flex flex-col items-center justify-center overflow-visible box-border">
                {/* Stage layout invariant: md:max-w-2xl md:h-[420px] lg:h-[460px] md:max-h-[520px] */}
                {/* Centered 3D Flashcard Wheel Stage with 1400px Perspective */}
                <div
                  className="relative w-full max-w-full h-full max-h-full flex-1 min-h-0 flex items-center justify-center overflow-visible"
                  style={{ touchAction: 'none', overscrollBehavior: 'none', perspective: '1400px' }}
                >
                  {/* Left Wheel Peek Card (previous card in wheel) */}
                  {prevIndex !== -1 && !finished && order[prevIndex] && (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="Previous card in wheel"
                      onClick={() => go(-1)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          go(-1);
                        }
                      }}
                      className="absolute inset-0 pointer-events-auto cursor-pointer select-none hidden sm:flex items-center justify-center z-0 transition-opacity duration-200 hover:opacity-60"
                      style={{
                        transform: 'translate3d(-56%, 32px, -140px) scale(0.82) rotateZ(-8deg) rotateY(16deg)',
                        opacity: 0.38,
                        filter: 'brightness(0.75)',
                        transformStyle: 'preserve-3d',
                      }}
                    >
                      <div className="w-full h-full rounded-2xl sm:rounded-3xl border border-white/10 dark:border-white/[0.08] bg-[var(--surface-card)] backdrop-blur-md shadow-2xl p-6 flex flex-col justify-between overflow-hidden">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs uppercase tracking-wider font-semibold text-[var(--text-tertiary)] bg-[var(--surface-subtle)] px-2.5 py-1 rounded-md border border-[var(--border-subtle)]">
                            {backFirst ? 'Definition' : 'Term'}
                          </span>
                          <span className="font-mono text-xs text-[var(--text-tertiary)]">Card {prevIndex + 1} of {total}</span>
                        </div>
                        <div className="my-auto text-center font-serif text-lg text-[var(--text-secondary)] line-clamp-4 px-4 select-none">
                          {backFirst ? order[prevIndex].back : order[prevIndex].front}
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-tertiary)]">
                          <span>Click to spin back</span>
                          <span>←</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Right Wheel Peek Card (next card in wheel) */}
                  {nextIndex !== -1 && !finished && order[nextIndex] && (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="Next card in wheel"
                      onClick={() => go(1)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          go(1);
                        }
                      }}
                      className="absolute inset-0 pointer-events-auto cursor-pointer select-none hidden sm:flex items-center justify-center z-0 transition-opacity duration-200 hover:opacity-60"
                      style={{
                        transform: 'translate3d(56%, 32px, -140px) scale(0.82) rotateZ(8deg) rotateY(-16deg)',
                        opacity: 0.38,
                        filter: 'brightness(0.75)',
                        transformStyle: 'preserve-3d',
                      }}
                    >
                      <div className="w-full h-full rounded-2xl sm:rounded-3xl border border-white/10 dark:border-white/[0.08] bg-[var(--surface-card)] backdrop-blur-md shadow-2xl p-6 flex flex-col justify-between overflow-hidden">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs uppercase tracking-wider font-semibold text-[var(--text-tertiary)] bg-[var(--surface-subtle)] px-2.5 py-1 rounded-md border border-[var(--border-subtle)]">
                            {backFirst ? 'Definition' : 'Term'}
                          </span>
                          <span className="font-mono text-xs text-[var(--text-tertiary)]">Card {nextIndex + 1} of {total}</span>
                        </div>
                        <div className="my-auto text-center font-serif text-lg text-[var(--text-secondary)] line-clamp-4 px-4 select-none">
                          {backFirst ? order[nextIndex].back : order[nextIndex].front}
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-tertiary)]">
                          <span>→</span>
                          <span>Click to spin next</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Center Active Card with True 3D Circular Arc Motion */}
                  <AnimatePresence mode="sync" initial={false} custom={direction}>
                    <motion.div
                      key={card.id + (backFirst ? '-b' : '-f')}
                      custom={direction}
                      variants={{
                        enter: (d: number) => ({
                          x: d * 340,
                          y: 42,
                          scale: 0.82,
                          rotateZ: d * 10,
                          rotateY: -d * 18,
                          opacity: 0,
                          zIndex: 20,
                        }),
                        center: {
                          x: 0,
                          y: 0,
                          scale: 1,
                          rotateZ: 0,
                          rotateY: 0,
                          opacity: 1,
                          zIndex: 20,
                          transition: {
                            duration: 0.18,
                            ease: [0.22, 1, 0.36, 1],
                          },
                        },
                        exit: (d: number) => ({
                          x: -d * 340,
                          y: 42,
                          scale: 0.82,
                          rotateZ: -d * 10,
                          rotateY: d * 18,
                          opacity: 0,
                          zIndex: 10,
                          pointerEvents: 'none' as const,
                          transition: {
                            duration: 0.16,
                            ease: [0.22, 1, 0.36, 1],
                          },
                        }),
                      }}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      drag="x"
                      dragConstraints={{ left: 0, right: 0 }}
                      dragElastic={0.6}
                      onDragStart={() => {
                        dragged.current = true;
                      }}
                      onDrag={(_, info) => {
                        dragX.set(info.offset.x);
                      }}
                      onPointerCancel={() => {
                        dragX.set(0);
                        dragged.current = false;
                      }}
                      onDragEnd={(_, info) => {
                        if (dragResetTimerRef.current) clearTimeout(dragResetTimerRef.current);
                        dragResetTimerRef.current = setTimeout(() => {
                          if (mountedRef.current) dragged.current = false;
                        }, 80);
                        dragX.set(0);
                        const delta = getSwipeNavigation(info.offset.x, SWIPE_THRESHOLD_PX);
                        if (delta !== 0) go(delta);
                      }}
                      className="absolute inset-0 z-20 w-full max-w-full h-full max-h-full flex flex-col justify-center will-change-transform transform-gpu"
                      data-swipeable-card="true"
                      style={{ touchAction: 'none', willChange: 'transform', backfaceVisibility: 'hidden' }}
                    >
                      <motion.div
                        style={{
                          y: dragY,
                          rotateZ: dragRotateZ,
                          willChange: 'transform',
                          backfaceVisibility: 'hidden',
                        }}
                        className="w-full h-full max-h-full min-h-0 flex flex-col justify-center"
                      >
                        <FlipCard
                        flipped={flipped}
                        onFlip={() => {
                          if (!dragged.current) {
                            setFlipped((f) => !f);
                          }
                        }}
                        onToggleHighlight={handleToggleHighlight}
                        heightClass="h-full max-h-full min-h-0 w-full"
                        front={
                          <FaceContent
                            label={
                              <span className="inline-flex items-center justify-center h-6 font-mono text-xs uppercase tracking-wider font-semibold text-[var(--text-tertiary)] bg-[var(--surface-subtle)] px-2.5 rounded-md border border-[var(--border-subtle)] leading-none">
                                {backFirst ? 'Definition' : 'Term'}
                              </span>
                            }
                            text={frontText}
                            isAnswer={backFirst}
                            imageUrl={card.imageUrl}
                            topRight={!flipped ? renderTools(backFirst && showingBack) : null}
                          />
                        }
                        back={
                          <FaceContent
                            label={
                              <span className="inline-flex items-center justify-center h-6 font-mono text-xs uppercase tracking-wider font-semibold text-[var(--text-tertiary)] bg-[var(--surface-subtle)] px-2.5 rounded-md border border-[var(--border-subtle)] leading-none">
                                {backFirst ? 'Term' : 'Definition'}
                              </span>
                            }
                            text={backText}
                            isAnswer={!backFirst}
                            imageUrl={card.answerImageUrl || card.imageUrl || card.questionImageUrl}
                            topRight={flipped ? renderTools(!backFirst && showingBack) : null}
                          />
                        }
                      />
                    </motion.div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            {/* Navigation + Single Unified Progress Scrubber directly below card */}
            <div
                className="shrink-0 w-full max-w-full flex flex-col items-center gap-1.5 sm:gap-3 pt-1 sm:pt-3 pb-2 sm:pb-4 px-2 sm:px-3 overflow-x-hidden mt-1 sm:mt-4"
                style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 0.375rem)' }}
              >
                {/* Optional Self-Grading Buttons (Hidden before flip; hotkeys 1 / 2-4 / K work anytime) */}
                <div className="flex items-center justify-center gap-2 sm:gap-3 pb-0.5 sm:pb-1 h-10 sm:h-12 min-h-[40px] sm:min-h-[48px] shrink-0">
                  {flipped && card && (
                    <>
                      <button
                        type="button"
                        data-testid="casual-review-again-btn"
                        onClick={handleMarkReviewAgain}
                        className="apple-press inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 shadow-xs hover:bg-amber-500/25 active:scale-95 transition-all cursor-pointer min-h-[38px] sm:min-h-[44px]"
                      >
                        <span>Review again</span>
                        <span className="hidden sm:inline-flex kbd text-[10px]">1</span>
                      </button>
                      <button
                        type="button"
                        data-testid="casual-know-btn"
                        onClick={handleMarkKnow}
                        className="apple-press inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 sm:px-5 py-1.5 sm:py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 shadow-xs hover:bg-emerald-500/25 active:scale-95 transition-all cursor-pointer min-h-[38px] sm:min-h-[44px]"
                      >
                        <span>Know</span>
                        <span className="hidden sm:inline-flex kbd text-[10px]">2</span>
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-center w-full max-w-[min(100%,24rem)] px-2 gap-3 sm:gap-4">
                  <button
                    className="btn-secondary !h-10 !w-10 sm:!h-11 sm:!w-11 !rounded-full !p-0 border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] shadow-card transition-all active:scale-95 disabled:opacity-30 disabled:pointer-events-none shrink-0 cursor-pointer"
                    onClick={() => go(-1)}
                    disabled={!endless && index === 0}
                    aria-label="Previous card"
                  >
                    <ChevronLeft className="h-4 w-4 sm:h-5 sm:w-5" />
                  </button>
                  <button
                    type="button"
                    data-testid="casual-undo-btn"
                    onClick={handleUndo}
                    disabled={!canUndo}
                    title={canUndo ? 'Undo last Know / Review again (Z)' : 'Nothing to undo'}
                    aria-label="Undo last action"
                    className="btn-secondary !h-10 !w-10 sm:!h-11 sm:!w-11 !rounded-full !p-0 border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] shadow-card transition-all active:scale-95 disabled:opacity-30 disabled:pointer-events-none shrink-0 cursor-pointer"
                  >
                    <Undo2 className="h-4 w-4" />
                  </button>
                  <button
                    className="btn-secondary !h-10 !w-10 sm:!h-11 sm:!w-11 !rounded-full !p-0 border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] shadow-card transition-all active:scale-95 disabled:opacity-30 disabled:pointer-events-none shrink-0 cursor-pointer"
                    onClick={() => go(1)}
                    disabled={!endless && finished}
                    aria-label="Next card"
                  >
                    <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5" />
                  </button>
                </div>

                {/* Single Unified Interactive Wheel Progress Scrubber with numeric position */}
                <div className="w-full max-w-[440px] max-w-[calc(100vw-2rem)] overflow-x-auto no-scrollbar py-1 px-2 flex items-center [justify-content:safe_center] gap-2.5 mx-auto">
                  <div
                    role="slider"
                    aria-label="Jump to card"
                    aria-valuemin={1}
                    aria-valuemax={total}
                    aria-valuenow={Math.min(index + 1, total)}
                    tabIndex={0}
                    onClick={handleScrubberChange}
                    onPointerDown={(e) => {
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore in environments without capture
                      }
                      handleScrubberChange(e);
                    }}
                    onPointerMove={(e) => {
                      if (e.buttons === 1) {
                        handleScrubberChange(e);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight') {
                        e.preventDefault();
                        go(1);
                      } else if (e.key === 'ArrowLeft') {
                        e.preventDefault();
                        go(-1);
                      }
                    }}
                    className="flex-1 h-2 rounded-full bg-[var(--bg-inset)] border border-[var(--border-subtle)] relative cursor-pointer overflow-hidden shadow-inner select-none focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  >
                    <div
                      className="h-full bg-gradient-to-r from-[var(--accent)] to-[var(--accent-glow,var(--accent))] shadow-[0_0_8px_var(--accent-glow)] rounded-full"
                      style={{
                        width: `${total ? (Math.min(index + 1, total) / total) * 100 : 0}%`,
                        transition: 'width 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>
                  <span
                    data-testid="flashcard-slider-position"
                    className="text-xs font-mono font-medium text-[var(--text-secondary)] tabular-nums shrink-0 select-none whitespace-nowrap"
                  >
                    {Math.min(index + 1, total)} / {total}
                  </span>
                </div>

                <p className="hidden text-xs text-[var(--text-secondary)] sm:flex items-center gap-1.5 font-mono">
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-white/10 dark:bg-white/15 text-[var(--text-primary)] border border-white/20 shadow-xs">Space</span>
                  <span className="text-[var(--text-tertiary)]">flip ·</span>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-white/10 dark:bg-white/15 text-[var(--text-primary)] border border-white/20 shadow-xs">←</span>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-white/10 dark:bg-white/15 text-[var(--text-primary)] border border-white/20 shadow-xs">→</span>
                  <span className="text-[var(--text-tertiary)]">navigate ·</span>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-white/10 dark:bg-white/15 text-[var(--text-primary)] border border-white/20 shadow-xs">S</span>
                  <span className="text-[var(--text-tertiary)]">star ·</span>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-white/10 dark:bg-white/15 text-[var(--text-primary)] border border-white/20 shadow-xs">T</span>
                  <span className="text-[var(--text-tertiary)]">speak · swipe on touch</span>
                </p>
              </div>
            </>
          )
        )}
      </div>

      <EditCardModal
        open={editing}
        card={card ?? null}
        onClose={() => setEditing(false)}
        onSave={(patch) => {
          if (card) {
            store.updateCard(resolveCardDeckId(card.id), card.id, patch);
            if (patch.hidden) {
              setHiddenDismissedId(card.id);
              setFlipped(false);
            }
          }
          setEditing(false);
          toast.push('Card updated');
        }}
        onOpenEditor={onOpenCardInEditor}
      />

      <GeminiExplainModal
        open={geminiModalOpen}
        onClose={() => setGeminiModalOpen(false)}
        card={card ?? null}
        deck={deck}
        folderName={parentFolder?.name}
      />
    </div>
  );
}

function ToggleChip({ active, onClick, icon, label, hint }: { active: boolean; onClick: () => void; icon: ReactNode; label: string; hint?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={hint ? `${label} (${hint})` : label}
      title={hint ? `${label} (${hint})` : label}
      className={cx(
        'group relative inline-flex h-7 w-7 sm:h-8 sm:w-auto items-center justify-center rounded-full border text-xs font-medium leading-none transition-all duration-200 ease-out active:scale-95 cursor-pointer shrink-0 overflow-hidden',
        'sm:px-2 sm:hover:px-3 sm:focus-visible:px-3',
        active
          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
          : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--text-secondary)]/30 hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]',
      )}
    >
      <span className="shrink-0 flex items-center justify-center">{icon}</span>
      <span className="hidden sm:flex max-w-0 opacity-0 overflow-hidden whitespace-nowrap transition-all duration-200 ease-out sm:group-hover:max-w-[160px] sm:group-hover:opacity-100 sm:group-hover:ml-1.5 sm:group-focus-visible:max-w-[160px] sm:group-focus-visible:opacity-100 sm:group-focus-visible:ml-1.5 items-center gap-1 pointer-events-none">
        <span>{label}</span>
        {hint && (
          <span className="kbd text-[10px] !py-0 !px-1 shrink-0 font-mono">
            {hint}
          </span>
        )}
      </span>
    </button>
  );
}
