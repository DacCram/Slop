import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { formatStopwatchTime, useFocusStopwatch } from '../hooks/useFocusStopwatch';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { cx } from '../lib/util';

export interface StudyStopwatchProps {
  paused?: boolean;
  className?: string;
  compact?: boolean;
}

/**
 * Unobtrusive editorial study stopwatch that automatically pauses whenever
 * the user switches tabs or moves focus to another window.
 * Respects the "Study Stopwatch" toggle in Settings -> Study Mechanics.
 */
export function StudyStopwatch(props: StudyStopwatchProps) {
  const [enabled, setEnabled] = useState<boolean>(() => isFeatureEnabled('studyStopwatch'));

  useEffect(() => {
    const handleSettingChange = () => {
      setEnabled(isFeatureEnabled('studyStopwatch'));
    };
    window.addEventListener('recall:feature-settings-changed', handleSettingChange);
    return () => {
      window.removeEventListener('recall:feature-settings-changed', handleSettingChange);
    };
  }, []);

  if (!enabled) {
    return null;
  }

  return <StudyStopwatchInner {...props} />;
}

function StudyStopwatchInner({ paused = false, className, compact = false }: StudyStopwatchProps) {
  const { elapsedSec, isRunning, isWindowFocused, manualPaused, togglePause, reset } =
    useFocusStopwatch({ paused });

  const statusLabel = !isWindowFocused
    ? 'Paused (tab/window unfocused)'
    : manualPaused
      ? 'Paused · Click to resume'
      : 'Active study stopwatch · Click to pause';

  return (
    <div
      data-testid="study-stopwatch"
      data-running={isRunning ? 'true' : 'false'}
      className={cx(
        'inline-flex items-center rounded-full border border-stone-200/80 dark:border-stone-800 bg-[var(--surface-card)]/90 text-[var(--text-secondary)] shrink-0 transition-colors duration-150',
        compact ? 'h-8 px-2.5 gap-1.5' : 'h-9 px-3 gap-2',
        className,
      )}
    >
      <button
        type="button"
        data-testid="study-stopwatch-toggle"
        onClick={togglePause}
        title={statusLabel}
        aria-label={`${formatStopwatchTime(elapsedSec)} · ${statusLabel}`}
        className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold tabular-nums text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors duration-150 cursor-pointer"
      >
        <span
          aria-hidden="true"
          className={cx(
            'h-1.5 w-1.5 rounded-full shrink-0 transition-colors duration-150',
            isRunning
              ? 'bg-emerald-500 dark:bg-emerald-400'
              : 'bg-amber-500/80 dark:bg-amber-400/80',
          )}
        />
        <span data-testid="study-stopwatch-time">{formatStopwatchTime(elapsedSec)}</span>
      </button>

      {elapsedSec > 0 && (
        <button
          type="button"
          data-testid="study-stopwatch-reset"
          onClick={(e) => {
            e.stopPropagation();
            reset();
          }}
          title="Reset stopwatch"
          aria-label="Reset stopwatch"
          className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition-colors duration-150 cursor-pointer"
        >
          <RotateCcw className="h-2.5 w-2.5" />
        </button>
      )}
    </div>
  );
}
