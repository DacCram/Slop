import { describe, it, expect } from 'vitest';
import {
  normalizeTag,
  parseTags,
  extractAllTags,
  filterCardsByTags,
  addTagToCard,
  removeTagFromCard,
} from './tags';
import type { SRSCard } from '../../types';

describe('tags - normalizeTag', () => {
  it('strips leading hashtag and lowercases', () => {
    expect(normalizeTag('#Accounting')).toBe('accounting');
    expect(normalizeTag('##Tax')).toBe('tax');
  });

  it('handles whitespace-only or empty tags safely', () => {
    expect(normalizeTag('')).toBe('');
    expect(normalizeTag('   ')).toBe('');
  });

  it('preserves hyphens and numbers', () => {
    expect(normalizeTag('#IAS-36')).toBe('ias-36');
    expect(normalizeTag('IFRS-15')).toBe('ifrs-15');
  });
});

describe('tags - parseTags', () => {
  it('parses comma-separated and space-separated tags', () => {
    expect(parseTags('accounting, #tax, vat')).toEqual(['accounting', 'tax', 'vat']);
    expect(parseTags('auditing assurance #ethics')).toEqual(['auditing', 'assurance', 'ethics']);
  });

  it('handles array input and deduplicates preserving first seen', () => {
    expect(parseTags(['#tax', 'TAX', 'vat', '  '])).toEqual(['tax', 'vat']);
  });

  it('handles empty string or empty array without errors', () => {
    expect(parseTags('')).toEqual([]);
    expect(parseTags([])).toEqual([]);
    expect(parseTags('   ,  , ')).toEqual([]);
  });
});

describe('tags - extractAllTags', () => {
  const cards: SRSCard[] = [
    {
      id: 'c1',
      front: 'Q1',
      back: 'A1',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-10-10',
      state: 'new',
      tags: ['tax', 'vat'],
    },
    {
      id: 'c2',
      front: 'Q2',
      back: 'A2',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-10-10',
      state: 'new',
      tags: ['Tax', 'auditing'], // Case variation
    },
    {
      id: 'c3',
      front: 'Q3',
      back: 'A3',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: '2026-10-10',
      state: 'new',
      // tags undefined
    },
  ];

  it('aggregates and counts unique normalized tags sorted by frequency', () => {
    const summary = extractAllTags(cards);
    expect(summary).toEqual([
      { tag: 'tax', count: 2 },
      { tag: 'auditing', count: 1 },
      { tag: 'vat', count: 1 },
    ]);
  });

  it('handles empty cards array gracefully', () => {
    expect(extractAllTags([])).toEqual([]);
  });
});

describe('tags - filterCardsByTags', () => {
  const c1: SRSCard = {
    id: 'c1',
    front: 'Q1',
    back: 'A1',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-10',
    state: 'new',
    tags: ['tax', 'corporation-tax'],
  };
  const c2: SRSCard = {
    id: 'c2',
    front: 'Q2',
    back: 'A2',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-10',
    state: 'new',
    tags: ['vat', 'indirect-tax'],
  };
  const c3: SRSCard = {
    id: 'c3',
    front: 'Q3',
    back: 'A3',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-10',
    state: 'new',
    tags: ['tax', 'vat'],
  };
  const c4: SRSCard = {
    id: 'c4',
    front: 'Q4',
    back: 'A4',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-10',
    state: 'new',
  };

  const allCards = [c1, c2, c3, c4];

  it('returns all cards when selectedTags is empty', () => {
    expect(filterCardsByTags(allCards, [])).toEqual(allCards);
  });

  it('filters by any match (OR mode)', () => {
    const matched = filterCardsByTags(allCards, ['corporation-tax'], 'any');
    expect(matched.map((c) => c.id)).toEqual(['c1']);

    const multi = filterCardsByTags(allCards, ['corporation-tax', 'indirect-tax'], 'any');
    expect(multi.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('filters by all match (AND mode)', () => {
    const matched = filterCardsByTags(allCards, ['tax', 'vat'], 'all');
    expect(matched.map((c) => c.id)).toEqual(['c3']);
  });

  it('is case-insensitive and handles hashtag prefixes in query', () => {
    const matched = filterCardsByTags(allCards, ['#TAX'], 'any');
    expect(matched.map((c) => c.id)).toEqual(['c1', 'c3']);
  });
});

describe('tags - addTagToCard and removeTagFromCard', () => {
  const card: SRSCard = {
    id: 'c1',
    front: 'Q1',
    back: 'A1',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-10',
    state: 'new',
    tags: ['tax'],
  };

  it('adds tag immutably and avoids duplicates', () => {
    const updated = addTagToCard(card, 'vat');
    expect(updated.tags).toEqual(['tax', 'vat']);
    expect(card.tags).toEqual(['tax']); // Original untouched

    // Duplicate add
    const dup = addTagToCard(updated, '#TAX');
    expect(dup.tags).toEqual(['tax', 'vat']);
  });

  it('removes tag immutably', () => {
    const updated = removeTagFromCard(card, 'TAX');
    expect(updated.tags).toEqual([]);
    expect(card.tags).toEqual(['tax']); // Original untouched
  });
});
