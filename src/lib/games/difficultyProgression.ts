/**
 * src/lib/games/difficultyProgression.ts
 *
 * Difficulty progression logic for SlopCards Arcade Modes:
 * - Match Mode: progressive grid levels (3x4 -> 4x4 -> 4x5 -> 5x6 -> 6x6), target completion times (Gold/Silver/Bronze),
 *   and level unlock gating persisted via repository settings.
 * - Blocks Mode: escalating piece complexity (polyomino shape tiers, levels 1-5+) based on score and lines cleared.
 * - Falling Terms: wave progression formulas (fall speeds, spawn rates, max concurrent) and power-up mechanics (freeze, zap).
 */
import { readSetting, writeSetting } from '../repo';
import type { PolyominoShape } from '../../modes/BlocksMode';

// ============================================================================
// MATCH MODE PROGRESSION
// ============================================================================

export interface MatchLevelConfig {
  level: number;
  label: string;
  gridCols: number;
  gridRows: number;
  pairs: number;
  goldMs: number;
  silverMs: number;
  bronzeMs: number;
}

export const MATCH_LEVELS: MatchLevelConfig[] = [
  {
    level: 1,
    label: '3 × 4 · 6 pairs',
    gridCols: 3,
    gridRows: 4,
    pairs: 6,
    goldMs: 16000,
    silverMs: 26000,
    bronzeMs: 42000,
  },
  {
    level: 2,
    label: '4 × 4 · 8 pairs',
    gridCols: 4,
    gridRows: 4,
    pairs: 8,
    goldMs: 24000,
    silverMs: 38000,
    bronzeMs: 58000,
  },
  {
    level: 3,
    label: '4 × 5 · 10 pairs',
    gridCols: 4,
    gridRows: 5,
    pairs: 10,
    goldMs: 34000,
    silverMs: 52000,
    bronzeMs: 78000,
  },
  {
    level: 4,
    label: '5 × 6 · 15 pairs',
    gridCols: 5,
    gridRows: 6,
    pairs: 15,
    goldMs: 55000,
    silverMs: 82000,
    bronzeMs: 120000,
  },
  {
    level: 5,
    label: '6 × 6 · 18 pairs',
    gridCols: 6,
    gridRows: 6,
    pairs: 18,
    goldMs: 72000,
    silverMs: 108000,
    bronzeMs: 155000,
  },
];

export type MedalTier = 'gold' | 'silver' | 'bronze' | null;

export function calculateMatchMedal(ms: number, config: MatchLevelConfig): MedalTier {
  if (ms <= config.goldMs) return 'gold';
  if (ms <= config.silverMs) return 'silver';
  if (ms <= config.bronzeMs) return 'bronze';
  return null;
}

export function getMatchUnlockKey(deckId: string): string {
  return `recall.match.unlocked_level.${deckId}`;
}

export function getUnlockedMatchLevel(deckId: string): number {
  try {
    const raw = readSetting(getMatchUnlockKey(deckId));
    const val = raw ? parseInt(raw, 10) : 1;
    return Number.isFinite(val) && val >= 1 ? val : 1;
  } catch {
    return 1;
  }
}

export function saveUnlockedMatchLevel(deckId: string, level: number): number {
  const current = getUnlockedMatchLevel(deckId);
  const next = Math.max(current, level);
  try {
    writeSetting(getMatchUnlockKey(deckId), String(next));
  } catch {}
  return next;
}

export function getAvailableMatchLevels(eligibleCardCount: number): MatchLevelConfig[] {
  return MATCH_LEVELS.filter((cfg) => eligibleCardCount >= cfg.pairs);
}

// ============================================================================
// BLOCKS MODE PROGRESSION
// ============================================================================

export interface BlocksLevelInfo {
  level: number;
  label: string;
  title: string;
  minScore: number;
  nextScore: number;
  progressPct: number;
}

export const BLOCKS_LEVEL_THRESHOLDS = [
  { level: 1, title: 'Novice Builder', minScore: 0, nextScore: 250 },
  { level: 2, title: 'Apprentice Architect', minScore: 250, nextScore: 650 },
  { level: 3, title: 'Master Mason', minScore: 650, nextScore: 1300 },
  { level: 4, title: 'Cyber Engineer', minScore: 1300, nextScore: 2200 },
  { level: 5, title: 'Grandmaster Grid', minScore: 2200, nextScore: 3500 },
];

