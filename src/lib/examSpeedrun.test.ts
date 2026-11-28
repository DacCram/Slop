import { beforeEach, describe, expect, it } from 'vitest';
import type { AppData, Deck, Folder, SRSCard } from '../types';
import { setRepository } from './repo';
import { createMemoryRepository } from './repo/memoryRepository';
import { saveCasualHiddenCardIds } from './casualMode';
import {
  calculateReviewForecast,
  getDeckCounts,
  getFolderCounts,
  getQueueCounts,
} from './counts';
import {
  buildExamSpeedrunCards,
  createTemporaryExamSetDeck,
  getExamSpeedrunDeckId,
  getExamSpeedrunFolderId,
  getExamSpeedrunProgress,
  isExamSpeedrunDeckId,
  loadExamSpeedrunConfig,
  pruneExpiredTemporaryExamDecks,
  resetExamSpeedrunProgress,
  saveExamSpeedrunConfig,
  sortDecksForSelection,
} from './examSpeedrun';

function makeCard(id: string, front: string, back: string, overrides: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front,
    back,
    reps: 4,
    interval: 12,
    easeFactor: 2.5,
    dueDate: '2026-11-20',
    state: 'review',
    ...overrides,
  };
}

function makeDeck(id: string, folderId: string, cards: SRSCard[], overrides: Partial<Deck> = {}): Deck {
  return {
    id,
    name: id,
    folderId,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 200 },
    daily: { date: '2026-11-21', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    ...overrides,
  };
}

