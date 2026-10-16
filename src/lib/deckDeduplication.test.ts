import { describe, it, expect, vi } from 'vitest';
import type { AppData, Deck, Folder, SRSCard } from '../types';
import { createMemoryRepository } from './repo/memoryRepository';
import { setRepository } from './repo';
import {
  findDuplicateDeckGroups,
  deduplicateAllDecks,
  safeDeduplicateDecks,
  normalizeDeckTitle,
} from './deckDeduplication';

describe('Deck Deduplication Engine (Safe Merging & Pre-Backup Invariant)', () => {
  const folderAc116: Folder = {
    id: 'f-ac116',
    name: 'AC116 Management Accounting',
    color: 'emerald',
    deckIds: ['deck-ac116-1', 'deck-ac116-2', 'deck-ac116-3'],
    createdAt: '2026-10-01',
  };

  const folderAc113: Folder = {
    id: 'f-ac113',
    name: 'AC113 Financial Accounting',
    color: 'blue',
    deckIds: ['deck-ac113-1', 'deck-ac113-2', 'deck-ac113-3'],
    createdAt: '2026-10-01',
  };

  const folderLaw: Folder = {
    id: 'f-law',
    name: 'Law and Business',
    color: 'purple',
    deckIds: ['deck-law-1', 'deck-law-2', 'deck-law-3'],
    createdAt: '2026-10-01',
  };

  const createCard = (id: string, front: string, back: string, reps = 0, interval = 0): SRSCard => ({
    id,
    front,
    back,
    reps,
    interval,
    easeFactor: 2.5,
    dueDate: '2026-10-15',
    state: reps > 0 ? 'review' : 'new',
  });

  // Construct 9 sets simulating earlier duplicate CSV imports:
  // AC116: 3 copies
  // AC113: 3 copies
  // Law and Business: 3 copies
  const deckAc116Copy1: Deck = {
    id: 'deck-ac116-1',
    name: 'AC116 Management Accounting',
    folderId: 'f-ac116',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      createCard('c1', 'What is Breakeven Point?', 'Fixed Costs divided by Contribution Margin', 3, 10),
      createCard('c2', 'What is Margin of Safety?', 'Actual sales minus Breakeven sales', 2, 6),
    ],
  };

  const deckAc116Copy2: Deck = {
    id: 'deck-ac116-2',
    name: 'AC116 Management Accounting',
    folderId: 'f-ac116',
    createdAt: 2000,
    updatedAt: 2000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      createCard('c3', 'What is Breakeven Point?', 'Fixed Costs divided by Contribution Margin', 0, 0),
      createCard('c4', 'What is Margin of Safety?', 'Actual sales minus Breakeven sales', 0, 0),
      createCard('c5', 'What is Contribution Ratio?', 'Contribution Margin divided by Sales', 1, 1),
    ],
  };

  const deckAc116Copy3: Deck = {
    id: 'deck-ac116-3',
    name: 'AC116 Management Accounting',
    folderId: 'f-ac116',
    createdAt: 3000,
    updatedAt: 3000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      createCard('c6', 'What is Breakeven Point?', 'Fixed Costs / Contribution Margin', 0, 0),
    ],
  };

  // AC113: 3 copies
  const deckAc113Copy1: Deck = {
    id: 'deck-ac113-1',
    name: 'AC113 Financial Accounting',
    folderId: 'f-ac113',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      createCard('c7', 'What is IFRS 15?', 'Revenue from Contracts with Customers', 4, 15),
    ],
  };

  const deckAc113Copy2: Deck = {
    id: 'deck-ac113-2',
    name: 'AC113 Financial Accounting',
    folderId: 'f-ac113',
    createdAt: 2000,
    updatedAt: 2000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      createCard('c8', 'What is IFRS 15?', 'Revenue from Contracts with Customers', 0, 0),
      createCard('c9', 'What is IAS 38?', 'Intangible Assets recognition criteria', 1, 2),
    ],
  };

  const deckAc113Copy3: Deck = {
    id: 'deck-ac113-3',
    name: 'AC113 Financial Accounting',
    folderId: 'f-ac113',
    createdAt: 3000,
    updatedAt: 3000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      createCard('c10', 'What is IFRS 15?', 'Revenue from Contracts with Customers', 0, 0),
    ],
  };

  // Law and Business: 3 copies
  const deckLawCopy1: Deck = {
    id: 'deck-law-1',
    name: 'Law and Business',
    folderId: 'f-law',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      createCard('c11', 'Define Consideration in Contract Law', 'Something of value given by both parties to a contract', 5, 21),
    ],
  };

  const deckLawCopy2: Deck = {
    id: 'deck-law-2',
    name: 'Law and Business',
    folderId: 'f-law',
    createdAt: 2000,
    updatedAt: 2000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      createCard('c12', 'Define Consideration in Contract Law', 'Something of value given by both parties', 0, 0),
      createCard('c13', 'What is Promissory Estoppel?', 'Equitable doctrine preventing reneging on promises', 2, 4),
    ],
  };

  const deckLawCopy3: Deck = {
    id: 'deck-law-3',
    name: 'Law and Business',
    folderId: 'f-law',
    createdAt: 3000,
    updatedAt: 3000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      createCard('c14', 'Define Consideration in Contract Law', 'Something of value given by both parties to a contract', 0, 0),
    ],
  };

  const sampleNineSetsData: AppData = {
    version: 1,
    folders: [folderAc116, folderAc113, folderLaw],
    decks: [
      deckAc116Copy1,
      deckAc116Copy2,
      deckAc116Copy3,
      deckAc113Copy1,
      deckAc113Copy2,
      deckAc113Copy3,
      deckLawCopy1,
      deckLawCopy2,
      deckLawCopy3,
    ],
    stats: { days: {} },
  };

  it('normalizes deck titles accurately', () => {
    expect(normalizeDeckTitle('AC116 Management Accounting')).toBe('ac116 management accounting');
    expect(normalizeDeckTitle('AC116 Management Accounting (1)')).toBe('ac116 management accounting');
    expect(normalizeDeckTitle('AC116 Management Accounting Copy')).toBe('ac116 management accounting');
  });

  it('detects 3 duplicate groups across the 9 sets (AC116: 3, AC113: 3, Law: 3)', () => {
    const groups = findDuplicateDeckGroups(sampleNineSetsData.decks, sampleNineSetsData.folders);
    expect(groups).toHaveLength(3);

    const ac116Group = groups.find((g) => g.canonicalName.includes('AC116'));
    expect(ac116Group).toBeDefined();
    expect(ac116Group!.decks).toHaveLength(3);

    const ac113Group = groups.find((g) => g.canonicalName.includes('AC113'));
    expect(ac113Group).toBeDefined();
    expect(ac113Group!.decks).toHaveLength(3);

    const lawGroup = groups.find((g) => g.canonicalName.includes('Law'));
    expect(lawGroup).toBeDefined();
    expect(lawGroup!.decks).toHaveLength(3);
  });

  it('deduplicateAllDecks merges the 9 sets into strictly 3 sets without card loss and preserves best SRS progress', () => {
    const { nextData, summary } = deduplicateAllDecks(sampleNineSetsData);

    // Exactly 3 decks remain
    expect(nextData.decks).toHaveLength(3);
    expect(summary.groupsFound).toBe(3);
    expect(summary.decksRemoved).toBe(6);

    // Check AC116 merged deck
    const ac116Merged = nextData.decks.find((d) => d.name.includes('AC116'))!;
    expect(ac116Merged).toBeDefined();
    // 3 unique cards: Breakeven Point, Margin of Safety, Contribution Ratio
    expect(ac116Merged.cards).toHaveLength(3);

    // Verify SRS progress was preserved from the studied card (c1 had reps 3, interval 10)
    const bepCard = ac116Merged.cards.find((c) => c.front.includes('Breakeven Point'))!;
    expect(bepCard.reps).toBe(3);
    expect(bepCard.interval).toBe(10);
    expect(bepCard.state).toBe('review');

    // Check AC113 merged deck
    const ac113Merged = nextData.decks.find((d) => d.name.includes('AC113'))!;
    expect(ac113Merged).toBeDefined();
    // 2 unique cards: IFRS 15, IAS 38
    expect(ac113Merged.cards).toHaveLength(2);
    const ifrsCard = ac113Merged.cards.find((c) => c.front.includes('IFRS 15'))!;
    expect(ifrsCard.reps).toBe(4);
    expect(ifrsCard.interval).toBe(15);

    // Check Law and Business merged deck
    const lawMerged = nextData.decks.find((d) => d.name.includes('Law'))!;
    expect(lawMerged).toBeDefined();
    // 2 unique cards: Consideration, Promissory Estoppel
    expect(lawMerged.cards).toHaveLength(2);
    const considerCard = lawMerged.cards.find((c) => c.front.includes('Consideration'))!;
    expect(considerCard.reps).toBe(5);
    expect(considerCard.interval).toBe(21);

    // Folders should have exactly 1 deck ID each
    expect(nextData.folders![0].deckIds).toHaveLength(1);
    expect(nextData.folders![1].deckIds).toHaveLength(1);
    expect(nextData.folders![2].deckIds).toHaveLength(1);
  });

  it('is idempotent: running deduplication on already deduplicated sets does nothing', () => {
    const { nextData } = deduplicateAllDecks(sampleNineSetsData);
    const secondPass = deduplicateAllDecks(nextData);

    expect(secondPass.summary.groupsFound).toBe(0);
    expect(secondPass.summary.decksRemoved).toBe(0);
    expect(secondPass.nextData.decks).toHaveLength(3);
  });

  it('safeDeduplicateDecks triggers notifyBeforeRiskyOperation() on BackupManager before committing to repository', async () => {
    const repo = createMemoryRepository();
    repo.commit(sampleNineSetsData);
    setRepository(repo);

    const mockBackupManager = {
      notifyBeforeRiskyOperation: vi.fn().mockResolvedValue(undefined),
    };

    const result = await safeDeduplicateDecks(repo, mockBackupManager as any);

    expect(mockBackupManager.notifyBeforeRiskyOperation).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(true);
    expect(result.summary.groupsFound).toBe(3);
    expect(result.summary.decksRemoved).toBe(6);

    // Verify stored repository data now has 3 decks
    const finalData = repo.getData();
    expect(finalData.decks).toHaveLength(3);
  });
});
