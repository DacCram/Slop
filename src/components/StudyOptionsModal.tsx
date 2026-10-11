import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Brain,
  Folder as FolderIcon,
  LayoutGrid,
  Pencil,
  X,
} from 'lucide-react';
import type { Deck, Folder, StudyMode } from '../types';
import { getDeckCounts } from '../lib/counts';
import { cx } from '../lib/util';

interface StudyOptionsModalProps {
  open: boolean;
  deck: Deck | null;
  folder?: Folder | null;
  onClose: () => void;
  onStartSession: (deckId: string, mode: StudyMode, cardLimit?: number) => void;
  onOpenEditor: (deckId: string) => void;
}

export function StudyOptionsModal({
  open,
  deck,
  folder,
  onClose,
  onStartSession,
  onOpenEditor,
}: StudyOptionsModalProps) {
  const totalCards = deck?.cards.length ?? 0;

  // Counts for pills using unified counts engine
  const counts = useMemo(() => {
    if (!deck) return { new: 0, learning: 0, review: 0, total: 0 };
    return getDeckCounts(deck, { folder: folder ?? undefined, now: Date.now() });
  }, [deck, folder]);

  // Mode Selection: 'review' (SRS), 'flashcards', or 'match'
  const [selectedMode, setSelectedMode] = useState<StudyMode>('review');

  // Limit Selection: '10' | '20' | 'all' | 'custom'
  const [preset, setPreset] = useState<'10' | '20' | 'all' | 'custom'>(() => {
    if (totalCards <= 10) return 'all';
    return '20';
  });

  const [customCount, setCustomCount] = useState<number>(() => Math.min(20, Math.max(1, totalCards)));

  // Sync custom count when deck changes
  useEffect(() => {
    if (totalCards > 0) {
      if (totalCards <= 10) setPreset('all');
      else setPreset('20');
      setCustomCount(Math.min(20, totalCards));
    }
  }, [deck?.id, totalCards]);

  // Derived effective card count
  const effectiveLimit = useMemo(() => {
    if (preset === '10') return Math.min(10, totalCards);
    if (preset === '20') return Math.min(20, totalCards);
    if (preset === 'all') return totalCards;
    return Math.max(1, Math.min(customCount, totalCards));
  }, [preset, customCount, totalCards]);

  // Handle hotkeys (Enter to start, Esc to close)
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        if (deck) {
          onStartSession(deck.id, selectedMode, effectiveLimit);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, deck, selectedMode, effectiveLimit, onClose, onStartSession]);

  if (!open || !deck) return null;

  // Dynamic explanation subtext
  const getSubtext = () => {
    if (selectedMode === 'review') {
      const revDue = counts.learning + counts.review;
      if (revDue > 0) {
        const reviewPart = Math.min(effectiveLimit, revDue);
        const newPart = Math.max(0, effectiveLimit - reviewPart);
        return `Studying ${effectiveLimit} cards: prioritizes ${reviewPart} cards due for review first, then introduces ${newPart} new cards.`;
      }
      return `Studying ${effectiveLimit} cards: prioritizes new and due cards using SM-2 interval spaced repetition.`;
    }
    if (selectedMode === 'flashcards') {
      return `Studying ${effectiveLimit} cards: free study with instant 3D flips, shuffle, audio pronunciation, and no rating pressure.`;
    }
    return `Playing Match Game: timed scatter challenge with terms and definitions.`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-md"
      />

      {/* Modal Dialog */}
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        className="relative z-10 flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-zinc-950"
      >
        {/* Header */}
        <div className="border-b border-slate-100 p-6 pb-5 dark:border-white/[0.06]">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap mb-1.5">
                {folder && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-subtle)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent-primary)] border border-[var(--accent-primary)]/20">
                    <FolderIcon className="h-3 w-3" />
                    <span>{folder.name}</span>
                  </span>
                )}
                <span className="rounded-full bg-slate-100 dark:bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                  {totalCards} cards total
                </span>
              </div>

              <h2 className="font-sans text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-100">
                {deck.name}
              </h2>
            </div>

            <button
              onClick={onClose}
              className="icon-btn !h-8 !w-8 shrink-0"
              aria-label="Close dialog"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Quick Breakdown Pills */}
          <div className="mt-3.5 flex items-center gap-2 text-xs font-mono">
            <span className="flex items-center gap-1.5 rounded-lg border border-sky-500/20 bg-sky-500/10 px-2.5 py-0.5 font-semibold text-sky-600 dark:text-sky-400">
              <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
              {counts.new} New
            </span>
            <span className="flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-0.5 font-semibold text-amber-600 dark:text-amber-400">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              {counts.learning} Learning
            </span>
            <span className="flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-0.5 font-semibold text-emerald-600 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {counts.review} Due for Review
            </span>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-thin">
          {/* Section 1: Study Mode Selection */}
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 block mb-2.5">
              Select Study Mode
            </label>

            <div className="grid grid-cols-1 gap-2.5">
              {/* Option A: SM-2 */}
              <div
                onClick={() => setSelectedMode('review')}
                className={cx(
                  'group relative rounded-2xl border p-3.5 cursor-pointer transition-all flex items-start gap-3.5',
                  selectedMode === 'review'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] ring-2 ring-[var(--accent-primary)]/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-white/[0.08] dark:bg-zinc-900/40 dark:hover:border-white/20',
                )}
              >
                <div className={cx(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition',
                  selectedMode === 'review'
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-md shadow-[var(--accent-glow)]'
                    : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400',
                )}>
                  <Brain className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                      Spaced Repetition (Anki SM-2)
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                      Retention
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                    Scheduled reviews with Again, Hard, Good, and Easy rating buttons to build long-term memory.
                  </p>
                </div>
              </div>

              {/* Option B: Casual Flashcards */}
              <div
                onClick={() => setSelectedMode('flashcards')}
                className={cx(
                  'group relative rounded-2xl border p-3.5 cursor-pointer transition-all flex items-start gap-3.5',
                  selectedMode === 'flashcards'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] ring-2 ring-[var(--accent-primary)]/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-white/[0.08] dark:bg-zinc-900/40 dark:hover:border-white/20',
                )}
              >
                <div className={cx(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition',
                  selectedMode === 'flashcards'
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-md shadow-[var(--accent-glow)]'
                    : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400',
                )}>
                  <BookOpen className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                      Casual Flashcards (Quizlet Style)
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider font-mono text-[var(--accent-primary)] bg-[var(--accent-subtle)] border border-[var(--accent-primary)]/20 px-2 py-0.5 rounded-full">
                      Free Study
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                    Free study with 3D flips, shuffle, flip direction, audio pronunciation, and no rating pressure.
                  </p>
                </div>
              </div>

              {/* Option C: Match Scatter Game */}
              <div
                onClick={() => setSelectedMode('match')}
                className={cx(
                  'group relative rounded-2xl border p-3.5 cursor-pointer transition-all flex items-start gap-3.5',
                  selectedMode === 'match'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] ring-2 ring-[var(--accent-primary)]/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-white/[0.08] dark:bg-zinc-900/40 dark:hover:border-white/20',
                )}
              >
                <div className={cx(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition',
                  selectedMode === 'match'
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-md shadow-[var(--accent-glow)]'
                    : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400',
                )}>
                  <LayoutGrid className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                      Match Game
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider font-mono text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full">
                      Speed
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                    Timed scatter challenge to match terms and definitions as fast as possible.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Card Limit / Batch Size Selector */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                How many cards would you like to study?
              </label>
              <span className="text-xs font-mono font-semibold text-[var(--accent-primary)]">
                {effectiveLimit} Cards
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setPreset('10')}
                className={cx(
                  'rounded-xl border py-2.5 text-xs font-bold transition',
                  preset === '10'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-sm'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800',
                )}
              >
                10 Cards
              </button>

              <button
                type="button"
                onClick={() => setPreset('20')}
                className={cx(
                  'rounded-xl border py-2.5 text-xs font-bold transition',
                  preset === '20'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-sm'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800',
                )}
              >
                20 Cards
              </button>

              <button
                type="button"
                onClick={() => setPreset('all')}
                className={cx(
                  'rounded-xl border py-2.5 text-xs font-bold transition',
                  preset === 'all'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-sm'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800',
                )}
              >
                All ({totalCards})
              </button>

              <button
                type="button"
                onClick={() => setPreset('custom')}
                className={cx(
                  'rounded-xl border py-2.5 text-xs font-bold transition',
                  preset === 'custom'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-sm'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800',
                )}
              >
                Custom
              </button>
            </div>

            {/* Custom Input */}
            {preset === 'custom' && (
              <div className="mt-3 flex items-center gap-3">
                <input
                  type="range"
                  min={1}
                  max={Math.max(1, totalCards)}
                  value={customCount}
                  onChange={(e) => setCustomCount(Number(e.target.value))}
                  className="flex-1 accent-[var(--accent-primary)]"
                />
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, totalCards)}
                  value={customCount}
                  onChange={(e) => setCustomCount(Math.max(1, Math.min(totalCards, Number(e.target.value) || 1)))}
                  className="w-20 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-center font-mono text-sm font-bold text-slate-900 dark:border-white/[0.1] dark:bg-zinc-900 dark:text-white"
                />
              </div>
            )}

            {/* Dynamic Explanation Subtext */}
            <p className="mt-3 text-xs text-slate-500 dark:text-zinc-400 italic leading-relaxed">
              {getSubtext()}
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-6 py-4 dark:border-white/[0.06] dark:bg-zinc-900/40">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenEditor(deck.id);
            }}
            className="group flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition"
          >
            <Pencil className="h-3.5 w-3.5 transition-transform group-hover:scale-110" />
            <span>Open in Deck Editor</span>
          </button>

          <button
            type="button"
            onClick={() => onStartSession(deck.id, selectedMode, effectiveLimit)}
            className="btn-primary !px-5 !py-2.5 text-xs font-bold flex items-center gap-2 shadow-lg shadow-[var(--accent-glow)]"
          >
            <span>Start Session ({effectiveLimit} Cards)</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </motion.div>
    </div>
  );
}
