import { describe, it, expect } from 'vitest';
import { normalizeText, findDuplicateGroups, resolveDuplicates } from './duplicates';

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
