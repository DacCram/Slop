import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import type { Deck } from '../types';
import {
  BOUNCE_MATCH_OPTION_COUNTS,
  buildWrongTapTeachingNote,
  canPlayBounceMatch,
  createInitialBodies,
  generateBounceMatchRound,
  getDistinctEligibleBacksCount,
  getDistinctEligibleTermsCount,
  loadBounceMatchHighScore,
  loadBounceMatchOptionCount,
  normalizeBounceMatchOptionCount,
  resizeBodies,
  saveBounceMatchHighScore,
  saveBounceMatchOptionCount,
  stepBouncePhysics,
  type BounceBody,
  type BounceMatchOption,
  type BounceMatchOptionCount,
  type BounceMatchRound,
} from '../lib/games/bounceMatch';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { GameBreakTimerBar } from '../components/GameBreakTimerBar';
import { parseInlineFormatting } from '../components/FormattedCardText';
import { cx } from '../lib/util';

/**
 * Updates flashcard-style pointer-following glare variables on a hovered Bounce Match card.
 */
function handleBounceCardPointerMove(e: ReactPointerEvent<HTMLElement>) {
  if (e.isPrimary === false) return;
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const xPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
  const yPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
  el.style.setProperty('--glare-x', `${xPct.toFixed(1)}%`);
  el.style.setProperty('--glare-y', `${yPct.toFixed(1)}%`);
  el.style.setProperty('--glare-opacity', '1');
}

function handleBounceCardPointerLeave(e: ReactPointerEvent<HTMLElement>) {
  e.currentTarget.style.setProperty('--glare-opacity', '0');
}

