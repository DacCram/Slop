/**
 * src/lib/games/gameBreakTimer.ts
 *
 * Pure state and repository setting helpers for the optional 3-minute Game Break Timer
 * (Item 15: Time-boxed game sessions so games stay a break, not a sink).
 */
import { readSetting, writeSetting } from '../repo';

export const GAME_BREAK_TIMER_KEY = 'recall.games.breakTimer';
export const GAME_BREAK_TIMER_DURATION_KEY = 'recall.games.breakTimerSec';
export const DEFAULT_GAME_BREAK_SECONDS = 180; // 3 minutes

export interface GameBreakTimerState {
  enabled: boolean;
  remainingSec: number;
  durationSec: number;
  expired: boolean;
  extensionsUsed: number;
}

const inMemoryBreakSettings = new Map<string, string>();

function readBreakPref(key: string): string | null {
  try {
    const fromRepo = readSetting(key);
    if (fromRepo !== null && fromRepo !== undefined) {
      return fromRepo;
    }
  } catch {}
  return inMemoryBreakSettings.get(key) ?? null;
}

function writeBreakPref(key: string, value: string | null): void {
  if (value === null) {
    inMemoryBreakSettings.delete(key);
  } else {
    inMemoryBreakSettings.set(key, value);
  }
  try {
    writeSetting(key, value);
  } catch {}
}

/**
 * Returns whether the 3-Minute Game Break Timer is enabled.
 * Defaults to `false` (off) when unset.
 */
export function isGameBreakTimerEnabled(): boolean {
  const raw = readBreakPref(GAME_BREAK_TIMER_KEY);
  if (raw === null || raw === undefined) return false;
  return raw === 'true' || raw === '1';
}

/**
 * Persists the 3-Minute Game Break Timer enabled state via `writeSetting('recall.games.breakTimer', ...)`.
 */
export function setGameBreakTimerEnabled(enabled: boolean | null): void {
  if (enabled === null) {
    writeBreakPref(GAME_BREAK_TIMER_KEY, null);
    return;
  }
  writeBreakPref(GAME_BREAK_TIMER_KEY, enabled ? 'true' : 'false');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('slopcards:game-break-timer-changed', {
        detail: { enabled },
      }),
    );
  }
}

/**
 * Returns the configured break duration in seconds (default 180s / 3 minutes, clamped 30s..1800s).
 */
export function getGameBreakDurationSeconds(): number {
  const raw = readBreakPref(GAME_BREAK_TIMER_DURATION_KEY);
  if (!raw) return DEFAULT_GAME_BREAK_SECONDS;
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 30) return DEFAULT_GAME_BREAK_SECONDS;
  return Math.min(1800, parsed);
}

/**
 * Persists a custom break timer duration in seconds.
 */
export function setGameBreakDurationSeconds(seconds: number | null): number {
  if (seconds === null) {
    writeBreakPref(GAME_BREAK_TIMER_DURATION_KEY, null);
    return DEFAULT_GAME_BREAK_SECONDS;
  }
  const clamped = Math.max(30, Math.min(1800, Math.floor(seconds)));
  writeBreakPref(GAME_BREAK_TIMER_DURATION_KEY, String(clamped));
  return clamped;
}

/**
 * Formats seconds into tabular `MM:SS` countdown display (e.g. `03:00`).
 */
export function formatGameBreakSeconds(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function createGameBreakTimerState(
  enabled = isGameBreakTimerEnabled(),
  durationSec = getGameBreakDurationSeconds(),
): GameBreakTimerState {
  const clampedDuration = Math.max(1, Math.floor(durationSec));
  return {
    enabled,
    remainingSec: clampedDuration,
    durationSec: clampedDuration,
    expired: false,
    extensionsUsed: 0,
  };
}

export function tickGameBreakTimerState(
  state: GameBreakTimerState,
  deltaSec = 1,
): GameBreakTimerState {
  if (!state.enabled || state.expired) return state;
  const nextRemaining = Math.max(0, state.remainingSec - Math.max(0, deltaSec));
  return {
    ...state,
    remainingSec: nextRemaining,
    expired: nextRemaining <= 0,
  };
}

export function extendGameBreakTimerState(
  state: GameBreakTimerState,
  extensionSec = DEFAULT_GAME_BREAK_SECONDS,
): GameBreakTimerState {
  const added = Math.max(1, Math.floor(extensionSec));
  return {
    ...state,
    enabled: true,
    remainingSec: added,
    expired: false,
    extensionsUsed: state.extensionsUsed + 1,
  };
}
