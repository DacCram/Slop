// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DashboardHome } from './DashboardHome';
import type { Deck, Folder } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeDeck(id: string, name: string, createdAt: number): Deck {
  return {
    id,
    name,
    folderId: 'folder-ac116',
    createdAt,
    updatedAt: createdAt,
    cards: [],
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-11-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('DashboardHome iPhone-widget deck reordering', () => {
  let container: HTMLDivElement;
  let root: Root;

  const folder: Folder = {
    id: 'folder-ac116',
    name: 'AC116',
    deckIds: ['w1', 'w3', 'w2'],
    createdAt: '2026-11-01',
    settings: { deckOrder: ['w1', 'w2', 'w3'] },
  };

  const decks: Deck[] = [
    makeDeck('w1', 'Chapter 1/2 (Week 1)', 100),
    makeDeck('w3', 'Chapter 5 (Week 3)', 200),
    makeDeck('w2', 'Chapter 3/4 (Week 2)', 999),
  ];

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

  it('orders decks using folder.settings.deckOrder without an Arrange toggle button and supports direct drag', () => {
    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks,
          folders: [folder],
          activeFolderId: 'folder-ac116',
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

    const cards = Array.from(container.querySelectorAll('[data-deck-card-id]')) as HTMLElement[];
    expect(cards.map((c) => c.getAttribute('data-deck-card-id'))).toEqual(['w1', 'w2', 'w3']);
    expect(cards[0].className).not.toContain('widget-jiggle');
    expect(container.querySelector('[data-testid="dashboard-arrange-decks-btn"]')).toBeNull();
  });
});
