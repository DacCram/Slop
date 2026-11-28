import { beforeEach, describe, expect, it } from 'vitest';
import type { SRSCard } from '../types';
import {
  calculateQuickLearnStats,
  getUnseenCards,
  recordQuickLearnGraduation,
  type QuickLearnCardResult,
} from './quickLearn';
import { readSetting, setRepository } from './repo';
import { createMemoryRepository } from './repo/memoryRepository';

function makeCard(id: string, reps = 0, lapses = 0, interval = 0, lastReviewed?: number): SRSCard {
  return {
    id,
    front: `Question ${id}`,
    back: `Answer ${id}`,
    reps,
    lapses,
    interval,
    easeFactor: 2.5,
    dueDate: '2026-10-24',
    state: reps === 0 ? 'new' : 'review',
    createdAt: Date.now(),
    lastReviewed,
  };
}

describe('Quick-Learn Engine (quickLearn.ts)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('filters unseen cards accurately and excludes hidden cards', () => {
    const cards: SRSCard[] = [
      makeCard('c1', 0, 0, 0),
      makeCard('c2', 2, 0, 6, Date.parse('2026-10-20')),
      makeCard('c3', 0, 0, 0),
      { ...makeCard('c4', 0, 0, 0), hidden: true },
      makeCard('c5', 0, 1, 0, Date.parse('2026-10-22')),
    ];

    const unseen = getUnseenCards(cards);
    expect(unseen.map((c) => c.id)).toEqual(['c1', 'c3']);
  });

  it('calculates session statistics with speed averages', () => {
    const results: QuickLearnCardResult[] = [
      { cardId: 'c1', deckId: 'd1', gotIt: true, timeSpentSec: 8 },
      { cardId: 'c2', deckId: 'd1', gotIt: false, timeSpentSec: 15 },
      { cardId: 'c3', deckId: 'd1', gotIt: true, timeSpentSec: 7 },
    ];

    const stats = calculateQuickLearnStats(results);
    expect(stats.total).toBe(3);
    expect(stats.graduated).toBe(2);
    expect(stats.queuedForLearn).toBe(1);
    expect(stats.avgTimeSec).toBe(10);
  });

  it('graduates "got it" cards into Learn Familiar stage 1 and queues "not yet" cards', () => {
    const deckId = 'test-deck-1';
    recordQuickLearnGraduation(deckId, ['c1', 'c3'], ['c2']);

    const checkpointRaw = readSetting(`recall.learn.session.${deckId}`);
    expect(checkpointRaw).toBeTruthy();
    const checkpoint = JSON.parse(checkpointRaw!);

    expect(checkpoint.mastery['c1']).toBe(1);
    expect(checkpoint.mastery['c3']).toBe(1);
    expect(checkpoint.mastery['c2']).toBe(0);

    const priorityRaw = readSetting(`recall.learn.priority.${deckId}`);
    expect(priorityRaw).toBeTruthy();
    expect(JSON.parse(priorityRaw!)).toEqual(['c2']);
  });
});
