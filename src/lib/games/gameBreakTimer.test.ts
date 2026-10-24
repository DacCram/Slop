import { describe, expect, it } from 'vitest';
import { writeSetting } from '../repo';
import {
  DEFAULT_GAME_BREAK_SECONDS,
  extendGameBreakTimerState,
  formatGameBreakSeconds,
  GAME_BREAK_TIMER_DURATION_KEY,
  GAME_BREAK_TIMER_KEY,
  getGameBreakDurationSeconds,
  createGameBreakTimerState,
  isGameBreakTimerEnabled,
  setGameBreakDurationSeconds,
  setGameBreakTimerEnabled,
  tickGameBreakTimerState,
} from './gameBreakTimer';

describe('gameBreakTimer (3-Minute Game Break Timer)', () => {
  it('defaults 3-minute game break timer to OFF (false) when unset and persists toggles via recall.games.breakTimer', () => {
    writeSetting(GAME_BREAK_TIMER_KEY, null);
    expect(isGameBreakTimerEnabled()).toBe(false);

    setGameBreakTimerEnabled(true);
    expect(isGameBreakTimerEnabled()).toBe(true);

    setGameBreakTimerEnabled(false);
    expect(isGameBreakTimerEnabled()).toBe(false);
  });

  it('defaults duration to 180 seconds (3 minutes) and allows configuring custom durations safely', () => {
    writeSetting(GAME_BREAK_TIMER_DURATION_KEY, null);
    expect(getGameBreakDurationSeconds()).toBe(DEFAULT_GAME_BREAK_SECONDS);
    expect(DEFAULT_GAME_BREAK_SECONDS).toBe(180);

    setGameBreakDurationSeconds(300);
    expect(getGameBreakDurationSeconds()).toBe(300);

    setGameBreakDurationSeconds(180);
    expect(getGameBreakDurationSeconds()).toBe(180);
  });

  it('formats countdown seconds as MM:SS tabular string', () => {
    expect(formatGameBreakSeconds(180)).toBe('03:00');
    expect(formatGameBreakSeconds(65)).toBe('01:05');
    expect(formatGameBreakSeconds(9)).toBe('00:09');
    expect(formatGameBreakSeconds(0)).toBe('00:00');
  });

  it('ticks down active timer state to expiration and supports +3 min extension', () => {
    let state = createGameBreakTimerState(true, 3);
    expect(state.enabled).toBe(true);
    expect(state.remainingSec).toBe(3);
    expect(state.expired).toBe(false);

    state = tickGameBreakTimerState(state, 1);
    expect(state.remainingSec).toBe(2);
    expect(state.expired).toBe(false);

    state = tickGameBreakTimerState(state, 2);
    expect(state.remainingSec).toBe(0);
    expect(state.expired).toBe(true);

    // Extending adds 180s and clears expired
    state = extendGameBreakTimerState(state, 180);
    expect(state.remainingSec).toBe(180);
    expect(state.expired).toBe(false);
    expect(state.extensionsUsed).toBe(1);
  });
});
