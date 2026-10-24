// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { StudyHistorySection } from './StudyHistorySection';
import type { SRSCard } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('StudyHistorySection Component (Heatmap & Weekly Retention)', () => {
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

  const now = 1791800000000; // Fixed timestamp

  const mockCards: SRSCard[] = [
    {
      id: 'c-1',
      front: 'Q1',
      back: 'A1',
      reps: 3,
      interval: 10,
      easeFactor: 2.5,
      dueDate: '2026-10-20',
      state: 'review',
      history: [
        { t: now - 86400000 * 2, r: 3, ivl: 1, ef: 2.5, s: 'new' }, // 2 days ago Good
        { t: now - 86400000 * 1, r: 4, ivl: 6, ef: 2.6, s: 'learning' }, // 1 day ago Easy
        { t: now, r: 1, ivl: 1, ef: 2.4, s: 'review' }, // Today Again
      ],
    },
    {
      id: 'c-2',
      front: 'Q2',
      back: 'A2',
      reps: 2,
      interval: 5,
      easeFactor: 2.5,
      dueDate: '2026-10-22',
      state: 'review',
      history: [
        { t: now - 86400000 * 10, r: 3, ivl: 1, ef: 2.5, s: 'new' },
        { t: now - 86400000 * 3, r: 3, ivl: 3, ef: 2.5, s: 'learning' },
      ],
    },
  ];

  it('renders 12-week activity heatmap and weekly retention trends', () => {
    act(() => {
      root.render(
        createElement(StudyHistorySection, {
          cards: mockCards,
          statsDays: { '2026-10-12': 5, '2026-10-13': 2 },
          now,
        })
      );
    });

    const text = container.textContent || '';
    expect(text).toContain('Study History');
    expect(text).toContain('12-Week Activity');
    expect(text).toContain('Weekly Retention');
    expect(text).toContain('Retention Rate');
  });

  it('renders cleanly with empty cards without errors or dividing by zero', () => {
    act(() => {
      root.render(
        createElement(StudyHistorySection, {
          cards: [],
          statsDays: {},
          now,
        })
      );
    });

    const text = container.textContent || '';
    expect(text).toContain('Study History');
    expect(text).toContain('0 reviews');
    expect(text).toContain('Best streak');
    expect(text).toContain('Active days');
    expect(text).toContain('Peak day');
  });

  it('renders 12-week bento stat strip, donut ring, and rating distribution metrics', () => {
    act(() => {
      root.render(
        createElement(StudyHistorySection, {
          cards: mockCards,
          statsDays: { '2026-10-12': 5, '2026-10-13': 2 },
          now,
        })
      );
    });

    const text = container.textContent || '';
    // Bento stat strip items
    expect(text).toContain('Best streak');
    expect(text).toContain('Active days');
    expect(text).toContain('Total reviews');
    expect(text).toContain('Peak day');

    // Button click rate bento metrics
    expect(text).toContain('Easy (4)');
    expect(text).toContain('Good (3)');
    expect(text).toContain('Hard (2)');
    expect(text).toContain('Again (1)');

    // Donut SVG exists
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();

    // Check that there is no floating mid-air hyphen in retention rates
    // (all empty weeks should not display '-' text in the retention grid)
    const retentionGrid = container.querySelector('.grid-cols-8');
    expect(retentionGrid).not.toBeNull();
    if (retentionGrid) {
      expect(retentionGrid.textContent).not.toContain('-');
    }
  });

  it('supports interactive heatmap cell selection, metric switching, and intervals view', () => {
    act(() => {
      root.render(
        createElement(StudyHistorySection, {
          cards: mockCards,
          statsDays: { '2026-10-12': 5, '2026-10-13': 2 },
          now,
        })
      );
    });

    // 1. Click Accuracy pill
    const accuracyBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Accuracy'
    );
    expect(accuracyBtn).toBeDefined();
    act(() => {
      accuracyBtn?.click();
    });

    // 2. Click a cell with reviews to display readout
    const cell = Array.from(container.querySelectorAll<HTMLElement>('[role="button"]')).find((el) =>
      el.getAttribute('aria-label')?.includes('accuracy')
    );
    expect(cell).toBeDefined();
    act(() => {
      cell?.click();
    });
    expect(container.textContent).toContain('accuracy');

    // 3. Switch to Intervals / Pace view
    const intervalsBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Intervals / Pace'
    );
    expect(intervalsBtn).toBeDefined();
    act(() => {
      intervalsBtn?.click();
    });

    expect(container.textContent).toContain('Intervals & Pace');
    expect(container.textContent).toContain('Average Interval');
    expect(container.textContent).toContain('Daily Study Pace');
    expect(container.textContent).toContain('Mature Cards');
  });

  it('renders Accuracy Trend Sparkline (14d) and 14-Day Backlog Burn-Down Chart with sprint', () => {
    // With zero backlog
    act(() => {
      root.render(
        createElement(StudyHistorySection, {
          cards: mockCards,
          statsDays: { '2026-10-12': 5, '2026-10-13': 2 },
          now,
        })
      );
    });

    let text = container.textContent || '';
    expect(text).toContain('Accuracy Trend (14d)');
    expect(text).toContain('14-Day Backlog Burn-Down');
    expect(text).toContain('Zero backlog');

    // With due backlog
    const dueCards: SRSCard[] = [
      ...mockCards,
      {
        id: 'c-due',
        front: 'Due Q',
        back: 'Due A',
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-10', // Past due
        state: 'review',
      },
    ];

    const onStartSprint = vi.fn();

    act(() => {
      root.render(
        createElement(StudyHistorySection, {
          cards: dueCards,
          statsDays: { '2026-10-12': 5 },
          now,
          onStartSprint,
        })
      );
    });

    text = container.textContent || '';
    expect(text).toContain('Pace projection');
    expect(text).toContain('Start 10-Card Sprint');

    const sprintBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start 10-Card Sprint')
    );
    expect(sprintBtn).toBeDefined();
    act(() => {
      sprintBtn?.click();
    });
    expect(onStartSprint).toHaveBeenCalledWith(10);
  });

  it('supports collapsing 12-week activity grid until meaningful data exists and toggling expansion (Item 19)', () => {
    act(() => {
      root.render(createElement(StudyHistorySection, { cards: [] }));
    });

    const banner = container.querySelector('[data-testid="activity-grid-collapsed-banner"]');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain('12-Week Grid Collapsed');

    const toggle = container.querySelector('[data-testid="activity-grid-collapse-toggle"]') as HTMLButtonElement;
    expect(toggle).not.toBeNull();
    act(() => {
      toggle.click();
    });

    expect(container.querySelector('[data-testid="activity-grid-collapsed-banner"]')).toBeNull();
  });

  it('renders per-deck retention and forecast accuracy panels in Intervals/Pace view (Item 20)', () => {
    const mockDeck = {
      id: 'd1',
      name: 'Financial Accounting',
      cards: [],
      settings: { newPerDay: 20, reviewsPerDay: 100 },
      daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      createdAt: 1000,
      updatedAt: 1000,
    };
    act(() => {
      root.render(createElement(StudyHistorySection, { cards: [], decks: [mockDeck] }));
    });

    const intervalsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Intervals / Pace'),
    );
    expect(intervalsBtn).toBeTruthy();
    act(() => {
      intervalsBtn!.click();
    });

    expect(container.querySelector('[data-testid="per-deck-retention-panel"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="forecast-accuracy-panel"]')).not.toBeNull();
    expect(container.textContent).toContain('Per-Deck Retention (30D)');
    expect(container.textContent).toContain('Forecast Accuracy');
  });

});
