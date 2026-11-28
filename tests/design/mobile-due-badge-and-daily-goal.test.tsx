// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import { BottomNav } from '../../src/components/BottomNav';
import { DashboardHome } from '../../src/modes/DashboardHome';
import { getQueueCounts, getDeckCounts } from '../../src/lib/counts';
import type { Deck, Folder } from '../../src/types';

describe('Mobile Study Badge & Daily Goal & Deck Queue Metrics', () => {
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

  const mockFolder: Folder = {
    id: 'ac116',
    name: 'AC116',
    deckIds: ['ch6'],
    createdAt: '2026-10-01',
    settings: { newPerDay: 20 },
  };

  const mockDeck: Deck = {
    id: 'ch6',
    name: 'Chapter 6 (Week 4)',
    folderId: 'ac116',
    createdAt: '2026-10-01',
    updatedAt: '2026-10-25',
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    cards: Array.from({ length: 25 }, (_, i) => ({
      id: `c-${i}`,
      front: `Term ${i}`,
      back: `Def ${i}`,
      state: 'new' as const,
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-10-25',
    })),
  };

  it('BottomNav renders exact due count badge without getting stuck at 99+ when dueCount is small', () => {
    act(() => {
      root.render(
        createElement(BottomNav, {
          currentView: 'home',
          dueCount: 1,
          onNavigate: vi.fn(),
          onOpenGames: vi.fn(),
        }),
      );
    });

    const badge = container.querySelector('button[aria-label*="Study Due Cards"] span');
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe('1');
    expect(badge?.textContent).not.toBe('99+');
  });

  it('calculates accurate scoped due count via getQueueCounts for folder instead of inflating across unconstrained decks', () => {
    // 5 decks across different folders
    const decks: Deck[] = Array.from({ length: 5 }, (_, dIdx) => ({
      ...mockDeck,
      id: `deck-${dIdx}`,
      folderId: `folder-${dIdx}`,
      cards: Array.from({ length: 20 }, (_, cIdx) => ({
        id: `c-${dIdx}-${cIdx}`,
        front: `F`,
        back: `B`,
        state: 'new' as const,
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-25',
      })),
    }));

    const folders: Folder[] = Array.from({ length: 5 }, (_, i) => ({
      id: `folder-${i}`,
      name: `Course ${i}`,
      deckIds: [`deck-${i}`],
      createdAt: '2026-10-01',
      settings: { newPerDay: 20 },
    }));

    // When scoping to folder-0, due count should be 20, not 100
    const scopedDecks = decks.filter((d) => d.folderId === 'folder-0');
    const folderDue = getQueueCounts(scopedDecks, folders, Date.now()).totalDue;
    expect(folderDue).toBe(20);
    expect(folderDue).toBeLessThan(100);
  });

  it('DashboardHome renders DailyGoalWidget at the bottom on mobile (sm:hidden container)', () => {
    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: null,
          statsDays: {},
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

    // Verify DailyGoalWidget is present in the mobile-only bottom container (3rd-last underneath Backlog)
    const mobileBottomGoal = container.querySelector('[data-testid="mobile-bottom-daily-goal"]');
    expect(mobileBottomGoal).not.toBeNull();
    expect(mobileBottomGoal?.className).toContain('sm:hidden');
    expect(mobileBottomGoal?.textContent).toContain('Daily goal');

    const html = container.innerHTML;
    const backlogIdx = html.indexOf('14-Day Backlog Burn-Down');
    const mobileGoalIdx = html.indexOf('data-testid="mobile-bottom-daily-goal"');
    const weakSpotsIdx = html.indexOf('data-testid="weak-spots-nudge-widget"');
    expect(backlogIdx).toBeGreaterThan(-1);
    expect(mobileGoalIdx).toBeGreaterThan(backlogIdx);
    expect(weakSpotsIdx).toBeGreaterThan(mobileGoalIdx);
  });

  it('renders Deck Card with NEW, LEARN, DUE metrics and backlog formatting when inside folder', () => {
    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: 'ac116',
          statsDays: {},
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

    const deckCard = container.querySelector('.liquid-glass-deck-card');
    expect(deckCard).not.toBeNull();
    expect(deckCard?.textContent).toContain('NEW');
    expect(deckCard?.textContent).toContain('LEARN');
    expect(deckCard?.textContent).toContain('DUE');
  });
});
