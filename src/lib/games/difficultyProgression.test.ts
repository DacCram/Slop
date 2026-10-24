import { describe, expect, it } from 'vitest';
import {
  calculateMatchMedal,
  getAvailableMatchLevels,
  getBlocksLevel,
  getFallingWaveConfig,
  getShapePoolForLevel,
  MATCH_LEVELS,
  pickShapeForLevel,
  shouldAdvanceWave,
  TERMS_PER_WAVE,
} from './difficultyProgression';
import { POLYOMINO_SHAPES } from '../../modes/BlocksMode';

describe('Match Mode Progression & Medals', () => {
  it('defines 5 progressive grid levels with increasing pair counts and target times', () => {
    expect(MATCH_LEVELS).toHaveLength(5);
    expect(MATCH_LEVELS[0].pairs).toBe(6);
    expect(MATCH_LEVELS[1].pairs).toBe(8);
    expect(MATCH_LEVELS[2].pairs).toBe(10);
    expect(MATCH_LEVELS[3].pairs).toBe(15);
    expect(MATCH_LEVELS[4].pairs).toBe(18);

    // Grid sizes
    expect(MATCH_LEVELS[0].gridCols * MATCH_LEVELS[0].gridRows).toBe(12);
    expect(MATCH_LEVELS[1].gridCols * MATCH_LEVELS[1].gridRows).toBe(16);
    expect(MATCH_LEVELS[2].gridCols * MATCH_LEVELS[2].gridRows).toBe(20);
    expect(MATCH_LEVELS[3].gridCols * MATCH_LEVELS[3].gridRows).toBe(30);
    expect(MATCH_LEVELS[4].gridCols * MATCH_LEVELS[4].gridRows).toBe(36);
  });

  it('correctly calculates gold, silver, bronze, or unranked medals', () => {
    const level1 = MATCH_LEVELS[0]; // Gold: 16s, Silver: 26s, Bronze: 42s
    expect(calculateMatchMedal(12000, level1)).toBe('gold');
    expect(calculateMatchMedal(16000, level1)).toBe('gold');
    expect(calculateMatchMedal(16001, level1)).toBe('silver');
    expect(calculateMatchMedal(26000, level1)).toBe('silver');
    expect(calculateMatchMedal(35000, level1)).toBe('bronze');
    expect(calculateMatchMedal(42000, level1)).toBe('bronze');
    expect(calculateMatchMedal(45000, level1)).toBeNull();
  });

  it('filters available levels based on eligible card count in deck', () => {
    expect(getAvailableMatchLevels(4)).toHaveLength(0);
    expect(getAvailableMatchLevels(6)).toHaveLength(1);
    expect(getAvailableMatchLevels(9)).toHaveLength(2); // 6 and 8 pairs
    expect(getAvailableMatchLevels(14)).toHaveLength(3); // 6, 8, and 10 pairs
    expect(getAvailableMatchLevels(25)).toHaveLength(5); // all 5 levels
  });
});

describe('Blocks Mode Level Progression & Shape Pools', () => {
  it('derives levels 1 through 5+ based on score and lines cleared', () => {
    const l1 = getBlocksLevel(0, 0);
    expect(l1.level).toBe(1);
    expect(l1.label).toBe('LVL 1');
    expect(l1.progressPct).toBe(0);

    const l2 = getBlocksLevel(300, 2); // 300 + 50 = 350
    expect(l2.level).toBe(2);
    expect(l2.label).toBe('LVL 2');

    const l3 = getBlocksLevel(700, 4); // 700 + 100 = 800
    expect(l3.level).toBe(3);

    const l4 = getBlocksLevel(1500, 10);
    expect(l4.level).toBe(4);

    const l5 = getBlocksLevel(3000, 30);
    expect(l5.level).toBe(5);
  });

  it('provides beginner-friendly shapes on Level 1 and pentominoes on Level 4+', () => {
    const poolL1 = getShapePoolForLevel(POLYOMINO_SHAPES, 1);
    // Level 1 should contain 1x1, 1x2, 2x1, etc.
    expect(poolL1.some((s) => s.id === '1x1')).toBe(true);
    expect(poolL1.some((s) => s.id === '1x2')).toBe(true);

    const poolL4 = getShapePoolForLevel(POLYOMINO_SHAPES, 4);
    // Level 4 should include advanced pentominoes
    expect(poolL4.some((s) => s.id === 'plus-5')).toBe(true);
    expect(poolL4.some((s) => s.id === 'u-shape')).toBe(true);

    const picked = pickShapeForLevel(POLYOMINO_SHAPES, 2);
    expect(picked).toBeDefined();
    expect(picked.cells.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Falling Terms Wave Progression', () => {
  it('scales fall speed, spawn interval, concurrent capsules, and distractor density across waves', () => {
    const w1 = getFallingWaveConfig(1);
    const w2 = getFallingWaveConfig(2);
    const w3 = getFallingWaveConfig(3);
    const w4 = getFallingWaveConfig(4);
    const w6 = getFallingWaveConfig(6);

    expect(w1.label).toBe('Wave 1');
    expect(w2.label).toBe('Wave 2');
    expect(w4.label).toBe('Wave 4');

    expect(w1.fallSpeed).toBeLessThan(w2.fallSpeed);
    expect(w2.fallSpeed).toBeLessThan(w4.fallSpeed);

    expect(w1.spawnIntervalSec).toBeGreaterThan(w2.spawnIntervalSec);
    expect(w2.spawnIntervalSec).toBeGreaterThan(w4.spawnIntervalSec);

    expect(w1.maxConcurrent).toBeLessThanOrEqual(w4.maxConcurrent);

    // Distractor count & option density escalates from 3 distractors (4 options) up to 5 distractors (6 options), clamped for 390px ergonomics
    expect(w1.distractorCount).toBe(3);
    expect(w1.optionCount).toBe(4);
    expect(w2.distractorCount).toBe(4);
    expect(w2.optionCount).toBe(5);
    expect(w3.distractorCount).toBe(4);
    expect(w3.optionCount).toBe(5);
    expect(w4.distractorCount).toBe(5);
    expect(w4.optionCount).toBe(6);
    expect(w6.distractorCount).toBe(5);
    expect(w6.optionCount).toBe(6);
  });

  it('correctly detects wave advance every 6 cleared terms', () => {
    expect(TERMS_PER_WAVE).toBe(6);
    expect(shouldAdvanceWave(1, 0)).toBe(false);
    expect(shouldAdvanceWave(1, 5)).toBe(false);
    expect(shouldAdvanceWave(1, 6)).toBe(true); // 6 / 6 = 1 -> targetWave 2 > currentWave 1
    expect(shouldAdvanceWave(2, 11)).toBe(false);
    expect(shouldAdvanceWave(2, 12)).toBe(true); // 12 / 6 = 2 -> targetWave 3 > currentWave 2
  });
});
