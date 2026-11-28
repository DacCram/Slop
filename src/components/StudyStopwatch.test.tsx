// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { StudyStopwatch } from './StudyStopwatch';
import { formatStopwatchTime } from '../hooks/useFocusStopwatch';
import { setFeatureEnabled } from '../lib/features/featureSettings';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('StudyStopwatch (Focus & Tab Visibility Aware)', () => {
  let container: HTMLDivElement;
  let root: Root;
  let hasFocusSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    setRepository(createMemoryRepository());
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-22T12:00:00Z'));
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    });
    hasFocusSpy = vi.spyOn(document, 'hasFocus').mockReturnValue(true);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    hasFocusSpy.mockRestore();
    vi.useRealTimers();
  });

  it('formats seconds cleanly into MM:SS and H:MM:SS', () => {
    expect(formatStopwatchTime(0)).toBe('00:00');
    expect(formatStopwatchTime(65)).toBe('01:05');
    expect(formatStopwatchTime(3661)).toBe('1:01:01');
  });

  it('counts active study time while focused and visible, and pauses when blurred or tab is hidden', () => {
    act(() => {
      root.render(createElement(StudyStopwatch));
    });

    const getTimeText = () =>
      container.querySelector('[data-testid="study-stopwatch-time"]')?.textContent;
    const isRunning = () =>
      container.querySelector('[data-testid="study-stopwatch"]')?.getAttribute('data-running');

    expect(getTimeText()).toBe('00:00');
    expect(isRunning()).toBe('true');

    // Advance 5 seconds while focused & visible
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(getTimeText()).toBe('00:05');

    // Switch to another window (window blur)
    act(() => {
      hasFocusSpy.mockReturnValue(false);
      window.dispatchEvent(new Event('blur'));
    });
    expect(isRunning()).toBe('false');

    // Advance 30 seconds while unfocused — stopwatch MUST NOT count this time
    act(() => {
      vi.advanceTimersByTime(30000);
    });
    expect(getTimeText()).toBe('00:05');

    // Switch back to window (window focus)
    act(() => {
      hasFocusSpy.mockReturnValue(true);
      window.dispatchEvent(new Event('focus'));
    });
    expect(isRunning()).toBe('true');

    // Advance 4 more seconds while focused
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(getTimeText()).toBe('00:09');

    // Switch tab (visibilityState = hidden)
    act(() => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(isRunning()).toBe('false');

    // Advance 20 seconds while on another tab — stopwatch MUST NOT count this time
    act(() => {
      vi.advanceTimersByTime(20000);
    });
    expect(getTimeText()).toBe('00:09');

    // Return to tab
    act(() => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(isRunning()).toBe('true');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(getTimeText()).toBe('00:11');
  });

  it('supports manual pause/resume and reset', () => {
    act(() => {
      root.render(createElement(StudyStopwatch));
    });

    const getTimeText = () =>
      container.querySelector('[data-testid="study-stopwatch-time"]')?.textContent;
    const toggleBtn = container.querySelector('[data-testid="study-stopwatch-toggle"]') as HTMLButtonElement;

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(getTimeText()).toBe('00:04');

    // Manual pause
    act(() => {
      toggleBtn.click();
    });
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(getTimeText()).toBe('00:04');

    // Manual resume
    act(() => {
      toggleBtn.click();
    });
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(getTimeText()).toBe('00:07');

    // Reset
    const resetBtn = container.querySelector('[data-testid="study-stopwatch-reset"]') as HTMLButtonElement;
    expect(resetBtn).not.toBeNull();
    act(() => {
      resetBtn.click();
    });
    expect(getTimeText()).toBe('00:00');
  });

  it('hides and unmounts when studyStopwatch setting is toggled off and restores when toggled on', () => {
    act(() => {
      root.render(createElement(StudyStopwatch));
    });

    expect(container.querySelector('[data-testid="study-stopwatch"]')).not.toBeNull();

    act(() => {
      setFeatureEnabled('studyStopwatch', false);
    });
    expect(container.querySelector('[data-testid="study-stopwatch"]')).toBeNull();

    act(() => {
      setFeatureEnabled('studyStopwatch', true);
    });
    expect(container.querySelector('[data-testid="study-stopwatch"]')).not.toBeNull();
  });
});
