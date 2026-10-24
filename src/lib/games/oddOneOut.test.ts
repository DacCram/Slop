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
    tags,
    due: '2026-10-24T00:00:00Z',
    createdAt: '2026-10-24T00:00:00Z',
  };
}

describe('Odd One Out Engine (oddOneOut.ts)', () => {
  it('generates a 4-card round with 1 outlier and 3 theme cards', () => {
    const deckA: Deck = {
      id: 'd1',
      title: 'Assets',
      cards: [
        makeCard('c1', 'Cash at Bank'),
        makeCard('c2', 'Inventory'),
        makeCard('c3', 'Trade Receivables'),
      ],
      createdAt: '',
    };

    const deckB: Deck = {
      id: 'd2',
      title: 'Liabilities',
      cards: [
        makeCard('c4', 'Trade Payables'),
      ],
      createdAt: '',
    };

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
    const deck: Deck = {
      id: 'd1',
      title: 'Finance',
      cards: [
        makeCard('c1', 'Current Ratio', ['liquidity']),
        makeCard('c2', 'Quick Ratio', ['liquidity']),
        makeCard('c3', 'Cash Ratio', ['liquidity']),
        makeCard('c4', 'Gearing Ratio', ['solvency']),
      ],
      createdAt: '',
    };

    const round = generateOddOneOutRound([deck]);
    expect(round).not.toBeNull();
    expect(round!.options).toHaveLength(4);

    const odd = round!.options.find((o) => o.isOdd);
    expect(odd?.cardId).toBe('c4');
    expect(round!.explanation).toContain('Gearing Ratio');
    expect(round!.explanation).not.toContain('\u2014');
  });
});
