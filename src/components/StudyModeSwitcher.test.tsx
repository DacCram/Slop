// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { StudyModeSwitcher } from './StudyModeSwitcher';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('StudyModeSwitcher', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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

  it('renders all 11 study mode tabs and marks active mode', () => {
    const handleSelect = vi.fn();
    act(() => {
      root.render(
        createElement(StudyModeSwitcher, {
          currentMode: 'review',
          onSelectMode: handleSelect,
        })
      );
    });

    const tabs = container.querySelectorAll('[role="tab"]');
    expect(tabs.length).toBe(11);

    const reviewTab = Array.from(tabs).find((t) => t.textContent?.includes('Review'));
    expect(reviewTab).toBeTruthy();
    expect(reviewTab?.getAttribute('aria-selected')).toBe('true');

    const learnTab = Array.from(tabs).find((t) => t.textContent?.includes('Learn'));
    expect(learnTab).toBeTruthy();
    expect(learnTab?.getAttribute('aria-selected')).toBe('false');

    const testTab = Array.from(tabs).find((t) => t.textContent?.includes('Test'));
    expect(testTab).toBeTruthy();
    expect(testTab?.getAttribute('aria-selected')).toBe('false');

    const blocksTab = Array.from(tabs).find((t) => t.textContent?.includes('Blocks'));
    expect(blocksTab).toBeTruthy();
    expect(blocksTab?.getAttribute('aria-selected')).toBe('false');

    const roadsterTab = Array.from(tabs).find((t) => t.textContent?.includes('Roadster'));
    expect(roadsterTab).toBeTruthy();
    expect(roadsterTab?.getAttribute('aria-selected')).toBe('false');
  });

  it('correctly maps "browse" to "edit" mode as active', () => {
    const handleSelect = vi.fn();
    act(() => {
      root.render(
        createElement(StudyModeSwitcher, {
          currentMode: 'browse',
          onSelectMode: handleSelect,
        })
      );
    });

    const editTab = Array.from(container.querySelectorAll('[role="tab"]')).find((t) =>
      t.textContent?.includes('Edit')
    );
    expect(editTab).toBeTruthy();
    expect(editTab?.getAttribute('aria-selected')).toBe('true');
  });

  it('triggers onSelectMode when a tab is clicked', () => {
    const handleSelect = vi.fn();
    act(() => {
      root.render(
        createElement(StudyModeSwitcher, {
          currentMode: 'review',
          onSelectMode: handleSelect,
        })
      );
    });

    const blocksTab = Array.from(container.querySelectorAll('button')).find((t) =>
      t.textContent?.includes('Blocks')
    );
    expect(blocksTab).toBeTruthy();

    act(() => {
      blocksTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handleSelect).toHaveBeenCalledWith('blocks');

    const learnTab = Array.from(container.querySelectorAll('button')).find((t) =>
      t.textContent?.includes('Learn')
    );
    act(() => {
      learnTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handleSelect).toHaveBeenCalledWith('learn');
  });

  it('renders compact mode with shortened labels where applicable', () => {
    const handleSelect = vi.fn();
    act(() => {
      root.render(
        createElement(StudyModeSwitcher, {
          currentMode: 'learn',
          onSelectMode: handleSelect,
          compact: true,
        })
      );
    });

    expect(container.textContent).toContain('Edit');
  });

  it('renders pure icon buttons on hover with accessible sr-only label and tooltip', () => {
    const handleSelect = vi.fn();
    act(() => {
      root.render(
        createElement(StudyModeSwitcher, {
          currentMode: 'flashcards',
          onSelectMode: handleSelect,
        })
      );
    });

    const tabs = container.querySelectorAll('[role="tab"]');
    expect(tabs.length).toBeGreaterThan(0);

    for (const tab of tabs) {
      expect(tab.className).toContain('group');
      expect(tab.getAttribute('title')).toBeTruthy();
      const labelSpan = tab.querySelector('span');
      expect(labelSpan).toBeTruthy();
      expect(labelSpan?.className).toContain('sr-only');
    }
  });

  it('renders a mobile compact select with 44px min touch target and calls onSelectMode on change', () => {
    const handleSelect = vi.fn();
    act(() => {
      root.render(
        createElement(StudyModeSwitcher, {
          currentMode: 'learn',
          onSelectMode: handleSelect,
        })
      );
    });

    const mobileSelect = container.querySelector<HTMLSelectElement>('[data-testid="study-mode-mobile-select"]');
    expect(mobileSelect).toBeTruthy();
    expect(mobileSelect?.className).toContain('min-h-[44px]');
    expect(mobileSelect?.value).toBe('learn');

    act(() => {
      if (mobileSelect) {
        mobileSelect.value = 'test';
        mobileSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    expect(handleSelect).toHaveBeenCalledWith('test');
  });

  it('guarantees tabs have minimum 44px touch targets', () => {
    const handleSelect = vi.fn();
    act(() => {
      root.render(
        createElement(StudyModeSwitcher, {
          currentMode: 'review',
          onSelectMode: handleSelect,
        })
      );
    });

    const tabs = container.querySelectorAll('[role="tab"]');
    for (const tab of tabs) {
      expect(tab.className).toContain('min-h-[44px]');
      expect(tab.className).toContain('min-w-[44px]');
    }
  });
});
