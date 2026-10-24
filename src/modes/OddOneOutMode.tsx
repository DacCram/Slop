import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, HelpCircle, RotateCcw, Sparkles, Target, Trophy, XCircle } from 'lucide-react';
import type { Deck } from '../types';
import { FormattedCardText } from '../components/FormattedCardText';
import { generateOddOneOutRound, type OddOneOutOption, type OddOneOutRound } from '../lib/games/oddOneOut';
import { cx } from '../lib/util';

export interface OddOneOutModeProps {
  decks: Deck[];
  onExit: () => void;
}

const TOTAL_ROUNDS = 10;

export function OddOneOutMode({ decks, onExit }: OddOneOutModeProps) {
  const [roundNumber, setRoundNumber] = useState(1);
  const [currentRound, setCurrentRound] = useState<OddOneOutRound | null>(() =>
    generateOddOneOutRound(decks, 1),
  );
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [isEvaluated, setIsEvaluated] = useState(false);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [correctTotal, setCorrectTotal] = useState(0);
  const [isComplete, setIsComplete] = useState(false);

  // Advance to next round
  const handleNextRound = useCallback(() => {
    if (roundNumber >= TOTAL_ROUNDS) {
      setIsComplete(true);
      return;
    }

    const nextR = roundNumber + 1;
    const nextRoundData = generateOddOneOutRound(decks, nextR);
    if (!nextRoundData) {
      setIsComplete(true);
      return;
    }

    setRoundNumber(nextR);
    setCurrentRound(nextRoundData);
    setSelectedCardId(null);
    setIsEvaluated(false);
  }, [roundNumber, decks]);

  // Handle player selection
  const handleSelectOption = useCallback(
    (option: OddOneOutOption) => {
      if (isEvaluated || !currentRound) return;

      setSelectedCardId(option.cardId);
      setIsEvaluated(true);

      if (option.isOdd) {
        const bonus = Math.min(300, 100 + streak * 25);
        setScore((s) => s + bonus);
        setStreak((st) => st + 1);
        setCorrectTotal((c) => c + 1);
      } else {
        setStreak(0);
      }
    },
    [isEvaluated, currentRound, streak],
  );

  // Keyboard shortcut: 1, 2, 3, 4 to select, Space/Enter to advance
  useEffect(() => {
    if (isComplete) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (!isEvaluated && currentRound) {
        if (['1', '2', '3', '4'].includes(e.key)) {
          const idx = parseInt(e.key, 10) - 1;
          const opt = currentRound.options[idx];
          if (opt) handleSelectOption(opt);
        }
      } else if (isEvaluated) {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          handleNextRound();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isComplete, isEvaluated, currentRound, handleSelectOption, handleNextRound]);

  const handleRestart = () => {
    setRoundNumber(1);
    setCurrentRound(generateOddOneOutRound(decks, 1));
    setSelectedCardId(null);
    setIsEvaluated(false);
    setScore(0);
    setStreak(0);
    setCorrectTotal(0);
    setIsComplete(false);
  };

  if (!currentRound && !isComplete) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4 shadow-xl">
          <HelpCircle className="h-10 w-10 text-[var(--accent)] mx-auto" />
          <h2 className="text-lg font-bold">More Cards Needed</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Odd One Out requires at least 4 cards (or 2 sets) to generate discrimination rounds.
          </p>
          <button type="button" onClick={onExit} className="btn-secondary w-full py-3 text-xs font-semibold rounded-xl">
            Exit to Hub
          </button>
        </div>
      </div>
    );
  }

  if (isComplete) {
    const accuracy = Math.round((correctTotal / TOTAL_ROUNDS) * 100);

    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-4 sm:p-6 text-center">
        <div className="max-w-md w-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl relative overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--accent)]/50 to-transparent" />

          <div className="inline-flex p-3 rounded-2xl bg-[var(--accent-subtle)] border border-[var(--accent)]/30 text-[var(--accent)]">
            <Trophy className="h-8 w-8" />
          </div>

          <div className="space-y-1">
            <h2 className="text-2xl font-black tracking-tight">Discrimination Drill Complete</h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {correctTotal} of {TOTAL_ROUNDS} outliers identified ({accuracy}%)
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

            <div className="p-4 rounded-2xl bg-[var(--surface-inset)] border border-[var(--border-subtle)] space-y-1">
              <span className="text-[10px] font-mono uppercase font-bold text-emerald-400">
                Accuracy
              </span>
              <div className="text-2xl font-black font-mono text-emerald-300">
                {accuracy}%
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 pt-2">
            <button
              type="button"
              onClick={handleRestart}
              data-testid="oddoneout-retry-btn"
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
              Exit to Games Hub
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col justify-between p-3 sm:p-6 select-none">
      {/* Top HUD */}
      <div className="max-w-2xl w-full mx-auto flex items-center justify-between">
        <button
          type="button"
          onClick={onExit}
          className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Exit</span>
        </button>

        <div className="flex items-center gap-3 font-mono font-bold text-xs">
          <span className="px-2.5 py-1 rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            Round {roundNumber} of {TOTAL_ROUNDS}
          </span>

          {streak > 1 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
              {streak} streak
            </span>
          )}

          <div className="text-right">
            <span className="text-[10px] text-[var(--text-secondary)] block leading-none">SCORE</span>
            <span className="text-sm font-extrabold text-[var(--text-primary)] tabular-nums">{score}</span>
          </div>
        </div>
      </div>

      {/* Main Play Area */}
      <div className="max-w-2xl w-full mx-auto my-auto py-4 space-y-4">
        <div className="text-center space-y-1">
          <span className="text-[10px] font-mono uppercase font-bold text-[var(--accent)] tracking-widest block">
            Discrimination Training
          </span>
          <h2 className="text-lg sm:text-xl font-bold font-sans">
            Which concept doesn&apos;t belong?
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Three cards share a common theme ({currentRound?.commonTheme}); one is the outlier.
          </p>
        </div>

        {/* 4 Cards Grid / Stack (min 48px touch height, 390px mobile-first) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          {currentRound?.options.map((option, idx) => {
            const isSelected = selectedCardId === option.cardId;
            const isOutlier = option.isOdd;

            let cardStyle = 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:border-[var(--accent)]/50';

            if (isEvaluated) {
              if (isOutlier) {
                cardStyle = 'border-emerald-500 bg-emerald-500/15 ring-2 ring-emerald-500/30 text-emerald-200';
              } else if (isSelected && !isOutlier) {
                cardStyle = 'border-rose-500 bg-rose-500/15 ring-2 ring-rose-500/30 text-rose-200';
              } else {
                cardStyle = 'border-[var(--border-subtle)] bg-[var(--surface-inset)] opacity-50';
              }
            }

            return (
              <button
                key={option.cardId}
                type="button"
                data-testid={`oddoneout-option-${idx}`}
                disabled={isEvaluated}
                onClick={() => handleSelectOption(option)}
                className={cx(
                  'min-h-[80px] sm:min-h-[96px] rounded-2xl border p-4 text-left transition-all relative overflow-hidden flex flex-col justify-between cursor-pointer focus:outline-none',
                  cardStyle,
                )}
              >
                <div className="flex items-center justify-between text-[10px] font-mono font-bold opacity-70 mb-1">
                  <span>Option {idx + 1}</span>
                  {isEvaluated && isOutlier && (
                    <span className="text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Outlier
                    </span>
                  )}
                  {isEvaluated && isSelected && !isOutlier && (
                    <span className="text-rose-400 flex items-center gap-1">
                      <XCircle className="h-3.5 w-3.5" /> Belongs to theme
                    </span>
                  )}
                </div>

                <div className="text-xs sm:text-sm font-semibold leading-snug">
                  {option.text}
                </div>

                <div className="mt-2 text-[10px] font-mono opacity-50 truncate">
                  {isEvaluated ? option.deckTitle : 'Tap to select'}
                </div>
              </button>
            );
          })}
        </div>

        {/* Post-Selection 1-Line Explanation */}
        {isEvaluated && currentRound && (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-4 space-y-3 animate-in fade-in duration-200">
            <div className="flex items-start gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)] shrink-0 mt-0.5" />
              <p className="text-xs text-[var(--text-primary)] font-medium leading-relaxed">
                {currentRound.explanation}
              </p>
            </div>

            <button
              type="button"
              data-testid="oddoneout-next-btn"
              onClick={handleNextRound}
              className="btn-primary w-full py-3 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
            >
              <span>{roundNumber < TOTAL_ROUNDS ? 'Next Round' : 'Finish Drill'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <div className="max-w-2xl w-full mx-auto text-center text-[11px] font-mono text-[var(--text-muted)] pb-2">
        Hotkeys: Keys 1 to 4 to choose · Space/Enter to advance
      </div>
    </div>
  );
}
