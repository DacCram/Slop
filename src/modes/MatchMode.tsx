import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Crown, LayoutGrid, Lock, Medal, Play, RotateCcw, Shuffle, Sparkles, Timer, Trophy, X } from 'lucide-react';
import type { Deck, MatchScore } from '../types';
import { useStore } from '../store/StoreContext';
import { Confetti } from '../components/Confetti';
import { formatClock } from '../lib/date';
import { cx, shuffle } from '../lib/util';
import { readSetting } from '../lib/repo';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { GameBreakTimerBar } from '../components/GameBreakTimerBar';
import {
  MATCH_LEVELS,
  type MatchLevelConfig,
  type MedalTier,
  calculateMatchMedal,
  getUnlockedMatchLevel,
  saveUnlockedMatchLevel,
} from '../lib/games/difficultyProgression';

type Phase = 'idle' | 'playing' | 'done';

interface Tile {
  id: string;
  cardId: string;
  kind: 'term' | 'def';
  text: string;
  r: number;
  floatDelay: number;
  floatDur: number;
}

interface Flash {
  ids: string[];
  kind: 'good' | 'bad';
  token: number;
}

const PENALTY_MS = 1000;
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

function tileText(text: string): string {
  const n = text.length;
  if (n > 170) return 'text-[10px] leading-tight';
  if (n > 110) return 'text-[10.5px] sm:text-[11px] leading-tight';
  if (n > 70) return 'text-[11px] sm:text-xs leading-snug';
  if (n > 38) return 'text-xs sm:text-[13px] leading-snug';
  return 'text-[13px] font-semibold sm:text-base';
}

function getGridColsClass(cols: number): string {
  if (cols >= 6) return 'grid-cols-4 sm:grid-cols-6';
  if (cols === 5) return 'grid-cols-4 sm:grid-cols-5';
  if (cols === 4) return 'grid-cols-4';
  return 'grid-cols-3 sm:grid-cols-4';
}

function getTileHeightClass(pairs: number): string {
  if (pairs >= 15) return 'min-h-[3.75rem] sm:min-h-[4.5rem] lg:min-h-[5.25rem] max-h-[96px]';
  if (pairs >= 10) return 'min-h-[4.5rem] sm:min-h-[5.25rem] lg:min-h-[6.25rem] max-h-[115px]';
  return 'min-h-[5.5rem] sm:min-h-[6.5rem] lg:min-h-[7.5rem] max-h-[140px]';
}

