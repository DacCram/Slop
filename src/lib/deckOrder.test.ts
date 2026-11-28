import { describe, expect, it, beforeEach } from 'vitest';
import { createMemoryRepository } from './repo/memoryRepository';
import { setRepository } from './repo';
import {
  getDeckOrderScopeKey,
  loadDeckOrder,
  reorderDeckIds,
  resolveEffectiveDeckOrder,
  saveDeckOrder,
  sortDecksWithCustomOrder,
} from './deckOrder';
import type { Deck, Folder } from '../types';

function makeDeck(id: string, name: string, createdAt: number): Deck {
  return {
    id,
    name,
    createdAt,
    updatedAt: createdAt,
    cards: [],
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-11-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('deckOrder & widget reordering', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('moves a deck into target slot cleanly like iPhone widgets', () => {
    const ids = ['w1', 'w3', 'w4', 'w5', 'w7', 'w2'];
    expect(reorderDeckIds(ids, 'w2', 'w3')).toEqual(['w1', 'w2', 'w3', 'w4', 'w5', 'w7']);
    expect(reorderDeckIds(['w1', 'w2', 'w3'], 'w1', 'w3')).toEqual(['w2', 'w3', 'w1']);
    expect(reorderDeckIds(ids, 'w2', 'w2')).toBe(ids);
  });

  it('sorts decks by customOrder and appends unranked decks by fallbackSort', () => {
    const decks = [
      makeDeck('w1', 'Week 1', 100),
      makeDeck('w3', 'Week 3', 200),
      makeDeck('w2', 'Week 2', 999),
      makeDeck('w4', 'Week 4', 300),
    ];
    const sorted = sortDecksWithCustomOrder(decks, ['w1', 'w2', 'w3']);
    expect(sorted.map((d) => d.id)).toEqual(['w1', 'w2', 'w3', 'w4']);
  });

  it('persists local order in repository and prefers synced folder.settings.deckOrder', () => {
    const scope = getDeckOrderScopeKey('folder-fin-accounting');
    saveDeckOrder(scope, ['w1', 'w2']);
    expect(loadDeckOrder(scope)).toEqual(['w1', 'w2']);

    const folder: Folder = {
      id: 'folder-fin-accounting',
      name: 'AC116',
      deckIds: ['w1', 'w2', 'w3'],
      createdAt: '2026-11-01',
      settings: { deckOrder: ['w1', 'w2', 'w3'] },
    };
    expect(resolveEffectiveDeckOrder(folder)).toEqual(['w1', 'w2', 'w3']);
  });
});
