// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DashboardHome } from '../modes/DashboardHome';
import { Sidebar } from './Sidebar';
import type { AppData, Deck, Folder } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { addDays, srsToday } from '../lib/date';
import { writeDailyGoal } from '../lib/features/dailyGoal';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Streak Hygiene UI on DashboardHome and Sidebar (Item 8)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const today = srsToday();
  const yesterday = addDays(today, -1);
  const twoDaysAgo = addDays(today, -2);

  const mockFolder: Folder = {
    id: 'f-ac116',
    name: 'AC116',
    deckIds: ['d-1'],
    createdAt: '2026-10-01',
  };

  const mockDeck: Deck = {
    id: 'd-1',
    name: 'AC116 Ch 1',
    folderId: 'f-ac116',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: today, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c-due',
        front: 'What is accruals?',
        back: 'Matching concept',
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: today,
        state: 'review',
      },
    ],
  };

  beforeEach(() => {
    const repo = createMemoryRepository();
    const initialData: AppData = {
      version: 1,
      decks: [mockDeck],
      folders: [mockFolder],
      stats: { days: {} },
    };
    repo.commit(initialData);
    setRepository(repo);
    writeDailyGoal(15);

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

  it('DashboardHome shows qualified streak, "Streak at risk" badge when today is unqualified, and weekly freeze indicator', () => {
    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: null,
          statsDays: {
            [twoDaysAgo]: 20,
            [yesterday]: 18,
            [today]: 3, // Below 15 goal and due queue not cleared -> streak at risk!
          },
          onOpenDeck: vi.fn(),
          onOpenGlobalSRS: vi.fn(),
          onSelectFolder: vi.fn(),
          onNewFolder: vi.fn(),
          onImport: vi.fn(),
          onDeckSettings: vi.fn(),
          onAssignFolder: vi.fn(),
        }),
      );
    });

    expect(container.textContent).toContain('Active streak: 2 days');
    const riskBadge = container.querySelector('[data-testid="streak-at-risk-badge"]');
    expect(riskBadge).not.toBeNull();
    expect(riskBadge?.textContent).toContain('Streak at risk');

    const freezeBadge = container.querySelector('[data-testid="streak-freeze-indicator"]');
    expect(freezeBadge).not.toBeNull();
    expect(freezeBadge?.textContent).toContain('1/1 freeze');
  });

  it('Sidebar shows qualified streak, "Streak at risk" badge, and weekly freeze indicator', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(Sidebar, {
              decks: [mockDeck],
              folders: [mockFolder],
              currentView: 'home',
              activeFolderId: null,
              onNavigate: vi.fn(),
              onSelectFolder: vi.fn(),
              onNewFolder: vi.fn(),
              onEditFolder: vi.fn(),
              statsDays: {
                [twoDaysAgo]: 15,
                [yesterday]: 22,
                [today]: 0,
              },
            }),
          ),
        ),
      );
    });

    const riskBadge = container.querySelector('[data-testid="sidebar-streak-at-risk-badge"]');
    expect(riskBadge).not.toBeNull();
    expect(riskBadge?.textContent).toContain('Streak at risk');

    const freezeIndicator = container.querySelector('[data-testid="sidebar-streak-freeze-indicator"]');
    expect(freezeIndicator).not.toBeNull();
    expect(freezeIndicator?.textContent).toContain('1/1 freeze');
  });
});
