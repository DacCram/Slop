import { useMemo } from 'react';
import { AlertTriangle, ArrowRight, Flame, Sparkles } from 'lucide-react';
import type { SRSCard } from '../types';
import { getWeakSpotsNudgeSummary } from '../lib/features/weak';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { cx } from '../lib/util';

export interface WeakSpotsNudgeWidgetProps {
  cards: SRSCard[];
  onOpenWeakSpots?: () => void;
  onStartWeakSpotsSession?: (cards: SRSCard[]) => void;
  className?: string;
}

export function WeakSpotsNudgeWidget({
  cards,
  onOpenWeakSpots,
  onStartWeakSpotsSession,
  className,
}: WeakSpotsNudgeWidgetProps) {
  const isEnabled = isFeatureEnabled('weakSpots');

  const summary = useMemo(() => {
    return getWeakSpotsNudgeSummary(cards, 25);
  }, [cards]);

  if (!isEnabled) return null;

  const handleAction = () => {
    if (summary.count > 0 && onStartWeakSpotsSession) {
      onStartWeakSpotsSession(summary.cards);
      return;
    }
    onOpenWeakSpots?.();
  };

  if (summary.count === 0) {
    return (
      <div
        data-testid="weak-spots-nudge-widget"
        className={cx(
          'relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 py-2.5 shadow-card flex items-center justify-between gap-3',
          className,
        )}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--border-subtle)] to-transparent" />
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-semibold tracking-wider uppercase font-mono text-[var(--text-secondary)] block">
              Next Action · Weak Spots
            </span>
            <p className="text-xs font-medium text-[var(--text-primary)] truncate">
              No weak spots detected · All studied cards are progressing cleanly
            </p>
          </div>
        </div>
        {onOpenWeakSpots && (
          <button
            type="button"
            data-testid="weak-spots-nudge-action"
            onClick={onOpenWeakSpots}
            className="btn-secondary min-h-[36px] px-3 py-1.5 text-xs font-mono font-semibold rounded-xl shrink-0 cursor-pointer"
          >
            Inspect
          </button>
        )}
      </div>
    );
  }

  const topCard = summary.cards[0];

  return (
    <div
      data-testid="weak-spots-nudge-widget"
      role="region"
      aria-label="Weak spots action nudge"
      onClick={handleAction}
      className={cx(
        'group relative overflow-hidden rounded-2xl border border-amber-500/30 bg-[var(--surface-card)] hover:border-amber-500/50 px-3.5 py-3 shadow-card transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3',
        className,
      )}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-amber-400/40 to-transparent" />

      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
          <Flame className="h-4.5 w-4.5" />
        </div>

        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold tracking-wider uppercase font-mono text-amber-500 dark:text-amber-300">
              Suggested Next Action
            </span>
            {summary.leechCount > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300 tabular-nums">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>
                  {summary.leechCount} {summary.leechCount === 1 ? 'leech' : 'leeches'}
                </span>
              </span>
            )}
          </div>

          <p
            data-testid="weak-spots-nudge-copy"
            className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)] tabular-nums"
          >
            {summary.copy}
          </p>

          {topCard && (
            <p className="text-[11px] text-[var(--text-secondary)] truncate max-w-xl">
              Top priority: <span className="font-medium text-[var(--text-primary)]">{topCard.front}</span>
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end shrink-0">
        <button
          type="button"
          data-testid="weak-spots-nudge-action"
          onClick={(e) => {
            e.stopPropagation();
            handleAction();
          }}
          className="btn-primary min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer text-[#0a0c10] shrink-0"
        >
          <span>Fix Weak Spots</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
