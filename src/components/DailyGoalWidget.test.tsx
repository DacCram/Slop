// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setRepository, readSetting } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { DailyGoalWidget } from './DailyGoalWidget';
import { DAILY_GOAL_SETTING_KEY } from '../lib/features/dailyGoal';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DailyGoalWidget Component (Item 6)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders current progress towards daily goal and supports preset selection and +/- stepper with 44px touch targets', () => {
    const onGoalChange = vi.fn();

    act(() => {
      root.render(
        createElement(DailyGoalWidget, {
          cardsCoveredToday: 12,
          totalDue: 25,
          onGoalChange,
        }),
      );
    });

    expect(container.textContent).toContain('Daily Goal');
    expect(container.textContent).toContain('12 / 30');
    expect(container.textContent).toContain('18 left to reach goal');

    // Preset buttons (15, 30, 50, 100) and +/- stepper buttons have min-h-[44px] touch targets
    const preset50 = container.querySelector<HTMLButtonElement>('[data-testid="daily-goal-preset-50"]');
    expect(preset50).not.toBeNull();
    expect(preset50?.className).toContain('min-h-[44px]');

    act(() => {
      preset50?.click();
    });

    expect(readSetting(DAILY_GOAL_SETTING_KEY)).toBe('50');
    expect(container.textContent).toContain('12 / 50');
    expect(onGoalChange).toHaveBeenCalledWith(50);

    // Stepper + button
    const stepUp = container.querySelector<HTMLButtonElement>('[data-testid="daily-goal-step-up"]');
    const stepDown = container.querySelector<HTMLButtonElement>('[data-testid="daily-goal-step-down"]');
    expect(stepUp).not.toBeNull();
    expect(stepDown).not.toBeNull();
    expect(stepUp?.className).toContain('min-h-[44px]');
    expect(stepDown?.className).toContain('min-h-[44px]');

    act(() => {
      stepUp?.click();
    });
    expect(readSetting(DAILY_GOAL_SETTING_KEY)).toBe('55');
    expect(container.textContent).toContain('12 / 55');
  });

  it('displays clear "Caught up for today" state when cardsCoveredToday >= dailyGoal', () => {
    act(() => {
      root.render(
        createElement(DailyGoalWidget, {
          cardsCoveredToday: 30,
          totalDue: 10,
        }),
      );
    });

    const widget = container.querySelector('[data-testid="daily-goal-widget"]');
    expect(widget).not.toBeNull();
    expect(widget?.textContent).toContain('Caught up for today');
    expect(widget?.textContent).toContain('Daily goal reached');
  });

  it('displays clear "Caught up for today" state when due queue is cleared (0 due)', () => {
    act(() => {
      root.render(
        createElement(DailyGoalWidget, {
          cardsCoveredToday: 5,
          totalDue: 0,
        }),
      );
    });

    const widget = container.querySelector('[data-testid="daily-goal-widget"]');
    expect(widget).not.toBeNull();
    expect(widget?.textContent).toContain('Caught up for today');
    expect(widget?.textContent).toContain('Due queue cleared');
  });
});
