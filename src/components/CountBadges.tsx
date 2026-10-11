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
          'flex items-center gap-1.5 text-slate-700 dark:text-zinc-300 transition-opacity',
          active && active !== 'new' && 'opacity-40',
        )}
      >
        <span className="w-2 h-2 rounded-full bg-sky-500 dark:bg-sky-400 shrink-0" />
        <span className="text-sky-600 dark:text-sky-300 font-semibold font-mono">{newCount}</span>
        <span className="text-slate-500 dark:text-zinc-400">New</span>
      </div>

      <span className="text-slate-300 dark:text-zinc-700 select-none">•</span>

      {/* Learn */}
      <div
        className={cx(
          'flex items-center gap-1.5 text-slate-700 dark:text-zinc-300 transition-opacity',
          active && active !== 'learning' && 'opacity-40',
        )}
      >
        <span className="w-2 h-2 rounded-full bg-amber-500 dark:bg-amber-400 shrink-0" />
        <span className="text-amber-600 dark:text-amber-300 font-semibold font-mono">{learning}</span>
        <span className="text-slate-500 dark:text-zinc-400">Learn</span>
      </div>

      <span className="text-slate-300 dark:text-zinc-700 select-none">•</span>

      {/* Review */}
      <div
        className={cx(
          'flex items-center gap-1.5 text-slate-700 dark:text-zinc-300 transition-opacity',
          active && active !== 'review' && 'opacity-40',
        )}
      >
        <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 shrink-0" />
        <span className="text-emerald-600 dark:text-emerald-300 font-semibold font-mono">{review}</span>
        <span className="text-slate-500 dark:text-zinc-400">Due</span>
      </div>
    </div>
  );
}

