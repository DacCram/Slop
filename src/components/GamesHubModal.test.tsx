// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GamesHubModal, saveGamesHubSourceKey } from './GamesHubModal';
import { BottomNav } from './BottomNav';
import {
  GAME_BREAK_TIMER_KEY,
  isGameBreakTimerEnabled,
} from '../lib/games/gameBreakTimer';
import { getDailyMiniQuest } from '../lib/games/gamesHubMeta';
import { saveBounceMatchHighScore } from '../lib/games/bounceMatch';
import { BEST_SCORE_KEY, saveBestTypeRushScore } from '../lib/games/typeRush';
import { saveRoadsterHighScore } from '../lib/roadsterGame';
import { saveSilverSurferHighScore } from '../games/silver-surfer/meta';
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
    try {
      localStorage.clear();
    } catch {}
    writeSetting('recall_blocks_high_score_global', null);
    writeSetting('recall_blocks_high_score_all', null);
    writeSetting('recall_blocks_high_score_deck-1', null);
    writeSetting('recall.roadster.highScore', null);
    writeSetting('recall.falling.highScore', null);
    writeSetting('recall.match.scores.all', null);
    writeSetting('recall.match.scores.deck-1', null);
    writeSetting(BEST_SCORE_KEY, null);
    writeSetting('recall.bounceMatch.highScore', null);
    writeSetting('recall.silversurfer.highScore', null);
    writeSetting('recall.silversurfer.highScore.all', null);
    writeSetting('recall.silversurfer.highScore.deck-1', null);
    saveGamesHubSourceKey('all');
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

    const badge = container.querySelector('.h-4');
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

  it('renders Silver Surfer bento card in GamesHubModal and launches silversurfer with selected source', () => {
    const handleClose = vi.fn();
    const handleLaunch = vi.fn();

    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          onClose: handleClose,
          folders: [mockFolder],
          decks: [mockDeck],
          initialDeckId: 'deck-1',
          onLaunchGame: handleLaunch,
        }),
      );
    });

    const surferCard = document.body.querySelector<HTMLElement>('[data-testid="game-card-silversurfer"]');
    expect(surferCard).not.toBeNull();
    expect(surferCard?.textContent).toContain('Silver Surfer');
    expect(surferCard?.textContent).toContain('Play Silver Surfer');

    act(() => {
      surferCard?.click();
    });

    expect(handleLaunch).toHaveBeenCalledWith('silversurfer', { type: 'deck', deckId: 'deck-1' });
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('renders Bounce Match bento card in its hub slot and launches bouncematch', () => {
    const handleClose = vi.fn();
    const handleLaunch = vi.fn();

    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          onClose: handleClose,
          folders: [mockFolder],
          decks: [mockDeck],
          initialDeckId: 'deck-1',
          onLaunchGame: handleLaunch,
        }),
      );
    });

    const gameCards = Array.from(document.body.querySelectorAll<HTMLElement>('[role="button"]'));
    const bounceCard = document.body.querySelector<HTMLElement>('[data-testid="game-card-bouncematch"]');
    expect(bounceCard).not.toBeNull();
    expect(gameCards[5]?.getAttribute('data-testid')).toBe('game-card-bouncematch');
    expect(bounceCard?.textContent).toContain('Bounce Match');
    expect(bounceCard?.textContent).toContain('Play Bounce Match');

    act(() => {
      bounceCard?.click();
    });

    expect(handleLaunch).toHaveBeenCalledWith('bouncematch', { type: 'deck', deckId: 'deck-1' });
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('persists selected deck pool across reloads and responds to user selection', () => {
    const handleClose = vi.fn();
    const handleLaunch = vi.fn();

    // Mount GamesHubModal with no initial selection
    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          onClose: handleClose,
          folders: [mockFolder],
          decks: [mockDeck],
          onLaunchGame: handleLaunch,
        }),
      );
    });

    const select = document.body.querySelector('select') as HTMLSelectElement;
    expect(select).toBeTruthy();
    expect(select.value).toBe('all');

    // Select deck-1
    act(() => {
      select.value = 'deck:deck-1';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(select.value).toBe('deck:deck-1');

    // Unmount and remount (simulating page reload)
    act(() => {
      root.unmount();
    });
    container.innerHTML = '';
    root = createRoot(container);

    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          onClose: handleClose,
          folders: [mockFolder],
          decks: [mockDeck],
          onLaunchGame: handleLaunch,
        }),
      );
    });

    const newSelect = document.body.querySelector('select') as HTMLSelectElement;
    expect(newSelect.value).toBe('deck:deck-1');
  });

  it('allows selecting deck pool via mouse click on custom dropdown button and options', () => {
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
        }),
      );
    });

    // Custom dropdown trigger button
    const trigger = document.body.querySelector<HTMLButtonElement>('[data-testid="games-hub-source-dropdown"]');
    expect(trigger).not.toBeNull();
    expect(trigger?.textContent).toContain('All Courses');

    // Click trigger to open menu
    act(() => {
      trigger?.click();
    });

    // Check option appears and click it with mouse
    const deckOption = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="games-hub-source-option-deck:deck-1"]',
    );
    expect(deckOption).not.toBeNull();

    act(() => {
      deckOption?.click();
    });

    // Verify selection updated
    expect(trigger?.textContent).toContain('Accounting Fundamentals');
    const select = document.body.querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe('deck:deck-1');
  });

  it('renders personal best pills on all 7 game cards ("No record" when empty and "BEST <formatted>" when present)', () => {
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

    const gameIds = [
      'blocks',
      'roadster',
      'falling',
      'match',
      'typerush',
      'bouncematch',
      'silversurfer',
    ] as const;

    for (const id of gameIds) {
      const pill = document.body.querySelector<HTMLElement>(`[data-testid="game-best-${id}"]`);
      expect(pill).not.toBeNull();
      expect(pill?.textContent).toContain('No record');
    }

    // Populate personal best records for all 7 games and re-open modal
    writeSetting('recall_blocks_high_score_global', '310');
    saveRoadsterHighScore(22);
    writeSetting('recall.falling.highScore', '190');
    writeSetting('recall.match.scores.all', JSON.stringify([{ ms: 21400 }]));
    saveBestTypeRushScore(215);
    saveBounceMatchHighScore(720);
    saveSilverSurferHighScore(540, 'all');

    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: false,
          onClose: vi.fn(),
          folders: [mockFolder],
          decks: [mockDeck],
          onLaunchGame: vi.fn(),
        }),
      );
    });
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

    expect(document.body.querySelector('[data-testid="game-best-blocks"]')?.textContent).toContain('BEST 310 pts');
    expect(document.body.querySelector('[data-testid="game-best-roadster"]')?.textContent).toContain('BEST 22 hops');
    expect(document.body.querySelector('[data-testid="game-best-falling"]')?.textContent).toContain('BEST 190 pts');
    expect(document.body.querySelector('[data-testid="game-best-match"]')?.textContent).toContain('BEST 21.4s');
    expect(document.body.querySelector('[data-testid="game-best-typerush"]')?.textContent).toContain('BEST 215 pts');
    expect(document.body.querySelector('[data-testid="game-best-bouncematch"]')?.textContent).toContain('BEST 720 pts');
    expect(document.body.querySelector('[data-testid="game-best-silversurfer"]')?.textContent).toContain('BEST 540 pts');
  });

  it('renders Daily Arcade Mini-Quest banner between Step 1 and Step 2 and launches the quest game on Play Quest click', () => {
    const handleClose = vi.fn();
    const handleLaunch = vi.fn();
    const expectedQuest = getDailyMiniQuest([mockDeck], 'deck:deck-1');

    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          onClose: handleClose,
          folders: [mockFolder],
          decks: [mockDeck],
          initialDeckId: 'deck-1',
          onLaunchGame: handleLaunch,
        }),
      );
    });

    const questBanner = document.body.querySelector<HTMLElement>('[data-testid="games-hub-daily-quest"]');
    expect(questBanner).not.toBeNull();
    expect(questBanner?.textContent).toContain('Daily Mini-Quest');
    expect(questBanner?.textContent).toContain(expectedQuest.title);
    expect(questBanner?.textContent).toContain(expectedQuest.description);
    expect(questBanner?.textContent).toContain(expectedQuest.targetLabel);

    const launchBtn = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="games-hub-daily-quest-launch"]',
    );
    expect(launchBtn).not.toBeNull();
    expect(launchBtn?.textContent).toContain('Play Quest');

    act(() => {
      launchBtn?.click();
    });

    expect(handleClose).toHaveBeenCalledTimes(1);
    expect(handleLaunch).toHaveBeenCalledWith(expectedQuest.gameId, {
      type: 'deck',
      deckId: 'deck-1',
    });
  });

  it('renders Surf bento card in GamesHubModal with Desktop only badge and launches surf with selected source', () => {
    const handleClose = vi.fn();
    const handleLaunch = vi.fn();

    act(() => {
      root.render(
        createElement(GamesHubModal, {
          open: true,
          onClose: handleClose,
          folders: [mockFolder],
          decks: [mockDeck],
          initialDeckId: 'deck-1',
          onLaunchGame: handleLaunch,
        }),
      );
    });

    const surfCard = document.body.querySelector<HTMLElement>('[data-testid="game-card-surf"]');
    expect(surfCard).not.toBeNull();
    expect(surfCard?.textContent).toContain('Surf');
    expect(surfCard?.textContent).toContain('Desktop only');

    act(() => {
      surfCard?.click();
    });

    expect(handleLaunch).toHaveBeenCalledWith('surf', { type: 'deck', deckId: 'deck-1' });
    expect(handleClose).toHaveBeenCalledTimes(1);
  });
});
