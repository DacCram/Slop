// Player movement: discrete lane snaps, hop, AIR flight, barrel roll.
// Ported from Neon Dash src/logic/player.js (MIT): robot jump/slide/jetpack -> Roadster hop/fly/roll.
import { AIR, AIR_DRAIN_PER_SEC, AIR_REFILL_PER_METRE, LANE_COUNT, CENTER_LANE, PHYS, PLAYER, ROLL, laneX } from './constants';
import type { Box } from './pool';

/** AIR needed to (re)start the thrusters: 5% of a tank (about 0.33 s of flight). */
export const IGNITE_MIN_AIR = 5;

export interface Player {
  lane: number;
  x: number;
  laneFromX: number;
  laneT: number; // 0..1 progress of the current lane snap (1 = settled)
  y: number;
  vy: number;
  dist: number; // metres driven
  grounded: boolean;
  thrusting: boolean; // thrusters on (Space held + AIR left): lift + AIR drain
  flown: boolean; // has thrusted since leaving the ground (glide on the way down)
  diving: boolean;
  air: number; // 0..AIR.max
  rollT: number; // seconds left in the current barrel roll (0 = not rolling)
  rollDir: -1 | 1;
  rollAngle: number; // radians, 0..2PI during a roll
  tilt: number; // -1..1 visual lean while changing lane
  airStint: number; // seconds of thrust in the current airborne stint (Big Air)
}

export function createPlayer(): Player {
  return {
    lane: CENTER_LANE,
    x: laneX(CENTER_LANE),
    laneFromX: laneX(CENTER_LANE),
    laneT: 1,
    y: 0,
    vy: 0,
    dist: 0,
    grounded: true,
    thrusting: false,
    flown: false,
    diving: false,
    air: AIR.max,
    rollT: 0,
    rollDir: 1,
    rollAngle: 0,
    tilt: 0,
    airStint: 0,
  };
}

export function resetPlayer(p: Player): void {
  Object.assign(p, createPlayer());
}

/** One discrete lane per press. Returns true if the lane changed. */
export function changeLane(p: Player, dir: -1 | 1): boolean {
  const next = Math.max(0, Math.min(LANE_COUNT - 1, p.lane + dir));
  if (next === p.lane) return false;
  p.laneFromX = p.x;
  p.lane = next;
  p.laneT = 0;
  p.tilt = dir;
  return true;
}

/** Space pressed. On the ground: instant hop impulse. */
export function hop(p: Player): boolean {
  if (!p.grounded) return false;
  p.vy = PHYS.hopVelocity;
  p.grounded = false;
  p.flown = false;
  p.airStint = 0;
  return true;
}

/** Q/E: 1 s, full 360 degrees. No AIR cost, no invulnerability. */
export function barrelRoll(p: Player, dir: -1 | 1): boolean {
  if (p.rollT > 0) return false;
  p.rollT = ROLL.duration;
  p.rollDir = dir;
  p.rollAngle = 0;
  return true;
}

export interface PlayerInput {
  flyHeld: boolean;
  dive: boolean;
}

/**
 * Advance the player by dt at `speed` m/s.
 * Returns the seconds of thrust of the stint that just ended on landing (or -1 if no landing).
 */
export function updatePlayer(p: Player, dt: number, speed: number, input: PlayerInput): number {
  const step = speed * dt;
  p.dist += step;

  // Lane snap: eased, fixed duration (well under a second).
  if (p.laneT < 1) {
    p.laneT = Math.min(1, p.laneT + dt / PHYS.laneChangeTime);
    const t = p.laneT;
    const e = t * t * (3 - 2 * t);
    p.x = p.laneFromX + (laneX(p.lane) - p.laneFromX) * e;
  } else {
    p.x = laneX(p.lane);
  }
  p.tilt *= Math.exp(-7 * dt);

  // Roll.
  if (p.rollT > 0) {
    p.rollT = Math.max(0, p.rollT - dt);
    p.rollAngle = (1 - p.rollT / ROLL.duration) * Math.PI * 2 * p.rollDir;
    if (p.rollT === 0) p.rollAngle = 0;
  }

  // Flight: thrust from the very first frame Space is held, as long as AIR is left.
  // Re-igniting needs a small reserve, so holding Space on an empty tank does not stutter.
  const canThrust = p.thrusting ? p.air > 0 : p.air >= IGNITE_MIN_AIR;
  p.thrusting = input.flyHeld && canThrust && !input.dive;
  p.diving = input.dive && !p.grounded;
  if (p.thrusting) {
    p.grounded = false;
    p.flown = true;
    p.air = Math.max(0, p.air - AIR_DRAIN_PER_SEC * dt);
    p.airStint += dt;
    // Lift promptly: accelerate up to climb speed, then hold the hover ceiling.
    const target = p.y < PHYS.flyCeiling ? Math.min(PHYS.flyClimb, (PHYS.flyCeiling - p.y) * 3 + 0.5) : 0;
    p.vy += (target - p.vy) * (1 - Math.exp(-10 * dt));
    p.y += p.vy * dt;
    return -1;
  }

  if (!p.grounded) {
    p.vy -= PHYS.gravity * dt;
    if (p.diving) p.vy = Math.min(p.vy, -PHYS.diveFall);
    else if (p.flown) p.vy = Math.max(p.vy, -PHYS.glideFall); // safe glide after flight
    p.y += p.vy * dt;
    if (p.y <= 0) {
      p.y = 0;
      p.vy = 0;
      p.grounded = true;
      p.flown = false;
      const stint = p.airStint;
      p.airStint = 0;
      return stint;
    }
    return -1;
  }

  // On the ground: slow partial refill, by distance.
  p.air = Math.min(AIR.max, p.air + AIR_REFILL_PER_METRE * step);
  return -1;
}

/** Player collision box (slightly forgiving). */
export function playerBox(p: Player, out: Box): Box {
  const hw = PLAYER.width / 2 - 0.15;
  const hd = PLAYER.depth / 2 - 0.3;
  out.minX = p.x - hw;
  out.maxX = p.x + hw;
  out.minY = p.y + 0.1;
  out.maxY = p.y + PLAYER.height;
  out.minZ = p.dist - hd;
  out.maxZ = p.dist + hd;
  return out;
}
