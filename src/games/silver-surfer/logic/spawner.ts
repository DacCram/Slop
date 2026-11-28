// Traffic rows, bolt lines, 2x discs and signs. Ported from Neon Dash src/logic/spawner.js (MIT):
// rows of obstacles with a guaranteed "safe lane" that moves at most one lane per row.
import { GROUND_TYPES, LANE_COUNT, CENTER_LANE, VEHICLE, type GroundType } from './constants';

export type Rng = () => number;

/** mulberry32 with Murmur3 fmix32 seed avalanche so consecutive seeds never correlate. */
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) >>> 0;
  a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35) >>> 0;
  a = (a ^ (a >>> 16)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Spawner {
  rng: Rng;
  safeLane: number;
}

export function createSpawner(seed: number): Spawner {
  return { rng: makeRng(seed), safeLane: CENTER_LANE };
}

/** 0 below 120 m so early game stays open; ramps smoothly across 240-500 m, dense by 500 m. */
export function density(dist: number): number {
  return Math.max(0, Math.min(1, (dist - 120) / 380));
}

/** Gap (moving traffic frame) from this row to the next one. */
export function rowGap(sp: Spawner, dist: number): number {
  const t = density(dist);
  return 74 - 46 * t + sp.rng() * (16 - 9 * t);
}

export interface RowSlot {
  lane: number;
  type: GroundType;
}

/**
 * Generate one row of ground traffic. The safe lane moves at most one lane per row and is
 * never occupied, so the road always has a way through on the ground.
 */
export function generateRow(sp: Spawner, dist: number, out: RowSlot[]): RowSlot[] {
  out.length = 0;
  const r = sp.rng;
  const t = density(dist);
  // Move the safe lane by -1, 0 or +1.
  const drift = r() < 0.45 ? 0 : r() < 0.5 ? -1 : 1;
  sp.safeLane = Math.max(0, Math.min(LANE_COUNT - 1, sp.safeLane + drift));

  const maxCars = 1 + Math.round(t * 2.4); // 1 -> 3 of 5 lanes
  const n = 1 + Math.floor(r() * maxCars);
  const lanes: number[] = [];
  for (let l = 0; l < LANE_COUNT; l++) if (l !== sp.safeLane) lanes.push(l);
  for (let i = 0; i < n && lanes.length; i++) {
    const k = Math.floor(r() * lanes.length);
    const lane = lanes[k];
    lanes.splice(k, 1);
    // Big trucks are rarer early on.
    let type = GROUND_TYPES[Math.floor(r() * GROUND_TYPES.length)];
    if (t < 0.3 && VEHICLE[type].d > 8 && r() < 0.6) type = 'sedan';
    out.push({ lane, type });
  }
  return out;
}

export function boltLineLength(sp: Spawner): number {
  return 7 + Math.floor(sp.rng() * 7); // 7..13
}

export function next2xGap(sp: Spawner): number {
  return 400 + sp.rng() * 200; // every 400..600 m
}
