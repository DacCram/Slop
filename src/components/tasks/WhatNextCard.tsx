import { BookOpen, CheckCircle2, Play, RefreshCw, X } from 'lucide-react';
import type { Deck } from '../../types';
import type { TaskPickRecommendation } from '../../lib/tasks/advisor';
import type { TodoTask } from '../../lib/tasks/types';
import { cx } from '../../lib/util';

interface WhatNextCardProps {
  open: boolean;
  availableMinutes: number;
  onChangeMinutes: (mins: number) => void;
  recommendation: TaskPickRecommendation | null;
  decks: Deck[];
  onStartSession: (task: TodoTask) => void;
  onCompleteTask: (task: TodoTask) => void;
  onOpenDeck: (deckId: string) => void;
  onSkip: () => void;
  onClose: () => void;
}

export function WhatNextCard({
  open,
  availableMinutes,
  onChangeMinutes,
  recommendation,
  decks,
  onStartSession,
  onCompleteTask,
  onOpenDeck,
  onSkip,
  onClose,
}: WhatNextCardProps) {
  if (!open) return null;

  const linkedDeck = recommendation?.task.linkedDeckId
    ? decks.find((d) => d.id === recommendation.task.linkedDeckId)
    : undefined;

  return (
    <div
      data-testid="what-next-panel"
      className="rounded-2xl border border-[#D97757]/35 bg-[var(--surface-card)] px-4 py-3 glass-surface space-y-2.5 shrink-0"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {[10, 25, 45, 90].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onChangeMinutes(m)}
              className={cx(
                'h-6 rounded-full border px-2.5 text-[11px] font-mono transition cursor-pointer',
                availableMinutes === m
                  ? 'border-[#D97757] bg-[#D97757]/15 text-[#b85334] dark:text-[#f09b7d] font-bold'
                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]',
              )}
            >
              {m === 90 ? '90m+' : `${m}m`}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close recommendation"
          className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {!recommendation ? (
        <p className="text-xs text-[var(--text-secondary)]">All caught up.</p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {recommendation.task.title}
            </div>
            <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono text-[var(--text-secondary)]">
              {recommendation.reasons.slice(0, 3).map((r, i) => (
                <span key={i} className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5">
                  {r}
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onStartSession(recommendation.task)}
              className="btn-secondary !min-h-[30px] h-7 px-2.5 text-xs rounded-full"
            >
              <Play className="h-3 w-3" />
              Focus
            </button>
            <button
              type="button"
              onClick={() => onCompleteTask(recommendation.task)}
              className="btn-secondary !min-h-[30px] h-7 px-2.5 text-xs rounded-full"
            >
              <CheckCircle2 className="h-3 w-3 text-emerald-500" />
              Done
            </button>
            {linkedDeck && (
              <button
                type="button"
                onClick={() => onOpenDeck(linkedDeck.id)}
                className="btn-secondary !min-h-[30px] h-7 px-2.5 text-xs rounded-full"
              >
                <BookOpen className="h-3 w-3 text-[#D97757]" />
                Deck
              </button>
            )}
            <button
              type="button"
              onClick={onSkip}
              title="Next option"
              aria-label="Pick another"
              className="h-7 w-7 inline-flex items-center justify-center rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
