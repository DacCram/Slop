import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Brain,
  ClipboardCheck,
  Folder as FolderIcon,
  Grid,
  Layers,
  LayoutGrid,
  Pencil,
  Sparkles,
  Tag,
  X,
  Flame,
  Rocket,
} from 'lucide-react';
import type { Deck, Folder, StudyMode } from '../types';
import { getDeckCounts } from '../lib/counts';
import { cx } from '../lib/util';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import {
  isSrsReverseEnabled,
  setSrsReverseEnabled,
  isSrsTypeInEnabled,
  setSrsTypeInEnabled,
} from '../lib/features/srsOptions';
import { extractAllTags, filterCardsByTags } from '../lib/features/tags';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import {
  resolvePresetCardLimit,
  setEndlessReviewEnabled,
  type ReviewSessionPreset,
} from '../lib/studySessions';
import { getDeckDesiredRetention, getDeckScheduler } from '../lib/fsrs';

interface StudyOptionsModalProps {
  open: boolean;
  deck: Deck | null;
  folder?: Folder | null;
  onClose: () => void;
  onStartSession: (deckId: string, mode: StudyMode, cardLimit?: number, selectedTags?: string[]) => void;
  onOpenEditor: (deckId: string) => void;
  onCombineSets?: (deckId: string) => void;
}

