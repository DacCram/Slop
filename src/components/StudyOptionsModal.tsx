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
  // Endless is the default way to study a set; fixed-size sessions are one tap away
  const [preset, setPreset] = useState<ReviewSessionPreset>('endless');

  const [customCount, setCustomCount] = useState<number>(() => Math.min(20, Math.max(1, totalCards)));

  // SRS-only study options (reverse mode and type-in mode)
  const [isReverse, setIsReverse] = useState(() => isSrsReverseEnabled());
  const [isTypeIn, setIsTypeIn] = useState(() => isSrsTypeInEnabled());
  const [isShuffle, setIsShuffle] = useState(false);

  // Reset custom count and tags when deck changes
  useEffect(() => {
    setSelectedTags([]);
    if (totalCards > 0) {
      setPreset('endless');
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
        return 'Endless · No session cap. Works through everything due and new, then stops until cards are due again, with checkpoints every 20 cards.';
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

  const modes: Array<{ id: StudyMode; title: string; tag: string; tagClass: string; icon: React.ReactNode; desc: string }> = [
    {
      id: 'review',
      title: 'Review',
      tag: activeScheduler === 'fsrs' ? `FSRS ${retentionPercent}%` : 'SM-2',
      tagClass: 'text-[var(--state-review)] bg-[var(--state-review-subtle)] border-[var(--state-review)]/30',
      icon: <Brain className="h-[18px] w-[18px]" />,
      desc:
        activeScheduler === 'fsrs'
          ? `Modern memory model with adaptive stability & difficulty aiming for a ${retentionPercent}% retention target.`
          : 'Scheduled reviews with Again, Hard, Good, and Easy rating buttons to build long-term memory.',
    },
    { id: 'learn', title: 'Learn', tag: 'Adaptive', tagClass: 'text-indigo-300 bg-indigo-500/15 border-indigo-500/30', icon: <Sparkles className="h-[18px] w-[18px]" />, desc: 'Guided rounds of 7 moving cards from Familiar to Mastered with MC and Written recall.' },
    { id: 'flashcards', title: 'Flashcards', tag: 'Wheel', tagClass: 'text-sky-300 bg-sky-500/15 border-sky-500/30', icon: <BookOpen className="h-[18px] w-[18px]" />, desc: 'Free study with 3D flips, circular wheel carousel, shuffle, and no rating pressure.' },
    { id: 'test', title: 'Practice Test', tag: 'Exam', tagClass: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30', icon: <ClipboardCheck className="h-[18px] w-[18px]" />, desc: 'Customizable practice exam with MC, True/False, Matching, Written, and score report.' },
    { id: 'blocks', title: 'Blocks', tag: '8x8', tagClass: 'text-fuchsia-300 bg-fuchsia-500/15 border-fuchsia-500/30', icon: <Grid className="h-[18px] w-[18px]" />, desc: 'Place jewel block shapes to clear 8x8 lines and answer questions to unlock new pieces.' },
    { id: 'match', title: 'Match', tag: 'Speed', tagClass: 'text-amber-300 bg-amber-500/15 border-amber-500/30', icon: <LayoutGrid className="h-[18px] w-[18px]" />, desc: 'Timed scatter challenge to match terms and definitions as fast as possible.' },
    { id: 'roadster', title: 'Roadster', tag: 'Arcade', tagClass: 'text-rose-300 bg-rose-500/15 border-rose-500/30', icon: <Rocket className="h-[18px] w-[18px]" />, desc: 'Endless cyber-grid runner with hovering Tesla Roadster, hyperloop trains, and card revives.' },
    { id: 'falling', title: 'Falling Terms', tag: 'Defense', tagClass: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/30', icon: <Flame className="h-[18px] w-[18px]" />, desc: 'Defend against falling vocabulary capsules with 4-choice strikes, typing, and shield power-ups.' },
  ];
  const selected = modes.find((m) => m.id === selectedMode) ?? modes[0];
  const usesCardCount = selectedMode === 'review' || selectedMode === 'flashcards';
  const countLabel =
    preset === 'endless'
      ? 'Endless'
      : `${effectiveLimit ?? targetCardsCount} ${(effectiveLimit ?? targetCardsCount) === 1 ? 'Card' : 'Cards'}`;

  const presetChip = (id: ReviewSessionPreset, label: string, extra?: string) => {
    const isSelected = preset === id;
    return (
      <button
        key={id}
        type="button"
        data-testid={`study-preset-${id}`}
        onClick={() => setPreset(id)}
        className={cx(
          'rounded-full border px-3 text-xs font-semibold transition cursor-pointer min-w-0 min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5',
          isSelected
            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
            : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]',
          extra,
        )}
      >
        {label}
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-md touch-none"
      />

      <motion.div
        role="dialog"
        aria-modal="true"
        data-modal="study-options"
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 10 }}
        className="relative z-10 flex w-full max-w-lg sm:max-w-[540px] lg:max-w-[920px] flex-col overflow-hidden rounded-t-[28px] sm:rounded-[28px] border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xl backdrop-blur-xl max-h-[85vh] sm:max-h-[90vh]"
        style={{ maxHeight: 'min(92dvh, calc(var(--visual-viewport-height, 100dvh) - 1.5rem))' }}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/15 to-transparent z-20" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4 sm:px-6">
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-tertiary)]">
              {folder && (
                <span className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)]">
                  <FolderIcon className="h-3 w-3" />
                  {folder.name}
                </span>
              )}
              <span className="font-mono">{totalCards} {totalCards === 1 ? 'card' : 'cards'}</span>
            </div>
            <h2 className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)] break-words">
              {deck.name}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-mono">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--state-new-subtle)] px-2.5 py-0.5 font-semibold text-[var(--state-new)] text-[11px]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-new)]" />
                {counts.new} New
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--state-learning-subtle)] px-2.5 py-0.5 font-semibold text-[var(--state-learning)] text-[11px]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-learning)]" />
                {counts.learning} Learn
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--state-review-subtle)] px-2.5 py-0.5 font-semibold text-[var(--state-review)] text-[11px]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--state-review)]" />
                {counts.review} Due
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: modes on the left, session settings on the right (stacked on smaller screens) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-thin border-t border-[var(--border-subtle)] lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:overflow-hidden">
          <section className="p-4 sm:p-5 lg:overflow-y-auto lg:border-r lg:border-[var(--border-subtle)] scrollbar-thin">
            <h3 className="mb-2.5 text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-tertiary)]">Mode</h3>
            <div className="grid grid-cols-2 gap-2">
              {modes.map((m) => {
                const isSel = selectedMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMode(m.id)}
                    data-testid={`study-mode-option-${m.id}`}
                    aria-pressed={isSel}
                    className={cx(
                      'group flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition cursor-pointer min-h-[52px]',
                      isSel
                        ? 'border-[var(--accent)] bg-[var(--accent-subtle)] shadow-[inset_0_0_0_1px_var(--accent)]'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)]',
                    )}
                  >
                    <span
                      className={cx(
                        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition',
                        isSel ? 'bg-[var(--accent)] text-[var(--accent-foreground)]' : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]',
                      )}
                    >
                      {m.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-[var(--text-primary)]">{m.title}</span>
                      <span className={cx('mt-0.5 inline-block rounded-full border px-1.5 text-[9px] font-mono font-bold uppercase tracking-wider', m.tagClass)}>
                        {m.tag}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 rounded-2xl bg-[var(--surface-subtle)]/50 px-3.5 py-2.5">
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                {selected.id === 'review'
                  ? activeScheduler === 'fsrs'
                    ? `Review FSRS · ${retentionPercent}% target`
                    : 'Review SM-2'
                  : selected.title}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)] sm:line-clamp-none">{selected.desc}</p>
            </div>
          </section>

          <section className="p-4 sm:p-5 space-y-5 lg:overflow-y-auto scrollbar-thin">
            {usesCardCount && (
              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-tertiary)]">Session</h3>
                  <span className="text-xs font-mono font-semibold text-[var(--accent)] tabular-nums">{countLabel}</span>
                </div>
                {presetChip('endless', 'Endless · until done', 'w-full mb-2')}
                <div className="grid grid-cols-4 gap-1.5">
                  {presetChip('10', '10')}
                  {presetChip('20', '20')}
                  {presetChip('all', `All ${totalCards}`)}
                  {presetChip('custom', 'Custom')}
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  {presetChip('5m', '5 min sprint')}
                  {presetChip('15m', '15 min sprint')}
                </div>
                {preset === 'custom' && (
                  <div className="mt-3 flex items-center gap-3">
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
                      className="w-20 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-1 text-center font-mono text-sm font-bold text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    />
                  </div>
                )}
                <p className="mt-2.5 text-xs leading-relaxed text-[var(--text-tertiary)]">{getSubtext()}</p>
              </div>
            )}

            {selectedMode === 'review' && isFeatureEnabled('srsOptions') && (
              <div>
                <h3 className="mb-2 text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-tertiary)]">Card options</h3>
                <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)]">
                  {[
                    { key: 'reverse', label: 'Reverse', hint: 'Show the answer, recall the question', checked: isReverse, set: (v: boolean) => { setIsReverse(v); setSrsReverseEnabled(v); } },
                    { key: 'typein', label: 'Type-in answer', hint: 'Type to check spelling and recall', checked: isTypeIn, set: (v: boolean) => { setIsTypeIn(v); setSrsTypeInEnabled(v); } },
                    { key: 'shuffle', label: 'Shuffle Order', hint: 'Randomise the card order', checked: isShuffle, set: (v: boolean) => setIsShuffle(v) },
                  ].map((o) => (
                    <label key={o.key} className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 bg-[var(--surface-card)] px-3.5 py-2 hover:bg-[var(--surface-elevated)] transition">
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-[var(--text-primary)]">{o.label}</span>
                        <span className="block text-[11px] text-[var(--text-tertiary)]">{o.hint}</span>
                      </span>
                      <input type="checkbox" checked={o.checked} onChange={(e) => o.set(e.target.checked)} className="sr-only peer" />
                      <span
                        aria-hidden
                        className="relative h-6 w-10 shrink-0 rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)] transition peer-checked:bg-[var(--accent)] peer-checked:border-[var(--accent)] after:absolute after:top-0.5 after:left-0.5 after:h-[18px] after:w-[18px] after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-4"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            {isFeatureEnabled('tags') && availableTags.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--text-tertiary)]">
                    <Tag className="h-3 w-3" /> Tags ({availableTags.length})
                  </h3>
                  {selectedTags.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTags([])}
                      className="text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto scrollbar-thin">
                  {availableTags.map(({ tag, count }) => {
                    const isSelected = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]))}
                        className={cx(
                          'inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-mono transition cursor-pointer',
                          isSelected
                            ? 'bg-[var(--accent)] text-[var(--accent-foreground)] font-bold'
                            : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]',
                        )}
                      >
                        #{tag}
                        <span className="opacity-70 text-[10px]">{count}</span>
                      </button>
                    );
                  })}
                </div>
                {selectedTags.length > 0 && (
                  <p className="mt-2 text-xs text-[var(--accent)]">
                    {targetCardsCount} card{targetCardsCount === 1 ? '' : 's'} match {selectedTags.map((t) => '#' + t).join(', ')}
                  </p>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div
          data-modal-footer="true"
          className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)]/40 px-4 sm:px-6 py-3"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)' }}
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenEditor(deck.id);
              }}
              title="Open in Deck Editor"
              aria-label="Open in Deck Editor"
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Edit cards</span>
            </button>
            {onCombineSets && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onCombineSets(deck.id);
                }}
                title="Combine with another set"
                aria-label="Combine Sets"
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Combine</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleLaunchSession}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-bold text-[var(--accent-foreground)] shadow-md transition hover:opacity-95 active:scale-[0.98] cursor-pointer min-h-[44px]"
          >
            <span>
              {usesCardCount
                ? preset === 'endless'
                  ? 'Start Session (Endless)'
                  : `Start Session (${effectiveLimit ?? targetCardsCount} ${(effectiveLimit ?? targetCardsCount) === 1 ? 'Card' : 'Cards'})`
                : `Start ${selected.title}`}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </motion.div>
    </div>
  );
}
