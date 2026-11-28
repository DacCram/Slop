import { useCallback, useEffect, useRef, useState } from 'react';

export function isDocumentActiveAndFocused(): boolean {
  if (typeof document === 'undefined') return true;
  const visible = document.visibilityState !== 'hidden';
  const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
  return visible && focused;
}

export function formatStopwatchTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export interface UseFocusStopwatchOptions {
  /** Optional external pause flag (e.g. when a session is completed) */
  paused?: boolean;
}

export interface UseFocusStopwatchResult {
  elapsedSec: number;
  isRunning: boolean;
  isWindowFocused: boolean;
  manualPaused: boolean;
  togglePause: () => void;
  reset: () => void;
}

/**
 * Study stopwatch that only counts time while the browser tab is visible AND
 * the window has focus. Automatically pauses on tab switch or window blur.
 */
export function useFocusStopwatch(options?: UseFocusStopwatchOptions): UseFocusStopwatchResult {
  const externalPaused = Boolean(options?.paused);
  const [isWindowFocused, setIsWindowFocused] = useState<boolean>(() => isDocumentActiveAndFocused());
  const [manualPaused, setManualPaused] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  const accumulatedMsRef = useRef(0);
  const activeStartRef = useRef<number | null>(
    !externalPaused && isDocumentActiveAndFocused() ? Date.now() : null,
  );

  const isRunning = isWindowFocused && !manualPaused && !externalPaused;

  const flushActiveMs = useCallback(() => {
    const start = activeStartRef.current;
    if (start !== null) {
      const delta = Math.max(0, Date.now() - start);
      accumulatedMsRef.current += delta;
      activeStartRef.current = null;
      setElapsedMs(accumulatedMsRef.current);
    }
  }, []);

  // Sync activeStartRef with running state transitions
  useEffect(() => {
    if (isRunning) {
      if (activeStartRef.current === null) {
        activeStartRef.current = Date.now();
      }
    } else {
      flushActiveMs();
    }
  }, [isRunning, flushActiveMs]);

  // Track tab visibility and window focus/blur
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const handleActiveChange = () => {
      const active = isDocumentActiveAndFocused();
      if (!active) {
        flushActiveMs();
      }
      setIsWindowFocused(active);
    };

    const handleBlur = () => {
      flushActiveMs();
      setIsWindowFocused(false);
    };

    const handleFocus = () => {
      const active = document.visibilityState !== 'hidden';
      setIsWindowFocused(active);
    };

    document.addEventListener('visibilitychange', handleActiveChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleActiveChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, [flushActiveMs]);

  // Tick UI display every 500ms while running (uses exact timestamps so no drift)
  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => {
      const start = activeStartRef.current;
      const liveDelta = start !== null ? Math.max(0, Date.now() - start) : 0;
      setElapsedMs(accumulatedMsRef.current + liveDelta);
    }, 500);
    return () => window.clearInterval(id);
  }, [isRunning]);

  const togglePause = useCallback(() => {
    setManualPaused((prev) => !prev);
  }, []);

  const reset = useCallback(() => {
    accumulatedMsRef.current = 0;
    activeStartRef.current = isRunning ? Date.now() : null;
    setElapsedMs(0);
  }, [isRunning]);

  return {
    elapsedSec: Math.floor(elapsedMs / 1000),
    isRunning,
    isWindowFocused,
    manualPaused,
    togglePause,
    reset,
  };
}
