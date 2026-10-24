// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameBreakTimerBar } from './GameBreakTimerBar';
import {
  GAME_BREAK_TIMER_KEY,
  setGameBreakTimerEnabled,
} from '../lib/games/gameBreakTimer';
import { writeSetting } from '../lib/repo';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('GameBreakTimerBar (3-Minute Game Break Countdown Pill & Calm Overlay)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    writeSetting(GAME_BREAK_TIMER_KEY, null);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
  });

  it('renders compact toggle pill when timer is off by default and starts 03:00 countdown when toggled on', () => {
    const onBackToStudy = vi.fn();

    act(() => {
      root.render(
        createElement(GameBreakTimerBar, {
          onBackToStudy,
        }),
      );
    });

    const pill = container.querySelector<HTMLButtonElement>('[data-testid="game-break-timer-pill"]');
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute('aria-pressed')).toBe('false');

    // Click to enable 3-minute timer
    act(() => {
      pill?.click();
    });

    expect(pill?.getAttribute('aria-pressed')).toBe('true');
    const countdown = container.querySelector('[data-testid="game-break-timer-countdown"]');
    expect(countdown?.textContent).toBe('03:00');
  });

  it('counts down to 00:00 and displays calm Liquid Glass completion overlay with Back to Study and +3 min extension buttons', () => {
    setGameBreakTimerEnabled(true);
    const onBackToStudy = vi.fn();

    act(() => {
      root.render(
        createElement(GameBreakTimerBar, {
          onBackToStudy,
          initialDurationSec: 5,
        }),
      );
    });

    expect(container.querySelector('[data-testid="game-break-timer-countdown"]')?.textContent).toBe('00:05');
    expect(document.body.querySelector('[data-testid="game-break-complete-overlay"]')).toBeNull();

    // Advance 5 seconds
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    const overlay = document.body.querySelector('[data-testid="game-break-complete-overlay"]');
    expect(overlay).not.toBeNull();
    expect(overlay?.textContent).toContain('Game break complete · Ready to return to study?');

    // Verify zero em dashes in overlay copy
    expect(overlay?.textContent).not.toContain(String.fromCharCode(0x2014));

    const extendBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="game-break-extend-button"]');
    const backBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="game-break-back-to-study"]');
    expect(extendBtn).not.toBeNull();
    expect(extendBtn?.textContent).toContain('+3 min extension');
    expect(backBtn).not.toBeNull();
    expect(backBtn?.textContent).toContain('Back to Study');

    // Click +3 min extension -> dismisses overlay and resets countdown to 03:00
    act(() => {
      extendBtn?.click();
    });

    expect(document.body.querySelector('[data-testid="game-break-complete-overlay"]')).toBeNull();
    expect(container.querySelector('[data-testid="game-break-timer-countdown"]')?.textContent).toBe('03:00');

    // Advance 180 seconds to expire again, then click Back to Study
    act(() => {
      vi.advanceTimersByTime(180000);
    });

    const backBtnAgain = document.body.querySelector<HTMLButtonElement>('[data-testid="game-break-back-to-study"]');
    expect(backBtnAgain).not.toBeNull();
    act(() => {
      backBtnAgain?.click();
    });

    expect(onBackToStudy).toHaveBeenCalledTimes(1);
  });
});
