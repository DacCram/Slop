// Player movement: discrete lane snaps, hop, AIR flight, barrel roll, and spring-damper chassis physics.
// Ported from Neon Dash src/logic/player.js (MIT): robot jump/slide/jetpack -> Roadster hop/fly/roll.
import { AIR, AIR_DRAIN_PER_SEC, AIR_REFILL_PER_METRE, LANE_COUNT, CENTER_LANE, PHYS, PLAYER, POWERUP, ROLL, laneX } from './constants';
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
  fastFall: boolean; // latched fast-fall slam from downward swipe until touchdown or fresh jump/fly
  prevFlyHeld: boolean;
  air: number; // 0..AIR.max
  rollT: number; // seconds left in the current barrel roll (0 = not rolling)
  rollDir: -1 | 1;
  rollAngle: number; // radians, 0..2PI during a roll
  tilt: number; // -1..1 visual lean while changing lane
  airStint: number; // seconds of thrust in the current airborne stint (Big Air)
  accelerating: boolean; // W / ArrowUp / Shift / ACCELERATE held
  // Chassis spring-damper & wheel dynamics
  suspOffset: number; // vertical coilover offset (m)
  suspVel: number;
  bodyPitch: number; // pitch angle (rad, + = nose up)
  bodyPitchVel: number;
  bodyRoll: number; // lateral lean angle (rad, + = lean right)
  bodyRollVel: number;
  steerAngle: number; // front wheel yaw (rad, - = steer right)
  wheelSpin: number; // accumulated wheel rotation (rad)
  boostBlend: number; // 0..1 smooth EV torque boost factor
  jumpBufferT: number; // jump input buffer window before touchdown
  lastLandImpact: number; // downward impact speed (> 0 on touchdown step)
  bufferedHopTriggered: boolean; // true on a step where jumpBufferT fired on touchdown
  ridingStarshipId: number; // vehicle id when surfing atop a bellyflopped Starship (-1 otherwise)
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
    fastFall: false,
    prevFlyHeld: false,
    air: AIR.max,
    rollT: 0,
    rollDir: 1,
    rollAngle: 0,
    tilt: 0,
    airStint: 0,
    accelerating: false,
    suspOffset: 0,
    suspVel: 0,
    bodyPitch: 0,
    bodyPitchVel: 0,
    bodyRoll: 0,
    bodyRollVel: 0,
    steerAngle: 0,
    wheelSpin: 0,
    boostBlend: 0,
    jumpBufferT: 0,
    lastLandImpact: 0,
    bufferedHopTriggered: false,
    ridingStarshipId: -1,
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

/** Space pressed. On the ground or surfing a Starship: instant hop impulse; near ground while descending: buffer jump. */
export function hop(p: Player, superJump = false): boolean {
  if (p.ridingStarshipId >= 0) {
    p.ridingStarshipId = -1;
    p.grounded = false;
    p.flown = true;
    p.fastFall = false;
    p.diving = false;
    p.vy = superJump ? POWERUP.sneakersHopVelocity : 14.5;
    p.jumpBufferT = 0;
    p.suspVel += 1.4;
    p.bodyPitchVel += 0.9;
    return true;
  }
  if (!p.grounded) {
    if (p.y < 2.2 && p.vy < 0) {
      p.jumpBufferT = 0.18;
    }
    return false;
  }
  p.vy = superJump ? POWERUP.sneakersHopVelocity : PHYS.hopVelocity;
  p.grounded = false;
  p.flown = false;
  p.fastFall = false;
  p.diving = false;
  p.airStint = 0;
  p.jumpBufferT = 0;
  p.suspVel += 1.4;
  p.bodyPitchVel += 0.8;
  return true;
}

/** Q/E: 1 s, full 360 degrees with corkscrew hop lift on ground. No AIR cost, no invulnerability. */
export function barrelRoll(p: Player, dir: -1 | 1): boolean {
  if (p.rollT > 0) return false;
  p.rollT = ROLL.duration;
  p.rollDir = dir;
  p.rollAngle = 0;
  if (p.y < 1.8) {
    p.vy = Math.max(p.vy, 9.6);
    p.grounded = false;
  }
  return true;
}

export interface PlayerInput {
  flyHeld: boolean;
  dive: boolean;
  fastFallTrigger?: boolean;
  accelerate?: boolean;
  jetpackActive?: boolean;
  sneakersActive?: boolean;
}

/**
 * Advance the player by dt at `speed` m/s.
 * Returns the seconds of thrust of the stint that just ended on landing (or -1 if no landing).
 */
