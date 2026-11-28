// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DashboardHome } from './DashboardHome';
import { srsToday } from '../lib/date';
import type { Deck, Folder } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DashboardHome - Surface Learn, Test, Blocks, Combine Sets', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockFolder: Folder = {
    id: 'f-ac116',
    name: 'AC116',
    description: 'Accounting Principles',
    color: 'indigo',
    deckIds: ['deck-1'],
    createdAt: '2026-10-01',
  };

  const mockDeck: Deck = {
    id: 'deck-1',
    name: 'Accounting Fundamentals',
    folderId: 'f-ac116',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c1',
        front: 'What is equity?',
        back: 'Assets minus liabilities',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-16',
        state: 'new',
      },
    ],
  };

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

  it('surfaces uniform Learn, Test, and Games pills on Home Today card and removes Combine Sets from Home', () => {
    const handleOpenDeck = vi.fn();
    const handleOpenGlobalSRS = vi.fn();
    const handleSelectFolder = vi.fn();
    const handleCombineSets = vi.fn();
    const handleOpenGames = vi.fn();

    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: null,
          onOpenDeck: handleOpenDeck,
          onOpenGlobalSRS: handleOpenGlobalSRS,
          onSelectFolder: handleSelectFolder,
          onNewFolder: () => {},
          onImport: () => {},
          onDeckSettings: () => {},
          onAssignFolder: () => {},
          onCombineSets: handleCombineSets,
          onOpenGames: handleOpenGames,
        })
      );
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const learnBtn = buttons.find((b) => b.textContent?.includes('Learn'));
    const testBtn = buttons.find((b) => b.textContent?.includes('Test'));
    const mixedReviewBtn = buttons.find((b) => b.textContent?.includes('Mixed Review'));
    const combineBtn = buttons.find((b) => b.textContent?.includes('Combine Sets'));

    expect(learnBtn).toBeTruthy();
    expect(testBtn).toBeTruthy();
    expect(mixedReviewBtn).toBeTruthy();
    expect(combineBtn).toBeFalsy(); // Combine Sets must NOT be rendered on Home Today card

    // Uniform pill height check
    expect(learnBtn?.className).toContain('h-9');
    expect(testBtn?.className).toContain('h-9');
    expect(mixedReviewBtn?.className).toContain('h-9');

    act(() => {
      mixedReviewBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handleOpenGlobalSRS).toHaveBeenCalledWith('mixed');

    act(() => {
      learnBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handleOpenDeck).toHaveBeenCalledWith('deck-1', 'learn');
  });

  it('surfaces Combine Sets and Games inside course command bar when folder is active', () => {
    const handleCombineSets = vi.fn();
    const handleOpenGames = vi.fn();

    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: 'f-ac116',
          onOpenDeck: () => {},
          onOpenGlobalSRS: () => {},
          onSelectFolder: () => {},
          onNewFolder: () => {},
          onImport: () => {},
          onDeckSettings: () => {},
          onAssignFolder: () => {},
          onCombineSets: handleCombineSets,
          onOpenGames: handleOpenGames,
        })
      );
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const combineBtn = buttons.find((b) => b.textContent?.includes('Combine Sets'));
    const gamesBtn = buttons.find((b) => b.textContent?.includes('Games'));

    expect(combineBtn).toBeTruthy();
    expect(gamesBtn).toBeTruthy();

    act(() => {
      combineBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handleCombineSets).toHaveBeenCalledTimes(1);

    act(() => {
      gamesBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handleOpenGames).toHaveBeenCalledWith('f-ac116');
  });

  it('renders mode launchers on deck cards in course view', () => {
    const handleOpenDeck = vi.fn();

    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: 'f-ac116',
          onOpenDeck: handleOpenDeck,
          onOpenGlobalSRS: () => {},
          onSelectFolder: () => {},
          onNewFolder: () => {},
          onImport: () => {},
          onDeckSettings: () => {},
          onAssignFolder: () => {},
        })
      );
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const testBtn = buttons.find((b) => b.getAttribute('aria-label') === 'Practice Test');
    const blocksBtn = buttons.find((b) => b.getAttribute('aria-label') === 'Blocks' || b.getAttribute('aria-label') === 'Blocks Game');

    expect(testBtn).toBeTruthy();
    expect(blocksBtn).toBeTruthy();

    act(() => {
      testBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handleOpenDeck).toHaveBeenCalledWith('deck-1', 'test');
  });

  it('renders Time-to-Clear Today progress ring and opens Exam Countdown Modal', () => {
    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: 'f-ac116',
          onOpenDeck: () => {},
          onOpenGlobalSRS: () => {},
          onSelectFolder: () => {},
          onNewFolder: () => {},
          onImport: () => {},
          onDeckSettings: () => {},
          onAssignFolder: () => {},
        })
      );
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const examBtn = buttons.find((b) => b.textContent?.includes('Set Exam') || b.textContent?.includes('to Exam'));
    expect(examBtn).toBeTruthy();

    act(() => {
      examBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Modal should now be open
    expect(container.textContent).toContain('Course Exam Countdown');
    expect(container.textContent).toContain('AC116');
  });

  it('renders Time-to-Clear circular progress ring on main dashboard', () => {
    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: null,
          statsDays: { '2026-10-16': 10 },
          onOpenDeck: () => {},
          onOpenGlobalSRS: () => {},
          onSelectFolder: () => {},
          onNewFolder: () => {},
          onImport: () => {},
          onDeckSettings: () => {},
          onAssignFolder: () => {},
        })
      );
    });

    expect(container.textContent).toMatch(/time to clear/i);
    expect(container.textContent).toMatch(/cleared/i);
    const goalWidget = container.querySelector('[data-testid="daily-goal-widget"]');
    expect(goalWidget).not.toBeNull();
    expect(goalWidget?.textContent).toMatch(/daily goal/i);
  });

  it('mounts DailyGoalWidget on Home showing stats.days[srsToday()] vs goal and Caught up for today state', () => {
    const today = srsToday();
    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: null,
          statsDays: { [today]: 30 },
          onOpenDeck: () => {},
          onOpenGlobalSRS: () => {},
          onSelectFolder: () => {},
          onNewFolder: () => {},
          onImport: () => {},
          onDeckSettings: () => {},
          onAssignFolder: () => {},
        })
      );
    });

    const goalWidget = container.querySelector('[data-testid="daily-goal-widget"]');
    expect(goalWidget).not.toBeNull();
    expect(goalWidget?.textContent).toContain('30 / 30 cards');
    expect(goalWidget?.textContent).toContain('Caught up for today');
  });

  it('mounts WeakSpotsNudgeWidget on DashboardHome and triggers onOpenWeakSpots on click', () => {
    const onOpenWeakSpots = vi.fn();
    const deckWithWeakSpots: Deck = {
      ...mockDeck,
      cards: [
        { ...mockDeck.cards[0], id: 'w1', lapses: 4, easeFactor: 1.8, state: 'review' },
        { ...mockDeck.cards[0], id: 'w2', lapses: 2, easeFactor: 2.1, state: 'review' },
        { ...mockDeck.cards[0], id: 'w3', testMisses: 1, easeFactor: 2.4, state: 'review' },
      ],
    };

    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [deckWithWeakSpots],
          folders: [mockFolder],
          activeFolderId: null,
          onOpenDeck: () => {},
          onOpenGlobalSRS: () => {},
          onSelectFolder: () => {},
          onNewFolder: () => {},
          onImport: () => {},
          onDeckSettings: () => {},
          onAssignFolder: () => {},
          onOpenWeakSpots,
        }),
      );
    });

    expect(container.textContent).toContain('3 cards need attention · 5 min fix');
    const actionBtn = container.querySelector('[data-testid="weak-spots-nudge-action"]') as HTMLButtonElement | null;
    expect(actionBtn).not.toBeNull();
    act(() => {
      actionBtn?.click();
    });
    expect(onOpenWeakSpots).toHaveBeenCalledTimes(1);
  });
});
