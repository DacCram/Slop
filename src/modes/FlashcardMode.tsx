import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { ArrowLeft, ArrowLeftRight, ChevronLeft, ChevronRight, PartyPopper, Pencil, Repeat, RotateCcw, Shuffle, Sparkles, Star, Volume2, VolumeX } from 'lucide-react';
import type { Deck, StudyMode } from '../types';
import { readSetting, writeSetting } from '../lib/repo';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { useHotkeys } from '../hooks/useHotkeys';
import { FaceContent, FlipCard } from '../components/FlipCard';
import { EditCardModal } from '../components/EditCardModal';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { speak, stopSpeaking, ttsSupported } from '../lib/tts';
import { clamp, cx, mulberry32, shuffle } from '../lib/util';
import { toggleKeyTermHighlight } from '../components/FormattedCardText';
import { StudyModeSwitcher } from '../components/StudyModeSwitcher';

interface FlashcardModeProps {
  deck: Deck;
  sessionLimit?: number;
  onSwitchMode?: (m: StudyMode | 'library') => void;
  onOpenCardInEditor?: (cardId: string) => void;
  initialCardId?: string | null;
  focusNonce?: number;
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

export function getNextCardIndex(currentIndex: number, delta: number, total: number, endless = false): number {
  if (total === 0) return 0;
  if (endless) {
    return (currentIndex + delta + total) % total;
  }
  return clamp(currentIndex + delta, 0, total);
}

export function FlashcardMode({
  deck,
  sessionLimit,
  onSwitchMode,
  onOpenCardInEditor,
  initialCardId,
  focusNonce,
}: FlashcardModeProps) {
  const store = useStore();
  const toast = useToast();
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [direction, setDirection] = useState(1);
  const [shuffleSeed, setShuffleSeed] = useState<number | null>(null);
  const [starredOnly, setStarredOnly] = useState(false);
  const [backFirst, setBackFirst] = useState(false);
  const [endless, setEndless] = useState<boolean>(() => readSetting('recall.casual.endless') === 'true');
  const [speaking, setSpeaking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );
  const dragged = useRef(false);
  const dragRafRef = useRef<number | null>(null);
  const cardArcRef = useRef<HTMLDivElement | null>(null);
  const dragX = useMotionValue(0);
  const dragY = useTransform(dragX, (x) => Math.abs(x) * 0.12);
  const dragRotate = useTransform(dragX, (x) => x * 0.035);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const handleChange = () => setIsMobileViewport(mq.matches);
    handleChange();
    if (mq.addEventListener) {
      mq.addEventListener('change', handleChange);
      return () => mq.removeEventListener('change', handleChange);
    }
  }, []);

  const parentFolder = deck.folderId ? store.folders.find((f) => f.id === deck.folderId) : null;
  const starredCount = useMemo(() => deck.cards.filter((c) => c.starred).length, [deck.cards]);

  const order = useMemo(() => {
    let base = deck.cards.filter((c) => (!starredOnly || c.starred) && (!c.hidden || c.id === initialCardId));
    if (sessionLimit && sessionLimit > 0) {
      base = base.slice(0, sessionLimit);
    }
    return shuffleSeed === null ? base : shuffle(base, mulberry32(shuffleSeed));
  }, [deck.cards, starredOnly, shuffleSeed, sessionLimit, initialCardId]);

  const total = order.length;
  const finished = total > 0 && index >= total;
  const card = !finished ? order[clamp(index, 0, Math.max(0, total - 1))] : undefined;

  // Keep index valid when the list shrinks (e.g. unstarring in starred-only view).
  useEffect(() => {
    if (index > total) setIndex(total);
  }, [index, total]);

  // Jump to specific card when requested (e.g. from global search)
  useEffect(() => {
    if (!initialCardId) return;
    const targetIdx = order.findIndex((c) => c.id === initialCardId);
    if (targetIdx !== -1) {
      setIndex(targetIdx);
      setFlipped(false);
    } else {
      // If card was not in order due to starredOnly filter or shuffle, reset filter
      const deckIdx = deck.cards.findIndex((c) => c.id === initialCardId);
      if (deckIdx !== -1) {
        if (starredOnly) setStarredOnly(false);
        if (shuffleSeed !== null) setShuffleSeed(null);
        setIndex(deckIdx);
        setFlipped(false);
      }
    }
  }, [initialCardId, focusNonce, order, deck.cards, starredOnly, shuffleSeed]);

  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevDocOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevDocOverflow;
      if (dragRafRef.current !== null) cancelAnimationFrame(dragRafRef.current);
      stopSpeaking();
    };
  }, []);

  const go = useCallback(
    (delta: number) => {
      if (total === 0) return;
      setDirection(delta);
      setFlipped(false);
      setIndex((i) => getNextCardIndex(i, delta, total, endless));
      stopSpeaking();
      setSpeaking(false);
    },
    [total, endless],
  );

  const lastWheelTime = useRef(0);
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const now = performance.now();
      if (now - lastWheelTime.current < WHEEL_LOCK_MS) return;
      const absX = Math.abs(e.deltaX);
      const absY = Math.abs(e.deltaY);
      if (absX > 25 || absY > 25) {
        if (absX > absY) {
          if (e.deltaX > 25) {
            lastWheelTime.current = now;
            go(1);
          } else if (e.deltaX < -25) {
            lastWheelTime.current = now;
            go(-1);
          }
        } else {
          if (e.deltaY > 35) {
            lastWheelTime.current = now;
            go(1);
          } else if (e.deltaY < -35) {
            lastWheelTime.current = now;
            go(-1);
          }
        }
      }
    },
    [go],
  );

  const restart = (reshuffle = false) => {
    if (reshuffle) setShuffleSeed(Date.now() >>> 0);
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

  const toggleStar = () => {
    if (card) store.updateCard(deck.id, card.id, { starred: !card.starred });
  };

  const handleToggleHighlight = useCallback(
    (textToToggle: string) => {
      if (!card) return;
      const targetField = (backFirst ? !flipped : flipped) ? 'back' : 'front';
      const currentVal = card[targetField];
      const updatedVal = toggleKeyTermHighlight(currentVal, textToToggle);
      if (updatedVal !== currentVal) {
        store.updateCard(deck.id, card.id, { [targetField]: updatedVal });
        toast.push('Key term updated', { kind: 'success' });
      }
    },
    [card, deck.id, flipped, backFirst, store, toast],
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
      case 'g':
      case 'G':
        e.preventDefault();
        if (showingBack) explainWithGemini();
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
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all active:scale-95 text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] border border-[var(--border-subtle)]"
            onClick={(e) => {
              e.stopPropagation();
              explainWithGemini();
            }}
            aria-label="Explain with Gemini (G)"
            title="Explain with Gemini (G)"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span className="hidden sm:inline">Explain with Gemini</span>
            <span className="sm:hidden">Explain</span>
            <span className="kbd !border-[var(--border-subtle)] !bg-[var(--surface-card)] !text-[var(--text-secondary)] !text-[10px] !px-1 !py-0 font-bold ml-0.5">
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

  const shownIndex = Math.min(index, total - 1);
  const pct = total ? ((finished ? total : index + 1) / total) * 100 : 0;

  return (
    <div
      className="relative w-full h-full max-h-dvh overflow-x-hidden overflow-y-hidden overscroll-none flex flex-col justify-between bg-[var(--bg-base)] box-border"
      style={{ height: 'var(--visual-viewport-height, 100%)', overscrollBehavior: 'none', touchAction: 'pan-y' }}
      onWheel={handleWheel}
    >
      {/* 1. Top Session Bar (Pinned to Top) */}
      <header
        className="relative w-full shrink-0 border-b border-[var(--border-subtle)] px-4 sm:px-6 py-2 flex items-center justify-between gap-3 bg-[var(--surface-card)]/80 backdrop-blur-md z-10 min-h-[48px]"
        style={{ paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)', paddingBottom: '0.5rem' }}
      >
        {/* Sleek 2px Animated Progress Line */}
        <div className="absolute top-0 left-0 right-0 h-[2px] w-full overflow-hidden bg-[var(--surface-subtle)]">
          <motion.div
            className="h-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent-glow)]"
            initial={false}
            animate={{ width: `${pct}%` }}
            transition={{ type: 'spring', stiffness: 140, damping: 22 }}
          />
        </div>

        {/* Left: Exit breadcrumb */}
        {onSwitchMode && (
          <button
            onClick={() => onSwitchMode('library')}
            className="group inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition duration-150 cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
            <span className="hidden sm:inline">Exit to Library</span>
            <span className="sm:hidden">Library</span>
          </button>
        )}

        {/* Center: Toolbar chips & StudyModeSwitcher */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 -my-1">
          {onSwitchMode && (
            <>
              <StudyModeSwitcher
                currentMode="flashcards"
                onSelectMode={(m) => onSwitchMode(m === 'edit' ? 'browse' : m)}
                compact
              />
              <div className="hidden sm:block h-3.5 w-px bg-[var(--border-subtle)] shrink-0" aria-hidden="true" />
            </>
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
            label={endless ? 'Endless wheel' : 'Endless off'}
          />
        </div>

        {/* Right: Edit Set & Deck Name */}
        <div className="flex items-center justify-end gap-2 shrink-0">
          {onSwitchMode && (
            <button
              onClick={() => onSwitchMode('browse')}
              className="group inline-flex h-8 px-3 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-secondary)] shadow-xs hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] transition cursor-pointer"
              title="Open Deck Editor & Batch Sync"
            >
              <Pencil className="h-3 w-3 text-[var(--accent)] transition-transform group-hover:scale-110" />
              <span className="hidden sm:inline">Edit Set</span>
            </button>
          )}
          <span className="text-xs font-medium text-[var(--text-tertiary)] truncate max-w-[120px] sm:max-w-[160px]" title={deck.name}>
            {deck.name}
          </span>
        </div>
      </header>

      {/* 2. Centered Study Stage (Vertically & Horizontally) */}
      <div
        className="study-stage-aurora flex-1 min-h-0 w-full px-3 py-1.5 sm:px-6 sm:py-3 max-sm:py-1 max-sm:px-3 flex flex-col justify-between md:justify-center items-center md:gap-4 overflow-hidden box-border"
        style={{ overscrollBehavior: 'none' }}
        onWheel={handleWheel}
      >
        {total === 0 ? (
          <div className="panel w-full max-w-xl px-6 py-16 text-center text-sm font-medium text-[var(--text-secondary)]">No cards to show.</div>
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
              {starredCount > 0 && !starredOnly && (
                <button
                  className="btn-secondary"
                  onClick={() => {
                    setStarredOnly(true);
                    restart(false);
                  }}
                >
                  <Star className="h-4 w-4" /> Study {starredCount} starred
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
              <div className="w-full max-w-[780px] sm:min-h-[420px] sm:h-[min(480px,58vh)] max-sm:w-full max-sm:flex-1 max-sm:h-full max-sm:min-h-0 max-sm:max-h-full mx-auto flex flex-col items-center justify-center overflow-visible box-border">
                {/* Stage layout invariant: md:max-w-2xl md:h-[420px] lg:h-[460px] md:max-h-[520px] */}
                {/* Centered 3D Flashcard Wheel Stage with 1400px Perspective */}
              <div
                className="relative w-full max-w-full h-full max-h-full flex-1 min-h-0 flex items-center justify-center overflow-visible"
                style={{ touchAction: 'none', overscrollBehavior: 'none', perspective: '1400px', transformStyle: 'preserve-3d' }}
              >
                {/* Left Wheel Peek Card (currentIndex - 1) - Desktop only to avoid mobile VDOM/backdrop-filter overhead */}
                {!isMobileViewport && index > 0 && !finished && order[index - 1] && (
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
                        <span className="font-mono text-xs text-[var(--text-tertiary)]">Card {index} of {total}</span>
                      </div>
                      <div className="my-auto text-center font-serif text-lg text-[var(--text-secondary)] line-clamp-4 px-4 select-none">
                        {backFirst ? order[index - 1].back : order[index - 1].front}
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-tertiary)]">
                        <span>Click to spin back</span>
                        <span>←</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Right Wheel Peek Card (currentIndex + 1) - Desktop only to avoid mobile VDOM/backdrop-filter overhead */}
                {!isMobileViewport && index < total - 1 && !finished && order[index + 1] && (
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
                        <span className="font-mono text-xs text-[var(--text-tertiary)]">Card {index + 2} of {total}</span>
                      </div>
                      <div className="my-auto text-center font-serif text-lg text-[var(--text-secondary)] line-clamp-4 px-4 select-none">
                        {backFirst ? order[index + 1].back : order[index + 1].front}
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-tertiary)]">
                        <span>→</span>
                        <span>Click to spin next</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Center Active Card with True 3D Circular Arc Motion */}
                <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                  <motion.div
                    key={card.id + (backFirst ? '-b' : '-f')}
                    custom={direction}
                    variants={{
                      enter: (d: number) =>
                        isMobileViewport
                          ? {
                              x: d * 210,
                              y: 12,
                              scale: 0.94,
                              rotateZ: d * 4,
                              opacity: 0,
                            }
                          : {
                              x: d * 340,
                              y: 42,
                              z: -160,
                              scale: 0.82,
                              rotateZ: d * 10,
                              rotateY: -d * 18,
                              opacity: 0,
                            },
                      center: {
                        x: 0,
                        y: 0,
                        z: 0,
                        scale: 1,
                        rotateZ: 0,
                        rotateY: 0,
                        opacity: 1,
                        transition: {
                          duration: isMobileViewport ? 0.14 : 0.18,
                          ease: [0.22, 1, 0.36, 1],
                        },
                      },
                      exit: (d: number) =>
                        isMobileViewport
                          ? {
                              x: -d * 210,
                              y: 12,
                              scale: 0.94,
                              rotateZ: -d * 4,
                              opacity: 0,
                              pointerEvents: 'none' as const,
                              transition: {
                                duration: 0.13,
                                ease: [0.22, 1, 0.36, 1],
                              },
                            }
                          : {
                              x: -d * 340,
                              y: 42,
                              z: -160,
                              scale: 0.82,
                              rotateZ: -d * 10,
                              rotateY: d * 18,
                              opacity: 0,
                              pointerEvents: 'none' as const,
                              transition: {
                                duration: 0.18,
                                ease: [0.22, 1, 0.36, 1],
                              },
                            },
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
                      const offsetX = info.offset.x;
                      if (!isMobileViewport) {
                        dragX.set(offsetX);
                      } else if (cardArcRef.current) {
                        if (dragRafRef.current !== null) cancelAnimationFrame(dragRafRef.current);
                        dragRafRef.current = requestAnimationFrame(() => {
                          if (!cardArcRef.current) return;
                          const liftY = Math.abs(offsetX) * 0.08;
                          const rotDeg = offsetX * 0.028;
                          cardArcRef.current.style.transform = `translate3d(0px, ${liftY.toFixed(1)}px, 0px) rotateZ(${rotDeg.toFixed(2)}deg)`;
                        });
                      }
                    }}
                    onDragEnd={(_, info) => {
                      setTimeout(() => (dragged.current = false), 80);
                      dragX.set(0);
                      if (dragRafRef.current !== null) {
                        cancelAnimationFrame(dragRafRef.current);
                        dragRafRef.current = null;
                      }
                      if (cardArcRef.current) {
                        cardArcRef.current.style.transform = 'translate3d(0px, 0px, 0px) rotateZ(0deg)';
                      }
                      const delta = getSwipeNavigation(info.offset.x, SWIPE_THRESHOLD_PX);
                      if (delta !== 0) go(delta);
                    }}
                    className="relative z-10 w-full max-w-full h-full max-h-full flex flex-col justify-center will-change-transform transform-gpu"
                    data-swipeable-card="true"
                    style={{ touchAction: 'none', willChange: 'transform', backfaceVisibility: 'hidden' }}
                  >
                    <motion.div
                      ref={cardArcRef}
                      style={
                        isMobileViewport
                          ? { willChange: 'transform', backfaceVisibility: 'hidden' }
                          : { y: dragY, rotateZ: dragRotate, willChange: 'transform', backfaceVisibility: 'hidden' }
                      }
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
                              <span className="font-mono text-xs uppercase tracking-wider font-semibold text-[var(--text-tertiary)] bg-[var(--surface-subtle)] px-2.5 py-1 rounded-md border border-[var(--border-subtle)]">
                                {backFirst ? 'Definition' : 'Term'}
                              </span>
                            }
                            text={frontText}
                            isAnswer={backFirst}
                            imageUrl={card.imageUrl}
                            topRight={renderTools(backFirst && showingBack)}
                          />
                        }
                        back={
                          <FaceContent
                            label={
                              <span className="font-mono text-xs uppercase tracking-wider font-semibold text-[var(--text-tertiary)] bg-[var(--surface-subtle)] px-2.5 py-1 rounded-md border border-[var(--border-subtle)]">
                                {backFirst ? 'Term' : 'Definition'}
                              </span>
                            }
                            text={backText}
                            isAnswer={!backFirst}
                            imageUrl={card.answerImageUrl || card.imageUrl || card.questionImageUrl}
                            topRight={renderTools(!backFirst && showingBack)}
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
                className="shrink-0 w-full max-w-full flex flex-col items-center gap-2 sm:gap-3 pt-3 pb-3 sm:pb-4 px-3 overflow-x-hidden mt-2 sm:mt-4"
                style={{ paddingBottom: 'calc(var(--safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.75rem)' }}
              >
                <div className="flex items-center justify-between sm:justify-center w-full max-w-[min(100%,24rem)] px-2 gap-3 sm:gap-4">
                  <button
                    className="btn-secondary !h-10 !w-10 sm:!h-11 sm:!w-11 !rounded-full !p-0 border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] shadow-card transition-all active:scale-95 disabled:opacity-30 disabled:pointer-events-none shrink-0 cursor-pointer"
                    onClick={() => go(-1)}
                    disabled={index === 0}
                    aria-label="Previous card"
                  >
                    <ChevronLeft className="h-4 w-4 sm:h-5 sm:w-5" />
                  </button>
                  <span className="flex-1 text-center font-mono text-xs sm:text-sm font-semibold tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                    {finished ? `${total} of ${total} (100% progress)` : `Card ${shownIndex + 1} of ${total} (${Math.round(pct)}% progress)`}
                  </span>
                  <button
                    className="btn-secondary !h-10 !w-10 sm:!h-11 sm:!w-11 !rounded-full !p-0 border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] shadow-card transition-all active:scale-95 disabled:opacity-30 disabled:pointer-events-none shrink-0 cursor-pointer"
                    onClick={() => go(1)}
                    disabled={finished}
                    aria-label="Next card"
                  >
                    <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5" />
                  </button>
                </div>

                {/* Single Unified Interactive Wheel Progress Scrubber */}
                <div className="w-full max-w-[440px] max-w-[calc(100vw-2rem)] overflow-x-auto no-scrollbar py-1 px-2 flex justify-center mx-auto">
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
                    className="w-full h-2 rounded-full bg-[var(--bg-inset)] border border-[var(--border-subtle)] relative cursor-pointer overflow-hidden shadow-inner select-none focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  >
                    <div
                      className="h-full bg-gradient-to-r from-[var(--accent)] to-[var(--accent-glow,var(--accent))] shadow-[0_0_8px_var(--accent-glow)] rounded-full"
                      style={{
                        width: `${total ? (Math.min(index + 1, total) / total) * 100 : 0}%`,
                        transition: 'width 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>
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
          if (card) store.updateCard(deck.id, card.id, patch);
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
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        'inline-flex h-8 px-3 items-center gap-1.5 rounded-full border text-xs font-medium leading-none transition active:scale-95 cursor-pointer shrink-0',
        active
          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
          : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--text-secondary)]/30 hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]',
      )}
    >
      {icon}
      {label}
      {hint && <span className="kbd hidden !py-0 !text-[10px] sm:inline-flex">{hint}</span>}
    </button>
  );
}