export function updatePlayer(p: Player, dt: number, speed: number, input: PlayerInput): number {
  const step = speed * dt;
  p.dist += step;
  p.lastLandImpact = 0;
  p.bufferedHopTriggered = false;
  p.jumpBufferT = Math.max(0, p.jumpBufferT - dt);

  const wantBoost = input.accelerate ? 1 : 0;
  const boostTau = input.accelerate ? 0.08 : 0.2;
  p.boostBlend += (wantBoost - p.boostBlend) * (1 - Math.exp(-dt / boostTau));
  if (!input.accelerate && p.boostBlend < 1e-4) p.boostBlend = 0;

  const prevX = p.x;
  const prevVy = p.vy;

  // Lane snap: crisp Subway-Surfers front-loaded ease-out curve.
  if (p.laneT < 1) {
    p.laneT = Math.min(1, p.laneT + dt / PHYS.laneChangeTime);
    const e = 1 - Math.pow(1 - p.laneT, 2.8);
    p.x = p.laneFromX + (laneX(p.lane) - p.laneFromX) * e;
  } else {
    p.x = laneX(p.lane);
  }
  p.tilt *= Math.exp(-7 * dt);
  const vx = dt > 1e-6 ? (p.x - prevX) / dt : 0;

  // Roll (snappy cubic S-curve whip through 360 degrees; exact Math.PI at midpoint).
  if (p.rollT > 0) {
    p.rollT = Math.max(0, p.rollT - dt);
    const u = 1 - p.rollT / ROLL.duration;
    const eased = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    p.rollAngle = eased * Math.PI * 2 * p.rollDir;
    // Sustain a clean lift arch throughout the corkscrew so the inverted roof clears asphalt
    // unless the player actively dives/fast-falls down.
    if (!input.dive && !input.fastFallTrigger && !p.fastFall) {
      const rollLiftFloor = Math.sin(u * Math.PI) * 1.85;
      if (p.y < rollLiftFloor) {
        p.y = rollLiftFloor;
        p.grounded = false;
        if (p.vy < 0) p.vy = 0;
      }
    }
    if (p.rollT === 0) p.rollAngle = 0;
  }

  let landedStint = -1;

  if (input.jetpackActive) {
    p.ridingStarshipId = -1;
    p.grounded = false;
    p.flown = true;
    p.thrusting = false;
    p.diving = false;
    p.fastFall = false;
    p.jumpBufferT = 0;
    const targetVy = Math.max(-6, Math.min(24, (POWERUP.jetpackAltitude - p.y) * 5.5));
    p.vy += (targetVy - p.vy) * (1 - Math.exp(-14 * dt));
    p.y += p.vy * dt;
  } else if (p.ridingStarshipId >= 0) {
    const freshFlyPress = input.flyHeld && !p.prevFlyHeld;
    if (input.dive || input.fastFallTrigger || p.fastFall) {
      p.ridingStarshipId = -1;
      p.fastFall = Boolean(input.fastFallTrigger || p.fastFall);
      p.diving = true;
      p.thrusting = false;
      p.grounded = false;
      p.vy = Math.min(p.vy, -PHYS.diveFall);
      p.y += p.vy * dt;
    } else if (freshFlyPress && p.air >= IGNITE_MIN_AIR) {
      p.ridingStarshipId = -1;
      p.grounded = false;
      p.flown = true;
      p.thrusting = true;
      p.fastFall = false;
      p.diving = false;
      p.air = Math.max(0, p.air - AIR_DRAIN_PER_SEC * dt);
      p.airStint += dt;
      p.vy = Math.max(p.vy, 11.5);
      p.y += p.vy * dt;
    } else {
      // Surfing atop a Bellyflop Starship: stable zero-drop stance + rapid cold-gas AIR recharge
      p.grounded = false;
      p.flown = true;
      p.thrusting = false;
      p.fastFall = false;
      p.diving = false;
      p.vy = 0;
      p.airStint = 0;
      p.air = Math.min(AIR.max, p.air + 24 * dt);
    }
  } else {
    const freshFlyPress = input.flyHeld && !p.prevFlyHeld;
    if (freshFlyPress && !input.dive && !input.fastFallTrigger) {
      p.fastFall = false;
    }
    if (input.fastFallTrigger && !p.grounded) {
      p.fastFall = true;
      p.thrusting = false;
      p.jumpBufferT = 0;
      p.vy = Math.min(p.vy, -PHYS.diveFall);
    }
    const diveActive = Boolean(input.dive || p.fastFall);
    const wasThrusting = p.thrusting;
    const canThrust = !p.fastFall && (p.thrusting ? p.air > 0 : p.air >= IGNITE_MIN_AIR);
    p.thrusting = input.flyHeld && canThrust && !diveActive;
    p.diving = diveActive && !p.grounded;

    if (p.thrusting) {
      p.grounded = false;
      p.fastFall = false;
      p.air = Math.max(0, p.air - AIR_DRAIN_PER_SEC * dt);
      if (p.accelerating && p.air > 20) {
        p.air = Math.max(20, p.air - 4.665 * dt);
      }
      p.airStint += dt;
      // Mark as a flight stint once held beyond a brief tap (or once rising into hover altitude),
      // while lifting off the ground on frame 1 so thrusters and upward lift always start together.
      if (p.airStint >= 0.14 || (!p.flown && p.y > 0.35 && p.vy < PHYS.flyClimb * 0.9)) {
        p.flown = true;
      }
      const target =
        p.y < PHYS.flyCeiling
          ? Math.min(PHYS.flyClimb, (PHYS.flyCeiling - p.y) * 3 + 1.0)
          : Math.max(-PHYS.glideFall, (PHYS.flyCeiling - p.y) * 3);
      if (p.y < 0.35 && p.vy < target * 0.9) {
        p.vy = target * 0.9;
      } else if (p.vy < target || p.y >= PHYS.flyCeiling - 0.5) {
        p.vy += (target - p.vy) * (1 - Math.exp(-16 * dt));
      } else {
        p.vy -= PHYS.gravity * dt;
      }
      p.y += p.vy * dt;
    } else {
      // If a brief Space/FLY tap (< 140 ms) released before turning into flight,
      // refund the negligible sliver of AIR so a tap behaves purely as a free parabolic hop.
      if (wasThrusting && !p.thrusting && !p.flown && p.airStint > 0 && p.airStint < 0.14) {
        p.air = Math.min(AIR.max, p.air + p.airStint * AIR_DRAIN_PER_SEC);
        p.airStint = 0;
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
          p.fastFall = false;
          p.diving = false;
          landedStint = p.airStint;
          p.airStint = 0;
          p.lastLandImpact = Math.abs(prevVy);
          p.suspVel = Math.max(-4.5, -p.lastLandImpact * 0.22);
          p.bodyPitchVel -= Math.min(2.2, p.lastLandImpact * 0.14);
          if (p.jumpBufferT > 0 && !input.dive) {
            if (hop(p, Boolean(input.sneakersActive))) {
              p.bufferedHopTriggered = true;
            }
          }
        }
      } else {
        p.fastFall = false;
        p.diving = false;
        if (input.dive || input.fastFallTrigger) {
          p.jumpBufferT = 0;
          p.suspVel -= 14 * dt;
        }
        // On the ground: slow partial refill, by distance.
        p.air = Math.min(AIR.max, p.air + AIR_REFILL_PER_METRE * step);
      }
    }
  }
  p.prevFlyHeld = input.flyHeld;

  // Chassis spring-damper integration
  const suspAccel = -190 * p.suspOffset - 19 * p.suspVel;
  p.suspVel += suspAccel * dt;
  p.suspOffset = Math.max(-0.14, Math.min(0.08, p.suspOffset + p.suspVel * dt));

  let targetPitch = 0;
  if (p.grounded) {
    targetPitch = input.dive || input.fastFallTrigger ? -0.045 : 0.032 * p.boostBlend;
  } else if (p.ridingStarshipId >= 0) {
    targetPitch = 0.04;
  } else if (input.jetpackActive || p.thrusting) {
    targetPitch = 0.12 + Math.max(-0.04, Math.min(0.08, p.vy * 0.008));
  } else if (p.diving) {
    targetPitch = -0.18;
  } else {
    targetPitch = Math.max(-0.14, Math.min(0.14, p.vy * 0.014));
  }
  const pitchAccel = 110 * (targetPitch - p.bodyPitch) - 14 * p.bodyPitchVel;
  p.bodyPitchVel += pitchAccel * dt;
  p.bodyPitch = Math.max(-0.35, Math.min(0.35, p.bodyPitch + p.bodyPitchVel * dt));

  const targetRoll = Math.max(-0.22, Math.min(0.22, vx * 0.0058));
  const rollAccel = 140 * (targetRoll - p.bodyRoll) - 16 * p.bodyRollVel;
  p.bodyRollVel += rollAccel * dt;
  p.bodyRoll = Math.max(-0.28, Math.min(0.28, p.bodyRoll + p.bodyRollVel * dt));

  const targetSteer = Math.max(-0.32, Math.min(0.32, -vx * 0.011));
  p.steerAngle += (targetSteer - p.steerAngle) * (1 - Math.exp(-18 * dt));
  const spinRate = p.grounded ? speed / 0.36 : (speed * 0.35) / 0.36;
  p.wheelSpin = (p.wheelSpin + spinRate * dt) % (Math.PI * 2);

  return landedStint;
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
