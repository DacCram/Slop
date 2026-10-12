import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  Clock,
  Eye,
  Layers,
  Library,
  LayoutGrid,
  Pencil,
  Plus,
  PartyPopper,
  RotateCcw,
  Sparkles,
  Star,
  Target,
  Timer,
  Undo2,
  Volume2,
} from 'lucide-react';
import type { Deck, Rating, StudyMode } from '../types';
import { useStore, type UndoToken } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { useHotkeys } from '../hooks/useHotkeys';
import { FaceContent, FlipCard } from '../components/FlipCard';
import { EditCardModal } from '../components/EditCardModal';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { Confetti } from '../components/Confetti';
import { isReviewDue, limitsLeft, nextDueAt, previewLabels, type CardFilter, RATING_LABELS } from '../lib/sm2';
import { getDeckCounts, pickNextDeckCard } from '../lib/counts';
import { formatDuration, formatUntil, srsToday } from '../lib/date';
import { speak, ttsSupported } from '../lib/tts';
import { cx } from '../lib/util';
import { resolveSwipeRating } from '../lib/srsSwipe';

interface Session {
  start: number;
  reviewed: number;
  counts: Record<Rating, number>;
}

const newSession = (): Session => ({ start: Date.now(), reviewed: 0, counts: { 1: 0, 2: 0, 3: 0, 4: 0 } });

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

interface ReviewModeProps {
  deck: Deck;
  sessionLimit?: number;
  onSwitchMode: (m: StudyMode | 'library') => void;
  onOpenCardInEditor?: (cardId: string) => void;
}