function BounceCardSpotlight() {
  return (
    <>
      <div
        aria-hidden="true"
        data-testid="bouncematch-card-spotlight"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200 z-0"
        style={{
          opacity: 'var(--glare-opacity, 0)',
          background:
            'radial-gradient(280px circle at var(--glare-x, 50%) var(--glare-y, 20%), rgba(255, 255, 255, 0.14), rgba(56, 189, 248, 0.08) 40%, transparent 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-white/30 to-transparent opacity-55 group-hover:opacity-90 transition-opacity duration-200 z-0"
      />
    </>
  );
}

export interface BounceMatchModeProps {
  deck?: Deck;
  decks?: Deck[];
  initialOptionCount?: BounceMatchOptionCount;
  onExit: () => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
}

const TOTAL_ROUNDS = 10;
const ROUND_ADVANCE_DELAY_MS = 380;
const WRONG_SHAKE_DURATION_MS = 380;

/**
 * Wrong-pick rule for Bounce Match:
 * When the player taps or clicks a wrong option, the round CONTINUES until the
 * correct option is picked. The wrong option shakes, is marked as wrong and
 * disabled (staying visible alongside a teaching note below the arena), and
 * resets the streak to 0. Completing a round after a wrong pick awards 50 recovery
 * points without restoring the streak; first-try correct picks award
 * 100 + streak * 25 (up to +275 in a 10-round session) and increment the streak.
 */

function formatElapsedTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getOptionFontClass(text: string, optionCount: BounceMatchOptionCount): string {
  const len = text.trim().length;
  if (optionCount === 8) {
    if (len > 140) return 'text-[9px] leading-tight';
    if (len > 85) return 'text-[9.5px] sm:text-[10px] leading-tight';
    return 'text-[10px] sm:text-[11px] leading-tight sm:leading-snug';
  }
  if (len > 140) return 'text-[9.5px] sm:text-[10.5px] leading-tight';
  if (len > 95) return 'text-[10px] sm:text-[11px] leading-tight sm:leading-snug';
  if (len > 55) return 'text-[11px] sm:text-xs leading-tight sm:leading-snug';
  return 'text-xs sm:text-sm font-semibold leading-snug';
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function BounceMatchMode({
  deck,
  decks,
  initialOptionCount,
  onExit,
  onSwitchMode,
}: BounceMatchModeProps) {
  const [optionCount, setOptionCount] = useState<BounceMatchOptionCount>(() =>
    initialOptionCount !== undefined
      ? normalizeBounceMatchOptionCount(initialOptionCount)
      : loadBounceMatchOptionCount(),
  );

  const cardPool = useMemo(() => {
    if (deck) return deck.cards;
    if (decks && decks.length > 0) return decks.flatMap((d) => d.cards);
    return [];
  }, [deck, decks]);

  const deckContextList = useMemo(() => {
    if (decks && decks.length > 0) return decks;
    return deck ? [deck] : undefined;
  }, [deck, decks]);

  const sourceSignature = useMemo(() => {
    const scopeId = deck ? deck.id : (decks ?? []).map((d) => d.id).join('|');
    const cardIds = cardPool.map((c) => `${c.id}:${c.hidden ? 0 : 1}`).join(',');
    return `${scopeId}::${cardIds}`;
  }, [deck, decks, cardPool]);

  const playable = useMemo(() => canPlayBounceMatch(cardPool, optionCount), [cardPool, optionCount]);
  const distinctBacksCount = useMemo(() => getDistinctEligibleBacksCount(cardPool), [cardPool]);
  const distinctTermsCount = useMemo(() => getDistinctEligibleTermsCount(cardPool), [cardPool]);
  const targetRounds = useMemo(
    () => Math.min(TOTAL_ROUNDS, Math.max(1, distinctTermsCount)),
    [distinctTermsCount],
  );

  const [roundNumber, setRoundNumber] = useState(1);
  const [currentRound, setCurrentRound] = useState<BounceMatchRound | null>(() =>
    canPlayBounceMatch(cardPool, optionCount)
      ? generateBounceMatchRound(cardPool, 1, {
          optionCount,
          decks: deckContextList,
        })
      : null,
  );
  const [usedKeyCardIds, setUsedKeyCardIds] = useState<string[]>(() =>
    currentRound ? [currentRound.keyCardId] : [],
  );
  const [usedKeyTerms, setUsedKeyTerms] = useState<string[]>(() =>
    currentRound ? [currentRound.keyTerm] : [],
  );
  const [wrongOptionIds, setWrongOptionIds] = useState<string[]>([]);
  const [wrongTeachingNote, setWrongTeachingNote] = useState<string | null>(null);
  const [shakingOptionId, setShakingOptionId] = useState<string | null>(null);
  const [correctOptionId, setCorrectOptionId] = useState<string | null>(null);
  const [hadWrongInRound, setHadWrongInRound] = useState(false);

  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState<number>(() => loadBounceMatchHighScore());
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [lastPointsDelta, setLastPointsDelta] = useState<number | null>(null);
  const [firstTryCorrectCount, setFirstTryCorrectCount] = useState(0);
  const [roundsCompleted, setRoundsCompleted] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isBreakPaused, setIsBreakPaused] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(detectReducedMotion);

  const arenaRef = useRef<HTMLDivElement>(null);
  const [arenaSize, setArenaSize] = useState<{ width: number; height: number }>({
    width: 360,
    height: 360,
  });
  const [bodies, setBodies] = useState<BounceBody[]>([]);
  const bodiesRef = useRef<BounceBody[]>([]);
  const lastSeededArenaWidthRef = useRef<number>(0);

  const advanceTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);

  const effectivePaused = isPaused || isBreakPaused;
  const isAdvancing = correctOptionId !== null;

  // Subscribe to prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Persist personal best score whenever score increases
  useEffect(() => {
    if (score > 0) {
      const nextBest = saveBounceMatchHighScore(score);
      setHighScore(nextBest);
    }
  }, [score]);

  // Listen for GameBreakTimerBar pause broadcasts
  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ paused?: boolean }>;
      if (custom.detail !== undefined) {
        setIsBreakPaused(Boolean(custom.detail.paused));
      }
    };
    window.addEventListener('slopcards:game-break-paused', handler);
    return () => window.removeEventListener('slopcards:game-break-paused', handler);
  }, []);

  // Re-initialize round only when deck/source cards actually change
  const lastSourceSignatureRef = useRef<string>(sourceSignature);
  useEffect(() => {
    if (lastSourceSignatureRef.current === sourceSignature) return;
    lastSourceSignatureRef.current = sourceSignature;

    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
    }
    const nextInitial = canPlayBounceMatch(cardPool, optionCount)
      ? generateBounceMatchRound(cardPool, 1, {
          optionCount,
          decks: deckContextList,
        })
      : null;
    setRoundNumber(1);
    setWrongOptionIds([]);
    setWrongTeachingNote(null);
    setShakingOptionId(null);
    setCorrectOptionId(null);
    setHadWrongInRound(false);
    setScore(0);
    setHighScore(loadBounceMatchHighScore());
    setStreak(0);
    setBestStreak(0);
    setLastPointsDelta(null);
    setFirstTryCorrectCount(0);
    setRoundsCompleted(0);
    setElapsedMs(0);
    setIsPaused(false);
    setIsComplete(false);
    setCurrentRound(nextInitial);
    setUsedKeyCardIds(nextInitial ? [nextInitial.keyCardId] : []);
    setUsedKeyTerms(nextInitial ? [nextInitial.keyTerm] : []);
  }, [sourceSignature, cardPool, optionCount, deckContextList]);

  // Measure play area bounds and observe resizes
  useLayoutEffect(() => {
    const el = arenaRef.current;
    if (!el) return;

    const measure = () => {
      const w = el.clientWidth > 0 ? el.clientWidth : 360;
      const h = el.clientHeight > 0 ? el.clientHeight : 360;
      setArenaSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }

    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [currentRound?.id, isComplete, playable, prefersReducedMotion]);

  // Reset physics bodies on each new round or option-count regeneration using live arena dimensions
  useEffect(() => {
    if (!currentRound) {
      bodiesRef.current = [];
      setBodies([]);
      return;
    }
    const el = arenaRef.current;
    const liveW = el && el.clientWidth > 0 ? el.clientWidth : arenaSize.width;
    const liveH = el && el.clientHeight > 0 ? el.clientHeight : arenaSize.height;
    const initial = createInitialBodies(currentRound.options, liveW, liveH, liveW < 520 ? 6 : 0);
    lastSeededArenaWidthRef.current = liveW;
    bodiesRef.current = initial;
    setBodies(initial);
    // Intentionally re-seed on new round object, not every arenaSize tick below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentRound]);

  // Adjust body dimensions & spread cleanly when arena resizes mid-round or crosses breakpoints
  useEffect(() => {
    if (!currentRound || bodiesRef.current.length === 0) return;
    const prevW = lastSeededArenaWidthRef.current;
    const crossedBreakpoint =
      prevW <= 0 ||
      (prevW < 520 && arenaSize.width >= 520) ||
      (prevW >= 520 && arenaSize.width < 520) ||
      Math.abs(arenaSize.width - prevW) > 160;
    const mobilePad = arenaSize.width < 520 ? 6 : 0;
    const nextBodies = crossedBreakpoint
      ? createInitialBodies(currentRound.options, arenaSize.width, arenaSize.height, mobilePad)
      : resizeBodies(bodiesRef.current, arenaSize.width, arenaSize.height, mobilePad);
    if (crossedBreakpoint) {
      lastSeededArenaWidthRef.current = arenaSize.width;
    }
    bodiesRef.current = nextBodies;
    setBodies(nextBodies);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arenaSize.width, arenaSize.height]);

  // Session elapsed timer (pauses cleanly when paused or complete)
  useEffect(() => {
    if (!playable || !currentRound || isComplete || effectivePaused) return;
    const intervalId = window.setInterval(() => {
      setElapsedMs((prev) => prev + 250);
    }, 250);
    return () => window.clearInterval(intervalId);
  }, [playable, currentRound, isComplete, effectivePaused]);

  // Continuous requestAnimationFrame bouncing loop (disabled when paused or reduced motion is active)
  useEffect(() => {
    if (!playable || !currentRound || isComplete || effectivePaused || prefersReducedMotion) {
      lastFrameTimeRef.current = null;
      return;
    }

    let rafId = 0;
    lastFrameTimeRef.current = null;

    const tick = (now: number) => {
      if (lastFrameTimeRef.current === null) {
        lastFrameTimeRef.current = now;
      } else {
        const dtSec = (now - lastFrameTimeRef.current) / 1000;
        lastFrameTimeRef.current = now;
        if (dtSec > 0 && bodiesRef.current.length > 0) {
          const mobilePad = arenaSize.width < 520 ? 6 : 0;
          const updated = stepBouncePhysics(
            bodiesRef.current,
            arenaSize.width,
            arenaSize.height,
            dtSec,
            mobilePad,
            mobilePad,
          );
          bodiesRef.current = updated;
          setBodies(updated);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      lastFrameTimeRef.current = null;
    };
  }, [
    playable,
    currentRound,
    isComplete,
    effectivePaused,
    prefersReducedMotion,
    arenaSize.width,
    arenaSize.height,
  ]);

  // Cleanup pending timers on unmount
  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) window.clearTimeout(advanceTimerRef.current);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    };
  }, []);

  const advanceToNextRound = useCallback(
    (
      completedRoundNumber: number,
      prevKeyCardId: string,
      prevUsedIds: string[],
      prevUsedTerms: string[],
    ) => {
      setRoundsCompleted(completedRoundNumber);
      if (completedRoundNumber >= targetRounds) {
        setIsComplete(true);
        return;
      }
      const nextR = completedRoundNumber + 1;
      const nextRoundData = generateBounceMatchRound(cardPool, nextR, {
        optionCount,
        previousKeyCardId: prevKeyCardId,
        excludedKeyCardIds: prevUsedIds,
        excludedKeyTerms: prevUsedTerms,
        decks: deckContextList,
      });
      if (!nextRoundData) {
        setIsComplete(true);
        return;
      }
      setRoundNumber(nextR);
      setCurrentRound(nextRoundData);
      setUsedKeyCardIds((prev) =>
        prev.includes(nextRoundData.keyCardId) ? prev : [...prev, nextRoundData.keyCardId],
      );
      setUsedKeyTerms((prev) =>
        prev.includes(nextRoundData.keyTerm) ? prev : [...prev, nextRoundData.keyTerm],
      );
      setWrongOptionIds([]);
      setWrongTeachingNote(null);
      setShakingOptionId(null);
      setCorrectOptionId(null);
      setHadWrongInRound(false);
    },
    [cardPool, optionCount, targetRounds, deckContextList],
  );

  const handleChangeOptionCount = useCallback(
    (nextCount: BounceMatchOptionCount) => {
      const normalized = normalizeBounceMatchOptionCount(nextCount);
      setOptionCount(normalized);
      saveBounceMatchOptionCount(normalized);

      if (!canPlayBounceMatch(cardPool, normalized)) {
        setCurrentRound(null);
        return;
      }

      // Regenerate current round with the new option count while preserving prior session history
      const activeKeyId = currentRound?.keyCardId;
      const activeKeyTerm = currentRound?.keyTerm;
      const priorIds = activeKeyId ? usedKeyCardIds.filter((id) => id !== activeKeyId) : usedKeyCardIds;
      const priorTerms = activeKeyTerm ? usedKeyTerms.filter((t) => t !== activeKeyTerm) : usedKeyTerms;
      const regenerated = generateBounceMatchRound(cardPool, roundNumber, {
        optionCount: normalized,
        excludedKeyCardIds: priorIds,
        excludedKeyTerms: priorTerms,
        decks: deckContextList,
      });

      if (regenerated) {
        setCurrentRound(regenerated);
        setUsedKeyCardIds([...priorIds, regenerated.keyCardId]);
        setUsedKeyTerms([...priorTerms, regenerated.keyTerm]);
        setWrongOptionIds([]);
        setWrongTeachingNote(null);
        setShakingOptionId(null);
        setCorrectOptionId(null);
        setHadWrongInRound(false);
      }
    },
    [cardPool, currentRound?.keyCardId, currentRound?.keyTerm, usedKeyCardIds, usedKeyTerms, roundNumber, deckContextList],
  );

  const handleSelectOption = useCallback(
    (option: BounceMatchOption) => {
      if (!currentRound || isComplete || effectivePaused || isAdvancing) return;
      if (wrongOptionIds.includes(option.id)) return;

      if (option.isCorrect) {
        setCorrectOptionId(option.id);
        setShakingOptionId(null);

        if (!hadWrongInRound) {
          const earned = 100 + streak * 25;
          const nextStreak = streak + 1;
          setScore((s) => s + earned);
          setStreak(nextStreak);
          setBestStreak((b) => Math.max(b, nextStreak));
          setLastPointsDelta(earned);
          setFirstTryCorrectCount((c) => c + 1);
        } else {
          setScore((s) => s + 50);
          setLastPointsDelta(50);
        }

        const completedRound = roundNumber;
        const prevKey = currentRound.keyCardId;
        const nextUsedIds = usedKeyCardIds.includes(prevKey)
          ? usedKeyCardIds
          : [...usedKeyCardIds, prevKey];
        const nextUsedTerms = usedKeyTerms.includes(currentRound.keyTerm)
          ? usedKeyTerms
          : [...usedKeyTerms, currentRound.keyTerm];
        if (advanceTimerRef.current !== null) {
          window.clearTimeout(advanceTimerRef.current);
        }
        advanceTimerRef.current = window.setTimeout(() => {
          advanceTimerRef.current = null;
          advanceToNextRound(completedRound, prevKey, nextUsedIds, nextUsedTerms);
        }, ROUND_ADVANCE_DELAY_MS);
        return;
      }

      // Wrong pick: round continues until the correct option is picked.
      // Shake option, disable it, show a teaching explanation, and reset streak.
      setWrongOptionIds((prev) => (prev.includes(option.id) ? prev : [...prev, option.id]));
      setWrongTeachingNote(buildWrongTapTeachingNote(option, currentRound));
      setHadWrongInRound(true);
      setStreak(0);
      setLastPointsDelta(0);
      setShakingOptionId(option.id);

      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
      shakeTimerRef.current = window.setTimeout(() => {
        shakeTimerRef.current = null;
        setShakingOptionId(null);
      }, WRONG_SHAKE_DURATION_MS);
    },
    [
      currentRound,
      isComplete,
      effectivePaused,
      isAdvancing,
      wrongOptionIds,
      hadWrongInRound,
      streak,
      roundNumber,
      usedKeyCardIds,
      usedKeyTerms,
      advanceToNextRound,
    ],
  );

  // Keyboard shortcuts: 1-8 to pick option, P to toggle pause
  useEffect(() => {
    if (!playable || isComplete) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        setIsPaused((p) => !p);
        return;
      }

      if (!effectivePaused && !isAdvancing && currentRound && e.key >= '1' && e.key <= '8') {
        const idx = parseInt(e.key, 10) - 1;
        const opt = currentRound.options[idx];
        if (opt && !wrongOptionIds.includes(opt.id)) {
          handleSelectOption(opt);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playable, isComplete, effectivePaused, isAdvancing, currentRound, wrongOptionIds, handleSelectOption]);

  const handleRestart = () => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
    }
    const freshRound = canPlayBounceMatch(cardPool, optionCount)
      ? generateBounceMatchRound(cardPool, 1, {
          optionCount,
          decks: deckContextList,
        })
      : null;
    setRoundNumber(1);
    setCurrentRound(freshRound);
    setUsedKeyCardIds(freshRound ? [freshRound.keyCardId] : []);
    setUsedKeyTerms(freshRound ? [freshRound.keyTerm] : []);
    setWrongOptionIds([]);
    setWrongTeachingNote(null);
    setShakingOptionId(null);
    setCorrectOptionId(null);
    setHadWrongInRound(false);
    setScore(0);
    setHighScore(loadBounceMatchHighScore());
    setStreak(0);
    setBestStreak(0);
    setLastPointsDelta(null);
    setFirstTryCorrectCount(0);
    setRoundsCompleted(0);
    setElapsedMs(0);
    setIsPaused(false);
    setIsComplete(false);
  };

  // Insufficient cards screen (< chosen optionCount active cards / unique definitions)
  if (!playable || (!currentRound && !isComplete)) {
    const lowerOptionsAvailable = BOUNCE_MATCH_OPTION_COUNTS.filter(
      (count) => count < optionCount && distinctBacksCount >= count && canPlayBounceMatch(cardPool, count),
    );
    return (
      <div className="h-[100dvh] md:h-full w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-4 sm:p-6 text-center overflow-x-hidden">
        <div
          data-testid="bouncematch-min-cards-msg"
          className="max-w-md w-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4 shadow-xl"
        >
          <HelpCircle className="h-10 w-10 text-[var(--accent)] mx-auto" />
          <h2 className="text-lg font-bold">Not Enough Cards</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Bounce Match needs at least {optionCount} cards in the deck with distinct definitions to play.
          </p>
          {lowerOptionsAvailable.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {lowerOptionsAvailable.map((count) => (
                <button
                  key={count}
                  type="button"
                  data-testid={`bouncematch-guard-options-${count}`}
                  onClick={() => handleChangeOptionCount(count)}
                  className="btn-primary min-h-[44px] px-4 py-2 text-xs font-semibold rounded-full sm:rounded-xl cursor-pointer"
                >
                  Play with {count} options
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={onExit}
            className="btn-secondary w-full min-h-[44px] py-3 text-xs font-semibold rounded-full sm:rounded-xl cursor-pointer"
          >
            Exit to Games Hub
          </button>
        </div>
      </div>
    );
  }

  // End-of-session summary screen
  if (isComplete) {
    const playedRounds = Math.max(1, roundsCompleted || targetRounds);
    const accuracy = Math.round((firstTryCorrectCount / playedRounds) * 100);
    const endedEarlyForSmallDeck = playedRounds < TOTAL_ROUNDS;

    return (
      <div className="h-[100dvh] md:h-full w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-4 sm:p-6 text-center overflow-x-hidden overflow-y-auto">
        <div
          data-testid="bouncematch-summary"
          className="max-w-md w-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl relative overflow-hidden"
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--accent)]/50 to-transparent" />

          <div className="inline-flex p-3 rounded-full sm:rounded-2xl bg-[var(--accent-subtle)] border border-[var(--accent)]/30 text-[var(--accent)]">
            <Trophy className="h-8 w-8" />
          </div>

          <div className="space-y-1">
            <h2 className="text-2xl font-black tracking-tight">Bounce Match Complete</h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {firstTryCorrectCount} of {playedRounds} matched on first try ({accuracy}%) in{' '}
              {formatElapsedTime(elapsedMs)}
            </p>
            {endedEarlyForSmallDeck && (
              <p
                data-testid="bouncematch-early-end-note"
                className="text-xs text-[var(--text-muted)] pt-1"
              >
                Session ended after {playedRounds} rounds: this deck has {playedRounds} distinct terms (no repeats per session).
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 py-2 text-left">
            <div className="p-3.5 rounded-2xl bg-[var(--surface-inset)] border border-[var(--border-subtle)] space-y-1">
              <span className="text-[10px] font-mono uppercase font-bold text-[var(--text-secondary)]">
                Score
              </span>
              <div className="text-xl font-black font-mono text-[var(--text-primary)] tabular-nums">
                {score}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[var(--surface-inset)] border border-amber-500/30 space-y-1">
              <span className="text-[10px] font-mono uppercase font-bold text-amber-600 dark:text-amber-400">
                Best
              </span>
              <div
                data-testid="bouncematch-summary-best"
                className="text-xl font-black font-mono text-amber-700 dark:text-amber-300 tabular-nums"
              >
                {highScore}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[var(--surface-inset)] border border-[var(--border-subtle)] space-y-1">
              <span className="text-[10px] font-mono uppercase font-bold text-emerald-500">
                Accuracy
              </span>
              <div className="text-xl font-black font-mono text-emerald-400 tabular-nums">
                {accuracy}%
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[var(--surface-inset)] border border-[var(--border-subtle)] space-y-1">
              <span className="text-[10px] font-mono uppercase font-bold text-amber-500">
                Streak
              </span>
              <div className="text-xl font-black font-mono text-amber-400 tabular-nums">
                {bestStreak}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 pt-2">
            <button
              type="button"
              onClick={handleRestart}
              data-testid="bouncematch-retry-btn"
              className="btn-primary w-full min-h-[44px] py-3.5 text-xs font-bold rounded-full sm:rounded-2xl flex items-center justify-center gap-2 cursor-pointer shadow-lg"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Play Again</span>
            </button>
            <button
              type="button"
              onClick={onExit}
              className="btn-secondary w-full min-h-[44px] py-3 text-xs font-semibold rounded-full sm:rounded-2xl cursor-pointer"
            >
              Exit to Games Hub
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] md:h-full w-full max-w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col px-2.5 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-5 select-none overflow-hidden">
      {/* Top HUD */}
      <header className="max-w-5xl w-full mx-auto flex flex-nowrap sm:flex-wrap items-center justify-between gap-1 sm:gap-2 rounded-full sm:rounded-none border sm:border-0 sm:border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/85 sm:bg-transparent px-1.5 py-1.5 sm:px-0 sm:py-0 sm:pb-2 shrink-0">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onExit}
            aria-label="Exit to Games Hub"
            className="inline-flex h-9 w-9 sm:min-h-[36px] sm:h-9 sm:w-auto sm:min-w-0 items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-0 sm:px-3.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-inset)] transition shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>

        {onSwitchMode && (
          <div className="hidden lg:flex items-center [justify-content:safe_center] min-w-0 overflow-x-auto no-scrollbar">
            <StudyModeSwitcher currentMode="bouncematch" onSelectMode={onSwitchMode} compact includeAllGames />
          </div>
        )}

        <div className="flex items-center gap-1 sm:gap-2 font-mono font-bold text-[11px] sm:text-xs min-w-0 max-w-full flex-1 sm:flex-initial flex-nowrap sm:flex-wrap justify-end">
          <GameBreakTimerBar onBackToStudy={onExit} onPauseStateChange={setIsBreakPaused} />

          <button
            type="button"
            data-testid="bouncematch-pause-btn"
            aria-pressed={isPaused}
            aria-label={isPaused ? 'Resume game' : 'Pause game'}
            onClick={() => setIsPaused((p) => !p)}
            className={cx(
              'inline-flex h-9 w-9 sm:min-h-[36px] sm:h-9 sm:w-auto sm:min-w-0 items-center justify-center gap-1.5 rounded-full border px-0 sm:px-3.5 text-xs font-mono font-bold transition cursor-pointer shrink-0',
              isPaused
                ? 'border-amber-500/50 bg-amber-500/20 text-amber-700 dark:text-amber-300'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
          >
            {isPaused ? <Play className="h-3.5 w-3.5 fill-current" /> : <Pause className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <span
            data-testid="bouncematch-timer"
            className="inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center justify-center px-2.5 sm:px-3 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] text-[var(--text-secondary)] tabular-nums shrink-0"
          >
            {formatElapsedTime(elapsedMs)}
          </span>

          <span
            data-testid="bouncematch-round"
            className="inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center justify-center px-2.5 sm:px-3 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] text-[var(--text-secondary)] whitespace-nowrap shrink-0"
          >
            <span className="sm:hidden">{roundNumber}/{targetRounds}</span>
            <span className="hidden sm:inline">Round {roundNumber} of {targetRounds}</span>
          </span>

          <span
            data-testid="bouncematch-streak"
            title={`Next first-try bonus: +${100 + streak * 25} pts (recovery: +50 pts)`}
            className={cx(
              'inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center justify-center px-2.5 sm:px-3 rounded-full border whitespace-nowrap tabular-nums shrink-0',
              streak > 0
                ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40'
                : 'bg-[var(--surface-inset)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
            )}
          >
            <span className="sm:hidden">S{streak}</span>
            <span className="hidden sm:inline">
              {lastPointsDelta === null
                ? 'streak 0 · +100 next'
                : lastPointsDelta > 0
                  ? `+${lastPointsDelta}, streak ${streak}`
                  : 'streak 0 · +50 recovery'}
            </span>
          </span>

          <div className="inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] shrink-0">
            <span className="hidden sm:inline text-[9px] sm:text-[10px] text-[var(--text-secondary)] leading-none">SCORE</span>
            <span
              data-testid="bouncematch-score"
              className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)] tabular-nums leading-none"
            >
              {score}
            </span>
          </div>

          <div
            data-testid="bouncematch-best"
            title={`Personal Best: ${highScore}`}
            className="hidden sm:inline-flex min-h-[36px] h-9 items-center justify-center gap-1.5 px-3 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 shrink-0"
          >
            <Trophy className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="text-[10px] font-mono uppercase leading-none">Best</span>
            <span
              data-testid="bouncematch-high-score"
              className="text-xs sm:text-sm font-extrabold tabular-nums leading-none"
            >
              {highScore}
            </span>
          </div>
        </div>
      </header>

      {/* Main Column: Pinned Key Term + Bouncing Play Area */}
      <div className="max-w-5xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-1.5 sm:gap-2 py-1.5 sm:py-2">
        {/* Fixed Key Term Bar (always visible, never overlapped by bouncing options) */}
        <section
          data-testid="bouncematch-key-term"
          aria-label="Key term to match"
          onPointerEnter={handleBounceCardPointerMove}
          onPointerMove={handleBounceCardPointerMove}
          onPointerLeave={handleBounceCardPointerLeave}
          onPointerCancel={handleBounceCardPointerLeave}
          className="group relative overflow-hidden w-full rounded-3xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 py-2 sm:px-5 sm:py-3 shadow-sm shrink-0 z-20"
        >
          <BounceCardSpotlight />
          <div className="relative z-10 flex items-center justify-between gap-2 mb-0.5 sm:mb-1">
            <span className="min-w-0 truncate text-[10px] font-mono uppercase font-bold text-[var(--accent)] tracking-wider sm:tracking-widest flex items-center gap-1">
              <Sparkles className="h-3 w-3 shrink-0" />
              <span className="truncate">
                <span className="sm:hidden">Key Term</span>
                <span className="hidden sm:inline">Key Term · Tap matching answer</span>
              </span>
            </span>
            <div
              data-testid="bouncematch-hud-options"
              className="inline-flex items-center gap-0.5 sm:gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5 sm:p-1 shrink-0"
              aria-label="Options per round"
            >
              {BOUNCE_MATCH_OPTION_COUNTS.map((count) => {
                const disabledOpt = distinctBacksCount < count;
                const active = optionCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    disabled={disabledOpt || isAdvancing}
                    data-testid={`bouncematch-hud-options-${count}`}
                    aria-pressed={active}
                    onClick={() => handleChangeOptionCount(count)}
                    className={cx(
                      'inline-flex items-center justify-center h-7 w-7 sm:min-h-[32px] sm:min-w-[32px] sm:h-8 sm:w-8 px-1.5 rounded-full font-mono text-xs font-bold tabular-nums transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]',
                    )}
                  >
                    {count}
                  </button>
                );
              })}
            </div>
          </div>
          <h2 className="relative z-10 text-sm sm:text-lg font-bold text-[var(--text-primary)] leading-relaxed break-words max-h-24 overflow-y-auto scrollbar-none py-0.5">
            {currentRound?.keyTerm ? (
              <mark
                data-testid="bouncematch-term-highlight"
                className="inline box-decoration-clone rounded-xl bg-amber-300/30 dark:bg-amber-400/20 text-[var(--text-primary)] px-2.5 py-0.5 border border-amber-400/40 font-bold"
              >
                {parseInlineFormatting(currentRound.keyTerm)}
              </mark>
            ) : null}
          </h2>
        </section>

        {/* Play Area below Key Term */}
        <div
          ref={arenaRef}
          data-testid="bouncematch-play-area"
          data-layout={prefersReducedMotion ? 'grid' : 'bounce'}
          data-option-count={optionCount}
          className={cx(
            'relative flex-1 min-h-0 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)]/55 overflow-hidden',
            prefersReducedMotion
              ? cx(
                  'p-2.5 sm:p-3 grid grid-cols-2 gap-2.5 sm:gap-3 content-center overflow-y-auto',
                  optionCount === 6 && 'sm:grid-cols-3',
                  optionCount === 8 && 'sm:grid-cols-4',
                )
              : '',
          )}
        >
          {prefersReducedMotion
            ? currentRound?.options.map((option, idx) => {
                const isWrong = wrongOptionIds.includes(option.id);
                const isCorrect = correctOptionId === option.id;
                const state = isCorrect ? 'correct' : isWrong ? 'wrong' : 'idle';

                return (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`bouncematch-option-${idx}`}
                    data-option-id={option.id}
                    data-state={state}
                    disabled={effectivePaused || isAdvancing || isWrong}
                    aria-disabled={isWrong || undefined}
                    onClick={() => handleSelectOption(option)}
                    onPointerEnter={handleBounceCardPointerMove}
                    onPointerMove={handleBounceCardPointerMove}
                    onPointerLeave={handleBounceCardPointerLeave}
                    onPointerCancel={handleBounceCardPointerLeave}
                    title={option.text}
                    className={cx(
                      'group relative min-w-[44px] w-full rounded-3xl sm:rounded-2xl border p-2.5 sm:p-3.5 text-left transition-colors flex flex-col justify-between cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] overflow-hidden disabled:cursor-default',
                      optionCount === 8
                        ? 'min-h-[78px] sm:min-h-[124px]'
                        : 'min-h-[84px] sm:min-h-[124px]',
                      isCorrect
                        ? 'border-emerald-500 bg-emerald-500/20 ring-2 ring-emerald-500/35 text-emerald-950 dark:text-emerald-100'
                        : isWrong
                          ? 'border-rose-500 bg-rose-500/15 ring-2 ring-rose-500/30 text-rose-950 dark:text-rose-100 opacity-85'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:border-[var(--accent)]/60 text-[var(--text-primary)] shadow-sm',
                    )}
                  >
                    <BounceCardSpotlight />
                    <div className="relative z-10 flex items-center justify-between text-[10px] font-mono font-bold opacity-75 shrink-0 mb-1">
                      <span>#{idx + 1}</span>
                      {isCorrect && (
                        <span className="text-emerald-600 dark:text-emerald-300 flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Match
                        </span>
                      )}
                      {isWrong && (
                        <span className="text-rose-600 dark:text-rose-300 flex items-center gap-1">
                          <XCircle className="h-3.5 w-3.5" /> Wrong
                        </span>
                      )}
                    </div>
                    <div
                      className={cx(
                        'relative z-10 break-words whitespace-normal',
                        getOptionFontClass(option.text, optionCount),
                      )}
                    >
                      {parseInlineFormatting(option.text, true)}
                    </div>
                  </button>
                );
              })
            : currentRound?.options.map((option, idx) => {
                const body = bodies.find((b) => b.id === option.id);
                const isWrong = wrongOptionIds.includes(option.id);
                const isShaking = shakingOptionId === option.id;
                const isCorrect = correctOptionId === option.id;
                const state = isCorrect ? 'correct' : isWrong ? 'wrong' : 'idle';

                return (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`bouncematch-option-${idx}`}
                    data-option-id={option.id}
                    data-state={state}
                    disabled={effectivePaused || isAdvancing || isWrong}
                    aria-disabled={isWrong || undefined}
                    onClick={() => handleSelectOption(option)}
                    onPointerEnter={handleBounceCardPointerMove}
                    onPointerMove={handleBounceCardPointerMove}
                    onPointerLeave={handleBounceCardPointerLeave}
                    onPointerCancel={handleBounceCardPointerLeave}
                    title={option.text}
                    style={
                      body
                        ? {
                            left: `${body.x}px`,
                            top: `${body.y}px`,
                            width: `${body.width}px`,
                            height: `${body.height}px`,
                          }
                        : {
                            left: `${8 + (idx % 2) * 160}px`,
                            top: `${8 + Math.floor(idx / 2) * 96}px`,
                            width: optionCount === 8 ? '160px' : '180px',
                            height: optionCount === 8 ? '78px' : '92px',
                          }
                    }
                    className={cx(
                      'group absolute min-w-[44px] min-h-[44px] rounded-3xl sm:rounded-2xl border px-3 py-2 sm:px-3 sm:py-2.5 text-left transition-colors flex flex-col justify-start cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] overflow-hidden touch-manipulation disabled:cursor-default',
                      isShaking && 'bouncematch-shake',
                      isCorrect && 'bouncematch-pop',
                      isCorrect
                        ? 'border-emerald-500 bg-emerald-500/20 ring-2 ring-emerald-500/35 text-emerald-950 dark:text-emerald-100 shadow-lg z-10'
                        : isWrong
                          ? 'border-rose-500 bg-rose-500/15 ring-2 ring-rose-500/30 text-rose-950 dark:text-rose-100 shadow-md opacity-85'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:border-[var(--accent)]/60 text-[var(--text-primary)] shadow-md',
                    )}
                  >
                    <BounceCardSpotlight />
                    <div className="relative z-10 flex items-center justify-between text-[10px] font-mono font-bold opacity-70 shrink-0 leading-none mb-0.5">
                      <span>#{idx + 1}</span>
                      {isCorrect && (
                        <span className="text-emerald-600 dark:text-emerald-300 flex items-center gap-0.5">
                          <CheckCircle2 className="h-3 w-3" />
                        </span>
                      )}
                      {isWrong && (
                        <span className="text-rose-600 dark:text-rose-300 flex items-center gap-0.5">
                          <XCircle className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <div
                      className={cx(
                        'relative z-10 flex-1 min-h-0 overflow-y-auto scrollbar-none break-words whitespace-normal flex items-center',
                        getOptionFontClass(option.text, optionCount),
                      )}
                    >
                      <span className="my-auto w-full">{parseInlineFormatting(option.text, true)}</span>
                    </div>
                  </button>
                );
              })}

          {/* Paused Overlay */}
          {isPaused && (
            <div
              data-testid="bouncematch-paused-overlay"
              className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)]/85 backdrop-blur-md p-4 text-center"
            >
              <p className="text-base font-bold text-[var(--text-primary)]">Game Paused</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Timer and moving cards are paused.
              </p>
              <div className="flex flex-col items-center gap-1.5 pt-1">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                  Options per round
                </span>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1">
                  {BOUNCE_MATCH_OPTION_COUNTS.map((count) => {
                    const active = optionCount === count;
                    const enoughCards = distinctBacksCount >= count;
                    return (
                      <button
                        key={count}
                        type="button"
                        disabled={!enoughCards}
                        data-testid={`bouncematch-pause-options-${count}`}
                        aria-pressed={active}
                        onClick={() => handleChangeOptionCount(count)}
                        className={cx(
                          'inline-flex items-center justify-center min-h-[36px] min-w-[36px] h-9 w-9 sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 rounded-full font-mono text-xs font-bold tabular-nums transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                          active
                            ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-inset)]',
                        )}
                      >
                        {count}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button
                type="button"
                data-testid="bouncematch-resume-btn"
                onClick={() => setIsPaused(false)}
                className="btn-primary inline-flex min-h-[44px] h-11 sm:min-h-[36px] sm:h-9 min-w-[44px] items-center justify-center gap-2 rounded-full px-6 text-xs font-bold shadow-md cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Resume</span>
              </button>
            </div>
          )}
        </div>

        {/* Teaching explanation banner under the arena when a wrong card was tapped */}
        {wrongTeachingNote && (
          <div
            data-testid="bouncematch-wrong-note"
            role="status"
            className="w-full rounded-2xl sm:rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-900 dark:text-rose-200 leading-snug shrink-0"
          >
            {wrongTeachingNote}
          </div>
        )}
      </div>

      {/* Footer Note */}
      <footer className="max-w-5xl w-full mx-auto text-center shrink-0 pt-0.5">
        <p className="text-[10px] sm:text-[11px] font-mono text-[var(--text-muted)]">
          Games do not change SRS intervals
          <span className="hidden sm:inline"> · Keys 1-{currentRound?.options.length ?? optionCount} pick · P pauses</span>
        </p>
      </footer>
    </div>
  );
}
