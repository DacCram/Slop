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

  it('renders current progress towards daily goal and supports click-to-edit input with 44px touch target', () => {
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

    expect(container.textContent).toMatch(/daily goal/i);
    expect(container.textContent).toContain('12 / 30');
    expect(container.textContent).toContain('18 left to reach goal');

    // Stepper +/- buttons removed in favor of click-to-edit pill with min-h-[44px]
    expect(container.querySelector('[data-testid="daily-goal-step-up"]')).toBeNull();
    expect(container.querySelector('[data-testid="daily-goal-step-down"]')).toBeNull();
    expect(container.querySelector('select')).toBeNull();

    const editBtn = container.querySelector<HTMLButtonElement>('[data-testid="daily-goal-edit-button"]');
    expect(editBtn).not.toBeNull();
    expect(editBtn?.className).toContain('min-h-[44px]');

    act(() => {
      editBtn?.click();
    });

    const input = container.querySelector<HTMLInputElement>('[data-testid="daily-goal-input"]');
    expect(input).not.toBeNull();

    act(() => {
      if (input) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, '45');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      }
    });

    expect(readSetting(DAILY_GOAL_SETTING_KEY)).toBe('45');
    expect(container.textContent).toContain('12 / 45');
    expect(onGoalChange).toHaveBeenCalledWith(45);

    // Escape cancels editing without changing goal
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="daily-goal-edit-button"]')?.click();
    });
    const input2 = container.querySelector<HTMLInputElement>('[data-testid="daily-goal-input"]');
    act(() => {
      if (input2) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input2, '90');
        input2.dispatchEvent(new Event('input', { bubbles: true }));
        input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
    });
    expect(readSetting(DAILY_GOAL_SETTING_KEY)).toBe('45');
    expect(container.textContent).toContain('12 / 45');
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