export function getBlocksLevel(score: number, linesCleared: number): BlocksLevelInfo {
  // Score is primary, but every cleared line also adds virtual score credit (25 pts each)
  const effectiveScore = Math.max(0, score + linesCleared * 25);

  let currentTier = BLOCKS_LEVEL_THRESHOLDS[0];
  for (let i = BLOCKS_LEVEL_THRESHOLDS.length - 1; i >= 0; i--) {
    if (effectiveScore >= BLOCKS_LEVEL_THRESHOLDS[i].minScore) {
      currentTier = BLOCKS_LEVEL_THRESHOLDS[i];
      break;
    }
  }

  const range = currentTier.nextScore - currentTier.minScore;
  const progressInTier = Math.max(0, Math.min(range, effectiveScore - currentTier.minScore));
  const progressPct = Math.round((progressInTier / range) * 100);

  return {
    level: currentTier.level,
    label: `LVL ${currentTier.level}`,
    title: currentTier.title,
    minScore: currentTier.minScore,
    nextScore: currentTier.nextScore,
    progressPct,
  };
}

/** Additional high-level polyomino shapes for advanced levels */
export const EXTENDED_POLYOMINOS: Record<string, PolyominoShape> = {
  // Level 4 Pentomino: Plus / Cross (+)
  plus5: {
    id: 'plus-5',
    name: 'Cross 5',
    cells: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]],
    color: 'magenta',
  },
  // Level 4 Pentomino: Long 5 Bar
  bar5H: {
    id: 'bar-5h',
    name: 'Long 5 H',
    cells: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
    color: 'coral',
  },
  bar5V: {
    id: 'bar-5v',
    name: 'Long 5 V',
    cells: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]],
    color: 'coral',
  },
  // Level 4 Pentomino: U-Block
  uShape: {
    id: 'u-shape',
    name: 'U-Block',
    cells: [[0, 0], [0, 2], [1, 0], [1, 1], [1, 2]],
    color: 'indigo',
  },
  // Level 4 Pentomino: Stair / Z5
  stair5: {
    id: 'stair-5',
    name: 'Stair 5',
    cells: [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]],
    color: 'emerald',
  },
  // Level 3 Tetromino: S-Block
  sBlock: {
    id: 's-small',
    name: 'S-Block',
    cells: [[0, 1], [0, 2], [1, 0], [1, 1]],
    color: 'emerald',
  },
  // Level 3 Tetromino: L4
  lBlock4: {
    id: 'l-4',
    name: 'L-Block 4',
    cells: [[0, 0], [1, 0], [2, 0], [2, 1]],
    color: 'indigo',
  },
};

/**
 * Returns a weighted pool of polyomino shapes calibrated to the current level:
 * - Level 1: Beginner-friendly (1x1 singles, 1x2/2x1 dominos, 2x2 square, 1x3/3x1 trominos).
 * - Level 2: Adds standard tetrominoes (1x4, 4x1, T-block, Z-block).
 * - Level 3: Adds Big Corner 3x3, S-Block, L4; reduces 1x1 probability.
 * - Level 4+: Adds Pentominoes (Cross, Long 5, U-Block, Stair); 1x1 is rare.
 */
