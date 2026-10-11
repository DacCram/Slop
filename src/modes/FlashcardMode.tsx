import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowLeftRight, ChevronLeft, ChevronRight, PartyPopper, Pencil, RotateCcw, Shuffle, Sparkles, Star, Volume2, VolumeX } from 'lucide-react';
import type { Deck, StudyMode } from '../types';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { useHotkeys } from '../hooks/useHotkeys';
import { FaceContent, FlipCard } from '../components/FlipCard';
import { EditCardModal } from '../components/EditCardModal';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { speak, stopSpeaking, ttsSupported } from '../lib/tts';
import { clamp, cx, mulberry32, shuffle } from '../lib/util';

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
export const TRACK_SLIDER_THRESHOLD = 60;

export function getSwipeNavigation(offsetX: number, threshold = SWIPE_THRESHOLD_PX): number {
  if (offsetX < -threshold) return 1;
  if (offsetX > threshold) return -1;
  return 0;
}

export function getNextCardIndex(currentIndex: number, delta: number, total: number): number {
  if (total === 0) return 0;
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
  const [speaking, setSpeaking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const dragged = useRef(false);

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

  useEffect(() => () => stopSpeaking(), []);

  const go = useCallback(
    (delta: number) => {
      if (total === 0) return;
      setDirection(delta);
      setFlipped(false);
      setIndex((i) => getNextCardIndex(i, delta, total));
      stopSpeaking();
      setSpeaking(false);
    },
    [total],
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

  useHotkeys((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' || e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (card) setFlipped((f) => !f);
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
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all active:scale-95 shadow-xs text-sky-600 hover:text-sky-700 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 dark:text-sky-300 dark:hover:text-sky-200 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 dark:border-sky-400/30"
            onClick={(e) => {
              e.stopPropagation();
              explainWithGemini();
            }}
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
          <button
            className={cx('icon-btn !h-9 !w-9', speaking && '!text-[var(--accent-primary)]')}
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
          className={cx('icon-btn !h-9 !w-9', card.starred && '!text-amber-400')}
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
    <div className="flex-1 flex flex-col h-full w-full overflow-hidden bg-[var(--bg-app)]">
      {/* 1. Top Session Bar (Pinned to Top) */}
      <header className="relative w-full shrink-0 border-b border-slate-200 dark:border-white/[0.06] px-6 sm:px-8 py-3 flex items-center justify-between bg-[var(--bg-surface)]/60 backdrop-blur-md z-10">
        {/* Sleek 2px Animated Progress Line */}
        <div className="absolute top-0 left-0 right-0 h-[2px] w-full overflow-hidden bg-slate-200 dark:bg-white/[0.08]">
          <motion.div
            className="h-full bg-[var(--accent-primary)] shadow-[0_0_8px_var(--accent-glow)]"
            initial={false}
            animate={{ width: `${pct}%` }}
            transition={{ type: 'spring', stiffness: 140, damping: 22 }}
          />
        </div>

        {/* Left: Exit breadcrumb */}
        {onSwitchMode && (
          <button
            onClick={() => onSwitchMode('library')}
            className="group inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition duration-150"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
            <span>Exit to Library</span>
          </button>
        )}

        {/* Center: Toolbar chips */}
        <div className="flex items-center gap-2">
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
        </div>

        {/* Right: Edit Set & Deck Name */}
        <div className="flex items-center justify-end gap-2">
          {onSwitchMode && (
            <button
              onClick={() => onSwitchMode('browse')}
              className="group inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white/70 px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-xs hover:border-slate-300 dark:border-white/[0.08] dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800 transition"
              title="Open Deck Editor & Batch Sync"
            >
              <Pencil className="h-3 w-3 text-[var(--accent-primary)] transition-transform group-hover:scale-110" />
              <span>Edit Set</span>
            </button>
          )}
          <span className="text-xs font-medium text-slate-400 dark:text-zinc-500 truncate max-w-[120px]" title={deck.name}>
            {deck.name}
          </span>
        </div>
      </header>

      {/* 2. Centered Study Stage (Vertically & Horizontally) */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-6 sm:py-8 overflow-y-auto scrollbar-thin">
        {total === 0 ? (
          <div className="panel w-full max-w-xl px-6 py-16 text-center text-slate-500 dark:text-slate-400">No cards to show.</div>
        ) : finished ? (
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="panel w-full max-w-xl px-6 py-14 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--accent-primary)] text-white shadow-md shadow-[var(--accent-glow)]">
              <PartyPopper className="h-8 w-8" />
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight">Nice work! You went through all {total} cards.</h2>
            <p className="mt-2 text-slate-500 dark:text-slate-400">Keep the momentum going.</p>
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
            <div className="w-full max-w-3xl flex flex-col items-center gap-6">
              {/* Centered 3D Flashcard Canvas */}
              <div className="relative w-full flex justify-center">
                <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                  <motion.div
                    key={card.id + (backFirst ? '-b' : '-f')}
                    custom={direction}
                    variants={{
                      enter: (d: number) => ({ x: d > 0 ? 120 : -120, opacity: 0, rotate: d > 0 ? 3 : -3 }),
                      center: { x: 0, opacity: 1, rotate: 0 },
                      exit: (d: number) => ({ x: d > 0 ? -120 : 120, opacity: 0, rotate: d > 0 ? -3 : 3 }),
                    }}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                    drag="x"
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.6}
                    onDragStart={() => {
                      dragged.current = true;
                    }}
                    onDragEnd={(_, info) => {
                      setTimeout(() => (dragged.current = false), 80);
                      const delta = getSwipeNavigation(info.offset.x, SWIPE_THRESHOLD_PX);
                      if (delta !== 0) go(delta);
                    }}
                    className="w-full"
                  >
                    <FlipCard
                      flipped={flipped}
                      onFlip={() => {
                        if (!dragged.current) setFlipped((f) => !f);
                      }}
                      heightClass="min-h-[400px] sm:min-h-[460px] h-[500px] sm:h-[540px] md:h-[580px] max-h-[calc(100vh-13.5rem)]"
                      front={<FaceContent label={backFirst ? 'Definition' : 'Term'} text={frontText} isAnswer={backFirst} topRight={renderTools(backFirst && showingBack)} />}
                      back={<FaceContent label={backFirst ? 'Term' : 'Definition'} text={backText} isAnswer={!backFirst} topRight={renderTools(!backFirst && showingBack)} />}
                    />
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Navigation + progress directly below card */}
              <div className="flex w-full flex-col items-center gap-4">
                <div className="flex items-center gap-6">
                  <button className="btn-secondary !h-12 !w-12 !rounded-full !p-0 border border-slate-200 dark:border-white/15 hover:border-slate-300 dark:hover:border-white/25 shadow-xs" onClick={() => go(-1)} disabled={index === 0} aria-label="Previous card">
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <span className="min-w-[8rem] text-center text-sm font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                    {finished ? `${total} of ${total}` : `Card ${shownIndex + 1} of ${total}`}
                  </span>
                  <button className="btn-secondary !h-12 !w-12 !rounded-full !p-0 border border-slate-200 dark:border-white/15 hover:border-slate-300 dark:hover:border-white/25 shadow-xs" onClick={() => go(1)} disabled={finished} aria-label="Next card">
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>

                <div className="w-full max-w-xl">
                  {total <= TRACK_SLIDER_THRESHOLD ? (
                    <div className="flex flex-wrap justify-center gap-1.5">
                      {order.map((c, i) => (
                        <button
                          key={c.id}
                          onClick={() => {
                            setDirection(i >= index ? 1 : -1);
                            setIndex(i);
                            setFlipped(false);
                          }}
                          aria-label={`Go to card ${i + 1}`}
                          className={cx(
                            'h-2 rounded-full transition-all',
                            i === index ? 'w-6 bg-[var(--accent-primary)]' : 'w-2',
                            i !== index && (i < index ? 'bg-[var(--accent-primary)]/40' : 'bg-slate-300 dark:bg-slate-700'),
                            i !== index && c.starred && '!bg-amber-400',
                          )}
                        />
                      ))}
                    </div>
                  ) : (
                    <input
                      type="range"
                      min={1}
                      max={total}
                      value={Math.min(index + 1, total)}
                      onChange={(e) => {
                        setIndex(Number(e.target.value) - 1);
                        setFlipped(false);
                      }}
                      className="w-full accent-[var(--accent-primary)]"
                      aria-label="Jump to card"
                    />
                  )}
                </div>
                <p className="hidden text-xs text-slate-400 sm:block">
                  <span className="kbd">Space</span> flip · <span className="kbd">←</span> <span className="kbd">→</span> navigate · <span className="kbd">S</span> star ·{' '}
                  <span className="kbd">T</span> speak · swipe on touch
                </p>
              </div>
            </div>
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
        'inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition active:scale-95',
        active
          ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
      )}
    >
      {icon}
      {label}
      {hint && <span className="kbd hidden !py-0 sm:inline-flex">{hint}</span>}
    </button>
  );
}
