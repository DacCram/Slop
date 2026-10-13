// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { StudyHistorySection } from '../../src/components/StudyHistorySection';
import { DashboardHome } from '../../src/modes/DashboardHome';
import type { SRSCard, Deck, CourseFolder } from '../../src/types';
import { setRepository } from '../../src/lib/repo';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { StoreProvider } from '../../src/store/StoreContext';
import { ToastProvider } from '../../src/store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Phase 2 Interactive Overview Widgets & Zero-Scroll Layout', () => {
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

  const now = 1791800000000; // Fixed timestamp (e.g., Oct 2026)

  const mockCards: SRSCard[] = [
    {
      id: 'c-1',
      front: 'Depreciation method',
      back: 'Straight line',
      reps: 3,
      interval: 10,
      easeFactor: 2.5,
      dueDate: '2026-10-20',
      state: 'review',
      history: [
        { t: now - 86400000 * 2, r: 3, ivl: 1, ef: 2.5, s: 'new' },
        { t: now - 86400000 * 1, r: 4, ivl: 6, ef: 2.6, s: 'learning' },
        { t: now, r: 1, ivl: 1, ef: 2.4, s: 'review' },
      ],
    },
    {
      id: 'c-2',
      front: 'Accrual concept',
      back: 'Matching revenues and expenses',
      reps: 2,
      interval: 5,
      easeFactor: 2.5,
      dueDate: '2026-10-22',
      state: 'review',
      history: [
        { t: now - 86400000 * 10, r: 3, ivl: 1, ef: 2.5, s: 'new' },
        { t: now - 86400000 * 3, r: 2, ivl: 3, ef: 2.5, s: 'learning' },
      ],
    },
  ];

  it('StudyHistorySection side-by-side matrix updates overview well on square click and resets', () => {
    act(() => {
      root.render(
        createElement(StudyHistorySection, {
          cards: mockCards,
          statsDays: { '2026-10-12': 5, '2026-10-13': 2 },
          now,
        })
      );
    });

    // Default Overview Well shows 12-Week High-Level Summary
    expect(container.textContent).toContain('12-Week Summary');
    expect(container.textContent).toContain('Best streak');
    expect(container.textContent).toContain('Active days');
    expect(container.textContent).toContain('Total reviews');

    // Click any square in the heatmap
    const cells = Array.from(container.querySelectorAll<HTMLElement>('[role="button"]')).filter((el) =>
      el.getAttribute('aria-label')?.includes('reviews')
    );
    expect(cells.length).toBeGreaterThan(0);

    act(() => {
      cells[0]?.click();
    });

    // Overview well transitions to Daily Breakdown with reset button
    expect(container.textContent).toContain('Cards Reviewed');
    expect(container.textContent).toContain('Ratings Split');
    expect(container.textContent).toContain('Reset to 12w');

    // Clicking Reset to 12w restores summary
    const resetBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reset to 12w')
    );
    expect(resetBtn).toBeDefined();

    act(() => {
      resetBtn?.click();
    });

    expect(container.textContent).toContain('12-Week Summary');
  });

  it('StudyHistorySection rating pill click updates breakdown strip and allows drilling weak spots', () => {
    const handleWeakSpots = vi.fn();

    act(() => {
      root.render(
        createElement(StudyHistorySection, {
          cards: mockCards,
          statsDays: { '2026-10-12': 5, '2026-10-13': 2 },
          now,
          onOpenWeakSpots: handleWeakSpots,
        })
      );
    });

    // Click Again (1) rating pill
    const againBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Again (1)')
    );
    expect(againBtn).toBeDefined();

    act(() => {
      againBtn?.click();
    });

    // Breakdown strip reveals Again metrics and Drill Weak Spots button
    expect(container.textContent).toContain('Again (Lapsed)');
    expect(container.textContent).toContain('Indicates cards needing shorter intervals');

    const drillBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Drill Weak Spots')
    );
    expect(drillBtn).toBeDefined();

    act(() => {
      drillBtn?.click();
    });

    expect(handleWeakSpots).toHaveBeenCalledTimes(1);
  });

  it('DashboardHome desktop layout contains zero-scroll h-[calc(100vh-4.25rem)] overflow-hidden wrapper', () => {
    const mockDecks: Deck[] = [
      {
        id: 'deck-1',
        name: 'AC116 Management Accounting',
        cards: mockCards,
        folderId: 'folder-1',
        settings: {
          newPerDay: 20,
          reviewsPerDay: 50,
          graduatingInterval: 1,
          easyInterval: 4,
          easyBonus: 1.3,
          intervalModifier: 1.0,
          maximumInterval: 36500,
        },
      },
    ];

    const mockFolders: CourseFolder[] = [
      {
        id: 'folder-1',
        name: 'AC116',
        color: 'emerald',
      },
    ];

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(DashboardHome, {
              decks: mockDecks,
              folders: mockFolders,
              selectedFolderId: null,
              onSelectFolder: vi.fn(),
              onOpenDeck: vi.fn(),
              onOpenGlobalSRS: vi.fn(),
              onImport: vi.fn(),
            })
          )
        )
      );
    });

    const homeRoot = container.firstElementChild as HTMLElement;
    expect(homeRoot).not.toBeNull();
    expect(homeRoot.className).toContain('lg:h-[calc(100vh-4.25rem)]');
    expect(homeRoot.className).toContain('lg:overflow-hidden');
  });
});