export function getShapePoolForLevel(
  baseShapes: PolyominoShape[],
  level: number,
): PolyominoShape[] {
  const byId = new Map(baseShapes.map((s) => [s.id, s]));

  const easySingles = byId.get('1x1');
  const dominos = [byId.get('1x2'), byId.get('2x1')].filter(Boolean) as PolyominoShape[];
  const trominos = [byId.get('1x3'), byId.get('3x1'), byId.get('2x2-L1'), byId.get('2x2-L2')].filter(Boolean) as PolyominoShape[];
  const squares = [byId.get('2x2-sq')].filter(Boolean) as PolyominoShape[];
  const tetris = [byId.get('1x4'), byId.get('4x1'), byId.get('t-small'), byId.get('z-small')].filter(Boolean) as PolyominoShape[];
  const bigCorner = [byId.get('3x3-corner')].filter(Boolean) as PolyominoShape[];

  const pool: PolyominoShape[] = [];

  if (level <= 1) {
    // Generous friendly pieces for smooth start
    if (easySingles) pool.push(easySingles, easySingles);
    pool.push(...dominos, ...dominos);
    pool.push(...trominos);
    pool.push(...squares);
  } else if (level === 2) {
    if (easySingles) pool.push(easySingles);
    pool.push(...dominos);
    pool.push(...trominos);
    pool.push(...squares);
    pool.push(...tetris);
  } else if (level === 3) {
    if (easySingles) pool.push(easySingles);
    pool.push(...trominos);
    pool.push(...squares);
    pool.push(...tetris, ...tetris);
    pool.push(...bigCorner);
    if (EXTENDED_POLYOMINOS.sBlock) pool.push(EXTENDED_POLYOMINOS.sBlock);
    if (EXTENDED_POLYOMINOS.lBlock4) pool.push(EXTENDED_POLYOMINOS.lBlock4);
  } else {
    // Level 4+ Advanced: Pentominoes and complex pieces
    pool.push(...squares);
    pool.push(...tetris, ...tetris);
    pool.push(...bigCorner, ...bigCorner);
    if (EXTENDED_POLYOMINOS.plus5) pool.push(EXTENDED_POLYOMINOS.plus5);
    if (EXTENDED_POLYOMINOS.bar5H) pool.push(EXTENDED_POLYOMINOS.bar5H);
    if (EXTENDED_POLYOMINOS.bar5V) pool.push(EXTENDED_POLYOMINOS.bar5V);
    if (EXTENDED_POLYOMINOS.uShape) pool.push(EXTENDED_POLYOMINOS.uShape);
    if (EXTENDED_POLYOMINOS.stair5) pool.push(EXTENDED_POLYOMINOS.stair5);
    if (easySingles && Math.random() < 0.15) pool.push(easySingles);
  }

  return pool.length > 0 ? pool : baseShapes;
}

export function pickShapeForLevel(
  baseShapes: PolyominoShape[],
  level: number,
): PolyominoShape {
  const pool = getShapePoolForLevel(baseShapes, level);
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx] || baseShapes[0];
}

// ============================================================================
// FALLING TERMS PROGRESSION & POWER-UPS
// ============================================================================

export interface FallingWaveConfig {
  wave: number;
  label: string;
  fallSpeed: number; // Y% per second
  spawnIntervalSec: number;
  maxConcurrent: number;
  distractorCount: number;
  optionCount: number;
  goldChance: number;
}

export const TERMS_PER_WAVE = 6;

export function getFallingWaveConfig(wave: number): FallingWaveConfig {
  const clampedWave = Math.max(1, Math.floor(wave));
  // Wave 1: ~4.6%/s (~21s fall time), Wave 2: ~5.6%/s, Wave 3: ~6.6%/s, capping at ~11.1%/s for 390px readability
  const fallSpeed = Number((4.6 + Math.min(6.5, (clampedWave - 1) * 0.95)).toFixed(2));
  const spawnIntervalSec = Number(Math.max(1.5, 3.2 - Math.min(1.7, (clampedWave - 1) * 0.32)).toFixed(2));
  const maxConcurrent = Math.min(5, 2 + Math.floor((clampedWave - 1) / 2));
  // Escalate distractor density per wave while clamping at 5 distractors (6 options total) for 390px mobile ergonomics
  const distractorCount = clampedWave <= 1 ? 3 : clampedWave <= 3 ? 4 : 5;
  const optionCount = distractorCount + 1;
  const goldChance = Number(Math.min(0.35, 0.22 + (clampedWave - 1) * 0.03).toFixed(2));

  return {
    wave: clampedWave,
    label: `Wave ${clampedWave}`,
    fallSpeed,
    spawnIntervalSec,
    maxConcurrent,
    distractorCount,
    optionCount,
    goldChance,
  };
}

export function shouldAdvanceWave(currentWave: number, totalCleared: number): boolean {
  const targetWave = Math.floor(totalCleared / TERMS_PER_WAVE) + 1;
  return targetWave > currentWave;
}
