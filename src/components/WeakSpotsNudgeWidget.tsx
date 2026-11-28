import { useMemo } from 'react';
import { AlertTriangle, ArrowRight, Search, Sparkles } from 'lucide-react';
import type { SRSCard } from '../types';
import { getWeakSpotsNudgeSummary } from '../lib/features/weak';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { cx } from '../lib/util';
import { AnimatedMenuIcon } from './AnimatedMenuIcon';

export interface WeakSpotsNudgeWidgetProps {
  cards: SRSCard[];
  onOpenWeakSpots?: () => void;
  onStartWeakSpotsSession?: (cards: SRSCard[]) => void;
  className?: string;
  scopeLabel?: string;
}

export function WeakSpotsNudgeWidget({
  cards,
  onOpenWeakSpots,
  onStartWeakSpotsSession,
  className,
  scopeLabel,
}: WeakSpotsNudgeWidgetProps) {
  const isEnabled = isFeatureEnabled('weakSpots');

  const summary = useMemo(() => {
    return getWeakSpotsNudgeSummary(cards);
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
          'menu-item-interactive glass-panel relative overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 sm:p-6 shadow-card flex flex-col justify-between gap-3',
          className,
        )}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[var(--border-subtle)] to-transparent" />
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400 shrink-0">
            <AnimatedMenuIcon icon={Sparkles} type="sparkles" className="h-4 w-4" />
          </div>
          <div className="min-w-0 space-y-1">
            <span className="text-[11px] font-semibold tracking-wider uppercase font-mono text-[var(--text-secondary)] block">
              Next action · Weak spots
            </span>
            <p className="text-sm font-bold tracking-tight text-[var(--text-primary)] leading-snug">
              No weak spots detected · All studied cards are progressing cleanly
            </p>
          </div>
        </div>
        {onOpenWeakSpots && (
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              data-testid="weak-spots-nudge-action"
              onClick={onOpenWeakSpots}
              className="menu-item-interactive btn-secondary min-h-[44px] px-5 py-2 text-xs font-mono font-semibold rounded-full shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <AnimatedMenuIcon icon={Search} type="search" className="h-3.5 w-3.5" />
              <span>Inspect</span>
            </button>
          </div>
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
        'group menu-item-interactive glass-panel widget-alert-trigger relative overflow-hidden rounded-[28px] border border-amber-500/30 bg-[var(--surface-card)] hover:border-amber-500/50 p-5 sm:p-6 shadow-card transition-all cursor-pointer flex flex-col justify-between gap-3',
        className,
      )}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-amber-400/40 to-transparent" />

      <div className="flex items-start gap-3 min-w-0">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
          <AnimatedMenuIcon type="weakspot" className="h-4 w-4" />
        </div>

        <div className="min-w-0 space-y-1 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold tracking-wider uppercase font-mono text-amber-700 dark:text-amber-300">
              Suggested next action{scopeLabel ? ` · ${scopeLabel}` : ''}
            </span>
            {summary.leechCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300 tabular-nums">
                <AlertTriangle className="widget-alert-icon h-3 w-3 shrink-0" />
                <span>
                  {summary.leechCount} {summary.leechCount === 1 ? 'leech' : 'leeches'}
                </span>
              </span>
            )}
          </div>

          <p
            data-testid="weak-spots-nudge-copy"
            className="font-sans text-xs sm:text-sm font-bold text-[var(--text-primary)] tabular-nums break-words leading-snug"
          >
            {summary.copy}
          </p>

          {topCard && (
            <p className="text-[11px] text-[var(--text-secondary)] break-words line-clamp-2 leading-relaxed">
              Top priority: <span className="font-medium text-[var(--text-primary)]">{topCard.front}</span>
            </p>
          )}
        </div>
      </div>

      <div className="pt-2 flex items-center justify-end">
        <button
          type="button"
          data-testid="weak-spots-nudge-action"
          onClick={(e) => {
            e.stopPropagation();
            handleAction();
          }}
          className="menu-item-interactive btn-primary min-h-[44px] px-4 py-2 rounded-full text-xs font-mono font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
        >
          <span>Fix Weak Spots</span>
          <AnimatedMenuIcon icon={ArrowRight} type="mend" className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
