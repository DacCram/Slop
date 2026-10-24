import { beforeEach, describe, expect, it } from 'vitest';
import type { SRSCard } from '../../types';
import {
  calculateItemScore,
  createFallingItem,
  getBestTypeRushScore,
  getStreakMultiplier,
  matchFallingItem,
  saveBestTypeRushScore,
  type FallingItem,
} from './typeRush';
import { readSetting, setRepository } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';

function makeCard(id: string, front: string, back: string): SRSCard {
  return {
    id,
    front,
    back,
    reps: 1,
    lapses: 0,
    interval: 1,
    easeFactor: 2.5,
    due: '2026-10-24T00:00:00Z',
    createdAt: '2026-10-24T00:00:00Z',
  };
}

describe('Type Rush Engine (typeRush.ts)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('matches typed terms accurately with fuzzy accounting grading', () => {
    const items: FallingItem[] = [
      { id: '1', cardId: 'c1', term: 'Depreciation', definition: 'Allocation of cost over useful life', y: 20, speed: 5 },
      { id: '2', cardId: 'c2', term: 'Goodwill', definition: 'Excess of purchase price over net assets', y: 50, speed: 5 },
    ];

    expect(matchFallingItem('depreciation', items)?.id).toBe('1');
    expect(matchFallingItem(' Depreciation ', items)?.id).toBe('1');
    expect(matchFallingItem('Goodwill', items)?.id).toBe('2');
    expect(matchFallingItem('Amortization', items)).toBeNull();
  });

  it('calculates score with height bonuses and multipliers', () => {
    // Early catch (y = 10) yields higher proximity bonus
    const highCatchScore = calculateItemScore(10, 1);
    const lowCatchScore = calculateItemScore(80, 1);
    expect(highCatchScore).toBeGreaterThan(lowCatchScore);

    // Multiplier scales linearly
    const multScore = calculateItemScore(50, 3);
    const baseScore = calculateItemScore(50, 1);
    expect(multScore).toBe(baseScore * 3);
  });

  it('computes streak multipliers at thresholds', () => {
    expect(getStreakMultiplier(0)).toBe(1);
    expect(getStreakMultiplier(3)).toBe(1);
    expect(getStreakMultiplier(4)).toBe(2);
    expect(getStreakMultiplier(8)).toBe(3);
    expect(getStreakMultiplier(15)).toBe(4);
  });

  it('persists and retrieves best score via repository', () => {
    expect(getBestTypeRushScore()).toBe(0);
    saveBestTypeRushScore(1250);
    expect(getBestTypeRushScore()).toBe(1250);
    // Lower score does not overwrite
    saveBestTypeRushScore(800);
    expect(getBestTypeRushScore()).toBe(1250);
    // Higher score updates
    saveBestTypeRushScore(2400);
    expect(getBestTypeRushScore()).toBe(2400);
  });
});
