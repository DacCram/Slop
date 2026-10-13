import type { CardState } from '../types';
import { cx } from '../lib/util';

interface CountBadgesProps {
  newCount: number;
  learning: number;
  review: number;
  active?: CardState | null;
  size?: 'sm' | 'md';
  className?: string;
}

/** Linear/Raycast-style unboxed SRS counters: [• X New] • [• Y Learn] • [• Z Due] */
export function CountBadges({
  newCount,
  learning,
  review,
  active,
  size = 'md',
  className,
}: CountBadgesProps) {
  const isSm = size === 'sm';

  return (
    <div
      className={cx(
        'flex items-center flex-wrap font-medium',
        isSm ? 'gap-3 text-xs' : 'gap-4 text-xs sm:text-sm',
        className,
      )}
    >
      {/* New */}
      <div
        className={cx(
          'flex items-center gap-1.5 transition-opacity',
          active && active !== 'new' && 'opacity-40',
        )}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-new)] shadow-[0_0_6px_var(--state-new)] shrink-0" />
        <span className="text-[var(--state-new)] font-semibold font-mono text-xs tabular-nums">{newCount}</span>
        <span className="text-[var(--text-secondary)] text-xs">New</span>
      </div>

      <span className="text-[var(--border-subtle)] select-none">•</span>

      {/* Learn */}
      <div
        className={cx(
          'flex items-center gap-1.5 transition-opacity',
          active && active !== 'learning' && 'opacity-40',
        )}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-learning)] shadow-[0_0_6px_var(--state-learning)] shrink-0" />
        <span className="text-[var(--state-learning)] font-semibold font-mono text-xs tabular-nums">{learning}</span>
        <span className="text-[var(--text-secondary)] text-xs">Learn</span>
      </div>

      <span className="text-[var(--border-subtle)] select-none">•</span>

      {/* Review */}
      <div
        className={cx(
          'flex items-center gap-1.5 transition-opacity',
          active && active !== 'review' && 'opacity-40',
        )}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--state-review)] shadow-[0_0_6px_var(--state-review)] shrink-0" />
        <span className="text-[var(--state-review)] font-semibold font-mono text-xs tabular-nums">{review}</span>
        <span className="text-[var(--text-secondary)] text-xs">Due</span>
      </div>
    </div>
  );
}