export function MatchMode({
  deck,
  onExit,
  onSwitchMode,
  onPracticeMissedInLearn,
}: {
  deck: Deck;
  onExit?: () => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
  onPracticeMissedInLearn?: (cardIds: string[]) => void;
}) {
  const store = useStore();
  const [phase, setPhase] = useState<Phase>('idle');

  // Load unlocked level from repository settings
  const [unlockedLevel, setUnlockedLevel] = useState<number>(() => getUnlockedMatchLevel(deck.id));
  const [selectedLevel, setSelectedLevel] = useState<number>(1);

  // Load scores merging deck.matchScores with repository settings
  const loadInitialScores = useCallback((): MatchScore[] => {
    try {
      const raw = readSetting(`recall.match.scores.${deck.id}`);
      const fromRepo: MatchScore[] = raw ? JSON.parse(raw) : [];
      const map = new Map<string, MatchScore>();
      for (const s of [...(deck.matchScores || []), ...fromRepo]) {
        map.set(`${s.at}-${s.ms}-${s.pairs}`, s);
      }
      return Array.from(map.values()).sort((a, b) => a.ms - b.ms);
    } catch {
      return deck.matchScores || [];
    }
  }, [deck.id, deck.matchScores]);

  const [scores, setScores] = useState<MatchScore[]>(loadInitialScores);

  useEffect(() => {
    setScores(loadInitialScores());
  }, [loadInitialScores]);

  const [tiles, setTiles] = useState<Tile[]>([]);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [penalty, setPenalty] = useState(0);
  const [penaltyPops, setPenaltyPops] = useState<number[]>([]);
  const [wrongPairs, setWrongPairs] = useState<
    Array<{
      id: string;
      cardId: string;
      term: string;
      correctDefinition: string;
      wrongPick: string;
      penaltyMs: number;
    }>
  >([]);
  const [isBreakPaused, setIsBreakPaused] = useState(false);
  const pausedAtRef = useRef<number | null>(null);
  const totalPausedTimeRef = useRef<number>(0);

  useEffect(() => {
    if (isBreakPaused) {
      pausedAtRef.current = Date.now();
    } else if (pausedAtRef.current !== null) {
      totalPausedTimeRef.current += Date.now() - pausedAtRef.current;
      pausedAtRef.current = null;
    }
  }, [isBreakPaused]);
  const [result, setResult] = useState<{
    ms: number;
    newBest: boolean;
    rank: number;
    pairs: number;
    medal: MedalTier;
    unlockedNext: boolean;
  } | null>(null);

  const flashSeq = useRef(0);
  const stopRef = useRef<number | null>(null);
  const matchedRef = useRef<Set<string>>(new Set());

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

  // Cards with unique fronts/backs so every term has exactly one matching definition.
  const eligible = useMemo(() => {
    const fronts = new Set<string>();
    const backs = new Set<string>();
    return deck.cards.filter((c) => {
      if (c.hidden) return false;
      const f = norm(c.front);
      const b = norm(c.back);
      if (!f || !b || fronts.has(f) || backs.has(b) || f === b) return false;
      fronts.add(f);
      backs.add(b);
      return true;
    });
  }, [deck.cards]);

  const currentLevelConfig: MatchLevelConfig = useMemo(() => {
    const found = MATCH_LEVELS.find((l) => l.level === selectedLevel);
    return found || MATCH_LEVELS[0];
  }, [selectedLevel]);

  const actualPairs = Math.min(currentLevelConfig.pairs, eligible.length);

  const leaderboard = useMemo(
    () => scores.filter((s) => s.pairs === actualPairs).sort((a, b) => a.ms - b.ms).slice(0, 5),
    [scores, actualPairs],
  );

  // Stopwatch (pauses on game break)
  useEffect(() => {
    if (phase !== 'playing') return;
    let raf = 0;
    const tick = () => {
      if (!isBreakPaused) {
        setElapsed((stopRef.current ?? Date.now()) - startedAt - totalPausedTimeRef.current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isBreakPaused, phase, startedAt]);

  const start = () => {
    pausedAtRef.current = null;
    totalPausedTimeRef.current = 0;
    const chosen = shuffle(eligible).slice(0, actualPairs);
    const next: Tile[] = shuffle(
      chosen.flatMap((c) =>
        (['term', 'def'] as const).map((kind) => ({
          id: `${c.id}-${kind}`,
          cardId: c.id,
          kind,
          text: kind === 'term' ? c.front : c.back,
          r: (Math.random() - 0.5) * 4,
          floatDelay: Math.random() * 2,
          floatDur: 3 + Math.random() * 2,
        })),
      ),
    );
    setTiles(next);
    matchedRef.current = new Set();
    stopRef.current = null;
    setMatched(new Set());
    setSelected(null);
    setFlash(null);
    setPenalty(0);
    setPenaltyPops([]);
    setWrongPairs([]);
    setElapsed(0);
    setResult(null);
    setStartedAt(Date.now());
    setPhase('playing');
  };

  const reshuffleRemainingTiles = () => {
    setTiles((prev) => {
      const activeTiles = prev.filter((t) => !matchedRef.current.has(t.id));
      const shuffledActive = shuffle(activeTiles).map((t) => ({
        ...t,
        r: (Math.random() - 0.5) * 4,
      }));
      let activeIdx = 0;
      return prev.map((t) => {
        if (matchedRef.current.has(t.id)) return t;
        return shuffledActive[activeIdx++];
      });
    });
  };

  const finish = (ms: number) => {
    const prev = scores.filter((s) => s.pairs === actualPairs).sort((a, b) => a.ms - b.ms);
    const rank = prev.filter((s) => s.ms < ms).length + 1;
    const newBest = prev.length === 0 || ms < prev[0].ms;
    const newScore: MatchScore = { ms, at: Date.now(), pairs: actualPairs };

    // Calculate medal and level unlock progression
    const medal = calculateMatchMedal(ms, currentLevelConfig);
    let unlockedNext = false;
    if (medal !== null) {
      const nextLevel = currentLevelConfig.level + 1;
      if (nextLevel > unlockedLevel && nextLevel <= MATCH_LEVELS.length) {
        setUnlockedLevel(nextLevel);
        saveUnlockedMatchLevel(deck.id, nextLevel);
        unlockedNext = true;
      }
    }

    // Immediately update local scores so leaderboard renders the new entry without delay
    const nextScores = [...scores, newScore].sort((a, b) => a.ms - b.ms);
    setScores(nextScores);
    store.addMatchScore(deck.id, newScore);

    setResult({
      ms,
      newBest,
      rank,
      pairs: actualPairs,
      medal,
      unlockedNext,
    });
    setPhase('done');
  };

  const onTile = (tile: Tile) => {
    if (phase !== 'playing' || isBreakPaused || stopRef.current !== null || matchedRef.current.has(tile.id)) return;
    if (flash?.ids.includes(tile.id)) return;
    if (!selected) return setSelected(tile.id);
    if (selected === tile.id) return setSelected(null);

    const a = tiles.find((t) => t.id === selected);
    setSelected(null);
    if (!a) return;
    const token = ++flashSeq.current;

    if (a.cardId === tile.cardId && a.kind !== tile.kind) {
      setFlash({ ids: [a.id, tile.id], kind: 'good', token });
      const done = matchedRef.current.size + 2 >= tiles.length;
      const nextMatched = new Set(matchedRef.current);
      nextMatched.add(a.id);
      nextMatched.add(tile.id);
      matchedRef.current = nextMatched;
      if (done) {
        stopRef.current = Date.now();
        const ms = stopRef.current - startedAt - totalPausedTimeRef.current + penalty;
        setTimeout(() => finish(ms), 450);
      }
      setTimeout(() => {
        setMatched(nextMatched);
        setFlash((f) => (f && f.token === token ? null : f));
      }, 260);
    } else {
      store.recordCardMiss(a.cardId, 'game');
      const cardA = eligible.find((c) => c.id === a.cardId);
      const cardB = eligible.find((c) => c.id === tile.cardId);
      const termCard = a.kind === 'term' ? cardA : tile.kind === 'term' ? cardB : cardA;
      const wrongPickText = a.kind === 'term' ? tile.text : a.text;
      if (termCard) {
        setWrongPairs((prev) => [
          ...prev,
          {
            id: `${a.id}-${tile.id}-${token}`,
            cardId: termCard.id,
            term: termCard.front,
            correctDefinition: termCard.back,
            wrongPick: wrongPickText,
            penaltyMs: PENALTY_MS,
          },
        ]);
      }
      setFlash({ ids: [a.id, tile.id], kind: 'bad', token });
      setPenalty((p) => p + PENALTY_MS);
      setPenaltyPops((p) => [...p, token]);
      setTimeout(() => setFlash((f) => (f && f.token === token ? null : f)), 450);
      setTimeout(() => setPenaltyPops((p) => p.filter((x) => x !== token)), 900);
    }
  };

  if (eligible.length < 2) {
    return (
      <div className="panel mx-auto w-full max-w-xl px-6 py-14 text-center">
        <LayoutGrid className="mx-auto h-12 w-12 text-[var(--accent-primary)]" />
        <h2 className="mt-3 text-xl font-bold">Not enough cards to play</h2>
        <p className="mt-1 text-slate-500 dark:text-slate-400">Match needs at least 2 cards with distinct terms and definitions.</p>
      </div>
    );
  }

  const displayMs = phase === 'done' && result ? result.ms : elapsed + penalty;

  return (
    <div
      className="relative w-full h-full max-h-dvh overflow-x-hidden overflow-y-hidden overscroll-none flex flex-col bg-[var(--bg-base)] box-border"
      style={{
        height: 'var(--visual-viewport-height, 100%)',
        overscrollBehavior: 'none',
      }}
    >
      {/* Top bar */}
      <header
        className="relative w-full shrink-0 border-b border-[var(--border-subtle)] px-3 sm:px-6 py-2 flex items-center justify-between gap-2 app-header-surface bg-[var(--bg-base)] z-30 box-border min-h-[48px] md:h-[56px] md:min-h-[56px]"
        style={{
          paddingTop: 'var(--header-pad-top, var(--safe-top, env(safe-area-inset-top, 0px)))',
          paddingBottom: '0.5rem',
        }}
      >
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          {onExit && (
            <button
              onClick={onExit}
              className="group inline-flex h-9 w-9 sm:w-auto sm:min-h-[36px] sm:h-9 items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-0 sm:px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition duration-150 cursor-pointer shrink-0 mr-0 sm:mr-1"
              title="Exit Match Game"
              aria-label="Exit Match Game"
            >
              <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
              <span className="hidden sm:inline">Exit</span>
            </button>
          )}
          <div className="inline-flex h-9 sm:h-auto items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 sm:border-transparent sm:bg-transparent sm:px-0 text-xs sm:text-sm font-semibold text-[var(--text-primary)] sm:text-slate-600 sm:dark:text-slate-400 truncate">
            <LayoutGrid className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
            <span className="truncate">
              {phase === 'playing' ? (
                <>
                  <span className="sm:hidden">{matched.size / 2}/{tiles.length / 2}</span>
                  <span className="hidden sm:inline">{matched.size / 2} / {tiles.length / 2} matched</span>
                </>
              ) : (
                <>
                  <span className="sm:hidden">{actualPairs} pairs</span>
                  <span className="hidden sm:inline">Match · {actualPairs} pairs</span>
                </>
              )}
            </span>
          </div>
        </div>

        {/* StudyModeSwitcher (Centered on sm+) */}
        {onSwitchMode && (
          <div className="hidden sm:flex items-center justify-center flex-1 min-w-0 mx-2">
            <StudyModeSwitcher
              currentMode="match"
              onSelectMode={onSwitchMode}
              compact
              includeAllGames
            />
          </div>
        )}

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <GameBreakTimerBar onBackToStudy={onExit} onPauseStateChange={setIsBreakPaused} />

          {/* Target times chip in play mode */}
          {phase === 'playing' && (
            <div className="hidden md:inline-flex min-h-[36px] h-9 items-center gap-2 rounded-full border border-white/10 bg-black/40 px-3 text-[11px] font-mono text-slate-300">
              <span className="text-amber-400 font-semibold">🥇 &lt;{currentLevelConfig.goldMs / 1000}s</span>
              <span className="text-slate-400 font-semibold">🥈 &lt;{currentLevelConfig.silverMs / 1000}s</span>
              <span className="text-amber-600 font-semibold">🥉 &lt;{currentLevelConfig.bronzeMs / 1000}s</span>
            </div>
          )}

          <div className="relative">
            <div
              className={cx(
                'inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center gap-1.5 rounded-full border px-3 sm:px-3.5 font-mono text-xs sm:text-sm font-bold tabular-nums shadow-sm shrink-0',
                phase === 'playing'
                  ? 'border-[var(--accent-primary)]/30 bg-[var(--bg-surface)] text-[var(--accent-primary)]'
                  : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200',
              )}
            >
              <Timer className="h-3.5 w-3.5" />
              {formatClock(displayMs)}
            </div>
            <AnimatePresence>
              {penaltyPops.map((id) => (
                <motion.span
                  key={id}
                  className="absolute -bottom-6 right-2 text-sm font-bold text-rose-500"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 4 }}
                  exit={{ opacity: 0, y: 12 }}
                >
                  +1s
                </motion.span>
              ))}
            </AnimatePresence>
          </div>

          {phase === 'playing' && (
            <>
              <button
                type="button"
                data-testid="match-shuffle-button"
                className="btn-ghost !border !border-[var(--border-subtle)] !bg-[var(--bg-elevated)] sm:!border-transparent sm:!bg-transparent !min-h-[36px] !h-9 !w-9 sm:!min-h-[36px] sm:!h-9 sm:!w-auto sm:!px-3 !p-0 !rounded-full text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                onClick={reshuffleRemainingTiles}
                title="Reshuffle Tiles on Grid"
                aria-label="Shuffle Tiles"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Shuffle</span>
              </button>
              <button
                className="btn-ghost !border !border-[var(--border-subtle)] !bg-[var(--bg-elevated)] sm:!border-transparent sm:!bg-transparent !min-h-[36px] !h-9 !w-9 sm:!min-h-[36px] sm:!h-9 sm:!w-auto sm:!px-3 !p-0 !rounded-full text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                onClick={() => {
                  setPhase('idle');
                  setElapsed(0);
                  setPenalty(0);
                  setResult(null);
                }}
                title="Quit Match"
                aria-label="Quit Match"
              >
                <X className="h-4 w-4" />
                <span className="hidden sm:inline">Quit</span>
              </button>
            </>
          )}
        </div>
      </header>

      <div
        className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden p-3 sm:p-6 flex flex-col justify-start md:justify-center"
        style={{
          paddingBottom: 'calc(var(--safe-bottom, 0px) + 0.375rem)',
        }}
      >
      {phase === 'playing' && (
        <div className="max-w-5xl mx-auto w-full md:my-auto py-2 space-y-2">
          {selected && (() => {
            const selectedTile = tiles.find((t) => t.id === selected && !matched.has(t.id));
            if (!selectedTile) return null;
            return (
              <div
                data-testid="match-selected-preview"
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs sm:text-sm text-[var(--text-primary)] shadow-sm"
              >
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] mr-2">
                  Selected:
                </span>
                <span className="whitespace-pre-wrap break-words">{selectedTile.text}</span>
              </div>
            );
          })()}
          <div className={cx('grid gap-2 sm:gap-3 w-full', getGridColsClass(currentLevelConfig.gridCols))}>
            {tiles.map((tile) => {
              const isMatched = matched.has(tile.id);
              const isSelected = selected === tile.id;
              const f = flash?.ids.includes(tile.id) ? flash.kind : null;
              return (
                <div key={tile.id} className={getTileHeightClass(actualPairs)}>
                  <AnimatePresence>
                    {!isMatched && (
                      <motion.div
                        className="h-full"
                        initial={{ opacity: 0, scale: 0.8, rotate: 0 }}
                        animate={{ opacity: 1, scale: 1, rotate: tile.r, y: [0, -3, 0] }}
                        exit={{ opacity: 0, scale: 0.4, transition: { duration: 0.25 } }}
                        transition={{
                          opacity: { duration: 0.3 },
                          scale: { type: 'spring', stiffness: 300, damping: 20 },
                          y: { duration: tile.floatDur, repeat: Infinity, ease: 'easeInOut', delay: tile.floatDelay },
                        }}
                      >
                        <button
                          onClick={() => onTile(tile)}
                          title={tile.text}
                          className={cx(
                            'flex flex-col h-full w-full items-center justify-start overflow-y-auto scrollbar-none rounded-2xl border-2 p-2 sm:p-2.5 text-center shadow-sm transition-colors duration-150 cursor-pointer',
                            f === 'good' && 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200',
                            f === 'bad' && 'bouncematch-shake border-rose-400 bg-rose-50 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200',
                            !f &&
                              isSelected &&
                              'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--text-primary)] shadow-md shadow-[var(--accent-glow)]',
                            !f &&
                              !isSelected &&
                              'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-[var(--accent-primary)]/50 hover:shadow-md dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-[var(--accent-primary)]/60',
                          )}
                        >
                          <span className={cx('my-auto w-full whitespace-pre-wrap break-words', tileText(tile.text))}>{tile.text}</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {phase !== 'playing' && (
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="grid gap-5 md:grid-cols-[1.3fr,1fr] max-w-4xl mx-auto w-full md:my-auto">
          <div className="panel relative overflow-hidden px-6 py-8 sm:py-10 text-center">
            {phase === 'done' && result?.newBest && <Confetti />}
            {phase === 'done' && result ? (
              <>
                <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full sm:rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-lg shadow-amber-500/30">
                  {result.newBest ? <Crown className="h-8 w-8" /> : <Trophy className="h-8 w-8" />}
                </div>
                <h2 className="text-2xl font-extrabold tracking-tight">{result.newBest ? 'New personal best!' : 'Nice matching!'}</h2>
                <p className="mt-2 font-mono text-5xl font-black tabular-nums text-[var(--accent-primary)]">{formatClock(result.ms)}</p>

                {/* Medal Achievement Badge */}
                {result.medal && (
                  <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider bg-amber-500/15 border border-amber-500/30 text-amber-300">
                    <Medal className="h-3.5 w-3.5" />
                    <span>{result.medal} Medal Awarded!</span>
                  </div>
                )}

                {/* Level Unlocked Banner */}
                {result.unlockedNext && (
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider bg-teal-500/15 border border-teal-500/30 text-teal-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Next Grid Level Unlocked!</span>
                  </div>
                )}

                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  {penalty > 0 ? `Includes ${penalty / 1000}s penalty · ` : 'Flawless - no penalties · '}Rank #{result.rank}
                </p>

                {/* Missed Pairs & Time Penalties */}
                {wrongPairs.length > 0 && (
                  <div
                    data-testid="match-missed-pairs"
                    className="mt-4 text-left rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-bold uppercase tracking-wider text-rose-500">
                        Missed Pairs ({wrongPairs.length}) · +{penalty / 1000}s penalty
                      </span>
                      {(onPracticeMissedInLearn || onSwitchMode) && (
                        <button
                          type="button"
                          data-testid="match-study-missed-pairs"
                          onClick={() => {
                            const mismatchedCardIds = Array.from(
                              new Set(wrongPairs.map((p) => p.cardId).filter(Boolean)),
                            );
                            if (onPracticeMissedInLearn) {
                              onPracticeMissedInLearn(mismatchedCardIds);
                            }
                            onSwitchMode?.('learn');
                          }}
                          className="min-h-[44px] text-xs font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Study these pairs in Learn Mode</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {wrongPairs.map((pair, idx) => (
                        <div key={pair.id || idx} className="text-xs border-b border-[var(--border-subtle)]/40 pb-1 last:border-b-0">
                          <div className="font-semibold text-[var(--text-primary)]">{pair.term}</div>
                          <div className="text-[var(--text-secondary)]">Target: {pair.correctDefinition}</div>
                          <div className="text-rose-500 dark:text-rose-400 text-[11px]">
                            Mismatched: &ldquo;{pair.wrongPick}&rdquo; (+{pair.penaltyMs / 1000}s)
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Spaced-Repetition Exemption Disclaimer */}
                <p data-testid="match-srs-notice" className="mt-3 text-[11px] text-[var(--text-tertiary)]">
                  Casual speed challenge · Games do not write ratings into your spaced-repetition (SRS) schedule.
                </p>
              </>
            ) : (
              <>
                <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full sm:rounded-2xl frosted-glass-squircle backdrop-blur-md">
                  <LayoutGrid className="h-8 w-8" />
                </div>
                <h2 className="text-2xl font-extrabold tracking-tight">Ready to play Match?</h2>
                <p className="mx-auto mt-2 max-w-sm text-[var(--text-secondary)]">
                  Click a term, then its matching definition. Clear the board as fast as you can - wrong picks add 1 second.
                </p>
                <p data-testid="match-srs-notice" className="hidden sm:block mx-auto mt-2 text-[11px] text-[var(--text-tertiary)]">
                  Casual speed challenge · Games do not write ratings into your spaced-repetition (SRS) schedule.
                </p>
              </>
            )}

            {/* Level Selector & Target Times */}
            <div className="mt-6 flex flex-col items-center gap-3">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Select Grid Difficulty &amp; Level
              </span>

              <div className="flex flex-wrap justify-center gap-1.5 rounded-3xl sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1.5 sm:p-1 w-full sm:w-auto text-xs sm:text-sm font-semibold">
                {MATCH_LEVELS.map((cfg) => {
                  const hasCards = eligible.length >= cfg.pairs;
                  const isLocked = cfg.level > unlockedLevel;
                  const disabled = !hasCards || isLocked;
                  const isSelected = selectedLevel === cfg.level;

                  return (
                    <button
                      key={cfg.level}
                      type="button"
                      disabled={disabled}
                      onClick={() => setSelectedLevel(cfg.level)}
                      title={
                        !hasCards
                          ? `Needs at least ${cfg.pairs} unique cards (deck has ${eligible.length})`
                          : isLocked
                            ? `Unlock by clearing Level ${cfg.level - 1} in under ${MATCH_LEVELS[cfg.level - 2]?.bronzeMs / 1000}s`
                            : cfg.label
                      }
                      className={cx(
                        'inline-flex basis-[calc(50%-0.25rem)] sm:basis-auto justify-center items-center gap-1.5 rounded-full sm:rounded-lg px-3 py-1.5 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[44px]',
                        isSelected ? 'bg-[var(--surface-card)] text-[var(--text-primary)] font-semibold shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        isLocked && 'text-[var(--text-tertiary)]',
                      )}
                    >
                      {isLocked && <Lock className="h-3 w-3 text-[var(--text-muted)] shrink-0" />}
                      <span>{cfg.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Target Times for Selected Level */}
              <div className="flex items-center justify-center gap-2 text-xs font-mono">
                <span className="text-amber-700 dark:text-amber-400 font-semibold">🥇 &lt;{currentLevelConfig.goldMs / 1000}s</span>
                <span className="text-[var(--text-tertiary)]">·</span>
                <span className="text-slate-600 dark:text-slate-300 font-semibold">🥈 &lt;{currentLevelConfig.silverMs / 1000}s</span>
                <span className="text-[var(--text-tertiary)]">·</span>
                <span className="text-amber-800 dark:text-amber-500 font-semibold">🥉 &lt;{currentLevelConfig.bronzeMs / 1000}s</span>
              </div>

              <button className="btn-primary rounded-full sm:rounded-xl !px-8 !py-3 min-h-[44px] text-base font-semibold mt-2" onClick={start}>
                {phase === 'done' ? <RotateCcw className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                {phase === 'done' ? 'Play again' : 'Start game'}
              </button>
            </div>
          </div>

          <div className="panel p-6">
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 sepia:text-stone-900">
              <Trophy className="h-4 w-4 text-amber-500" /> Leaderboard · {actualPairs} pairs
            </h3>
            {leaderboard.length === 0 ? (
              <p className="match-empty-leaderboard mt-6 text-center text-sm text-slate-400 sepia:text-stone-800">No scores yet. Set the first record!</p>
            ) : (
              <ol className="mt-4 space-y-2">
                {leaderboard.map((s, i) => {
                  const mine = result && phase === 'done' && s.ms === result.ms && s.pairs === result.pairs;
                  return (
                    <li
                      key={`${s.at}-${i}`}
                      className={cx(
                        'flex items-center gap-3 rounded-full sm:rounded-xl px-3.5 sm:px-3 py-2.5 text-sm',
                        mine ? 'bg-[var(--accent-subtle)] ring-1 ring-[var(--accent-primary)]/30' : 'bg-slate-50 dark:bg-slate-800/60',
                      )}
                    >
                      <span
                        className={cx(
                          'flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold',
                          i === 0 && 'bg-amber-400 text-white',
                          i === 1 && 'bg-slate-400 text-white',
                          i === 2 && 'bg-orange-400 text-white',
                          i > 2 && 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
                        )}
                      >
                        {i + 1}
                      </span>
                      <span className="flex-1 font-mono font-bold tabular-nums">{formatClock(s.ms)}</span>
                      <span className="text-xs text-slate-400">{new Date(s.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </motion.div>
      )}

        <div className="text-center text-[10px] sm:text-[11px] font-mono text-[var(--text-muted)] py-2 select-none">
          Games do not change SRS intervals; misses are listed in Weak Spots
        </div>
      </div>
    </div>
  );
}
