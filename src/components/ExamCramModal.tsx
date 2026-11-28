import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RotateCcw,
  Sparkles,
  Target,
  X,
  XCircle,
} from 'lucide-react';
import type { SRSCard } from '../types';
import { FormattedCardText } from './FormattedCardText';
import {
  buildExamCramQueue,
  formatExamCramHeader,
  type CramScoredCard,
} from '../lib/cramMode';
import { cx } from '../lib/util';

export interface ExamCramModalProps {
  cards: SRSCard[];
  daysRemaining: number;
  examName?: string;
  isOpen: boolean;
  onClose: () => void;
  onDrillComplete?: (nailedCount: number) => void;
}

export function ExamCramModal({
  cards,
  daysRemaining,
  examName,
  isOpen,
  onClose,
  onDrillComplete,
}: ExamCramModalProps) {
  const initialQueue = useMemo(() => buildExamCramQueue(cards), [cards]);

  const [queue, setQueue] = useState<CramScoredCard[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [nailedCount, setNailedCount] = useState(0);
  const [shakyCount, setShakyCount] = useState(0);
  const [secondsRemaining, setSecondsRemaining] = useState(900); // 15-minute timebox

  const timerRef = useRef<number | null>(null);

  // Initialize or reset queue when opened
  useEffect(() => {
    if (isOpen) {
      setQueue(initialQueue);
      setCurrentIndex(0);
      setIsFlipped(false);
      setIsComplete(false);
      setNailedCount(0);
      setShakyCount(0);
      setSecondsRemaining(900);
    }
  }, [isOpen, initialQueue]);

  // 15-minute timer
  useEffect(() => {
    if (!isOpen || isComplete) return;

    timerRef.current = window.setInterval(() => {
      setSecondsRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
      }
    };
  }, [isOpen, isComplete]);

  const currentItem: CramScoredCard | undefined = queue[currentIndex];

  const handleDecision = useCallback(
    (nailed: boolean) => {
      if (!currentItem) return;

      if (nailed) {
        setNailedCount((c) => c + 1);
      } else {
        setShakyCount((c) => c + 1);
        // Re-queue card to end of drill for another pass
        setQueue((prev) => [...prev, currentItem]);
      }

      if (currentIndex + 1 < queue.length) {
        setIsFlipped(false);
        setCurrentIndex((i) => i + 1);
      } else {
        setIsComplete(true);
        if (onDrillComplete) onDrillComplete(nailedCount + (nailed ? 1 : 0));
      }
    },
    [currentItem, currentIndex, queue.length, nailedCount, onDrillComplete],
  );

  // Keyboard controls
  useEffect(() => {
    if (!isOpen || isComplete) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setIsFlipped((f) => !f);
      } else if (e.key === '1' || e.key === 'ArrowLeft') {
        e.preventDefault();
        handleDecision(false);
      } else if (e.key === '2' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleDecision(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isComplete, handleDecision]);

  if (!isOpen) return null;

  const headerTitle = formatExamCramHeader(daysRemaining, initialQueue.length, examName);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Exam Cram Drill"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md"
    >
      <div className="w-full max-w-lg rounded-3xl border border-rose-500/30 bg-[var(--surface-elevated)] p-5 sm:p-7 shadow-2xl relative overflow-hidden text-[var(--text-primary)]">
        {/* Specular ambient edge */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-rose-400/50 to-transparent" />

        {/* Header with Exam Countdown */}
        <div className="flex items-center justify-between pb-3.5 border-b border-[var(--border-subtle)]">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="p-1 rounded-md bg-rose-500/20 text-rose-400 border border-rose-500/35">
                <Target className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                {headerTitle}
              </h2>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] font-mono">
              High-intensity weak spots and practice test miss drill
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1 text-xs font-mono font-bold text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/25">
              <Clock className="h-3 w-3" />
              <span>{Math.floor(secondsRemaining / 60)}:{(secondsRemaining % 60).toString().padStart(2, '0')}</span>
            </span>

            <button
              type="button"
              onClick={onClose}
              data-testid="cram-close-btn"
              className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-inset)] transition cursor-pointer"
              aria-label="Close cram drill"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {isComplete ? (
          <div className="py-8 text-center space-y-5">
            <div className="inline-flex p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
              <CheckCircle2 className="h-8 w-8" />
            </div>

            <div className="space-y-1">
              <h3 className="text-xl font-bold font-sans">Exam Cram Drill Complete</h3>
              <p className="text-sm text-[var(--text-secondary)]">
                {nailedCount} cards nailed · {shakyCount} reinforced during session
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--surface-inset)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] max-w-sm mx-auto leading-relaxed">
              Targeted high-urgency cards have been prioritized and reinforced. Repeat anytime before your exam!
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={onClose}
                className="btn-primary w-full py-3.5 text-xs font-bold rounded-xl cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : currentItem ? (
          <div className="py-4 space-y-4">
            {/* Priority Reason Badge & Progress */}
            <div className="flex items-center justify-between text-xs font-mono">
              <div className="flex items-center gap-1.5">
                {currentItem.reason === 'test-miss' && (
                  <span className="text-[10px] font-bold text-rose-400 bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <XCircle className="h-3 w-3" />
                    <span>Practice Test Miss</span>
                  </span>
                )}
                {currentItem.reason === 'lapse' && (
                  <span className="text-[10px] font-bold text-amber-400 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" />
                    <span>Review Lapse</span>
                  </span>
                )}
                {currentItem.reason === 'due' && (
                  <span className="text-[10px] font-bold text-sky-400 bg-sky-500/15 border border-sky-500/30 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    <span>Due Review</span>
                  </span>
                )}
                {currentItem.reason === 'weak' && (
                  <span className="text-[10px] font-bold text-indigo-400 bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <Sparkles className="h-3 w-3" />
                    <span>Low Ease</span>
                  </span>
                )}
              </div>

              <span className="text-xs font-bold text-[var(--text-secondary)]">
                Card {currentIndex + 1} of {queue.length}
              </span>
            </div>

            {/* Flashcard container */}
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
                'min-h-[220px] rounded-2xl border p-5 flex flex-col justify-between cursor-pointer transition-all duration-200 select-none shadow-inner',
                'bg-[var(--surface-inset)] border-[var(--border-subtle)] hover:border-rose-500/40',
              )}
            >
              <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                <span>{isFlipped ? 'Answer' : 'Exam Concept'}</span>
                <span className="flex items-center gap-1 text-[10px] opacity-75">
                  <RotateCcw className="h-3 w-3" /> Tap<span className="hidden sm:inline"> or Space</span> to Flip
                </span>
              </div>

              <div className="my-auto py-4 flex items-center justify-center text-center">
                <FormattedCardText
                  text={isFlipped ? currentItem.card.back : currentItem.card.front}
                  isAnswer={isFlipped}
                />
              </div>

              <div className="text-center text-[10px] font-mono text-[var(--text-muted)]">
                {isFlipped ? 'Answer revealed · Rate your certainty' : 'Formulate the exact answer'}
              </div>
            </div>

            {/* Decision buttons */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                data-testid="cram-shaky-btn"
                onClick={() => handleDecision(false)}
                className="min-h-[48px] rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98] cursor-pointer"
              >
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span>Still Shaky (1)</span>
              </button>

              <button
                type="button"
                data-testid="cram-nailed-btn"
                onClick={() => handleDecision(true)}
                className="min-h-[48px] rounded-xl border border-emerald-500/40 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98] cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Nailed It (2)</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="py-8 text-center text-sm text-[var(--text-secondary)]">
            No priority cards found for this exam scope. All concepts are in good shape!
          </div>
        )}
      </div>
    </div>
  );
}
