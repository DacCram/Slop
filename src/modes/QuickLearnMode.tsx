import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, RotateCcw, Sparkles, Timer, XCircle } from 'lucide-react';
import type { Deck, SRSCard } from '../types';
import { useStore } from '../store/StoreContext';
import { FormattedCardText } from '../components/FormattedCardText';
import {
  calculateQuickLearnStats,
  getUnseenCards,
  recordQuickLearnGraduation,
  type QuickLearnCardResult,
} from '../lib/quickLearn';
import { cx } from '../lib/util';

export interface QuickLearnModeProps {
  deck: Deck;
  onExit: () => void;
  onStartDeepLearn?: () => void;
}

export function QuickLearnMode({ deck, onExit, onStartDeepLearn }: QuickLearnModeProps) {
  const { updateCard } = useStore();
  const unseenCards = useMemo(() => getUnseenCards(deck.cards), [deck.cards]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [results, setResults] = useState<QuickLearnCardResult[]>([]);
  const [isComplete, setIsComplete] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(30);

  const cardStartTimeRef = useRef(Date.now());
  const timerRef = useRef<number | null>(null);

  const currentCard: SRSCard | undefined = unseenCards[currentIndex];

  // 30-second pacing timer
  useEffect(() => {
    if (isComplete || !currentCard) return;

    setSecondsRemaining(30);
    cardStartTimeRef.current = Date.now();

    timerRef.current = window.setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
      }
    };
  }, [currentIndex, isComplete, currentCard]);

  const handleCardDecision = useCallback(
    (gotIt: boolean) => {
      if (!currentCard) return;

      const timeSpentSec = Math.max(1, Math.round((Date.now() - cardStartTimeRef.current) / 1000));
      const result: QuickLearnCardResult = {
        cardId: currentCard.id,
        deckId: deck.id,
        gotIt,
        timeSpentSec,
      };

      const nextResults = [...results, result];
      setResults(nextResults);

      // If user got it, update card in store so it enters SRS as seen
      if (gotIt) {
        const nowIso = new Date().toISOString();
        const tomorrowIso = new Date(Date.now() + 86400000).toISOString();
        updateCard(deck.id, {
          ...currentCard,
          reps: 1,
          interval: 1,
          easeFactor: currentCard.easeFactor ?? 2.5,
          lastStudied: nowIso,
          due: tomorrowIso,
        });
      }

      if (currentIndex + 1 < unseenCards.length) {
        setIsFlipped(false);
        setCurrentIndex((i) => i + 1);
      } else {
        // Complete session
        const graduated = nextResults.filter((r) => r.gotIt).map((r) => r.cardId);
        const queued = nextResults.filter((r) => !r.gotIt).map((r) => r.cardId);
        recordQuickLearnGraduation(deck.id, graduated, queued);
        setIsComplete(true);
      }
    },
    [currentCard, currentIndex, unseenCards.length, results, deck.id, updateCard],
  );

  // Keyboard navigation
  useEffect(() => {
    if (isComplete) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setIsFlipped((f) => !f);
      } else if (e.key === '1' || e.key === 'ArrowLeft') {
        e.preventDefault();
        handleCardDecision(false);
      } else if (e.key === '2' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleCardDecision(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isComplete, handleCardDecision]);

  const stats = useMemo(() => calculateQuickLearnStats(results), [results]);

  if (unseenCards.length === 0 && !isComplete) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4 shadow-xl">
          <Sparkles className="h-10 w-10 text-[var(--accent)] mx-auto" />
          <h2 className="text-xl font-bold">All Cards Familiar!</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Every card in this set has already been introduced. Launch Learn Mode or SRS Review to keep practicing.
          </p>
          <div className="flex flex-col gap-2 pt-2">
            {onStartDeepLearn && (
              <button
                type="button"
                onClick={onStartDeepLearn}
                className="btn-primary w-full py-3 text-sm font-bold rounded-xl"
              >
                Open Learn Mode
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="btn-secondary w-full py-3 text-sm font-semibold rounded-xl"
            >
              Back to Deck
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isComplete) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-4 sm:p-6 text-center">
        <div className="max-w-md w-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl relative overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--accent)]/40 to-transparent" />
          
          <div className="inline-flex p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
            <CheckCircle2 className="h-8 w-8" />
          </div>

          <div className="space-y-1">
            <h2 className="text-2xl font-extrabold tracking-tight">Quick-Learn Complete</h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {stats.total} unseen cards surveyed at {stats.avgTimeSec}s avg pace
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="p-4 rounded-2xl bg-[var(--surface-inset)] border border-emerald-500/30 text-left space-y-1">
              <span className="text-[10px] font-mono uppercase font-bold text-emerald-400 tracking-wider">
                Graduated (Got It)
              </span>
              <div className="text-2xl font-black font-mono text-[var(--text-primary)]">
                {stats.graduated}
              </div>
              <span className="text-[11px] text-[var(--text-secondary)]">
                Advanced to Familiar (stage 1)
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--surface-inset)] border border-rose-500/30 text-left space-y-1">
              <span className="text-[10px] font-mono uppercase font-bold text-rose-400 tracking-wider">
                Needs Focus (Not Yet)
              </span>
              <div className="text-2xl font-black font-mono text-[var(--text-primary)]">
                {stats.queuedForLearn}
              </div>
              <span className="text-[11px] text-[var(--text-secondary)]">
                Queued for Learn rounds
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-3 pt-2">
            {onStartDeepLearn && stats.queuedForLearn > 0 && (
              <button
                type="button"
                onClick={onStartDeepLearn}
                data-testid="quick-learn-start-deep"
                className="btn-primary w-full py-3.5 text-sm font-bold rounded-2xl shadow-lg cursor-pointer"
              >
                Start Learn Mode ({stats.queuedForLearn} cards)
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              data-testid="quick-learn-done-btn"
              className="btn-secondary w-full py-3 text-sm font-semibold rounded-2xl cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col justify-between p-3 sm:p-6 select-none">
      {/* Top Header & Pacing Bar */}
      <div className="max-w-2xl w-full mx-auto space-y-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onExit}
            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Exit</span>
          </button>

          <span className="text-xs font-mono font-bold text-[var(--text-secondary)]">
            Card {currentIndex + 1} of {unseenCards.length}
          </span>

          <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-[var(--accent)] bg-[var(--accent-subtle)] px-2.5 py-1 rounded-full border border-[var(--accent)]/20">
            <Timer className="h-3.5 w-3.5" />
            <span>{secondsRemaining}s</span>
          </div>
        </div>

        {/* 30s Pacing Progress Bar */}
        <div className="h-1.5 w-full bg-[var(--surface-inset)] rounded-full overflow-hidden border border-[var(--border-subtle)]">
          <div
            className={cx(
              'h-full transition-all duration-1000 ease-linear rounded-full',
              secondsRemaining <= 5 ? 'bg-rose-500' : 'bg-[var(--accent)]',
            )}
            style={{ width: `${Math.min(100, (secondsRemaining / 30) * 100)}%` }}
          />
        </div>
      </div>

      {/* Main Flashcard Container */}
      <div className="max-w-2xl w-full mx-auto my-auto py-4">
        <div
          role="button"
          tabIndex={0}
          onClick={() => setIsFlipped((f) => !f)}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              setIsFlipped((f) => !f);
            }
          }}
          className={cx(
            'min-h-[280px] sm:min-h-[340px] rounded-3xl border p-6 sm:p-8 flex flex-col justify-between cursor-pointer transition-all duration-200 relative overflow-hidden shadow-xl',
            'bg-[var(--surface-elevated)] border-[var(--border-subtle)] hover:border-[var(--accent)]/40',
          )}
        >
          <div className="flex items-center justify-between text-xs font-mono uppercase tracking-wider text-[var(--text-secondary)]">
            <span>{isFlipped ? 'Answer' : 'Question / Prompt'}</span>
            <span className="flex items-center gap-1 text-[11px] opacity-75">
              <RotateCcw className="h-3 w-3" /> Tap or Space to Flip
            </span>
          </div>

          <div className="my-auto py-6 flex items-center justify-center text-center">
            {currentCard && (
              <FormattedCardText
                text={isFlipped ? currentCard.back : currentCard.front}
                isAnswer={isFlipped}
              />
            )}
          </div>

          <div className="text-center text-[11px] font-mono text-[var(--text-muted)]">
            {isFlipped ? 'Did you know this concept?' : 'Form your recall before flipping'}
          </div>
        </div>
      </div>

      {/* Action Buttons: 390px mobile first, min 48px height */}
      <div className="max-w-2xl w-full mx-auto pt-2 pb-4">
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <button
            type="button"
            data-testid="quick-learn-not-yet"
            onClick={() => handleCardDecision(false)}
            className="min-h-[52px] rounded-2xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
          >
            <XCircle className="h-5 w-5 shrink-0" />
            <span>Not Yet (1)</span>
          </button>

          <button
            type="button"
            data-testid="quick-learn-got-it"
            onClick={() => handleCardDecision(true)}
            className="min-h-[52px] rounded-2xl border border-emerald-500/40 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>Got It (2)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
