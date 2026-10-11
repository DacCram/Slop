import { describe, expect, it } from 'vitest';
import { applySmartMerge, computeSmartMergeDiff, normalizeKey } from './sync';
import { createCard } from './storage';
import type { ParsedCard, SRSCard } from '../types';

describe('Smart Merge Engine', () => {
  it('normalizes keys correctly', () => {
    expect(normalizeKey('  What is   Accounting?  ')).toBe('what is accounting?');
  });

  it('preserves SM-2 metrics when updating edited card answer', () => {
    const existing: SRSCard = {
      ...createCard('What is GAAP?', 'Old definition'),
      reps: 5,
      interval: 14,
      easeFactor: 2.6,
      dueDate: '2026-10-15',
      state: 'review',
    };

    const incoming: ParsedCard[] = [
      { front: 'What is GAAP?', back: 'Updated modern definition', tags: [] },
    ];

    const diff = computeSmartMergeDiff([existing], incoming);
    expect(diff.updatedCards.length).toBe(1);
    expect(diff.newCards.length).toBe(0);
    expect(diff.unchangedCards.length).toBe(0);

    const result = applySmartMerge([existing], incoming);
    expect(result.cards.length).toBe(1);
    expect(result.cards[0].back).toBe('Updated modern definition');
    // Critical: SM-2 history retained!
    expect(result.cards[0].reps).toBe(5);
    expect(result.cards[0].interval).toBe(14);
    expect(result.cards[0].easeFactor).toBe(2.6);
    expect(result.cards[0].dueDate).toBe('2026-10-15');
    expect(result.cards[0].state).toBe('review');
  });

  it('identifies new cards to add and unchanged cards', () => {
    const card1 = createCard('Term 1', 'Def 1');
    const card2 = createCard('Term 2', 'Def 2');

    const incoming: ParsedCard[] = [
      { front: 'Term 1', back: 'Def 1', tags: [] }, // unchanged
      { front: 'Term 3', back: 'Def 3', tags: [] }, // new
    ];

    const diff = computeSmartMergeDiff([card1, card2], incoming);
    expect(diff.unchangedCards.length).toBe(1);
    expect(diff.newCards.length).toBe(1);
    expect(diff.removedCards.length).toBe(1); // card2 not in incoming

    // Without removeMissing (default): keeps card2
    const resultKeep = applySmartMerge([card1, card2], incoming, false);
    expect(resultKeep.cards.length).toBe(3);
    expect(resultKeep.diff.unchanged).toBe(1);
    expect(resultKeep.diff.added).toBe(1);
    expect(resultKeep.diff.removed).toBe(0);

    // With removeMissing: removes card2
    const resultRemove = applySmartMerge([card1, card2], incoming, true);
    expect(resultRemove.cards.length).toBe(2);
    expect(resultRemove.cards.map((c) => c.front)).toEqual(['Term 1', 'Term 3']);
    expect(resultRemove.diff.removed).toBe(1);
  });
});
