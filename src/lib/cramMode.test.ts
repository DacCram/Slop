import { describe, expect, it } from 'vitest';
import type { SRSCard } from '../types';
import {
  buildExamCramQueue,
  formatExamCramHeader,
} from './cramMode';

function makeCard(id: string, opts: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front: `Prompt ${id}`,
    back: `Answer ${id}`,
    reps: 1,
    lapses: 0,
    interval: 1,
    easeFactor: 2.5,
    state: 'review',
    dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    createdAt: Date.now(),
    ...opts,
  };
}

describe('Exam Cram Engine (cramMode.ts)', () => {
  it('formats exam countdown headers accurately without em dashes', () => {
    expect(formatExamCramHeader(3, 40)).toBe('Exam in 3 days: 40 priority cards');
    expect(formatExamCramHeader(1, 25)).toBe('Exam tomorrow: 25 priority cards');
    expect(formatExamCramHeader(0, 15, 'AC101')).toBe('AC101 · Exam today: 15 priority cards');
    expect(formatExamCramHeader(3, 40)).not.toContain('\u2014');
  });

  it('prioritizes test misses, lapses, and overdue cards', () => {
    const cards = [
      makeCard('c-fresh', { lapses: 0, testMisses: 0 }),
      makeCard('c-test-miss', { testMisses: 3 }),
      makeCard('c-lapsed', { lapses: 2 }),
      makeCard('c-overdue', { dueDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10) }),
    ];

    const queue = buildExamCramQueue(cards, 3);
    const ids = queue.map((q) => q.card.id);

    expect(ids).toContain('c-test-miss');
    expect(ids).toContain('c-lapsed');
    expect(ids).toContain('c-overdue');
    expect(ids).not.toContain('c-fresh');

    // First card should be c-test-miss due to highest weight (3 * 15 = 45)
    expect(ids[0]).toBe('c-test-miss');
  });
});
