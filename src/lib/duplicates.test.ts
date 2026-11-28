import { describe, it, expect } from 'vitest';
import {
  normalizeText,
  findDuplicateGroups,
  resolveDuplicates,
  computeTextSimilarity,
  cardProgressRank,
  findSmartDuplicateGroups,
  applySmartDuplicateResolution,
} from './duplicates';
import type { Deck, SRSCard } from '../types';

describe('normalizeText', () => {
  it('lowercases and trims', () => {
    expect(normalizeText('  What is GAAP?  ')).toBe('what is gaap');
  });

  it('strips punctuation, quotes, question marks, and exclamation marks', () => {
    expect(normalizeText('"What is Accounting?!"')).toBe('what is accounting');
    expect(normalizeText("It's an entity's asset.")).toBe('its an entitys asset');
  });

  it('collapses multiple whitespace characters and newlines', () => {
    expect(normalizeText('What   is \n\n  Equity?')).toBe('what is equity');
  });

  it('handles empty or null-like inputs safely', () => {
    expect(normalizeText('')).toBe('');
    expect(normalizeText('   ')).toBe('');
  });
});

describe('findDuplicateGroups', () => {
  it('identifies exact duplicate cards', () => {
    const cards = [
      { front: 'What is GAAP?', back: 'Generally Accepted Accounting Principles' },
      { front: 'What is an Asset?', back: 'An economic resource' },
      { front: 'what is gaap?', back: 'Generally Accepted Accounting Principles' },
    ];

    const groups = findDuplicateGroups(cards);
    expect(groups).toHaveLength(1);
    expect(groups[0].type).toBe('exact');
    expect(groups[0].cardIndices).toEqual([0, 2]);
  });

  it('identifies question-only duplicate cards with differing answers', () => {
    const cards = [
      { front: 'What is an Asset?', back: 'Definition A: An economic resource' },
      { front: 'What is a Liability?', back: 'A present obligation' },
      { front: 'what is an asset???', back: 'Definition B: Future economic benefit' },
    ];

    const groups = findDuplicateGroups(cards);
    expect(groups).toHaveLength(1);
    expect(groups[0].type).toBe('question-only');
    expect(groups[0].cardIndices).toEqual([0, 2]);
  });

  it('returns empty array when there are no duplicates', () => {
    const cards = [
      { front: 'Card 1', back: 'Answer 1' },
      { front: 'Card 2', back: 'Answer 2' },
      { front: 'Card 3', back: 'Answer 3' },
    ];
    expect(findDuplicateGroups(cards)).toEqual([]);
  });
});

describe('resolveDuplicates', () => {
  const cards = [
    { id: '1', front: 'What is GAAP?', back: 'Generally Accepted Accounting Principles' },
    { id: '2', front: 'What is an Asset?', back: 'Definition 1' },
    { id: '3', front: 'what is gaap?', back: 'Generally Accepted Accounting Principles' }, // exact duplicate of 1
    { id: '4', front: 'What is an asset?', back: 'Definition 2' }, // question-only duplicate of 2
  ];

  it('resolves with keep-first', () => {
    const { resolvedCards, removedIndices } = resolveDuplicates(cards, 'keep-first');
    expect(resolvedCards).toHaveLength(2);
    expect(resolvedCards.map((c) => c.id)).toEqual(['1', '2']);
    expect(removedIndices).toEqual([2, 3]);
  });

  it('resolves with keep-last', () => {
    const { resolvedCards, removedIndices } = resolveDuplicates(cards, 'keep-last');
    expect(resolvedCards).toHaveLength(2);
    expect(resolvedCards.map((c) => c.id)).toEqual(['3', '4']);
    expect(removedIndices).toEqual([0, 1]);
  });

  it('resolves with exact-only', () => {
    const { resolvedCards, removedIndices } = resolveDuplicates(cards, 'exact-only');
    // Only card 3 is removed because cards 2 & 4 have differing answers
    expect(resolvedCards).toHaveLength(3);
    expect(resolvedCards.map((c) => c.id)).toEqual(['1', '2', '4']);
    expect(removedIndices).toEqual([2]);
  });

  it('resolves with merge', () => {
    const { resolvedCards, removedIndices } = resolveDuplicates(cards, 'merge');
    expect(resolvedCards).toHaveLength(2);
    expect(removedIndices).toEqual([2, 3]);
    // Card 1 kept exact definition
    expect(resolvedCards[0].back).toBe('Generally Accepted Accounting Principles');
    // Card 2 merged distinct definitions
    expect(resolvedCards[1].back).toBe('1. Definition 1\n2. Definition 2');
  });
});

function makeCard(id: string, front: string, back: string, overrides: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-10',
    state: 'new',
    ...overrides,
  };
}