export function StudyOptionsModal({
  open,
  deck,
  folder,
  onClose,
  onStartSession,
  onOpenEditor,
  onCombineSets,
}: StudyOptionsModalProps) {
  useBodyScrollLock(open);
  const visibleCards = useMemo(() => deck?.cards.filter((c) => !c.hidden) ?? [], [deck?.cards]);
  const totalCards = visibleCards.length;

  // Tag filter state
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const availableTags = useMemo(() => {
    return extractAllTags(visibleCards);
  }, [visibleCards]);

  const filteredCards = useMemo(() => {
    if (selectedTags.length === 0) return visibleCards;
    return filterCardsByTags(visibleCards, selectedTags);
  }, [visibleCards, selectedTags]);

  const targetCardsCount = filteredCards.length;

  // Counts for pills using unified counts engine
  const counts = useMemo(() => {
    if (!deck) return { new: 0, learning: 0, review: 0, total: 0 };
    return getDeckCounts(deck, { folder: folder ?? undefined, now: Date.now() });
  }, [deck, folder]);

  // Mode Selection: 'review' (SRS), 'flashcards', or 'match'
  const [selectedMode, setSelectedMode] = useState<StudyMode>('review');

  // Limit Selection: '10' | '20' | 'all' | '5m' | '15m' | 'endless' | 'custom'
  const [preset, setPreset] = useState<ReviewSessionPreset>(() => {
    if (totalCards <= 10) return 'all';
    return '20';
  });

  const [customCount, setCustomCount] = useState<number>(() => Math.min(20, Math.max(1, totalCards)));

  // SRS-only study options (reverse mode and type-in mode)
  const [isReverse, setIsReverse] = useState(() => isSrsReverseEnabled());
  const [isTypeIn, setIsTypeIn] = useState(() => isSrsTypeInEnabled());
  const [isShuffle, setIsShuffle] = useState(false);

  // Reset custom count and tags when deck changes
  useEffect(() => {
    setSelectedTags([]);
    if (totalCards > 0) {
      if (totalCards <= 10) setPreset('all');
      else setPreset('20');
      setCustomCount(Math.min(20, totalCards));
    }
  }, [deck?.id, totalCards]);

  // Derived effective card count based on targetCardsCount
  const effectiveLimit = useMemo(() => {
    return resolvePresetCardLimit(preset, targetCardsCount, customCount);
  }, [preset, customCount, targetCardsCount]);

  const handleLaunchSession = () => {
    if (!deck) return;
    setEndlessReviewEnabled(preset === 'endless');
    onStartSession(
      deck.id,
      selectedMode,
      effectiveLimit,
      selectedTags.length > 0 ? selectedTags : undefined,
    );
  };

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
          setEndlessReviewEnabled(preset === 'endless');
          onStartSession(
            deck.id,
            selectedMode,
            effectiveLimit,
            selectedTags.length > 0 ? selectedTags : undefined,
          );
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, deck, selectedMode, effectiveLimit, preset, selectedTags, onClose, onStartSession]);

  if (!open || !deck) return null;

  const activeScheduler = getDeckScheduler(deck.id, deck.settings);
  const desiredRetention = getDeckDesiredRetention(deck.id, deck.settings);
  const retentionPercent = Math.round(desiredRetention * 100);

  // Dynamic explanation subtext
  const getSubtext = () => {
    if (selectedMode === 'review') {
      if (preset === 'endless') {
        return 'Endless · Keep going until I stop. Cycles due, new, and practice-ahead cards seamlessly with non-blocking checkpoints every 20 cards.';
      }
      const limitNum = effectiveLimit ?? targetCardsCount;
      const totalDueOrLearning = counts.learning + counts.review;
      if (totalDueOrLearning > 0) {
        const reviewPart = Math.min(limitNum, totalDueOrLearning);
        const newPart = Math.max(0, limitNum - reviewPart);
        const effText = `${limitNum} ${limitNum === 1 ? 'card' : 'cards'}`;
        const newText = `${newPart} ${newPart === 1 ? 'new card' : 'new cards'}`;

        let priorityDesc = '';
        if (counts.review > 0 && counts.learning > 0) {
          priorityDesc = `${counts.review} due for review and ${counts.learning} in learning`;
        } else if (counts.review > 0) {
          priorityDesc = `${reviewPart} ${reviewPart === 1 ? 'card' : 'cards'} due for review`;
        } else {
          priorityDesc = `${counts.learning} ${counts.learning === 1 ? 'card' : 'cards'} in learning`;
        }

        return `Studying ${effText}: prioritizes ${priorityDesc} first, then introduces ${newText}.`;
      }
      return activeScheduler === 'fsrs'
        ? `Studying ${limitNum} ${limitNum === 1 ? 'card' : 'cards'}: prioritizes new and due cards using FSRS spaced repetition with a ${retentionPercent}% retention target.`
        : `Studying ${limitNum} ${limitNum === 1 ? 'card' : 'cards'}: prioritizes new and due cards using SM-2 interval spaced repetition.`;
    }
    if (selectedMode === 'learn') {
      return `Adaptive Learn Mode: progresses cards from Still Learning to Familiar to Mastered in rounds of 7.`;
    }
    if (selectedMode === 'flashcards') {
      const limitNum = effectiveLimit ?? targetCardsCount;
      return `Studying ${limitNum} ${limitNum === 1 ? 'card' : 'cards'}: free study with instant 3D flips, shuffle, audio pronunciation, and no rating pressure.`;
    }
    if (selectedMode === 'test') {
      return `Practice Exam: configurable Multiple Choice, True/False, Matching, and Written questions with diagnostic report.`;
    }
    if (selectedMode === 'blocks') {
      return `Blocks 8x8 Puzzle: place jewel polyomino pieces to clear lines and answer active recall questions to earn more blocks.`;
    }
    if (selectedMode === 'roadster') {
      return `Hovering Tesla Roadster: dodge cyber-traffic, hyperloop trains, and plasma canals across the retro-future grid.`;
    }
    if (selectedMode === 'falling') {
      return `Falling Terms: defend against falling vocabulary capsules with 4-choice strikes, command typing, and shield power-ups.`;
    }
    return `Playing Match Game: timed scatter challenge with terms and definitions.`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6">
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-md touch-none"
      />

      {/* Modal Dialog */}
      <motion.div
        role="dialog"
        aria-modal="true"
        data-modal="study-options"
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        className="relative z-10 flex w-full max-w-lg sm:max-w-[540px] flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xl backdrop-blur-xl max-h-[85vh] sm:max-h-[90vh]"
        style={{ maxHeight: 'min(92dvh, calc(var(--visual-viewport-height, 100dvh) - 1.5rem))' }}
      >
        {/* Liquid Glass Specular Highlight Line */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/15 to-transparent z-20" />

        {/* Header */}
        <div className="border-b border-[var(--border-subtle)] p-4 sm:p-5 pb-3 bg-[var(--surface-subtle)]/30">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] font-mono">
                  Study Deck
                </span>
                {folder && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-subtle)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)] border border-[var(--accent)]/20">
                    <FolderIcon className="h-2.5 w-2.5" />
                    <span>{folder.name}</span>
                  </span>
                )}
                <span className="rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-mono text-[var(--text-secondary)]">
                  {totalCards} {totalCards === 1 ? 'card' : 'cards'} total
                </span>
              </div>

              <h2 className="font-serif text-lg sm:text-xl font-bold tracking-tight text-[var(--text-primary)]">
                {deck.name}
              </h2>
            </div>

            <button
              onClick={onClose}
              className="icon-btn shrink-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Close dialog"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Quick Breakdown Pills - Single Horizontal Row */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs font-mono">
            <span className="flex items-center gap-1.5 rounded-lg border border-[var(--state-new)]/30 bg-[var(--state-new-subtle)] px-2 py-0.5 font-semibold text-[var(--state-new)] whitespace-nowrap text-[11px]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-new)]" />
              {counts.new} New
            </span>
            <span className="flex items-center gap-1.5 rounded-lg border border-[var(--state-learning)]/30 bg-[var(--state-learning-subtle)] px-2 py-0.5 font-semibold text-[var(--state-learning)] whitespace-nowrap text-[11px]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-learning)]" />
              {counts.learning} Learn
            </span>
            <span className="flex items-center gap-1.5 rounded-lg border border-[var(--state-review)]/30 bg-[var(--state-review-subtle)] px-2 py-0.5 font-semibold text-[var(--state-review)] whitespace-nowrap text-[11px]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-review)]" />
              {counts.review} Due
            </span>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3.5 scrollbar-thin">
          {/* Section 1: Study Mode Selection (2-Column Bento Grid) */}
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] block mb-2">
              Select Study Mode
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Option 1: Spaced Repetition (Anki SM-2) */}
              <div
                onClick={() => setSelectedMode('review')}
                data-testid="study-mode-option-review"
                className={cx(
                  'group relative rounded-xl border p-2.5 sm:p-3 cursor-pointer transition-all flex items-center sm:items-start gap-2.5',
                  selectedMode === 'review'
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] ring-1 sm:ring-2 ring-[var(--accent)]/20 shadow-xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)]',
                )}
              >
                <div className={cx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition',
                  selectedMode === 'review'
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]',
                )}>
                  <Brain className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {activeScheduler === 'fsrs' ? `Review FSRS · ${retentionPercent}% target` : 'Review SM-2'}
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-wider font-mono text-[var(--state-review)] bg-[var(--state-review-subtle)] border border-[var(--state-review)]/30 px-1.5 py-0.2 rounded-full shrink-0">
                      {activeScheduler === 'fsrs' ? 'FSRS' : 'SM-2'}
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] mt-0.5 sm:line-clamp-none leading-normal sm:leading-snug">
                    {activeScheduler === 'fsrs'
                      ? `Modern memory model with adaptive stability & difficulty aiming for a ${retentionPercent}% retention target.`
                      : 'Scheduled reviews with Again, Hard, Good, and Easy rating buttons to build long-term memory.'}
                  </p>
                </div>
              </div>

              {/* Option 2: Learn Mode (Quizlet Adaptive) */}
              <div
                onClick={() => setSelectedMode('learn')}
                data-testid="study-mode-option-learn"
                className={cx(
                  'group relative rounded-xl border p-2.5 sm:p-3 cursor-pointer transition-all flex items-center sm:items-start gap-2.5',
                  selectedMode === 'learn'
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] ring-1 sm:ring-2 ring-[var(--accent)]/20 shadow-xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)]',
                )}
              >
                <div className={cx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition',
                  selectedMode === 'learn'
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]',
                )}>
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      Learn Mode
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-wider font-mono text-indigo-300 bg-indigo-500/15 border border-indigo-500/30 px-1.5 py-0.2 rounded-full shrink-0">
                      Adaptive
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] mt-0.5 sm:line-clamp-none leading-normal sm:leading-snug">
                    Guided rounds of 7 moving cards from Familiar to Mastered with MC and Written recall.
                  </p>
                </div>
              </div>

              {/* Option 3: Casual Flashcards */}
              <div
                onClick={() => setSelectedMode('flashcards')}
                data-testid="study-mode-option-flashcards"
                className={cx(
                  'group relative rounded-xl border p-2.5 sm:p-3 cursor-pointer transition-all flex items-center sm:items-start gap-2.5',
                  selectedMode === 'flashcards'
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] ring-1 sm:ring-2 ring-[var(--accent)]/20 shadow-xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)]',
                )}
              >
                <div className={cx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition',
                  selectedMode === 'flashcards'
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]',
                )}>
                  <BookOpen className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      Casual Flashcards
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-wider font-mono text-[var(--accent)] bg-[var(--accent-subtle)] border border-[var(--border-subtle)] px-1.5 py-0.2 rounded-full shrink-0">
                      Wheel
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] mt-0.5 sm:line-clamp-none leading-normal sm:leading-snug">
                    Free study with 3D flips, circular wheel carousel, shuffle, and no rating pressure.
                  </p>
                </div>
              </div>

              {/* Option 4: Test Mode */}
              <div
                onClick={() => setSelectedMode('test')}
                data-testid="study-mode-option-test"
                className={cx(
                  'group relative rounded-xl border p-2.5 sm:p-3 cursor-pointer transition-all flex items-center sm:items-start gap-2.5',
                  selectedMode === 'test'
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] ring-1 sm:ring-2 ring-[var(--accent)]/20 shadow-xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)]',
                )}
              >
                <div className={cx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition',
                  selectedMode === 'test'
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]',
                )}>
                  <ClipboardCheck className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      Practice Test
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-wider font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.2 rounded-full shrink-0">
                      Exam
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] mt-0.5 sm:line-clamp-none leading-normal sm:leading-snug">
                    Customizable practice exam with MC, True/False, Matching, Written, and score report.
                  </p>
                </div>
              </div>

              {/* Option 5: Blocks Game */}
              <div
                onClick={() => setSelectedMode('blocks')}
                data-testid="study-mode-option-blocks"
                className={cx(
                  'group relative rounded-xl border p-2.5 sm:p-3 cursor-pointer transition-all flex items-center sm:items-start gap-2.5',
                  selectedMode === 'blocks'
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] ring-1 sm:ring-2 ring-[var(--accent)]/20 shadow-xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)]',
                )}
              >
                <div className={cx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition',
                  selectedMode === 'blocks'
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]',
                )}>
                  <Grid className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      Blocks
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-wider font-mono text-fuchsia-300 bg-fuchsia-500/15 border border-fuchsia-500/30 px-1.5 py-0.2 rounded-full shrink-0">
                      8x8 Puzzle
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] mt-0.5 sm:line-clamp-none leading-normal sm:leading-snug">
                    Place jewel block shapes to clear 8x8 lines and answer questions to unlock new pieces.
                  </p>
                </div>
              </div>

              {/* Option 6: Match Scatter Game */}
              <div
                onClick={() => setSelectedMode('match')}
                data-testid="study-mode-option-match"
                className={cx(
                  'group relative rounded-xl border p-2.5 sm:p-3 cursor-pointer transition-all flex items-center sm:items-start gap-2.5',
                  selectedMode === 'match'
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] ring-1 sm:ring-2 ring-[var(--accent)]/20 shadow-xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)]',
                )}
              >
                <div className={cx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition',
                  selectedMode === 'match'
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]',
                )}>
                  <LayoutGrid className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      Match
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-wider font-mono text-[var(--state-learning)] bg-[var(--state-learning-subtle)] border border-[var(--state-learning)]/30 px-1.5 py-0.2 rounded-full shrink-0">
                      Speed
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] mt-0.5 sm:line-clamp-none leading-normal sm:leading-snug">
                    Timed scatter challenge to match terms and definitions as fast as possible.
                  </p>
                </div>
              </div>

              {/* Option 7: Roadster Arcade Game */}
              <div
                onClick={() => setSelectedMode('roadster')}
                data-testid="study-mode-option-roadster"
                className={cx(
                  'group relative rounded-xl border p-2.5 sm:p-3 cursor-pointer transition-all flex items-center sm:items-start gap-2.5',
                  selectedMode === 'roadster'
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] ring-1 sm:ring-2 ring-[var(--accent)]/20 shadow-xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)]',
                )}
              >
                <div className={cx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition',
                  selectedMode === 'roadster'
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]',
                )}>
                  <Rocket className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      Roadster
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-wider font-mono text-rose-300 bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.2 rounded-full shrink-0">
                      Crossy
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] mt-0.5 sm:line-clamp-none leading-normal sm:leading-snug">
                    Endless cyber-grid runner with hovering Tesla Roadster, hyperloop trains, and card revives.
                  </p>
                </div>
              </div>

              {/* Option 8: Falling Terms Arcade Game */}
              <div
                onClick={() => setSelectedMode('falling')}
                data-testid="study-mode-option-falling"
                className={cx(
                  'group relative rounded-xl border p-2.5 sm:p-3 cursor-pointer transition-all flex items-center sm:items-start gap-2.5',
                  selectedMode === 'falling'
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] ring-1 sm:ring-2 ring-[var(--accent)]/20 shadow-xs'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)]',
                )}
              >
                <div className={cx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition',
                  selectedMode === 'falling'
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]',
                )}>
                  <Flame className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      Falling Terms
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-wider font-mono text-cyan-300 bg-cyan-500/15 border border-cyan-500/30 px-1.5 py-0.2 rounded-full shrink-0">
                      Defense
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] mt-0.5 sm:line-clamp-none leading-normal sm:leading-snug">
                    Defend against falling vocabulary capsules with 4-choice strikes, typing, and shield power-ups.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Card Limit / Batch Size Selector */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1 mb-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">
                Cards to study
              </label>
              <span className="text-xs font-mono font-semibold text-[var(--accent)] tabular-nums">
                {preset === 'endless'
                  ? 'Endless · Keep going until I stop'
                  : `${effectiveLimit ?? targetCardsCount} ${(effectiveLimit ?? targetCardsCount) === 1 ? 'Card' : 'Cards'}`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
              {(['10', '20', 'all', 'custom'] as const).map((opt) => {
                const label = opt === '10' ? '10 Cards' : opt === '20' ? '20 Cards' : opt === 'all' ? `All (${totalCards})` : 'Custom';
                const isSelected = preset === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    data-testid={`study-preset-${opt}`}
                    onClick={() => setPreset(opt)}
                    className={cx(
                      'rounded-xl border py-1.5 sm:py-2 text-xs font-bold transition cursor-pointer min-w-0 min-h-[44px] inline-flex items-center justify-center',
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)]',
                    )}
                  >
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-1.5 grid grid-cols-3 gap-1.5 sm:gap-2">
              {(
                [
                  { id: '5m', label: '5m Sprint' },
                  { id: '15m', label: '15m Sprint' },
                  { id: 'endless', label: 'Endless · Keep going until I stop' },
                ] as const
              ).map((opt) => {
                const isSelected = preset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`study-preset-${opt.id}`}
                    onClick={() => setPreset(opt.id)}
                    className={cx(
                      'rounded-xl border px-2 py-1.5 sm:py-2 text-xs font-bold transition cursor-pointer min-w-0 min-h-[44px] inline-flex items-center justify-center',
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)]',
                    )}
                    title={opt.label}
                  >
                    <span className="truncate">
                      {opt.id === 'endless' ? (
                        <>
                          <span className="sm:hidden">Endless</span>
                          <span className="hidden sm:inline">{opt.label}</span>
                        </>
                      ) : (
                        opt.label
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Custom Input */}
            {preset === 'custom' && (
              <div className="mt-2.5 flex items-center gap-3">
                <input
                  type="range"
                  min={1}
                  max={Math.max(1, totalCards)}
                  value={customCount}
                  onChange={(e) => setCustomCount(Number(e.target.value))}
                  className="flex-1 accent-[var(--accent)]"
                />
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, totalCards)}
                  value={customCount}
                  onChange={(e) => setCustomCount(Math.max(1, Math.min(totalCards, Number(e.target.value) || 1)))}
                  className="w-20 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-1 text-center font-mono text-sm font-bold text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                />
              </div>
            )}

            {/* Dynamic Explanation Subtext */}
            <p className="mt-2 text-xs text-[var(--text-secondary)] italic leading-normal">
              {getSubtext()}
            </p>
          </div>

          {/* Section 3: SRS-Only Study Options (Reverse & Type-In) */}
          {selectedMode === 'review' && isFeatureEnabled('srsOptions') && (
            <div className="space-y-3 pt-4 border-t border-[var(--border-subtle)]">
              <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-tertiary)] block">
                SRS Card Options
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] cursor-pointer transition">
                  <input
                    type="checkbox"
                    checked={isReverse}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setIsReverse(val);
                      setSrsReverseEnabled(val);
                    }}
                    className="mt-0.5 h-5 w-5 sm:h-4 sm:w-4 rounded border-[var(--border-subtle)] text-[var(--accent)] focus:ring-[var(--accent)] shrink-0"
                  />
                  <div className="text-xs">
                    <div className="font-bold text-[var(--text-primary)]">Reverse Mode</div>
                    <div className="text-[var(--text-secondary)] mt-0.5">Prompt with answer → recall question</div>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] cursor-pointer transition min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={isTypeIn}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setIsTypeIn(val);
                      setSrsTypeInEnabled(val);
                    }}
                    className="mt-0.5 h-5 w-5 sm:h-4 sm:w-4 rounded border-[var(--border-subtle)] text-[var(--accent)] focus:ring-[var(--accent)] shrink-0"
                  />
                  <div className="text-xs">
                    <div className="font-bold text-[var(--text-primary)]">Type-In Answer</div>
                    <div className="text-[var(--text-secondary)] mt-0.5">Type to verify spelling & active recall</div>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] cursor-pointer transition sm:col-span-2 min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={isShuffle}
                    onChange={(e) => setIsShuffle(e.target.checked)}
                    className="mt-0.5 h-5 w-5 sm:h-4 sm:w-4 rounded border-[var(--border-subtle)] text-[var(--accent)] focus:ring-[var(--accent)] shrink-0"
                  />
                  <div className="text-xs">
                    <div className="font-bold text-[var(--text-primary)]">Shuffle Order</div>
                    <div className="text-[var(--text-secondary)] mt-0.5">Randomize card queue during study</div>
                  </div>
                </label>
              </div>
            </div>
          )}
          {/* Section 4: Filter by Tag (Optional) */}
          {isFeatureEnabled('tags') && availableTags.length > 0 && (
            <div className="space-y-3 pt-4 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-tertiary)] flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5" />
                  <span>Filter by Tag ({availableTags.length})</span>
                </label>
                {selectedTags.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedTags([])}
                    className="text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer min-h-[44px] sm:min-h-0 px-2 sm:px-0"
                  >
                    Clear tag filter
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto scrollbar-thin">
                {availableTags.map(({ tag, count }) => {
                  const isSelected = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        setSelectedTags((prev) =>
                          prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
                        );
                      }}
                      className={cx(
                        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-mono transition cursor-pointer min-h-[44px]',
                        isSelected
                          ? 'bg-[var(--accent)] text-[var(--accent-foreground)] font-bold shadow-xs'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--accent)]/40',
                      )}
                    >
                      <span>#{tag}</span>
                      <span className="opacity-70 text-[10px]">({count})</span>
                    </button>
                  );
                })}
              </div>

              {selectedTags.length > 0 && (
                <p className="text-xs text-[var(--accent)] font-medium">
                  Filtering to {targetCardsCount} card{targetCardsCount === 1 ? '' : 's'} matching {selectedTags.map((t) => '#' + t).join(', ')}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          data-modal-footer="true"
          className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)]/40 px-4 sm:px-6 py-2.5 sm:py-3"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)' }}
        >
          <div className="flex flex-wrap items-center gap-3 justify-center sm:justify-start">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenEditor(deck.id);
              }}
              className="group flex items-center gap-1.5 px-2 sm:px-0 py-1.5 sm:py-0 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer min-h-[44px] sm:min-h-0"
            >
              <Pencil className="h-3.5 w-3.5 transition-transform group-hover:scale-110" />
              <span>Open in Deck Editor</span>
            </button>

            {onCombineSets && (
              <>
                <span className="text-[var(--text-muted)] text-xs hidden sm:inline">·</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onCombineSets(deck.id);
                  }}
                  className="group flex items-center gap-1.5 px-2 sm:px-0 py-1.5 sm:py-0 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer min-h-[44px] sm:min-h-0"
                  title="Combine with another set"
                  aria-label="Combine Sets"
                >
                  <Layers className="h-3.5 w-3.5 transition-transform group-hover:scale-110 text-[var(--accent)]" />
                  <span>Combine Sets</span>
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={handleLaunchSession}
            className="btn-primary !px-5 !py-2.5 text-xs font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer min-h-[44px]"
          >
            <span>
              {preset === 'endless'
                ? 'Start Session (Endless)'
                : `Start Session (${effectiveLimit ?? targetCardsCount} ${(effectiveLimit ?? targetCardsCount) === 1 ? 'Card' : 'Cards'})`}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </motion.div>
    </div>
  );
}
