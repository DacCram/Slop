import { beforeEach, describe, expect, it } from 'vitest';
import type { Deck, SRSCard } from '../types';
import { recordWarmUpCompletion, selectWarmUpCards } from './warmup';
import { readSetting, setRepository } from './repo';
import { createMemoryRepository } from './repo/memoryRepository';
import { srsToday } from './date';

function makeCard(
  id: string,
  opts: { lapses?: number; ease?: number; dueDate?: string; reps?: number } = {},
): SRSCard {
  return {
    id,
    front: `Prompt ${id}`,
    back: `Answer ${id}`,
    reps: opts.reps ?? 1,
    lapses: opts.lapses ?? 0,
    interval: 1,
    easeFactor: opts.ease ?? 2.5,
    state: 'review',
    dueDate: opts.dueDate ?? new Date(Date.now() - 3600000).toISOString().slice(0, 10),
    createdAt: Date.now(),
  };
}

describe('Daily Warm-Up Engine (warmup.ts)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('prioritizes weakest and oldest due cards', () => {
    const deck: Deck = {
      id: 'd1',
      name: 'Financial Accounting',
      title: 'Financial Accounting',
      cards: [
        makeCard('c-fresh', { lapses: 0, ease: 2.5, dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10) }),
        makeCard('c-weak', { lapses: 3, ease: 1.8 }),
        makeCard('c-due', { lapses: 0, ease: 2.5, dueDate: new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10) }),
      ],
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-24', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const selected = selectWarmUpCards([deck], 2);
    expect(selected.length).toBe(2);
    // Highest priority should be c-weak or c-due
    const ids = selected.map((s) => s.card.id);
    expect(ids).toContain('c-weak');
    expect(ids).toContain('c-due');
    expect(ids).not.toContain('c-fresh');
  });

  it('records completed warm-up cards towards daily study habit goal', () => {
    const count = recordWarmUpCompletion(8);
    expect(count).toBe(8);

    const count2 = recordWarmUpCompletion(4);
    expect(count2).toBe(12);

    const todayCount = parseInt(readSetting(`recall.study.count.${srsToday()}`) || '0', 10);
    expect(todayCount).toBe(12);
  });
});
