import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Heart, Play, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import type { Deck, SRSCard } from '../types';
import {
  calculateItemScore,
  createFallingItem,
  getBestTypeRushScore,
  getStreakMultiplier,
  matchFallingItem,
  saveBestTypeRushScore,
  type FallingItem,
} from '../lib/games/typeRush';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { GameBreakTimerBar } from '../components/GameBreakTimerBar';
import { cx, shuffle } from '../lib/util';

export interface TypeRushModeProps {
  deck: Deck;
  onExit: () => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
}

export function TypeRushMode({ deck, onExit, onSwitchMode }: TypeRushModeProps) {
  const [hasStarted, setHasStarted] = useState(false);
  const [typedInput, setTypedInput] = useState('');
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(() => getBestTypeRushScore());
  const [streak, setStreak] = useState(0);
  const [lives, setLives] = useState(3);
  const [wave, setWave] = useState(1);
  const [isGameOver, setIsGameOver] = useState(false);
  const [activeItems, setActiveItems] = useState<FallingItem[]>([]);
  const [clearedTotal, setClearedTotal] = useState(0);
  const [scoreFeedback, setScoreFeedback] = useState<{ text: string; id: string } | null>(null);
  const [isBreakPaused, setIsBreakPaused] = useState(false);
  const isBreakPausedRef = useRef(false);
  isBreakPausedRef.current = isBreakPaused;

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ paused: boolean }>;
      if (custom.detail) {
        setIsBreakPaused(Boolean(custom.detail.paused));
      }
    };
    window.addEventListener('slopcards:game-break-paused', handler);
    return () => window.removeEventListener('slopcards:game-break-paused', handler);
  }, []);

  const inputRef = useRef<HTMLInputElement>(null);
  const cardPoolRef = useRef<SRSCard[]>([]);
  const poolIndexRef = useRef(0);
  const lastSpawnTimeRef = useRef(Date.now());
  const lastFrameTimeRef = useRef(Date.now());
  const lastMatchTimeRef = useRef(0);
  const lastCatchCompletedTimestampRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);

  // Initialize pool
  useEffect(() => {
    cardPoolRef.current = shuffle(deck.cards.filter((c) => !c.hidden));
    poolIndexRef.current = 0;
  }, [deck.cards]);

  // Spawn helper
  const spawnItem = useCallback(() => {
    if (cardPoolRef.current.length === 0) return;

    if (poolIndexRef.current >= cardPoolRef.current.length) {
      cardPoolRef.current = shuffle(cardPoolRef.current);
      poolIndexRef.current = 0;
      setWave((w) => w + 1);
    }

    const card = cardPoolRef.current[poolIndexRef.current];
    poolIndexRef.current += 1;

    const newItem = createFallingItem(card, wave);
    setActiveItems((prev) => [...prev, newItem]);
  }, [wave]);

  // Start game handler: immediately spawns the first falling term
  const handleStartGame = useCallback(() => {
    setHasStarted(true);
    setIsGameOver(false);
    setScore(0);
    setStreak(0);
    setLives(3);
    setWave(1);
    setClearedTotal(0);
    setTypedInput('');
    cardPoolRef.current = shuffle(deck.cards.filter((c) => !c.hidden));
    poolIndexRef.current = 0;
    lastSpawnTimeRef.current = Date.now();
    lastFrameTimeRef.current = Date.now();

    if (cardPoolRef.current.length > 0) {
      const firstCard = cardPoolRef.current[0];
      poolIndexRef.current = 1;
      setActiveItems([createFallingItem(firstCard, 1)]);
    }
  }, [deck.cards]);

  // Main game loop
  useEffect(() => {
    if (!hasStarted || isGameOver) return;

    const loop = () => {
      if (isBreakPausedRef.current) {
        lastFrameTimeRef.current = Date.now();
        animFrameRef.current = requestAnimationFrame(loop);
        return;
      }

      const now = Date.now();
      const dt = (now - lastFrameTimeRef.current) / 1000;
      lastFrameTimeRef.current = now;

      // Spawn new item if interval elapsed and max active items not reached
      const spawnIntervalMs = Math.max(2200, 4500 - wave * 300);
      if (now - lastSpawnTimeRef.current > spawnIntervalMs && activeItems.length < 4) {
        lastSpawnTimeRef.current = now;
        spawnItem();
      }

      // Update positions
      setActiveItems((prev) => {
        const next: FallingItem[] = [];
        let lostLives = 0;

        for (const item of prev) {
          const nextY = item.y + item.speed * dt;
          if (nextY >= 95) {
            lostLives += 1;
          } else {
            next.push({ ...item, y: nextY });
          }
        }

        if (lostLives > 0) {
          setStreak(0);
          setTypedInput('');
          if (inputRef.current) inputRef.current.value = '';
          setLives((l) => {
            const rem = l - lostLives;
            if (rem <= 0) {
              setIsGameOver(true);
              return 0;
            }
            return rem;
          });
        }

        return next;
      });

      animFrameRef.current = requestAnimationFrame(loop);
    };

    lastFrameTimeRef.current = Date.now();
    animFrameRef.current = requestAnimationFrame(loop);

    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [hasStarted, isGameOver, wave, activeItems.length, spawnItem]);

  // Check typed input against falling items
  const handleInputChange = (text: string, eventTimeStamp?: number) => {
    if (isBreakPaused) return;

    // Discard keystrokes that arrived before catch completed (clear and ignore input events timestamped before new card rendered)
    if (
      eventTimeStamp !== undefined &&
      lastCatchCompletedTimestampRef.current > 0 &&
      eventTimeStamp <= lastCatchCompletedTimestampRef.current
    ) {
      if (inputRef.current) inputRef.current.value = '';
      setTypedInput('');
      return;
    }

    // Prevent trailing character bleed immediately following a match
    if (Date.now() - lastMatchTimeRef.current < 90) {
      if (inputRef.current) inputRef.current.value = '';
      setTypedInput('');
      return;
    }

    setTypedInput(text);
    const matched = matchFallingItem(text, activeItems);

    if (matched) {
      lastCatchCompletedTimestampRef.current = performance.now();
      lastMatchTimeRef.current = Date.now();

      const mult = getStreakMultiplier(streak);
      const points = calculateItemScore(matched.y, mult);
      const bonus = Math.max(10, Math.round((100 - matched.y) * 1.5));

      setScore((s) => {
        const nextScore = s + points;
        saveBestTypeRushScore(nextScore);
        if (nextScore > bestScore) setBestScore(nextScore);
        return nextScore;
      });

      setStreak((st) => st + 1);
      setClearedTotal((c) => c + 1);
      setTypedInput('');
      if (inputRef.current) inputRef.current.value = '';

      const feedbackId = `${Date.now()}-${Math.random()}`;
      setScoreFeedback({
        id: feedbackId,
        text: `+${points} pts (100 base + ${bonus} early-catch bonus${mult > 1 ? ` × ${mult}x` : ''})`,
      });
      setTimeout(() => {
        setScoreFeedback((cur) => (cur?.id === feedbackId ? null : cur));
      }, 1600);

      setActiveItems((prev) => prev.filter((it) => it.id !== matched.id));
    }
  };

  const handleRestart = () => {
    handleStartGame();
  };

  // Keep focus on input while playing
  useEffect(() => {
    if (hasStarted && !isGameOver) {
      inputRef.current?.focus();
    }
  }, [hasStarted, isGameOver]);

  const multiplier = useMemo(() => getStreakMultiplier(streak), [streak]);

  if (deck.cards.length === 0) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4 shadow-xl">
          <p className="text-sm text-[var(--text-secondary)]">No cards in this deck to play Type Rush.</p>
          <button type="button" onClick={onExit} className="btn-secondary w-full py-3 text-xs font-semibold rounded-full sm:rounded-xl cursor-pointer">
            Exit to Games Hub
          </button>
        </div>
      </div>
    );
  }

  // Pre-play Start Screen
  if (!hasStarted) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col justify-between p-3 sm:p-6 select-none">
        <header className="relative w-full rounded-full sm:rounded-none border sm:border-0 sm:border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/85 sm:bg-transparent p-1.5 sm:p-0 sm:pb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            aria-label="Exit to Games Hub"
            className="group inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center gap-1.5 rounded-full sm:rounded-none border border-[var(--border-subtle)] bg-[var(--bg-elevated)] sm:border-0 sm:bg-transparent text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
            <span className="hidden sm:inline">Exit to Games Hub</span>
          </button>

          {onSwitchMode && (
            <div className="flex items-center [justify-content:safe_center] min-w-0 overflow-x-auto no-scrollbar">
              <StudyModeSwitcher currentMode="typerush" onSelectMode={onSwitchMode} compact includeAllGames />
            </div>
          )}

          <GameBreakTimerBar onBackToStudy={onExit} onPauseStateChange={setIsBreakPaused} />
        </header>

        <div className="my-auto mx-auto max-w-md w-full glass-panel rounded-3xl p-6 sm:p-8 text-center space-y-5 border border-white/10 shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full sm:rounded-2xl bg-gradient-to-br from-rose-500/20 to-pink-500/20 border border-rose-500/30 text-rose-400 shadow-inner">
            <Sparkles className="h-7 w-7" />
          </div>

          <div className="space-y-1">
            <h2 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Type Rush · Speed Recall
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Definitions fall from above. Type the matching term against the clock.
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4 text-left space-y-2 text-xs">
            <div className="font-semibold uppercase tracking-wider text-[10px] text-rose-700 dark:text-rose-300">
              Scoring Breakdown
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              · <strong>100 base points</strong> per correctly typed term
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              · <strong>Early-catch bonus</strong>: up to +150 extra points for catching cards higher up
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              · <strong>Streak multiplier</strong>: 2x at 4 streak, 3x at 8 streak, 4x at 15 streak
            </p>
          </div>

          <div className="flex items-center justify-between px-2 text-xs font-mono text-[var(--text-secondary)]">
            <span>High Score</span>
            <strong className="text-amber-700 dark:text-amber-300 font-bold tabular-nums">{bestScore} pts</strong>
          </div>

          <button
            type="button"
            data-testid="typerush-start-btn"
            onClick={handleStartGame}
            className="btn-primary inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-full sm:rounded-2xl px-6 py-3.5 text-sm font-semibold shadow-sm hover:opacity-95 cursor-pointer transition"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>Start Type Rush</span>
          </button>
        </div>

        <div className="text-center space-y-1 pb-2">
          <p className="text-[11px] font-mono text-[var(--text-muted)]">
            Games do not change SRS intervals; misses are listed in Weak Spots
          </p>
          <p className="hidden sm:block text-[10px] font-mono text-[var(--text-muted)] opacity-75">
            Terms begin falling immediately when started
          </p>
        </div>
      </div>
    );
  }

  if (isGameOver) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-4 sm:p-6 text-center">
        <div className="max-w-md w-full bg-[var(--surface-elevated)] border border-rose-500/30 rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl relative overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-rose-400/50 to-transparent" />

          <div className="inline-flex p-3 rounded-full sm:rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400">
            <Trophy className="h-8 w-8" />
          </div>

          <div className="space-y-1">
            <h2 className="text-2xl font-black tracking-tight">Game Over</h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Wave {wave} reached · {clearedTotal} terms recalled
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 py-2 text-left">
            <div className="p-4 rounded-2xl bg-[var(--surface-inset)] border border-[var(--border-subtle)] space-y-1">
              <span className="text-[10px] font-mono uppercase font-bold text-[var(--text-secondary)]">
                Final Score
              </span>
              <div className="text-2xl font-black font-mono text-[var(--text-primary)]">
                {score}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--surface-inset)] border border-amber-500/30 space-y-1">
              <span className="text-[10px] font-mono uppercase font-bold text-amber-400">
                High Score
              </span>
              <div className="text-2xl font-black font-mono text-amber-300">
                {bestScore}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 pt-2">
            <button
              type="button"
              onClick={handleRestart}
              data-testid="typerush-retry-btn"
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
    <div
      className="h-dvh max-h-dvh sm:h-screen sm:max-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col justify-between p-2.5 sm:p-5 select-none overflow-hidden relative"
      style={{ height: 'var(--visual-viewport-height, 100dvh)' }}
    >
      {/* Top HUD */}
      <div className="max-w-3xl w-full mx-auto rounded-full sm:rounded-none border sm:border-0 border-[var(--border-subtle)] bg-[var(--surface-card)]/85 sm:bg-transparent p-1.5 sm:p-0 flex items-center justify-between gap-1.5 sm:gap-2 z-10">
        <button
          type="button"
          onClick={onExit}
          aria-label="Exit Type Rush"
          className="inline-flex h-9 w-9 sm:w-auto sm:min-h-[36px] sm:h-9 items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-0 sm:px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition shrink-0 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Exit</span>
        </button>

        {onSwitchMode && (
          <div className="hidden sm:flex items-center [justify-content:safe_center] min-w-0 overflow-x-auto no-scrollbar">
            <StudyModeSwitcher currentMode="typerush" onSelectMode={onSwitchMode} compact includeAllGames />
          </div>
        )}

        <div className="flex items-center gap-1 sm:gap-2 font-mono font-bold text-[11px] sm:text-xs shrink-0">
          <GameBreakTimerBar onBackToStudy={onExit} onPauseStateChange={setIsBreakPaused} />

          <div className="inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 sm:px-3 text-rose-400">
            {Array.from({ length: 3 }).map((_, i) => (
              <Heart
                key={i}
                className={cx('h-3.5 w-3.5 sm:h-4 sm:w-4', i < lives ? 'fill-rose-500 text-rose-500' : 'text-slate-600 opacity-40')}
              />
            ))}
          </div>

          <span className="inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center justify-center px-2.5 sm:px-3 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            <span className="sm:hidden">W{wave}</span>
            <span className="hidden sm:inline">Wave {wave}</span>
          </span>

          {multiplier > 1 && (
            <span className="inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center justify-center px-2.5 sm:px-3 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse">
              {multiplier}x
            </span>
          )}

          <div className="inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center justify-center gap-1 sm:gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 sm:px-3">
            <span className="hidden sm:inline text-[9px] sm:text-[10px] text-[var(--text-muted)] leading-none font-normal">
              SCORE
            </span>
            <span className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)] tabular-nums leading-none">{score}</span>
          </div>
        </div>
      </div>

      {/* Floating score feedback banner */}
      {scoreFeedback && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-none animate-in fade-in slide-in-from-top duration-150">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/20 px-3 py-1 text-xs font-mono font-bold text-emerald-300 shadow-lg backdrop-blur-md">
            {scoreFeedback.text}
          </span>
        </div>
      )}

      {/* Playfield Area with Falling Definitions */}
      <div className="flex-1 relative w-full max-w-2xl mx-auto my-2 overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-inset)]/60 backdrop-blur-xs">
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-rose-500/15 to-transparent" />

        {activeItems.map((item) => (
          <div
            key={item.id}
            className="absolute inset-x-4 sm:inset-x-8 transition-all duration-75 ease-linear"
            style={{ top: `${item.y}%` }}
          >
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/90 backdrop-blur-md p-3.5 sm:p-4 text-center shadow-lg">
              <span className="text-[9px] font-mono uppercase font-bold text-[var(--accent)] tracking-wider block mb-1">
                Type the matching term
              </span>
              <p className="text-xs sm:text-sm font-medium text-[var(--text-primary)] leading-snug break-words">
                {item.definition}
              </p>
            </div>
          </div>
        ))}

        {activeItems.length === 0 && (
          <div className="h-full flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
            Next term falling...
          </div>
        )}
      </div>

      {/* Bottom Input Field */}
      <div className="max-w-2xl w-full mx-auto z-10 pt-2 pb-2">
        <div className="relative">
          <input
            ref={inputRef}
            type="text"
            data-testid="typerush-input"
            value={typedInput}
            onChange={(e) => handleInputChange(e.target.value, e.timeStamp)}
            placeholder="Type matching term..."
            className="w-full h-12 sm:h-13 px-5 sm:px-4 rounded-full sm:rounded-2xl border-2 border-[var(--accent)] bg-[var(--surface-elevated)] text-base font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]/20 shadow-xl"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck="false"
          />
          <div className="hidden sm:block absolute right-3.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[var(--text-muted)] pointer-events-none">
            Auto-checks as you type
          </div>
        </div>

        <div className="hidden sm:block text-center text-[10px] sm:text-[11px] font-mono text-[var(--text-muted)] pt-2 select-none">
          Games do not change SRS intervals; misses are listed in Weak Spots
        </div>
      </div>
    </div>
  );
}
