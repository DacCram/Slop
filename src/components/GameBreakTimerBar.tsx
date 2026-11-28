import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Clock, Plus } from 'lucide-react';
import {
  createGameBreakTimerState,
  DEFAULT_GAME_BREAK_SECONDS,
  extendGameBreakTimerState,
  formatGameBreakSeconds,
  getGameBreakDurationSeconds,
  isGameBreakTimerEnabled,
  setGameBreakTimerEnabled,
  tickGameBreakTimerState,
} from '../lib/games/gameBreakTimer';
import { cx } from '../lib/util';

export interface GameBreakTimerBarProps {
  onBackToStudy?: () => void;
  onPauseStateChange?: (paused: boolean) => void;
  initialDurationSec?: number;
  className?: string;
}

export function GameBreakTimerBar({
  onBackToStudy,
  onPauseStateChange,
  initialDurationSec,
  className,
}: GameBreakTimerBarProps) {
  const resolvedDuration = initialDurationSec ?? getGameBreakDurationSeconds();

  const [timerState, setTimerState] = useState(() =>
    createGameBreakTimerState(isGameBreakTimerEnabled(), resolvedDuration),
  );

  // Notify parent and broadcast event when expiry pauses the game
  useEffect(() => {
    const isPaused = timerState.enabled && timerState.expired;
    onPauseStateChange?.(isPaused);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('slopcards:game-break-paused', {
          detail: { paused: isPaused },
        }),
      );
    }
  }, [onPauseStateChange, timerState.enabled, timerState.expired]);

  // Sync with external toggle changes (e.g. from GamesHubModal)
  useEffect(() => {
    const handleSync = () => {
      const nextEnabled = isGameBreakTimerEnabled();
      setTimerState((prev) => {
        if (prev.enabled === nextEnabled) return prev;
        return createGameBreakTimerState(nextEnabled, resolvedDuration);
      });
    };
    const handleForceExpire = () => {
      setTimerState((prev) => ({
        ...prev,
        enabled: true,
        remainingSec: 0,
        expired: true,
      }));
    };
    window.addEventListener('slopcards:game-break-timer-changed', handleSync);
    window.addEventListener('slopcards:force-expire-game-break', handleForceExpire);
    return () => {
      window.removeEventListener('slopcards:game-break-timer-changed', handleSync);
      window.removeEventListener('slopcards:force-expire-game-break', handleForceExpire);
    };
  }, [resolvedDuration]);

  // 1-second countdown interval when enabled and not expired
  useEffect(() => {
    if (!timerState.enabled || timerState.expired) return;
    const id = window.setInterval(() => {
      setTimerState((prev) => tickGameBreakTimerState(prev, 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerState.enabled, timerState.expired]);

  const handleTogglePill = useCallback(() => {
    const nextEnabled = !timerState.enabled;
    setGameBreakTimerEnabled(nextEnabled);
    setTimerState(createGameBreakTimerState(nextEnabled, resolvedDuration));
  }, [resolvedDuration, timerState.enabled]);

  const handleExtend = useCallback(() => {
    setTimerState((prev) => extendGameBreakTimerState(prev, DEFAULT_GAME_BREAK_SECONDS));
  }, []);

  const handleReturnToStudy = useCallback(() => {
    setTimerState(createGameBreakTimerState(timerState.enabled, resolvedDuration));
    onPauseStateChange?.(false);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('slopcards:game-break-paused', {
          detail: { paused: false },
        }),
      );
      window.dispatchEvent(new CustomEvent('slopcards:close-games-hub'));
    }
    if (onBackToStudy) {
      onBackToStudy();
    } else if (typeof window !== 'undefined') {
      window.location.hash = '#/';
    }
  }, [onBackToStudy, onPauseStateChange, resolvedDuration, timerState.enabled]);

  const overlayNode =
    timerState.enabled && timerState.expired ? (
      <div
        data-testid="game-break-complete-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Game break complete"
        className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/75 backdrop-blur-xl"
      >
        <div className="glass-panel relative w-full max-w-md rounded-3xl border border-white/15 p-6 sm:p-7 text-center shadow-2xl space-y-5">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent" />

          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-teal-400/30 bg-teal-500/15 text-teal-300 shadow-inner">
            <Clock className="h-6 w-6" />
          </div>

          <div className="space-y-1.5">
            <span className="inline-block text-[11px] font-mono font-semibold uppercase tracking-wider text-teal-300">
              Time-Boxed Break
            </span>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--text-primary)]">
              Game break complete · Ready to return to study?
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              Your 3-minute arcade break has finished. Step back into your active recall flow while focus is sharp, or add a 3-minute extension.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              data-testid="game-break-back-to-study"
              onClick={handleReturnToStudy}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full sm:rounded-xl bg-[var(--accent)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--accent-foreground)] shadow-sm hover:opacity-95 transition cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Study</span>
            </button>
            <button
              type="button"
              data-testid="game-break-extend-button"
              onClick={handleExtend}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>+3 min extension</span>
            </button>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <>
      <button
        type="button"
        data-testid="game-break-timer-pill"
        aria-pressed={timerState.enabled}
        aria-label={
          timerState.enabled
            ? `Game break timer active: ${formatGameBreakSeconds(timerState.remainingSec)} remaining. Click to turn off.`
            : 'Enable 3-minute game break timer'
        }
        title={
          timerState.enabled
            ? '3-Minute Game Break Timer active (click to disable)'
            : 'Enable 3-Minute Game Break Timer'
        }
        onClick={handleTogglePill}
        className={cx(
          'inline-flex sm:min-h-[36px] sm:min-w-0 sm:h-9 items-center justify-center gap-1.5 rounded-full border text-xs font-mono font-bold tabular-nums transition cursor-pointer shrink-0',
          timerState.enabled
            ? 'h-9 px-3 sm:px-3.5'
            : 'h-9 w-9 p-0 sm:w-auto sm:px-3.5',
          timerState.enabled
            ? timerState.remainingSec <= 30
              ? 'border-amber-500/50 bg-amber-500/20 text-amber-800 dark:text-amber-300 animate-pulse'
              : 'border-teal-500/40 bg-teal-500/15 text-teal-800 dark:text-teal-300'
            : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]',
          className,
        )}
      >
        <Clock className="h-3.5 w-3.5 shrink-0" />
        {timerState.enabled ? (
          <span data-testid="game-break-timer-countdown" className="tabular-nums">
            {formatGameBreakSeconds(timerState.remainingSec)}
          </span>
        ) : (
          <span className="hidden sm:inline">3m Break</span>
        )}
      </button>

      {overlayNode && typeof document !== 'undefined'
        ? createPortal(overlayNode, document.body)
        : overlayNode}
    </>
  );
}
