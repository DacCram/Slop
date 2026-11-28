// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setRepository, readSetting } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { VacationBacklogModal } from './VacationBacklogModal';
import { DashboardHome } from '../modes/DashboardHome';
import type { Deck, Folder } from '../types';
import { VACATION_UNTIL_SETTING_KEY } from '../lib/features/vacationBacklog';
import { addDays, srsToday } from '../lib/date';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('VacationBacklogModal Component (Item 9)', () => {
  let container: HTMLDivElement;
  let root: Root;
  const today = srsToday();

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

  it('pauses new cards for 3, 7, or 14 days on one tap and allows resuming immediately', () => {
    const onVacationChange = vi.fn();

    act(() => {
      root.render(
        createElement(VacationBacklogModal, {
          open: true,
          onClose: vi.fn(),
          dueBacklog: 42,
          today,
          onVacationChange,
        }),
      );
    });

    const pause7Btn = document.body.querySelector<HTMLButtonElement>('[data-testid="vacation-pause-7"]');
    expect(pause7Btn).not.toBeNull();
    expect(pause7Btn?.className).toContain('min-h-[44px]');

    act(() => {
      pause7Btn?.click();
    });

    const confirmBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="vacation-confirm-pause-btn"]');
    if (confirmBtn) {
      act(() => {
        confirmBtn.click();
      });
    }

    expect(readSetting(VACATION_UNTIL_SETTING_KEY)).toBe(addDays(today, 7));
    expect(onVacationChange).toHaveBeenCalledWith(addDays(today, 7));
    expect(document.body.textContent).toContain('New cards paused until');

    const resumeBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="vacation-resume-now"]');
    expect(resumeBtn).not.toBeNull();

    act(() => {
      resumeBtn?.click();
    });

    expect(readSetting(VACATION_UNTIL_SETTING_KEY)).toBeNull();
    expect(onVacationChange).toHaveBeenCalledWith(null);
  });

  it('renders catch-up planner spreading due backlog over selected days and launches catch-up sprint', () => {
    const onStartCatchUpQuota = vi.fn();

    act(() => {
      root.render(
        createElement(VacationBacklogModal, {
          open: true,
          onClose: vi.fn(),
          dueBacklog: 40,
          today,
          onStartCatchUpQuota,
        }),
      );
    });

    // Default spread or select 5 days
    const spread5Btn = document.body.querySelector<HTMLButtonElement>('[data-testid="catchup-spread-5"]');
    expect(spread5Btn).not.toBeNull();

    act(() => {
      spread5Btn?.click();
    });

    // 40 due over 5 days = 8/day
    expect(document.body.textContent).toContain('8 cards/day');

    const startQuotaBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="start-catchup-session-btn"]');
    expect(startQuotaBtn).not.toBeNull();
    act(() => {
      startQuotaBtn?.click();
    });
    const confirmCatchupBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="catchup-confirm-start-btn"]');
    if (confirmCatchupBtn) {
      act(() => {
        confirmCatchupBtn.click();
      });
    }
    expect(onStartCatchUpQuota).toHaveBeenCalledWith(8);
  });

  it('integrates with DashboardHome to pause new cards to 0 and resume via Home banner', () => {
    const folder: Folder = {
      id: 'f-ac116',
      name: 'AC116',
      deckIds: ['d-1'],
      createdAt: today,
    };
    const deck: Deck = {
      id: 'd-1',
      name: 'Chapter 1',
      folderId: 'f-ac116',
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: today, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [
        {
          id: 'c-new-1',
          front: 'Q1',
          back: 'A1',
          reps: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: today,
          state: 'new',
        },
      ],
    };

    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [deck],
          folders: [folder],
          activeFolderId: null,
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

    expect(container.textContent).toContain('1 new');

    const openBtn = container.querySelector<HTMLButtonElement>('[data-testid="open-vacation-backlog-btn"]');
    expect(openBtn).not.toBeNull();
    act(() => {
      openBtn?.click();
    });

    const pause3Btn = document.body.querySelector<HTMLButtonElement>('[data-testid="vacation-pause-3"]');
    expect(pause3Btn).not.toBeNull();
    act(() => {
      pause3Btn?.click();
    });
    const confirmBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="vacation-confirm-pause-btn"]');
    if (confirmBtn) {
      act(() => {
        confirmBtn.click();
      });
    }

    expect(container.querySelector('[data-testid="home-vacation-banner"]')).not.toBeNull();
    expect(container.textContent).toContain('All caught up for today');

    const resumeBannerBtn = container.querySelector<HTMLButtonElement>('[data-testid="home-vacation-resume-btn"]');
    expect(resumeBannerBtn).not.toBeNull();
    act(() => {
      resumeBannerBtn?.click();
    });

    expect(container.querySelector('[data-testid="home-vacation-banner"]')).toBeNull();
    expect(container.textContent).toContain('1 new');
  });
});
