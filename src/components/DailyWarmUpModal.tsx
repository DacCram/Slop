import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  CheckCircle2,
  Clock,
  Flame,
  RotateCcw,
  X,
} from 'lucide-react';
import type { Deck } from '../types';
import { FormattedCardText } from './FormattedCardText';
import {
  recordWarmUpCompletion,
  selectWarmUpCards,
  type WarmUpCardItem,
} from '../lib/warmup';
import { useOptionalStore } from '../store/StoreContext';
import { cx } from '../lib/util';

export interface DailyWarmUpModalProps {
  decks: Deck[];
  isOpen: boolean;
  onClose: () => void;
  onStartReview?: () => void;
  onSuccess?: (addedCount: number) => void;
}

export function DailyWarmUpModal({
  decks,
  isOpen,
  onClose,
  onStartReview,
  onSuccess,
}: DailyWarmUpModalProps) {
  const optionalStore = useOptionalStore();
  const warmUpItems = useMemo(() => selectWarmUpCards(decks), [decks]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [timeRemainingSec, setTimeRemainingSec] = useState(120); // 2 minutes

  const timerRef = useRef<number | null>(null);

  // 2-minute total countdown
  useEffect(() => {
    if (!isOpen || isComplete) return;

    timerRef.current = window.setInterval(() => {
      setTimeRemainingSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
      }
    };
  }, [isOpen, isComplete]);

  // Reset state when opening
  useEffect(() => {
    if (isOpen) {
      setCurrentIndex(0);
      setIsFlipped(false);
      setIsComplete(false);
      setConfirmDiscardOpen(false);
      setTimeRemainingSec(120);
    }
  }, [isOpen]);

  const currentItem: WarmUpCardItem | undefined = warmUpItems[currentIndex];

  const handleClose = useCallback(() => {
    if ((currentIndex > 0 || isFlipped) && !isComplete) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  }, [currentIndex, isFlipped, isComplete, onClose]);

  const handleNext = useCallback(() => {
    if (currentIndex + 1 < warmUpItems.length) {
      setIsFlipped(false);
      setCurrentIndex((idx) => idx + 1);
    } else {
      // Completed warm-up sprint!
      recordWarmUpCompletion(warmUpItems.length);
      optionalStore?.recordCardsCovered?.(warmUpItems.length);
      setIsComplete(true);
      if (onSuccess) onSuccess(warmUpItems.length);
    }
  }, [currentIndex, warmUpItems.length, onSuccess, optionalStore]);

  const handleGrade = useCallback((gotIt: boolean) => {
    if (!gotIt && currentItem) {
      optionalStore?.recordCardMisses?.([currentItem.card.id], 'review');
    }
    handleNext();
  }, [currentItem, handleNext, optionalStore]);

  // Keyboard shortcut: Space to flip, Enter to advance
  useEffect(() => {
    if (!isOpen || isComplete) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!isFlipped) {
          setIsFlipped(true);
        } else {
          handleNext();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isComplete, isFlipped, handleNext]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Daily Warm-Up"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-md"
    >
      <div
        className={cx(
          'w-full max-w-lg rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-5 sm:p-7 shadow-2xl relative overflow-hidden text-[var(--text-primary)]',
        )}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-amber-400/40 to-transparent" />

        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <Flame className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold font-sans tracking-tight">Daily Warm-Up</h2>
              <p className="text-[11px] text-[var(--text-secondary)] font-mono">
                2-minute mixed retrieval primer · Rapid warmup (does not affect SRS intervals)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1 text-xs font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/25">
              <Clock className="h-3 w-3" />
              <span>{Math.floor(timeRemainingSec / 60)}:{(timeRemainingSec % 60).toString().padStart(2, '0')}</span>
            </span>

            <button
              type="button"
              onClick={handleClose}
              data-testid="warmup-close-btn"
              className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-inset)] transition"
              aria-label="Close warm-up"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        {confirmDiscardOpen ? (
          <div className="py-6 text-center space-y-4">
            <AlertTriangle className="h-8 w-8 text-amber-400 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-base font-bold font-sans">Discard warm-up?</h3>
              <p className="text-xs text-[var(--text-secondary)] max-w-xs mx-auto">
                You are currently in the middle of a warm-up sprint. Exiting now will discard this round.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="btn-secondary px-4 py-2 text-xs font-semibold rounded-xl"
              >
                Resume Warm-Up
              </button>
              <button
                type="button"
                data-testid="warmup-confirm-discard-btn"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  onClose();
                }}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 hover:bg-rose-500/30 transition cursor-pointer"
              >
                Discard &amp; Exit
              </button>
            </div>
          </div>
        ) : isComplete ? (
          <div className="py-8 text-center space-y-5">
            <div className="inline-flex p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
              <CheckCircle2 className="h-8 w-8" />
            </div>

            <div className="space-y-1">
              <h3 className="text-xl font-bold font-sans">Warm-Up Completed!</h3>
              <p className="text-sm text-[var(--text-secondary)]">
                {warmUpItems.length} cards retrieved · Memory pathways primed for today&apos;s study
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[var(--surface-inset)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
              Your memory retrieval pathways are primed. Keep this momentum going with your full review queue.
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              {onStartReview && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartReview();
                  }}
                  className="btn-primary flex-1 py-3 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Brain className="h-4 w-4" />
                  <span>Start Review Queue</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary flex-1 py-3 text-xs font-semibold rounded-xl cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : currentItem ? (
          <div className="py-4 space-y-4">
            {/* Context badges */}
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-[11px] font-bold text-[var(--accent)] bg-[var(--accent-subtle)] px-2.5 py-0.5 rounded-lg border border-[var(--accent)]/20 truncate max-w-[200px]">
                {currentItem.deckTitle}
              </span>

              <div className="flex items-center gap-2">
                {currentItem.reason === 'weakest' && (
                  <span className="text-[10px] uppercase font-bold text-amber-400 bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" />
                    <span>Weak spot</span>
                  </span>
                )}
                <span className="text-xs font-bold text-[var(--text-secondary)]">
                  {currentIndex + 1} of {warmUpItems.length}
                </span>
              </div>
            </div>

            {/* Flashcard Body */}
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
                'min-h-[200px] rounded-2xl border p-5 flex flex-col justify-between cursor-pointer transition-all duration-200 select-none shadow-inner',
                'bg-[var(--surface-inset)] border-[var(--border-subtle)] hover:border-[var(--accent)]/40',
              )}
            >
              <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                <span>{isFlipped ? 'Answer' : 'Question / Prompt'}</span>
                <span className="flex items-center gap-1 text-[10px] opacity-75">
                  <RotateCcw className="h-3 w-3" /> Tap to flip
                </span>
              </div>

              <div className="my-auto py-4 flex items-center justify-center text-center">
                <FormattedCardText
                  text={isFlipped ? currentItem.card.back : currentItem.card.front}
                  isAnswer={isFlipped}
                />
              </div>

              <div className="text-center text-[10px] font-mono text-[var(--text-muted)]">
                {isFlipped ? 'Answer revealed · Tap next when recalled' : 'Recap the concept in your mind'}
              </div>
            </div>

            {/* Action buttons */}
            <div className="pt-2 flex items-center gap-2">
              {!isFlipped ? (
                <button
                  type="button"
                  data-testid="warmup-flip-btn"
                  onClick={() => setIsFlipped(true)}
                  className="btn-secondary w-full py-3 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reveal Answer<span className="hidden sm:inline"> (Space)</span></span>
                </button>
              ) : (
                <div className="flex items-center gap-2 w-full">
                  <button
                    type="button"
                    data-testid="warmup-miss-btn"
                    onClick={() => handleGrade(false)}
                    className="btn-secondary flex-1 py-3 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Missed</span>
                  </button>
                  <button
                    type="button"
                    data-testid="warmup-next-btn"
                    onClick={() => handleGrade(true)}
                    className="btn-primary flex-1 py-3 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>{currentIndex + 1 < warmUpItems.length ? 'Got It' : 'Finish Warm-Up'}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="py-8 text-center text-sm text-[var(--text-secondary)]">
            No cards found to warm up. Add cards to your decks to begin!
          </div>
        )}
      </div>
    </div>
  );
}
