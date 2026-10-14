import { describe, it, expect, beforeEach } from 'vitest';
import { isDemoDeck, repairFoldersAndDemoDeck } from './repair';
import type { AppData, Deck, Folder } from '../types';
import { setRepository } from './repo';
import { createMemoryRepository } from './repo/memoryRepository';

describe('repairFoldersAndDemoDeck', () => {
  beforeEach(() => {
    const memoryRepo = createMemoryRepository();
    setRepository(memoryRepo);
  });

  it('maps legacy folder names and long descriptions to canonical short names', () => {
    const data: AppData = {
      version: 1,
      folders: [
        {
          id: 'folder-fin-accounting',
          name: 'Financial Accounting',
          description: 'Accounting principles, financial statements, and balance sheet formulas.',
          color: 'indigo',
          deckIds: [],
          createdAt: '2026-01-01',
        },
        {
          id: 'folder-macro-econ',
          name: 'Macroeconomics',
          description: 'Fiscal policy, monetary theory, inflation, and global trade dynamics.',
          color: 'emerald',
          deckIds: [],
          createdAt: '2026-01-01',
        },
        {
          id: 'folder-commercial-law',
          name: 'Commercial Law',
          description: 'Contracts, corporate liability, intellectual property, and trade law.',
          color: 'amber',
          deckIds: [],
          createdAt: '2026-01-01',
        },
      ],
      decks: [],
      stats: { days: {} },
    };

    const result = repairFoldersAndDemoDeck(data);
    expect(result.modified).toBe(true);
    expect(result.data.folders).toBeDefined();

    const f1 = result.data.folders!.find((f) => f.name === 'AC116');
    expect(f1).toBeDefined();
    expect(f1?.description).toBe('Accounting Principles');

    const f2 = result.data.folders!.find((f) => f.name === 'AC113');
    expect(f2).toBeDefined();
    expect(f2?.description).toBe('Management Accounting');

    const f3 = result.data.folders!.find((f) => f.name === 'Law and Business');
    expect(f3).toBeDefined();
    expect(f3?.description).toBe('Commercial & Business Law');
  });

  it('removes and tombstones injected demo deck when user already has real decks in AC116', () => {
    const realDeck1: Deck = {
      id: 'real-1',
      name: 'AC116 - Financial Statements',
      title: 'AC116 - Financial Statements',
      folderId: 'folder-fin-accounting',
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [],
    };

    const realDeck2: Deck = {
      id: 'real-2',
      name: 'AC116 - Double Entry Ledger',
      title: 'AC116 - Double Entry Ledger',
      folderId: 'folder-fin-accounting',
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [],
    };

    const injectedDemoDeck: Deck = {
      id: 'demo-deck-id',
      name: 'Accounting Fundamentals',
      title: 'Accounting Fundamentals',
      description: 'Demo deck · 50 cards imported from a Gemini Notebook CSV export',
      source: 'accounting_fundamentals.csv',
      folderId: 'folder-fin-accounting',
      createdAt: 2000,
      updatedAt: 2000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [],
    };

    const folder: Folder = {
      id: 'folder-fin-accounting',
      name: 'AC116',
      description: 'Accounting Principles',
      color: 'indigo',
      deckIds: ['real-1', 'real-2', 'demo-deck-id'],
      createdAt: '2026-01-01',
    };

    const data: AppData = {
      version: 1,
      folders: [folder],
      decks: [realDeck1, realDeck2, injectedDemoDeck],
      stats: { days: {} },
    };

    expect(isDemoDeck(injectedDemoDeck)).toBe(true);
    expect(isDemoDeck(realDeck1)).toBe(false);

    const result = repairFoldersAndDemoDeck(data);
    expect(result.modified).toBe(true);
    expect(result.removedDemoDeckIds).toContain('demo-deck-id');
    expect(result.data.decks.map((d) => d.id)).toEqual(['real-1', 'real-2']);

    const repairedAc116 = result.data.folders!.find((f) => f.name === 'AC116');
    expect(repairedAc116?.deckIds).toEqual(['real-1', 'real-2']);

    // Re-running repair is idempotent and never brings demo deck back
    const result2 = repairFoldersAndDemoDeck(result.data);
    expect(result2.data.decks.map((d) => d.id)).toEqual(['real-1', 'real-2']);
  });
});
