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

  it('renders all 7 study mode tabs and marks active mode', () => {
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
    expect(tabs.length).toBe(7);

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
});
