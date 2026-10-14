import { describe, it, expect, beforeEach } from 'vitest';
import { repairFoldersAndDemoDeck } from './repair';
import type { AppData, Deck } from '../types';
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

  it('assigns Law and Contract decks to Law and Business folder, NEVER AC113', () => {
    const lawDeck1: Deck = {
      id: 'law-1',
      name: 'English Law (Week 1)',
      title: 'English Law (Week 1)',
      folderId: 'folder-macro-econ', // mistakenly mapped to AC113!
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [],
    };

    const lawDeck2: Deck = {
      id: 'law-2',
      name: 'Contract Law (Week 2)',
      title: 'Contract Law (Week 2)',
      folderId: 'folder-macro-econ', // mistakenly mapped to AC113!
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [],
    };

    const data: AppData = {
      version: 1,
      folders: [
        { id: 'folder-fin-accounting', name: 'AC116', description: 'Accounting Principles', color: 'indigo', deckIds: [], createdAt: '2026-01-01' },
        { id: 'folder-macro-econ', name: 'AC113', description: 'Management Accounting', color: 'emerald', deckIds: ['law-1', 'law-2'], createdAt: '2026-01-01' },
        { id: 'folder-commercial-law', name: 'Law and Business', description: 'Commercial & Business Law', color: 'amber', deckIds: [], createdAt: '2026-01-01' },
      ],
      decks: [lawDeck1, lawDeck2],
      stats: { days: {} },
    };

    const result = repairFoldersAndDemoDeck(data);
    expect(result.modified).toBe(true);

    const d1 = result.data.decks.find((d) => d.id === 'law-1');
    const d2 = result.data.decks.find((d) => d.id === 'law-2');
    expect(d1?.folderId).toBe('folder-commercial-law');
    expect(d2?.folderId).toBe('folder-commercial-law');

    const lawFolder = result.data.folders!.find((f) => f.name === 'Law and Business');
    expect(lawFolder?.deckIds).toContain('law-1');
    expect(lawFolder?.deckIds).toContain('law-2');

    const ac113Folder = result.data.folders!.find((f) => f.name === 'AC113');
    expect(ac113Folder?.deckIds).not.toContain('law-1');
    expect(ac113Folder?.deckIds).not.toContain('law-2');
  });

  it('never deletes user decks and restores missing 1st AC116 set with 38 cards when AC116 has < 2 sets', () => {
    const ac116Deck2: Deck = {
      id: 'ac116-2',
      name: 'Chapter 3/4 (Week 2)',
      title: 'Chapter 3/4 (Week 2)',
      folderId: 'folder-fin-accounting',
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: Array.from({ length: 18 }, (_, i) => ({
        id: `c-${i}`,
        front: `Q${i}`,
        back: `A${i}`,
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-10',
        state: 'new' as const,
        starred: false,
        createdAt: 1000,
        lapses: 0,
        history: [],
      })),
    };

    const data: AppData = {
      version: 1,
      folders: [
        { id: 'folder-fin-accounting', name: 'AC116', description: 'Accounting Principles', color: 'indigo', deckIds: ['ac116-2'], createdAt: '2026-01-01' },
      ],
      decks: [ac116Deck2],
      stats: { days: {} },
    };

    const result = repairFoldersAndDemoDeck(data);
    expect(result.modified).toBe(true);

    const ac116Decks = result.data.decks.filter((d) => d.folderId === 'folder-fin-accounting');
    expect(ac116Decks.length).toBe(2);

    // Existing deck was NEVER deleted
    expect(ac116Decks.some((d) => d.id === 'ac116-2')).toBe(true);

    // Restored 1st set has 38 cards and clean title/description
    const restoredDeck = ac116Decks.find((d) => d.id !== 'ac116-2')!;
    expect(restoredDeck).toBeDefined();
    expect(restoredDeck.cards.length).toBe(38);
    expect(restoredDeck.description).not.toContain('Demo deck');
    expect(restoredDeck.name).toContain('Accounting Fundamentals');
  });
});
