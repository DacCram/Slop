import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  GitMerge,
  Layers,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { Deck } from '../types';
import { Modal } from './Modal';
import {
  applySmartDuplicateResolution,
  findSmartDuplicateGroups,
  type SmartDuplicateGroup,
  type SmartDuplicateKind,
} from '../lib/duplicates';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { cx } from '../lib/util';
import { AnimatedMenuIcon } from './AnimatedMenuIcon';

export interface DuplicateCleanupModalProps {
  open: boolean;
  onClose: () => void;
  decks: Deck[];
  scopeTitle: string;
  allowCrossDeck?: boolean;
}

const KIND_META: Record<
  SmartDuplicateKind,
  { label: string; badgeClass: string }
> = {
  exact: {
    label: 'Exact Match',
    badgeClass:
      'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  },
  'conflicting-answer': {
    label: 'Conflicting Answers',
    badgeClass:
      'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-300',
  },
  'near-duplicate': {
    label: 'Near-Duplicate',
    badgeClass:
      'border-stone-400/40 bg-stone-500/10 text-stone-700 dark:text-stone-300',
  },
  reversed: {
    label: 'Reversed Front/Back',
    badgeClass:
      'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
  },
};

export function DuplicateCleanupModal({
  open,
  onClose,
  decks,
  scopeTitle,
  allowCrossDeck = false,
}: DuplicateCleanupModalProps) {
  const store = useStore();
  const toast = useToast();

  const [threshold, setThreshold] = useState<0.78 | 0.86>(0.78);
  const [includeCrossDeck, setIncludeCrossDeck] = useState<boolean>(
    Boolean(allowCrossDeck && decks.length > 1),
  );
  const [ignoredGroupIds, setIgnoredGroupIds] = useState<Set<string>>(new Set());
  const [pendingBatchStrategy, setPendingBatchStrategy] = useState<'keep-best' | 'merge-answers' | null>(null);

  useEffect(() => {
    if (open) {
      setIgnoredGroupIds(new Set());
      setPendingBatchStrategy(null);
      setIncludeCrossDeck(Boolean(allowCrossDeck && decks.length > 1));
    }
  }, [open, allowCrossDeck, decks.length]);

  const effectiveCrossDeck = Boolean(allowCrossDeck && decks.length > 1 && includeCrossDeck);

  const allGroups = useMemo(() => {
    if (!open) return [];
    return findSmartDuplicateGroups(decks, {
      threshold,
      includeCrossDeck: effectiveCrossDeck,
    });
  }, [open, decks, threshold, effectiveCrossDeck]);

  const visibleGroups = useMemo(
    () => allGroups.filter((g) => !ignoredGroupIds.has(g.id)),
    [allGroups, ignoredGroupIds],
  );

  const totalCardsScanned = useMemo(
    () => decks.reduce((sum, d) => sum + d.cards.length, 0),
    [decks],
  );

  const redundantCardsCount = useMemo(
    () => visibleGroups.reduce((sum, g) => sum + Math.max(0, g.items.length - 1), 0),
    [visibleGroups],
  );

  const kindCounts = useMemo(() => {
    const counts: Record<SmartDuplicateKind, number> = {
      exact: 0,
      'conflicting-answer': 0,
      'near-duplicate': 0,
      reversed: 0,
    };
    for (const g of visibleGroups) {
      counts[g.kind] = (counts[g.kind] ?? 0) + 1;
    }
    return counts;
  }, [visibleGroups]);

  const handleApplyResolution = (
    targetGroups: SmartDuplicateGroup[],
    strategy: 'keep-best' | 'merge-answers',
  ) => {
    if (targetGroups.length === 0) return;
    const { updatedDecks, removedCount, mergedCount } = applySmartDuplicateResolution(
      decks,
      targetGroups,
      strategy,
    );

    updatedDecks.forEach((nextCards, deckId) => {
      store.updateDeckCards(deckId, nextCards);
    });

    if (strategy === 'merge-answers') {
      toast.push(
        `Cleaned ${removedCount} duplicate card${removedCount === 1 ? '' : 's'}${
          mergedCount > 0
            ? ` and merged distinct answers in ${mergedCount} group${mergedCount === 1 ? '' : 's'}`
            : ''
        }`,
        { kind: 'success' },
      );
    } else {
      toast.push(
        `Removed ${removedCount} duplicate card${removedCount === 1 ? '' : 's'} (preserved strongest SRS progress)`,
        { kind: 'success' },
      );
    }
  };

  const handleIgnoreGroup = (groupId: string) => {
    setIgnoredGroupIds((prev) => {
      const next = new Set(prev);
      next.add(groupId);
      return next;
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      icon={<AnimatedMenuIcon type="dedupe" className="h-5 w-5" />}
      title="Smart Duplicate & Near-Duplicate Cleanup"
      subtitle={`Scope: ${scopeTitle} · ${totalCardsScanned} cards scanned across ${decks.length} ${
        decks.length === 1 ? 'set' : 'sets'
      }`}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <div className="text-xs font-mono text-[var(--text-tertiary)]">
            {ignoredGroupIds.size > 0 && (
              <button
                type="button"
                onClick={() => setIgnoredGroupIds(new Set())}
                className="underline hover:text-[var(--text-primary)] transition duration-150 cursor-pointer"
              >
                Restore {ignoredGroupIds.size} ignored group{ignoredGroupIds.size === 1 ? '' : 's'}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition duration-150 cursor-pointer"
          >
            Done
          </button>
        </div>
      }
    >
      <div className="space-y-5" data-testid="duplicate-cleanup-modal">
        {/* Top Controls & Summary Stats Bar */}
        <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-subtle)] p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Summary Metrics */}
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                  Duplicate Groups
                </div>
                <div className="text-lg font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                  {visibleGroups.length}
                </div>
              </div>
              <div className="h-7 w-px bg-stone-200 dark:bg-stone-800" />
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                  Redundant Cards
                </div>
                <div className="text-lg font-bold tracking-tight text-[var(--accent)] tabular-nums">
                  {redundantCardsCount}
                </div>
              </div>
              {visibleGroups.length > 0 && (
                <>
                  <div className="h-7 w-px bg-stone-200 dark:bg-stone-800 hidden sm:block" />
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                    {kindCounts.exact > 0 && (
                      <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-800 dark:text-amber-300">
                        {kindCounts.exact} exact
                      </span>
                    )}
                    {kindCounts['conflicting-answer'] > 0 && (
                      <span className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-rose-800 dark:text-rose-300">
                        {kindCounts['conflicting-answer']} conflicting
                      </span>
                    )}
                    {kindCounts['near-duplicate'] > 0 && (
                      <span className="rounded-md border border-stone-400/30 bg-stone-500/10 px-2 py-0.5 text-stone-700 dark:text-stone-300">
                        {kindCounts['near-duplicate']} near-duplicate
                      </span>
                    )}
                    {kindCounts.reversed > 0 && (
                      <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-800 dark:text-emerald-300">
                        {kindCounts.reversed} reversed
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Sensitivity & Cross-Deck Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center rounded-full border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] p-0.5 text-xs"
                role="group"
                aria-label="Similarity threshold"
              >
                <button
                  type="button"
                  data-testid="smart-duplicate-threshold-balanced"
                  onClick={() => setThreshold(0.78)}
                  className={cx(
                    'rounded-full px-3 py-1 text-xs font-semibold transition duration-150 cursor-pointer',
                    threshold === 0.78
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Balanced 78%
                </button>
                <button
                  type="button"
                  data-testid="smart-duplicate-threshold-strict"
                  onClick={() => setThreshold(0.86)}
                  className={cx(
                    'rounded-full px-3 py-1 text-xs font-semibold transition duration-150 cursor-pointer',
                    threshold === 0.86
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Strict 86%
                </button>
              </div>

              {allowCrossDeck && decks.length > 1 && (
                <label className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="smart-duplicate-cross-deck-toggle"
                    checked={includeCrossDeck}
                    onChange={(e) => setIncludeCrossDeck(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-stone-300 accent-[var(--accent)]"
                  />
                  <Layers className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  <span>Cross-Deck Scan</span>
                </label>
              )}
            </div>
          </div>

          {/* 1-Tap Batch Resolution Actions (with explicit verification before deleting) */}
          {visibleGroups.length > 0 && (
            <div className="space-y-3 border-t border-stone-200 dark:border-stone-800 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--text-secondary)]">
                  Automatically retains the card with the highest SM-2 / FSRS review progress and merges tags.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="smart-duplicate-clean-all"
                    onClick={() => setPendingBatchStrategy('keep-best')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] hover:opacity-95 px-3.5 py-2 text-xs font-bold text-[var(--accent-foreground)] shadow-2xs transition duration-150 cursor-pointer"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Smart Clean All (Keep Best SRS Progress)</span>
                  </button>
                  <button
                    type="button"
                    data-testid="smart-duplicate-merge-all"
                    onClick={() => setPendingBatchStrategy('merge-answers')}
                    className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 dark:border-stone-700 bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition duration-150 cursor-pointer"
                  >
                    <GitMerge className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Merge All Distinct Answers</span>
                  </button>
                </div>
              </div>

              {pendingBatchStrategy && (
                <div
                  data-testid="smart-duplicate-batch-verify"
                  className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="text-xs text-[var(--text-primary)]">
                    <span className="font-bold">Verify deletion: </span>
                    This will {pendingBatchStrategy === 'merge-answers' ? 'merge distinct answers and delete' : 'delete'}{' '}
                    <strong className="text-amber-300">{redundantCardsCount} duplicate {redundantCardsCount === 1 ? 'card' : 'cards'}</strong>{' '}
                    across <strong>{visibleGroups.length}</strong> {visibleGroups.length === 1 ? 'group' : 'groups'} listed below.
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPendingBatchStrategy(null)}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-testid="smart-duplicate-confirm-batch-btn"
                      onClick={() => {
                        const strategy = pendingBatchStrategy;
                        setPendingBatchStrategy(null);
                        handleApplyResolution(visibleGroups, strategy);
                      }}
                      className="rounded-full bg-amber-500 hover:bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-black cursor-pointer"
                    >
                      Confirm &amp; Delete Duplicates
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Group Cards List or Empty State */}
        {visibleGroups.length === 0 ? (
          <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] p-8 text-center space-y-2">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              No duplicate or near-duplicate cards found
            </h3>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              All {totalCardsScanned} cards in {scopeTitle} are distinct at the {Math.round(threshold * 100)}% similarity threshold.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleGroups.map((group) => {
              const meta = KIND_META[group.kind];
              return (
                <div
                  key={group.id}
                  data-testid={`smart-duplicate-group-${group.id}`}
                  className="rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] p-4 space-y-3"
                >
                  {/* Group Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 dark:border-stone-800 pb-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cx(
                          'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-mono font-semibold',
                          meta.badgeClass,
                        )}
                      >
                        {group.similarity}% · {meta.label}
                      </span>
                      <span className="text-xs font-mono text-[var(--text-secondary)]">
                        {group.items.length} cards in group
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`smart-duplicate-keep-best-${group.id}`}
                        onClick={() => handleApplyResolution([group], 'keep-best')}
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] hover:opacity-95 px-2.5 py-1 text-xs font-semibold text-[var(--accent-foreground)] transition duration-150 cursor-pointer"
                      >
                        <Check className="h-3 w-3" />
                        <span>Keep Best</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`smart-duplicate-merge-${group.id}`}
                        onClick={() => handleApplyResolution([group], 'merge-answers')}
                        className="inline-flex items-center gap-1 rounded-md border border-stone-200 dark:border-stone-700 bg-[var(--surface-subtle)] hover:bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] transition duration-150 cursor-pointer"
                      >
                        <GitMerge className="h-3 w-3" />
                        <span>Merge Answers</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`smart-duplicate-ignore-${group.id}`}
                        onClick={() => handleIgnoreGroup(group.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-transparent hover:border-stone-200 dark:hover:border-stone-800 px-2 py-1 text-xs font-medium text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition duration-150 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                        <span>Ignore</span>
                      </button>
                    </div>
                  </div>

                  {/* Cards inside group */}
                  <div className="divide-y divide-stone-200/70 dark:divide-stone-800/80">
                    {group.items.map((item) => {
                      const isRecommended = item.card.id === group.recommendedKeepCardId;
                      return (
                        <div
                          key={`${item.deckId}-${item.card.id}-${item.indexInDeck}`}
                          className={cx(
                            'py-2.5 first:pt-0.5 last:pb-0.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2',
                            !isRecommended && 'opacity-80',
                          )}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isRecommended ? (
                                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                                  <ShieldCheck className="h-3 w-3" />
                                  Recommended Keep
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded bg-stone-500/10 border border-stone-400/20 px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                                  <Trash2 className="h-2.5 w-2.5" />
                                  Duplicate
                                </span>
                              )}

                              {decks.length > 1 && (
                                <span className="rounded bg-[var(--surface-subtle)] border border-stone-200 dark:border-stone-800 px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-secondary)]">
                                  {item.deckName}
                                </span>
                              )}

                              <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-tertiary)] tabular-nums">
                                #{item.indexInDeck + 1} · Reps: {item.card.reps ?? 0} · Interval:{' '}
                                {item.card.interval ?? 0}d
                              </span>
                            </div>

                            <div className="text-xs font-semibold text-[var(--text-primary)] leading-snug">
                              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-tertiary)] mr-1.5">
                                Q:
                              </span>
                              {item.card.front}
                            </div>

                            <div className="text-xs text-[var(--text-secondary)] leading-snug pl-2 border-l border-stone-300 dark:border-stone-700">
                              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-tertiary)] mr-1.5">
                                A:
                              </span>
                              {item.card.back}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
