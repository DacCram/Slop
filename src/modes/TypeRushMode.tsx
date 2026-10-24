import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Flame, Heart, RotateCcw, Sparkles, Trophy, Zap } from 'lucide-react';
import type { Deck, SRSCard } from '../types';
import { FormattedCardText } from '../components/FormattedCardText';
import {
  calculateItemScore,
  createFallingItem,
  getBestTypeRushScore,
  getStreakMultiplier,
  matchFallingItem,
  saveBestTypeRushScore,
  type FallingItem,
} from '../lib/games/typeRush';
import { cx, shuffle } from '../lib/util';

export interface TypeRushModeProps {
  deck: Deck;
  onExit: () => void;
}

export function TypeRushMode({ deck, onExit }: TypeRushModeProps) {
  const [typedInput, setTypedInput] = useState('');
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(() => getBestTypeRushScore());
  const [streak, setStreak] = useState(0);
  const [lives, setLives] = useState(3);
  const [wave, setWave] = useState(1);
  const [isGameOver, setIsGameOver] = useState(false);
  const [activeItems, setActiveItems] = useState<FallingItem[]>([]);
  const [clearedTotal, setClearedTotal] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const cardPoolRef = useRef<SRSCard[]>([]);
  const poolIndexRef = useRef(0);
  const lastSpawnTimeRef = useRef(Date.now());
  const lastFrameTimeRef = useRef(Date.now());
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

  // Main game loop
  useEffect(() => {
    if (isGameOver) return;

    const loop = () => {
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
            // Reached bottom
            lostLives += 1;
          } else {
            next.push({ ...item, y: nextY });
          }
        }

        if (lostLives > 0) {
          setStreak(0);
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
  }, [isGameOver, wave, activeItems.length, spawnItem]);

  // Check typed input against falling items
  const handleInputChange = (text: string) => {
    setTypedInput(text);
    const matched = matchFallingItem(text, activeItems);

    if (matched) {
      const multiplier = getStreakMultiplier(streak);
      const points = calculateItemScore(matched.y, multiplier);

      setScore((s) => {
        const nextScore = s + points;
        saveBestTypeRushScore(nextScore);
        if (nextScore > bestScore) setBestScore(nextScore);
        return nextScore;
      });

      setStreak((st) => st + 1);
      setClearedTotal((c) => c + 1);
      setTypedInput('');
      setActiveItems((prev) => prev.filter((it) => it.id !== matched.id));
    }
  };

  const handleRestart = () => {
    setScore(0);
    setStreak(0);
    setLives(3);
    setWave(1);
    setIsGameOver(false);
    setActiveItems([]);
    setClearedTotal(0);
    setTypedInput('');
    cardPoolRef.current = shuffle(deck.cards.filter((c) => !c.hidden));
    poolIndexRef.current = 0;
    lastSpawnTimeRef.current = Date.now();
  };

  // Keep focus on input
  useEffect(() => {
    if (!isGameOver) {
      inputRef.current?.focus();
    }
  }, [isGameOver]);

  const multiplier = useMemo(() => getStreakMultiplier(streak), [streak]);

  if (deck.cards.length === 0) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4 shadow-xl">
          <p className="text-sm text-[var(--text-secondary)]">No cards in this deck to play Type Rush.</p>
          <button type="button" onClick={onExit} className="btn-secondary w-full py-3 text-xs font-semibold rounded-xl">
            Exit
          </button>
        </div>
      </div>
    );
  }

  if (isGameOver) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-4 sm:p-6 text-center">
        <div className="max-w-md w-full bg-[var(--surface-elevated)] border border-rose-500/30 rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl relative overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-rose-400/50 to-transparent" />

          <div className="inline-flex p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400">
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
              className="btn-primary w-full py-3.5 text-xs font-bold rounded-2xl flex items-center justify-center gap-2 cursor-pointer shadow-lg"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Play Again</span>
            </button>
            <button
              type="button"
              onClick={onExit}
              className="btn-secondary w-full py-3 text-xs font-semibold rounded-2xl cursor-pointer"
            >
              Exit to Deck
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen max-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col justify-between p-3 sm:p-5 select-none overflow-hidden relative">
      {/* Top HUD */}
      <div className="max-w-2xl w-full mx-auto flex items-center justify-between z-10">
        <button
          type="button"
          onClick={onExit}
          className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Exit</span>
        </button>

        <div className="flex items-center gap-3 font-mono font-bold text-xs">
          <div className="flex items-center gap-1 text-rose-400">
            {Array.from({ length: 3 }).map((_, i) => (
              <Heart
                key={i}
                className={cx('h-4 w-4', i < lives ? 'fill-rose-500 text-rose-500' : 'text-slate-600 opacity-40')}
              />
            ))}
          </div>

          <span className="px-2 py-0.5 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            Wave {wave}
          </span>

          {multiplier > 1 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse">
              {multiplier}x
            </span>
          )}

          <div className="text-right">
            <span className="text-[10px] text-[var(--text-secondary)] block leading-none">SCORE</span>
            <span className="text-sm font-extrabold text-[var(--text-primary)] tabular-nums">{score}</span>
          </div>
        </div>
      </div>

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
            Get ready... next term falling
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
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder="Type matching term..."
            className="w-full h-13 px-4 rounded-2xl border-2 border-[var(--accent)] bg-[var(--surface-elevated)] text-base font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]/20 shadow-xl"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck="false"
          />
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[var(--text-muted)] pointer-events-none">
            Auto-checks as you type
          </div>
        </div>
      </div>
    </div>
  );
}