describe('Exam Speedrun Stored Temporary Set, Natural Sort, Counts Exclusion & Auto-Expiry', () => {
  const folder: Folder = {
    id: 'ac116',
    name: 'AC116',
    deckIds: ['d1', 'd2'],
    createdAt: '2026-01-01',
  };

  const decks: Deck[] = [
    makeDeck('d1', 'ac116', [
      makeCard('c1', 'Accrual Basis', 'Record when earned.'),
      makeCard('c2', 'Secret Hidden Note', 'Do not show in speedrun!', { hidden: true }),
    ]),
    makeDeck('d2', 'ac116', [
      makeCard('c3', '  accrual basis ', 'Duplicate front in second deck'),
      makeCard('c4', 'Matching Principle', 'Match expenses with revenues.'),
    ]),
    makeDeck('d3', 'other-course', [
      makeCard('c5', 'Contract Offer', 'Other folder card'),
    ]),
  ];

  beforeEach(() => {
    const data: AppData = {
      version: 1,
      decks,
      folders: [folder],
      stats: { days: {} },
    };
    setRepository(createMemoryRepository(data));
  });

  it('recognizes virtual speedrun deck IDs cleanly', () => {
    const virtualId = getExamSpeedrunDeckId('ac116');
    expect(virtualId).toBe('exam-speedrun:ac116');
    expect(isExamSpeedrunDeckId(virtualId)).toBe(true);
    expect(isExamSpeedrunDeckId('d1')).toBe(false);
    expect(getExamSpeedrunFolderId(virtualId)).toBe('ac116');
  });

  it('merges selected folder decks, keeps permanently hidden cards hidden, and optionally deduplicates fronts', () => {
    const deduped = buildExamSpeedrunCards(decks, 'ac116', { deduplicate: true });
    expect(deduped.totalIncluded).toBe(2);
    expect(deduped.skippedHiddenCount).toBe(1);
    expect(deduped.skippedDuplicateCount).toBe(1);
    expect(deduped.cards.map((c) => c.id)).toEqual(['c1', 'c4']);

    const withDupes = buildExamSpeedrunCards(decks, 'ac116', { deduplicate: false });
    expect(withDupes.totalIncluded).toBe(3);
    expect(withDupes.skippedHiddenCount).toBe(1);
    expect(withDupes.cards.map((c) => c.id)).toEqual(['c1', 'c3', 'c4']);
  });

  it('creates an actual stored temporary exam set deck with isTemporaryExamSet, expiresAfterDate, and exact selectedDeckIds ordering', () => {
    const { deck: tempDeck, stats } = createTemporaryExamSetDeck(folder, decks, {
      deduplicate: true,
      selectedDeckIds: ['d2', 'd1'],
      examDate: '2026-12-10',
      existingDeckId: 'existing-temp-id',
    });

    expect(tempDeck.id).toBe('existing-temp-id');
    expect(tempDeck.name).toBe('AC116 · Exam Speedrun [Temp]');
    expect(tempDeck.folderId).toBe('ac116');
    expect(tempDeck.isTemporaryExamSet).toBe(true);
    expect(tempDeck.expiresAfterDate).toBe('2026-12-10');

    // Because selectedDeckIds was ['d2', 'd1'], d2 cards come BEFORE d1 cards!
    const activeFronts = tempDeck.cards.filter((c) => !c.hidden).map((c) => c.front.trim());
    expect(activeFronts).toEqual(['accrual basis', 'Matching Principle']);

    // Permanently hidden card from d1 is preserved with hidden: true
    const hiddenCards = tempDeck.cards.filter((c) => c.hidden);
    expect(hiddenCards).toHaveLength(1);
    expect(hiddenCards[0].front).toBe('Secret Hidden Note');
    expect(hiddenCards[0].hidden).toBe(true);

    // Every card has reset progress
    for (const c of tempDeck.cards) {
      expect(c.state).toBe('new');
      expect(c.reps).toBe(0);
      expect(c.interval).toBe(0);
      expect(c.lapses).toBe(0);
      expect(c.dueDate).toBeUndefined();
      expect(c.stability).toBeUndefined();
      expect(c.difficulty).toBeUndefined();
      expect(c.lastReview).toBeUndefined();
    }

    expect(stats.activeCards).toBe(2);
    expect(stats.hiddenCount).toBe(1);
    expect(stats.deduplicatedCount).toBe(1);
  });

  it('never adds temporary exam sets to SRS due counts, folder counts, queue counts, or review forecasts', () => {
    const { deck: tempDeck } = createTemporaryExamSetDeck(folder, decks, {
      deduplicate: true,
      examDate: '2026-12-10',
    });

    const deckCounts = getDeckCounts(tempDeck);
    expect(deckCounts.new).toBe(0);
    expect(deckCounts.newTotal).toBe(0);
    expect(deckCounts.learning).toBe(0);
    expect(deckCounts.learningTotal).toBe(0);
    expect(deckCounts.review).toBe(0);
    expect(deckCounts.reviewDueTotal).toBe(0);
    expect(deckCounts.totalDue).toBe(0);
    expect(deckCounts.overdueTotal).toBe(0);
    expect(deckCounts.learned).toBe(0);
    expect(deckCounts.mature).toBe(0);
    expect(deckCounts.young).toBe(0);
    // Unhidden total is preserved for display
    expect(deckCounts.total).toBe(2);
    expect(deckCounts.unhiddenTotal).toBe(2);

    const now = new Date('2026-11-22T12:00:00Z').getTime();
    const folderCountsWithoutTemp = getFolderCounts(folder, decks, now);
    const folderCountsWithTemp = getFolderCounts(folder, [...decks, tempDeck], now);
    expect(folderCountsWithTemp).toEqual(folderCountsWithoutTemp);

    const queueWithoutTemp = getQueueCounts(decks, [folder], now);
    const queueWithTemp = getQueueCounts([...decks, tempDeck], [folder], now);
    expect(queueWithTemp).toEqual(queueWithoutTemp);

    const forecastWithoutTemp = calculateReviewForecast(decks, [folder], '2026-11-22', now);
    const forecastWithTemp = calculateReviewForecast([...decks, tempDeck], [folder], '2026-11-22', now);
    expect(forecastWithTemp).toEqual(forecastWithoutTemp);
  });

  it('prunes expired temporary exam decks ONLY on or after the day AFTER the exam date (todayStr > expiresAfterDate)', () => {
    const { deck: tempDeck } = createTemporaryExamSetDeck(folder, decks, {
      examDate: '2026-12-10',
      existingDeckId: 'temp-exam-1',
    });
    const allWithTemp = [...decks, tempDeck];

    // Before exam day: kept
    const beforeExam = pruneExpiredTemporaryExamDecks(allWithTemp, '2026-12-09');
    expect(beforeExam.expiredDeckIds).toEqual([]);
    expect(beforeExam.remainingDecks).toHaveLength(allWithTemp.length);

    // On exam day (today === expiresAfterDate): still kept!
    const onExamDay = pruneExpiredTemporaryExamDecks(allWithTemp, '2026-12-10');
    expect(onExamDay.expiredDeckIds).toEqual([]);
    expect(onExamDay.remainingDecks).toHaveLength(allWithTemp.length);

    // Day after exam (today > expiresAfterDate): automatically pruned!
    const dayAfterExam = pruneExpiredTemporaryExamDecks(allWithTemp, '2026-12-11');
    expect(dayAfterExam.expiredDeckIds).toEqual(['temp-exam-1']);
    expect(dayAfterExam.remainingDecks.map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);
  });

  it('sorts sets using natural numeric collation so Chapter 1/2 (Week 1) comes before Chapter 5, 6, 7', () => {
    const chapterDecks: Deck[] = [
      makeDeck('ch7', 'ac116', [], { name: 'Chapter 7 (Week 5)', createdAt: 4000 }),
      makeDeck('ch5', 'ac116', [], { name: 'Chapter 5 (Week 3)', createdAt: 2000 }),
      makeDeck('ch10', 'ac116', [], { name: 'Chapter 10 (Week 8)', createdAt: 5000 }),
      makeDeck('ch1', 'ac116', [], { name: 'Chapter 1/2 (Week 1)', createdAt: 1000 }),
      makeDeck('ch6', 'ac116', [], { name: 'Chapter 6 (Week 4)', createdAt: 3000 }),
    ];

    const byName = sortDecksForSelection(chapterDecks, 'name', folder);
    expect(byName.map((d) => d.name)).toEqual([
      'Chapter 1/2 (Week 1)',
      'Chapter 5 (Week 3)',
      'Chapter 6 (Week 4)',
      'Chapter 7 (Week 5)',
      'Chapter 10 (Week 8)',
    ]);

    const byOldest = sortDecksForSelection(chapterDecks, 'oldest', folder);
    expect(byOldest.map((d) => d.id)).toEqual(['ch1', 'ch5', 'ch6', 'ch7', 'ch10']);

    const byNewest = sortDecksForSelection(chapterDecks, 'newest', folder);
    expect(byNewest.map((d) => d.id)).toEqual(['ch10', 'ch7', 'ch6', 'ch5', 'ch1']);

    const folderWithCustomOrder: Folder = {
      ...folder,
      settings: { deckOrder: ['ch6', 'ch1'] },
    };
    const byCourse = sortDecksForSelection(chapterDecks, 'course', folderWithCustomOrder);
    expect(byCourse.map((d) => d.id)).toEqual(['ch6', 'ch1', 'ch5', 'ch7', 'ch10']);
  });

  it('resets speedrun casual progress cleanly without touching stored deck SRS or individual casual state', () => {
    saveCasualHiddenCardIds('d1', ['c1']);
    saveCasualHiddenCardIds(getExamSpeedrunDeckId('ac116'), ['c1', 'c4']);

    const beforeReset = getExamSpeedrunProgress(decks, 'ac116', { deduplicate: true });
    expect(beforeReset).toEqual({ knownCount: 2, totalCount: 2, remainingCount: 0 });

    resetExamSpeedrunProgress('ac116');

    const afterReset = getExamSpeedrunProgress(decks, 'ac116', { deduplicate: true });
    expect(afterReset).toEqual({ knownCount: 0, totalCount: 2, remainingCount: 2 });

    // Underlying deck cards & permanently hidden flag remain completely untouched
    expect(decks[0].cards[0].reps).toBe(4);
    expect(decks[0].cards[0].interval).toBe(12);
    expect(decks[0].cards[1].hidden).toBe(true);
  });

  it('persists exam speedrun preferences per folder', () => {
    saveExamSpeedrunConfig({
      folderId: 'ac116',
      deckIds: ['d1'],
      autoShuffle: false,
      deduplicate: true,
      startedAt: 1795200000000,
    });
    const loaded = loadExamSpeedrunConfig('ac116');
    expect(loaded).toEqual({
      folderId: 'ac116',
      deckIds: ['d1'],
      autoShuffle: false,
      deduplicate: true,
      startedAt: 1795200000000,
      examDate: undefined,
    });
  });
});
