import { describe, expect, it } from 'vitest';
import type { Deck, SRSCard } from '../../types';
import { generateOddOneOutRound } from './oddOneOut';

function makeCard(id: string, front: string, tags?: string[]): SRSCard {
  return {
    id,
    front,
    back: `Definition of ${front}`,
    reps: 1,
    lapses: 0,
    interval: 1,
    easeFactor: 2.5,
    state: 'review',
    tags,
    dueDate: '2026-10-24',
    createdAt: Date.now(),
  };
}

function makeDeck(id: string, name: string, cards: SRSCard[]): Deck {
  return {
    id,
    name,
    title: name,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-24', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

describe('Odd One Out Engine (oddOneOut.ts)', () => {
  it('generates a 4-card round with 1 outlier and 3 theme cards', () => {
    const deckA = makeDeck('d1', 'Assets', [
      makeCard('c1', 'Cash at Bank'),
      makeCard('c2', 'Inventory'),
      makeCard('c3', 'Trade Receivables'),
    ]);

    const deckB = makeDeck('d2', 'Liabilities', [
      makeCard('c4', 'Trade Payables'),
    ]);

    const round = generateOddOneOutRound([deckA, deckB]);
    expect(round).not.toBeNull();
    expect(round!.options).toHaveLength(4);

    const oddOption = round!.options.find((o) => o.isOdd);
    expect(oddOption).toBeTruthy();
    expect(oddOption!.cardId).toBe('c4');
    expect(round!.outlierCardId).toBe('c4');

    // 1-line explanation contains no em dashes
    expect(round!.explanation).toContain('Trade Payables');
    expect(round!.explanation).not.toContain('\u2014');
  });

  it('handles single deck discrimination by tags', () => {
    const deck = makeDeck('d1', 'Finance', [
      makeCard('c1', 'Current Ratio', ['liquidity']),
      makeCard('c2', 'Quick Ratio', ['liquidity']),
      makeCard('c3', 'Cash Ratio', ['liquidity']),
      makeCard('c4', 'Gearing Ratio', ['solvency']),
    ]);

    const round = generateOddOneOutRound([deck]);
    expect(round).not.toBeNull();
    expect(round!.options).toHaveLength(4);

    const odd = round!.options.find((o) => o.isOdd);
    expect(odd?.cardId).toBe('c4');
    expect(round!.explanation).toContain('Gearing Ratio');
    expect(round!.explanation).not.toContain('\u2014');
  });
});