function makeDeck(id: string, name: string, cards: SRSCard[]): Deck {
  return {
    id,
    name,
    createdAt: 1000,
    updatedAt: 1000,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('computeTextSimilarity', () => {
  it('returns 1 when normalized strings are equal and non-empty', () => {
    expect(computeTextSimilarity('What is GAAP?!', 'what is gaap')).toBe(1);
  });

  it('returns 0 when either normalized string is empty', () => {
    expect(computeTextSimilarity('', '')).toBe(0);
    expect(computeTextSimilarity('???', 'What is GAAP')).toBe(0);
    expect(computeTextSimilarity('What is GAAP', '')).toBe(0);
  });

  it('scores near-duplicate phrasing high and unrelated phrasing low', () => {
    const high = computeTextSimilarity(
      'What is the accrual accounting principle?',
      'What is accrual accounting principle?',
    );
    const low = computeTextSimilarity(
      'What is the accrual accounting principle?',
      'Capital asset pricing model beta',
    );
    expect(high).toBeGreaterThan(0.78);
    expect(high).toBeLessThan(1);
    expect(low).toBeLessThan(0.35);
  });

  it('handles single-character inputs safely', () => {
    expect(computeTextSimilarity('a', 'a')).toBe(1);
    expect(computeTextSimilarity('a', 'b')).toBe(0);
  });
});

describe('cardProgressRank', () => {
  it('weights SM-2 reps, FSRS reps, review history, interval, and FSRS stability', () => {
    const fresh = makeCard('c1', 'Q', 'A');
    const studied = makeCard('c2', 'Q', 'A', {
      reps: 3,
      interval: 14,
      history: [{ t: 1, r: 3, ivl: 1, ef: 2.5, s: 'new' }, { t: 2, r: 3, ivl: 6, ef: 2.5, s: 'learning' }],
      fsrs: {
        stability: 12.5,
        difficulty: 5,
        state: 'Review',
        lapses: 0,
        reps: 2,
        due: 1000,
        scheduledDays: 12,
      },
    });
    expect(cardProgressRank(fresh)).toBe(0);
    expect(cardProgressRank(studied)).toBe(3 * 100 + 2 * 100 + 2 * 50 + 14 + 12.5);
  });
});

describe('findSmartDuplicateGroups', () => {
  it('detects exact, conflicting-answer, near-duplicate, and reversed pairs', () => {
    const deck = makeDeck('d1', 'Accounting', [
      makeCard('c1', 'What is GAAP?', 'Generally Accepted Accounting Principles'),
      makeCard('c2', 'what is gaap', 'Generally Accepted Accounting Principles!'),
      makeCard('c3', 'What is Equity?', 'Assets minus Liabilities'),
      makeCard('c4', 'What is Equity', 'Owners residual claim on net assets'),
      makeCard('c5', 'What is the accrual accounting principle?', 'Recognize revenue when earned'),
      makeCard('c6', 'What is accrual accounting principle?', 'Recognize revenue when earned and expenses when incurred'),
      makeCard('c7', 'Debit', 'Left side of a T-account'),
      makeCard('c8', 'Left side of a T-account', 'Debit'),
      makeCard('c9', 'Completely distinct question', 'Completely distinct answer'),
    ]);

    const groups = findSmartDuplicateGroups([deck]);
    expect(groups).toHaveLength(4);

    const exact = groups.find((g) => g.kind === 'exact');
    expect(exact?.similarity).toBe(100);
    expect(exact?.items.map((it) => it.card.id).sort()).toEqual(['c1', 'c2']);

    const conflict = groups.find((g) => g.kind === 'conflicting-answer');
    expect(conflict?.similarity).toBe(100);
    expect(conflict?.items.map((it) => it.card.id).sort()).toEqual(['c3', 'c4']);

    const reversed = groups.find((g) => g.kind === 'reversed');
    expect(reversed?.similarity).toBe(92);
    expect(reversed?.items.map((it) => it.card.id).sort()).toEqual(['c7', 'c8']);

    const near = groups.find((g) => g.kind === 'near-duplicate');
    expect(near).toBeTruthy();
    expect(near!.similarity).toBeGreaterThanOrEqual(78);
    expect(near!.items.map((it) => it.card.id).sort()).toEqual(['c5', 'c6']);
  });

  it('detects near-duplicates when frontSim >= 0.65 and backSim >= 0.72 even below front threshold', () => {
    const deck = makeDeck('d1', 'Bio', [
      makeCard(
        'c1',
        'Explain cellular respiration process',
        'Metabolic pathway converting glucose and oxygen into ATP energy inside mitochondria',
      ),
      makeCard(
        'c2',
        'Cellular respiration process in cells',
        'Metabolic pathway converting glucose and oxygen into ATP energy inside the mitochondria',
      ),
    ]);

    const frontSim = computeTextSimilarity(deck.cards[0].front, deck.cards[1].front);
    const backSim = computeTextSimilarity(deck.cards[0].back, deck.cards[1].back);
    expect(frontSim).toBeGreaterThanOrEqual(0.65);
    expect(frontSim).toBeLessThan(0.86);
    expect(backSim).toBeGreaterThanOrEqual(0.72);

    const groups = findSmartDuplicateGroups([deck], { threshold: 0.86 });
    expect(groups).toHaveLength(1);
    expect(groups[0].kind).toBe('near-duplicate');
  });

  it('ranks the card with highest SRS progress first regardless of deck position', () => {
    const deck = makeDeck('d1', 'Audit', [
      makeCard('new-card', 'What is Going Concern?', 'Entity continues operating', {
        reps: 0,
        interval: 0,
      }),
      makeCard('veteran-card', 'what is going concern', 'Entity continues operating', {
        reps: 5,
        interval: 21,
        history: [{ t: 100, r: 3, ivl: 6, ef: 2.5, s: 'learning' }],
      }),
    ]);

    const groups = findSmartDuplicateGroups([deck]);
    expect(groups).toHaveLength(1);
    expect(groups[0].recommendedKeepCardId).toBe('veteran-card');
    expect(groups[0].items[0].card.id).toBe('veteran-card');
    expect(groups[0].items[1].card.id).toBe('new-card');
  });

  it('merges overlapping matches into disjoint connected-component groups via Union-Find', () => {
    const deck = makeDeck('d1', 'Finance', [
      makeCard('a', 'What is the weighted average cost of capital?', 'Blended cost of debt and equity'),
      makeCard('b', 'What is weighted average cost of capital WACC?', 'Blended cost of debt and equity'),
      makeCard('c', 'What is weighted average cost of capital WACC formula?', 'Blended cost of debt and equity'),
    ]);

    const groups = findSmartDuplicateGroups([deck], { threshold: 0.72 });
    expect(groups).toHaveLength(1);
    expect(groups[0].items.map((it) => it.card.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('respects includeCrossDeck flag across multiple decks', () => {
    const deckA = makeDeck('deck-a', 'Lecture 1', [
      makeCard('a1', 'What is Goodwill?', 'Excess purchase price over fair value of net assets', { reps: 1 }),
    ]);
    const deckB = makeDeck('deck-b', 'Exam Prep', [
      makeCard('b1', 'What is goodwill?', 'Excess purchase price over fair value of net assets', {
        reps: 4,
        interval: 15,
      }),
    ]);

    expect(findSmartDuplicateGroups([deckA, deckB], { includeCrossDeck: false })).toEqual([]);

    const cross = findSmartDuplicateGroups([deckA, deckB], { includeCrossDeck: true });
    expect(cross).toHaveLength(1);
    expect(cross[0].recommendedKeepCardId).toBe('b1');
    expect(cross[0].items.map((it) => it.deckId)).toEqual(['deck-b', 'deck-a']);
  });
});

describe('applySmartDuplicateResolution', () => {
  it('keep-best retains the highest-progress card, removes duplicates, and merges unique tags', () => {
    const deck = makeDeck('d1', 'Accounting', [
      makeCard('low', 'What is Prudence?', 'Do not overstate assets', {
        reps: 0,
        tags: ['ch1', 'important'],
      }),
      makeCard('other', 'What is Materiality?', 'Influences economic decisions', {
        tags: ['ch2'],
      }),
      makeCard('high', 'what is prudence', 'Do not overstate assets', {
        reps: 4,
        interval: 10,
        tags: ['Important', 'exam'],
      }),
    ]);

    const groups = findSmartDuplicateGroups([deck]);
    const res = applySmartDuplicateResolution([deck], groups, 'keep-best');

    expect(res.removedCount).toBe(1);
    expect(res.mergedCount).toBe(0);

    const nextCards = res.updatedDecks.get('d1');
    expect(nextCards).toBeDefined();
    expect(nextCards!.map((c) => c.id)).toEqual(['other', 'high']);
    expect(nextCards![1].tags).toEqual(['Important', 'exam', 'ch1']);
  });

  it('merge-answers joins distinct normalized backs with --- separator across decks', () => {
    const deck1 = makeDeck('d1', 'Week 1', [
      makeCard('c1', 'What is Accrual Basis?', 'Record revenues when earned', {
        reps: 3,
        interval: 8,
        tags: ['week1'],
      }),
    ]);
    const deck2 = makeDeck('d2', 'Week 2', [
      makeCard('c2', 'what is accrual basis', 'Record expenses when incurred regardless of cash', {
        reps: 0,
        tags: ['week2', 'week1'],
      }),
      makeCard('c3', 'what is accrual basis!', 'Record revenues when earned.', {
        reps: 0,
      }),
    ]);

    const groups = findSmartDuplicateGroups([deck1, deck2], { includeCrossDeck: true });
    expect(groups).toHaveLength(1);

    const res = applySmartDuplicateResolution([deck1, deck2], groups, 'merge-answers');
    expect(res.removedCount).toBe(2);
    expect(res.mergedCount).toBe(1);

    const d1Next = res.updatedDecks.get('d1')!;
    const d2Next = res.updatedDecks.get('d2')!;
    expect(d1Next).toHaveLength(1);
    expect(d1Next[0].id).toBe('c1');
    expect(d1Next[0].back).toBe(
      'Record revenues when earned\n---\nRecord expenses when incurred regardless of cash',
    );
    expect(d1Next[0].tags).toEqual(['week1', 'week2']);
    expect(d2Next).toEqual([]);
  });
});
