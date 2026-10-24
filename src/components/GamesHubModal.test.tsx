// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GamesHubModal } from './GamesHubModal';
import { BottomNav } from './BottomNav';
import {
  GAME_BREAK_TIMER_KEY,
  isGameBreakTimerEnabled,
} from '../lib/games/gameBreakTimer';
import { writeSetting } from '../lib/repo';
import type { Deck, Folder } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('GamesHubModal & BottomNav Games Tab', () => {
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

  it('renders GamesHubModal with source selector and Blocks + Match bento cards', () => {
    const handleClose = vi.fn();
    const handleLaunch = vi.fn();

    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          onClose: handleClose,
          folders: [mockFolder],
          decks: [mockDeck],
          onLaunchGame: handleLaunch,
        })
      );
    });

    expect(document.body.textContent).toContain('Games Hub');
    expect(document.body.textContent).toContain('Blocks');
    expect(document.body.textContent).toContain('Match');

    const select = document.body.querySelector('select') as HTMLSelectElement;
    expect(select).toBeTruthy();
    expect(select.options.length).toBeGreaterThanOrEqual(3); // All Courses + Folder + Deck

    // Click Blocks card
    const blocksCard = Array.from(document.body.querySelectorAll('[role="button"]')).find((el) =>
      el.textContent?.includes('Play Blocks')
    );
    expect(blocksCard).toBeTruthy();

    act(() => {
      blocksCard?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(handleLaunch).toHaveBeenCalledWith('blocks', { type: 'all' });
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('launches Match with specific source when chosen from dropdown', () => {
    const handleClose = vi.fn();
    const handleLaunch = vi.fn();

    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          onClose: handleClose,
          folders: [mockFolder],
          decks: [mockDeck],
          initialFolderId: 'f-ac116',
          onLaunchGame: handleLaunch,
        })
      );
    });

    const matchCard = Array.from(document.body.querySelectorAll('[role="button"]')).find((el) =>
      el.textContent?.includes('Play Match')
    );
    expect(matchCard).toBeTruthy();

    act(() => {
      matchCard?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(handleLaunch).toHaveBeenCalledWith('match', { type: 'folder', folderId: 'f-ac116' });
  });

  it('renders BottomNav with dedicated Games tab when onOpenGames is provided', () => {
    const onOpenGames = vi.fn();
    const onNavigate = vi.fn();
    const onToggleSidebar = vi.fn();

    act(() => {
      root.render(
        createElement(BottomNav, {
          currentView: 'home',
          onNavigate,
          onOpenGames,
          onToggleSidebar,
        })
      );
    });

    const gamesBtn = container.querySelector('button[aria-label="Games Hub"]') as HTMLButtonElement;
    expect(gamesBtn).toBeTruthy();
    expect(gamesBtn.textContent).toContain('Games');

    act(() => {
      gamesBtn.click();
    });
    expect(onOpenGames).toHaveBeenCalledTimes(1);
  });

  it('renders compact 99+ badge on Study tab that does not obscure icon', () => {
    act(() => {
      root.render(
        createElement(BottomNav, {
          currentView: 'home',
          onNavigate: () => {},
          onToggleSidebar: () => {},
          dueCount: 120,
        })
      );
    });

    const badge = container.querySelector('.h-3\\.5');
    expect(badge).toBeTruthy();
    expect(badge?.textContent).toBe('99+');
  });

  it('renders optional "3-Minute Game Break Timer" toggle in GamesHubModal (default off) and persists via recall.games.breakTimer', () => {
    writeSetting(GAME_BREAK_TIMER_KEY, null);
    expect(isGameBreakTimerEnabled()).toBe(false);

    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          onClose: vi.fn(),
          folders: [mockFolder],
          decks: [mockDeck],
          onLaunchGame: vi.fn(),
        }),
      );
    });

    expect(document.body.textContent).toContain('3-Minute Game Break Timer');
    const toggle = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="games-hub-break-timer-toggle"]',
    );
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute('aria-checked')).toBe('false');

    act(() => {
      toggle?.click();
    });
    expect(toggle?.getAttribute('aria-checked')).toBe('true');
    expect(isGameBreakTimerEnabled()).toBe(true);

    act(() => {
      toggle?.click();
    });
    expect(toggle?.getAttribute('aria-checked')).toBe('false');
    expect(isGameBreakTimerEnabled()).toBe(false);
  });
});
