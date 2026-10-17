// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { StudyHistorySection } from '../../src/components/StudyHistorySection';
import { DashboardHome } from '../../src/modes/DashboardHome';
import { GamesHubModal } from '../../src/components/GamesHubModal';
import type { SRSCard, Deck, CourseFolder } from '../../src/types';
import { setRepository } from '../../src/lib/repo';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Critical Fix Session: Game Routing, Home Bento & Exam Countdown, and Interactive Analytics Widgets', () => {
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

  const now = 1791800000000;

  const mockCards: SRSCard[] = [
    {
      id: 'c-1',
      front: 'Dr Cash £1,200 | Cr Revenue £1,200',
      back: 'Cash sale journal entry',
      reps: 3,
      interval: 4,
      easeFactor: 2.5,
      dueDate: '2026-10-10', // Due
      state: 'review',
      history: [
        { t: now - 86400000 * 3, r: 3, ivl: 1, ef: 2.5, s: 'new' },
        { t: now - 86400000 * 1, r: 4, ivl: 4, ef: 2.6, s: 'learning' },
      ],
    },
    {
      id: 'c-2',
      front: 'Accrued expense definition',
      back: 'Expense incurred but not yet paid',
      reps: 1,
      interval: 1,
      easeFactor: 2.3,
      dueDate: '2026-10-11', // Due
      state: 'learning',
      history: [{ t: now - 86400000 * 2, r: 2, ivl: 1, ef: 2.3, s: 'new' }],
    },
  ];

  const mockDeck: Deck = {
    id: 'deck-ch1',
    name: 'Chapter 1',
    folderId: 'ac116',
    createdAt: '2026-10-01',
    updatedAt: '2026-10-12',
    settings: {
      newPerDay: 20,
      reviewsPerDay: 100,
    },
    cards: mockCards,
  };

  const mockFolders: CourseFolder[] = [
    { id: 'ac116', name: 'AC116', deckIds: ['deck-ch1'], createdAt: '2026-10-01' },
    { id: 'ac113', name: 'AC113', deckIds: [], createdAt: '2026-10-01' },
  ];

  it('Bug 1: App.tsx includes roadster/crossy and falling in parseHash, isStudyView, and JSX render branches so games never fall through to DeckEditorView', () => {
    const appSource = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const deckEditorSource = readFileSync(resolve(process.cwd(), 'src/modes/DeckEditorView.tsx'), 'utf8');
    const topNavSource = readFileSync(resolve(process.cwd(), 'src/components/TopNav.tsx'), 'utf8');

    // normalizeStudyMode maps crossy -> roadster and supports falling, blocks, match
    expect(appSource).toContain("if (m === 'crossy' || m === 'roadster') return 'roadster';");
    expect(appSource).toContain("mode === 'roadster' ||");
    expect(appSource).toContain("mode === 'falling'");
    expect(appSource).toContain("mode === 'blocks' ||");
    expect(appSource).toContain("mode === 'match' ||");

    // Render branches for all 4 games exist before DeckEditorView fallback
    expect(appSource).toContain("mode === 'roadster' ? (");
    expect(appSource).toContain('<CrossyRoadMode');
    expect(appSource).toContain("mode === 'falling' ? (");
    expect(appSource).toContain('<FallingMode');
    expect(appSource).toContain("mode === 'blocks' ? (");
    expect(appSource).toContain('<BlocksMode');
    expect(appSource).toContain("mode === 'match' ? (");
    expect(appSource).toContain('<MatchMode');

    // Duplicate StudyModeSwitcher removed from DeckEditorView.tsx
    expect(deckEditorSource).not.toContain('<StudyModeSwitcher');

    // TopNav (used by AppHeader) includes roadster and falling
    expect(topNavSource).toContain("key: 'roadster'");
    expect(topNavSource).toContain("key: 'falling'");
  });

  it('Bug 1: GamesHubModal launches roadster, falling, blocks, and match with the selected game mode (never browse/edit)', () => {
    const onLaunchGame = vi.fn();
    const onClose = vi.fn();

    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          decks: [mockDeck],
          folders: mockFolders,
          onClose,
          onLaunchGame,
        }),
      );
    });

    // Click Roadster card
    const roadsterBtn = Array.from(document.body.querySelectorAll<HTMLElement>('[role="button"]')).find((b) =>
      b.textContent?.includes('Play Roadster'),
    );
    expect(roadsterBtn).toBeDefined();
    act(() => {
      roadsterBtn?.click();
    });
    expect(onLaunchGame).toHaveBeenCalledWith('roadster', { type: 'all' });

    // Re-render with initialFolderId and click Falling Terms card
    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          decks: [mockDeck],
          folders: mockFolders,
          initialFolderId: 'ac116',
          onClose,
          onLaunchGame,
        }),
      );
    });
    const fallingBtn = Array.from(document.body.querySelectorAll<HTMLElement>('[role="button"]')).find((b) =>
      b.textContent?.includes('Falling Terms'),
    );
    expect(fallingBtn).toBeDefined();
    act(() => {
      fallingBtn?.click();
    });
    expect(onLaunchGame).toHaveBeenCalledWith('falling', { type: 'folder', folderId: 'ac116' });
  });

  it('Bug 2 & Bug 3.1: DashboardHome renders clean subtitle, Exam Countdown & Priority Target widget, and interactive Time to Clear ring widget', () => {
    const onOpenGlobalSRS = vi.fn();
    const onStartSprint = vi.fn();

    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: mockFolders,
          activeFolderId: null,
          statsDays: {},
          onOpenDeck: vi.fn(),
          onOpenGlobalSRS,
          onSelectFolder: vi.fn(),
          onNewFolder: vi.fn(),
          onImport: vi.fn(),
          onDeckSettings: vi.fn(),
          onAssignFolder: vi.fn(),
          onStartSprint,
        }),
      );
    });

    const text = container.textContent || '';
    // Clean single subtitle (no redundant duplicate "No cards covered yet today (Covered today: 0 cards)")
    expect(text).not.toContain('No cards covered yet today');
    expect(text).toContain('Covered today: 0 cards · Active streak: 0 days');

    // Exam Countdown & Priority Target widget on main unfiltered Home
    const examWidget = container.querySelector('[data-testid="exam-countdown-widget"]');
    expect(examWidget).not.toBeNull();
    expect(examWidget?.textContent).toContain('Exam Countdown & Priority Target');
    expect(examWidget?.textContent).toContain('AC116');
    expect(examWidget?.textContent).toContain('AC113');
    expect(examWidget?.textContent).toContain('Law and Business');

    // Interactive Time to Clear ring widget cycles through Queue Pace -> Quick 5m Sprint -> Due Only Time
    const ringWidget = container.querySelector<HTMLElement>('[data-testid="time-to-clear-widget"]');
    expect(ringWidget).not.toBeNull();
    expect(ringWidget?.textContent).toContain('Queue Pace');

    // Click 1 -> Quick 5m Sprint
    act(() => {
      ringWidget?.click();
    });
    expect(ringWidget?.textContent).toContain('Quick 5m Sprint');
    expect(ringWidget?.textContent).toContain('20 cards · ~5 min sprint');

    // Click Start 5m Sprint -> button
    const startSprintAction = Array.from(ringWidget?.querySelectorAll('button') || []).find((b) =>
      b.textContent?.includes('Start 5m Sprint'),
    );
    expect(startSprintAction).toBeDefined();
    act(() => {
      startSprintAction?.click();
    });
    expect(onStartSprint).toHaveBeenCalledWith(20);

    // Click 2 -> Due Only Time
    act(() => {
      ringWidget?.click();
    });
    expect(ringWidget?.textContent).toContain('Due Only Time');
    expect(ringWidget?.textContent).toContain('Reviews Only');
  });

  it('Bug 3.2 & 3.3: Accuracy Trend (14D/30D toggle + point selection) and 14-Day Backlog Burn-Down (pace simulator pills + point selection) are interactive', () => {
    const onStartSprint = vi.fn();

    act(() => {
      root.render(
        createElement(StudyHistorySection, {
          cards: mockCards,
          statsDays: { '2026-10-12': 8 },
          now,
          onStartSprint,
        }),
      );
    });

    // 1. Accuracy Trend 14D | 30D range toggle
    expect(container.textContent).toContain('Accuracy Trend (14d)');
    const toggle30d = container.querySelector<HTMLElement>('[data-testid="acc-window-30d"]');
    expect(toggle30d).not.toBeNull();
    act(() => {
      toggle30d?.click();
    });
    expect(container.textContent).toContain('Accuracy Trend (30d)');

    // Click a point on Accuracy Trend sparkline
    const accuracyPoint = container.querySelector<SVGElement>('[data-testid^="acc-point-"]');
    expect(accuracyPoint).not.toBeNull();
    act(() => {
      accuracyPoint?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const accuracyReadout = container.querySelector('[data-testid="accuracy-trend-readout"]');
    expect(accuracyReadout).not.toBeNull();
    expect(accuracyReadout?.textContent).toContain('covered');

    // 2. 14-Day Backlog Burn-Down pace simulator pills (+15/day, +30/day, +50/day)
    const pace30Btn = container.querySelector<HTMLElement>('[data-testid="pace-pill-30"]');
    expect(pace30Btn).not.toBeNull();
    act(() => {
      pace30Btn?.click();
    });
    expect(container.textContent).toContain('+30/day');

    // Clicking projected point +2d updates the Burn-Down readout bar
    const burndownPoint = container.querySelector<SVGElement>('[data-testid="burndown-point-2"]');
    expect(burndownPoint).not.toBeNull();
    act(() => {
      burndownPoint?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const burndownReadout = container.querySelector('[data-testid="burndown-readout"]');
    expect(burndownReadout).not.toBeNull();
    expect(burndownReadout?.textContent).toContain('Projected +2d');
    expect(burndownReadout?.textContent).toContain('due remaining at +30/day');
  });
});