export function ReviewMode({ deck, sessionLimit, onSwitchMode, onOpenCardInEditor }: ReviewModeProps) {
  const store = useStore();
  const toast = useToast();
  const [now, setNow] = useState(() => Date.now());

  const parentFolder = deck.folderId ? store.folders.find((f) => f.id === deck.folderId) : undefined;
  const allDecksInFolder = parentFolder ? store.decks.filter((d) => d.folderId === parentFolder.id) : undefined;

  // Construct allowed session cards slice if limit is specified
  const sessionCardIds = useMemo(() => {
    if (!sessionLimit) return null;
    const today = srsToday(now);
    const visibleCards = deck.cards.filter((c) => !c.hidden);
    const dueReviews = visibleCards.filter((c) => isReviewDue(c, today) || c.state === 'learning');
    const newCards = visibleCards.filter((c) => c.state === 'new');
    const queue: string[] = [];

    // 1. All cards where dueDate <= today (or learning)
    for (const c of dueReviews) {
      if (queue.length < sessionLimit) queue.push(c.id);
    }
    // 2. Then new cards up to selected limit
    for (const c of newCards) {
      if (queue.length < sessionLimit) queue.push(c.id);
    }
    // If still room, fill with other cards
    if (queue.length < sessionLimit) {
      for (const c of visibleCards) {
        if (queue.length < sessionLimit && !queue.includes(c.id)) queue.push(c.id);
      }
    }
    return new Set(queue);
  }, [deck.cards, sessionLimit, now]);

  const activeDeckSlice = useMemo(() => {
    const visibleCards = deck.cards.filter((c) => !c.hidden);
    if (!sessionCardIds) return { ...deck, cards: visibleCards };
    return {
      ...deck,
      cards: visibleCards.filter((c) => sessionCardIds.has(c.id)),
    };
  }, [deck, sessionCardIds]);

  const [cardFilter, setCardFilter] = useState<CardFilter>('all');
  const [session, setSession] = useState<Session>(newSession);
  const [currentId, setCurrentId] = useState<string | null>(() =>
    pickNextDeckCard(activeDeckSlice, { folder: parentFolder, allDecksInFolder, now: Date.now(), filter: 'all' })?.id ?? null,
  );
  const [revealed, setRevealed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const undoStack = useRef<{ token: UndoToken; rating: Rating }[]>([]);
  const [shownAt, setShownAt] = useState(0);
  const isDragging = useRef(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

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

  // Pick a card if current vanished or something became due, respecting session limit and card filter
  useEffect(() => {
    if (sessionLimit && session.reviewed >= sessionLimit) {
      if (currentId) setCurrentId(null);
      return;
    }
    if (current || editing) return;
    const next = pickNextDeckCard(activeDeckSlice, { folder: parentFolder, allDecksInFolder, now, filter: cardFilter });
    if (next) {
      setCurrentId(next.id);
      setRevealed(false);
      setShownAt((n) => n + 1);
    } else if (currentId) {
      setCurrentId(null);
    }
  }, [current, currentId, activeDeckSlice, parentFolder, allDecksInFolder, now, editing, sessionLimit, session.reviewed, cardFilter]);

  const counts = useMemo(
    () => getDeckCounts(activeDeckSlice, { folder: parentFolder, allDecksInFolder, now }),
    [activeDeckSlice, parentFolder, allDecksInFolder, now],
  );
  const learnedCount = counts.learning + counts.review;
  const allTotal = counts.new + learnedCount;
  const labels = useMemo(() => (current && revealed ? previewLabels(current, Date.now()) : null), [current, revealed]);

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

      if (sessionLimit && nextReviewed >= sessionLimit) {
        setCurrentId(null);
        setRevealed(false);
        setNow(t);
        return;
      }

      const nextDeckSlice = sessionCardIds
        ? { ...res.deck, cards: res.deck.cards.filter((c) => sessionCardIds.has(c.id)) }
        : res.deck;

      const next = pickNextDeckCard(nextDeckSlice, {
        folder: parentFolder,
        allDecksInFolder,
        now: t,
        avoidCardId: current.id,
        filter: cardFilter,
      });
      setCurrentId(next?.id ?? null);
      setRevealed(false);
      setShownAt((n) => n + 1);
      setNow(t);
    },
    [current, revealed, store, deck.id, parentFolder, allDecksInFolder, sessionLimit, session.reviewed, sessionCardIds, cardFilter],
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
    setShownAt((n) => n + 1);
    setNow(Date.now());
    toast.push(`Undid “${RATING_LABELS[last.rating]}”`, { kind: 'info' });
  }, [store, toast]);

  const toggleStar = useCallback(() => {
    if (current) store.updateCard(deck.id, current.id, { starred: !current.starred });
  }, [current, store, deck.id]);

  const readAloud = useCallback(() => {
    if (current) speak(revealed ? current.back : current.front);
  }, [current, revealed]);

  const exitLabel = parentFolder ? parentFolder.name : 'Library';

  const explainWithGemini = useCallback(() => {
    if (!current) return;
    setGeminiModalOpen(true);
  }, [current]);

  useHotkeys((e) => {
    const k = e.key;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if ((k === 'u' || k === 'U') && plain) return undo();
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
      e.preventDefault();
      return undo();
    }
    if (!current) return;
    if (k === ' ' || e.code === 'Space') {
      e.preventDefault();
      setRevealed((r) => !r);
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
  const totalCards = session.reviewed + remaining;
  const currentCardNum = Math.min(session.reviewed + 1, Math.max(1, totalCards));
  const progress = totalCards > 0 ? session.reviewed / totalCards : 1;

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
          onClick={() => onSwitchMode('library')}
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
              {counts.new} New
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
              {counts.learning} Learn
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
              {counts.review} Due
            </button>
          </div>

          <span className="text-xs font-mono font-medium text-slate-500 dark:text-zinc-400 px-2 py-1 rounded-md bg-slate-100/60 dark:bg-zinc-900/40 border border-slate-200/80 dark:border-white/[0.06]">
            Card {currentCardNum} of {totalCards}
          </span>
        </div>

        {/* Right: Edit Set & Deck Name */}
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => onSwitchMode('browse')}
            className="group inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white/70 px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-xs hover:border-slate-300 dark:border-white/[0.08] dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800 transition cursor-pointer"
            title="Open Deck Editor & Batch Sync"
          >
            <Pencil className="h-3 w-3 text-[var(--accent-primary)] transition-transform group-hover:scale-110" />
            <span>Edit Set</span>
          </button>
          <span className="text-xs font-medium text-slate-400 dark:text-zinc-500 truncate max-w-[120px]" title={deck.name}>
            {deck.name}
          </span>
        </div>
      </header>

      {/* Dedicated Cards Filter Bar */}
      <div className="w-full shrink-0 border-b border-slate-200/80 dark:border-white/[0.08] bg-slate-100/60 dark:bg-zinc-950/40 px-4 sm:px-8 py-2 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-1.5">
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
                {allTotal}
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
                {learnedCount}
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
                {counts.new}
              </span>
            </button>
          </div>
        </div>

        {cardFilter !== 'all' && (
          <button
            type="button"
            onClick={() => setCardFilter('all')}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200 flex items-center gap-1 shrink-0 transition cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Show All Cards</span>
          </button>
        )}
      </div>

      {/* 2. Centered Study Stage (Vertically & Horizontally) */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-6 sm:py-8 overflow-y-auto scrollbar-thin">
        {current ? (
          <div className="w-full max-w-3xl flex flex-col items-center gap-6">
            {/* Centered 3D Flashcard Canvas */}
            <AnimatePresence mode="wait">
              <motion.div
                key={`${current.id}-${shownAt}`}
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

                  if (!revealed) {
                    if (info.offset.y < -50 || Math.abs(info.offset.x) > 60) {
                      reveal();
                    }
                  } else {
                    const rating = resolveSwipeRating(info.offset.x, info.offset.y);
                    if (rating) {
                      rate(rating);
                    }
                  }
                }}
              >
                {/* Visual gesture feedback overlay when swiping a revealed card */}
                {revealed && (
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
                  flipped={revealed}
                  onFlip={() => {
                    if (!isDragging.current) setRevealed((r) => !r);
                  }}
                  front={
                    <FaceContent
                      label={
                        <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wider uppercase', STATE_BADGE[current.state])}>
                          {STATE_LABEL[current.state]}
                        </span>
                      }
                      topRight={
                        <CardTools
                          starred={!!current.starred}
                          onStar={toggleStar}
                          onSpeak={readAloud}
                          onEdit={() => setEditing(true)}
                        />
                      }
                      text={current.front}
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
                          starred={!!current.starred}
                          onStar={toggleStar}
                          onSpeak={readAloud}
                          onEdit={() => setEditing(true)}
                          onGemini={revealed ? explainWithGemini : undefined}
                        />
                      }
                      top={
                        <p className="line-clamp-2 text-center text-xs font-medium text-slate-500 dark:text-zinc-400 border-b border-slate-200 dark:border-white/[0.06] pb-2 px-6">
                          {current.front}
                        </p>
                      }
                      text={current.back}
                      isAnswer={true}
                      footer={
                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 dark:text-zinc-500 px-2">
                          <span>Ease {Math.round(current.easeFactor * 100)}%</span>
                          <span>Interval: {current.interval}d</span>
                          <span>Reps: {current.reps}</span>
                        </div>
                      }
                    />
                  }
                />
              </motion.div>
            </AnimatePresence>

            {/* Docked Action Bar: directly below the flashcard (thumb-reachable on mobile) */}
            <div className="w-full max-w-3xl px-2 sticky bottom-0 z-20 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 bg-[var(--bg-app)]/90 backdrop-blur-md sm:bg-transparent sm:backdrop-blur-none transition-colors">
              <AnimatePresence mode="wait">
                {!revealed ? (
                  <motion.div
                    key="unrevealed"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.15 }}
                    className="flex items-center gap-3"
                  >
                    {undoStack.current.length > 0 && (
                      <button
                        className="btn-ghost !h-12 !w-12 shrink-0 !rounded-xl !p-0 border border-slate-200 dark:border-white/15 bg-white/50 dark:bg-white/[0.04] hover:bg-white dark:hover:bg-white/10 hover:border-slate-300 dark:hover:border-white/25 flex items-center justify-center text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100 transition-colors touch-manipulation"
                        onClick={undo}
                        title="Undo last rating (U)"
                        aria-label="Undo last rating"
                      >
                        <Undo2 className="h-4 w-4" />
                      </button>
                    )}

                    <button
                      className="btn-primary flex-1 min-h-[48px] !h-12 text-sm sm:text-base font-semibold shadow-lg shadow-[var(--accent-glow)] flex items-center justify-center gap-2 rounded-xl transition-transform active:scale-[0.99] touch-manipulation"
                      onClick={reveal}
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
                    {undoStack.current.length > 0 && (
                      <button
                        className="btn-ghost !h-14 !w-12 shrink-0 !rounded-xl !p-0 border border-slate-200 dark:border-white/15 bg-white/50 dark:bg-white/[0.04] hover:bg-white dark:hover:bg-white/10 hover:border-slate-300 dark:hover:border-white/25 flex items-center justify-center text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100 transition-colors touch-manipulation"
                        onClick={undo}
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
                          onClick={() => rate(r)}
                          className={cx(
                            'group flex flex-col items-center justify-center gap-1 rounded-xl border py-2 px-1 font-semibold transition-all duration-150 active:scale-95 shadow-sm min-h-[48px] touch-manipulation',
                            RATING_STYLES[r].btn,
                            RATING_STYLES[r].hoverRing,
                          )}
                        >
                          <span className={cx('rounded-full px-2 py-0.5 text-[10px] sm:text-[11px] font-bold tabular-nums', RATING_STYLES[r].badge)}>
                            {labels?.[r] ?? (r === 1 ? '1m' : r === 2 ? '5m' : r === 3 ? '1d' : '4d')}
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
        ) : (
          <div className="w-full max-w-3xl">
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
  const correct = total - session.counts[1];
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
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      className="panel relative w-full overflow-hidden px-6 py-10 text-center sm:px-10 border border-slate-200/80 dark:border-white/10"
    >
      {total > 0 && <Confetti />}
      <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 text-white shadow-lg shadow-emerald-500/30">
        <PartyPopper className="h-8 w-8" />
      </div>
      <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
        {cardFilter === 'learned' && counts.new > 0
          ? 'All learned cards recapped!'
          : cardFilter === 'new' && learnedCount > 0
          ? 'All new cards studied!'
          : total > 0
          ? 'Congratulations! Deck complete for now.'
          : 'All caught up!'}
      </h2>
      <p className="mt-2 text-slate-500 dark:text-slate-400">
        {cardFilter === 'learned' && counts.new > 0 ? (
          `You recapped all learned cards. You have ${counts.new} new cards ready to study.`
        ) : cardFilter === 'new' && learnedCount > 0 ? (
          `You completed all new cards. You have ${learnedCount} learned cards due for review.`
        ) : next ? (
          <>
            Next card due <span className="font-semibold text-slate-700 dark:text-slate-200">{formatUntil(next, now)}</span>
            <span className="text-slate-400"> · {new Date(next).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>
          </>
        ) : (
          'No cards are scheduled.'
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
            <div className="flex h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              {([1, 2, 3, 4] as Rating[]).map((r) =>
                session.counts[r] ? (
                  <div
                    key={r}
                    className={cx(
                      r === 1 && 'bg-rose-500',
                      r === 2 && 'bg-amber-500',
                      r === 3 && 'bg-blue-500',
                      r === 4 && 'bg-emerald-500',
                    )}
                    style={{ width: `${(session.counts[r] / total) * 100}%` }}
                  />
                ) : null,
              )}
            </div>
            <div className="mt-2 flex justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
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
          <p className="font-semibold text-[var(--accent-primary)]">Daily limit reached</p>
          <p className="mt-1 text-[var(--text-muted)]">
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
        <button className="btn-secondary" onClick={() => onSwitchMode('flashcards')}>
          <BookOpen className="h-4 w-4" /> Flashcards
        </button>
        <button className="btn-secondary" onClick={() => onSwitchMode('match')}>
          <LayoutGrid className="h-4 w-4" /> Play Match
        </button>
        <button className="btn-secondary" onClick={() => onSwitchMode('library')}>
          <Library className="h-4 w-4" /> All decks
        </button>
        {onUndo && (
          <button className="btn-ghost" onClick={onUndo}>
            <Undo2 className="h-4 w-4" /> Undo last
          </button>
        )}
      </div>
    </motion.div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white/70 p-3 dark:border-white/10 dark:bg-white/[0.03]">
      <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-xl font-extrabold tabular-nums">{value}</div>
    </div>
  );
}
