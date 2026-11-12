// Silver Surfer tuning. Ported from Neon Dash src/logic/constants.js (MIT).
// Pure data: no Three.js, no DOM, so it can be tested in Node.
//
// World convention (logic): lane 0 is the LEFT-most lane, lane 4 the RIGHT-most.
// x grows to the right, y up, z (= distance) grows forward. The renderer maps
// forward to -Z in Three.js so that +X stays on the right of the screen (no mirror).

export const LANE_COUNT = 5;
export const CENTER_LANE = 2; // lane 3 of 5
export const LANE_WIDTH = 3.6;
/** World X of a lane centre (0 = left ... 4 = right). */
export const laneX = (lane: number): number => (lane - CENTER_LANE) * LANE_WIDTH;
export const ROAD_HALF_WIDTH = (LANE_COUNT * LANE_WIDTH) / 2 + 0.6; // includes shoulders

export const PLAYER = {
  width: 1.9,
  height: 1.25,
  depth: 4.2,
};

export const PHYS = {
  gravity: 26,
  hopVelocity: 10.5, // Space tap: peak about 2.1 m, about 0.8 s in the air
  laneChangeTime: 0.16, // seconds to snap one lane
  flyClimb: 9, // m/s upward while thrusting below the ceiling
  flyCeiling: 9.5, // hover altitude while thrusting
  glideFall: 4.2, // max fall speed after the thrusters cut out (safe glide)
  diveFall: 16, // S / Down while airborne
};

export const SPEED = {
  start: 26, // m/s
  max: 40,
  accel: 0.12, // m/s gained per second of driving
  boost: 1.3, // W / Up / Shift multiplier
};

/** AIR: one meter. Drains ONLY while thrusting. Full tank = 6.5 s of flight. */
export const AIR = {
  max: 100,
  flightSeconds: 6.5,
  refillMetres: 700, // empty -> full after 700 m of ground driving
};
export const AIR_DRAIN_PER_SEC = AIR.max / AIR.flightSeconds;
export const AIR_REFILL_PER_METRE = AIR.max / AIR.refillMetres;

export const ROLL = { duration: 1.0, points: 80 };

export const SCORE = {
  perMetre: 1,
  perBolt: 10,
  perRoll: ROLL.points,
  bigAirPerSecond: 80,
  bigAirMinSeconds: 1.0, // shorter thrust stints do not show a banner
};

export const MULTIPLIER_2X_SECONDS = 12;

/** Ground traffic: all lane-fixed, all at the same slow speed so gaps stay solvable. */
export const TRAFFIC_SPEED = 12; // m/s
export const FLYING_SPEED = 15; // m/s
export type GroundType = 'sedan' | 'pickup' | 'taxi' | 'van' | 'box_truck' | 'car_carrier';
export type VehicleType = GroundType | 'flying_car';

export const VEHICLE: Record<VehicleType, { w: number; h: number; d: number; name: string }> = {
  sedan: { w: 2.0, h: 1.5, d: 4.6, name: 'sedan' },
  taxi: { w: 2.0, h: 1.75, d: 4.7, name: 'taxi' },
  pickup: { w: 2.1, h: 1.85, d: 5.4, name: 'pickup' },
  van: { w: 2.2, h: 2.4, d: 5.2, name: 'van' },
  box_truck: { w: 2.5, h: 3.5, d: 8.5, name: 'box truck' },
  car_carrier: { w: 2.6, h: 3.9, d: 12, name: 'car carrier' },
  flying_car: { w: 2.0, h: 1.2, d: 4.4, name: 'flying car' },
};
export const GROUND_TYPES: GroundType[] = ['sedan', 'sedan', 'taxi', 'pickup', 'van', 'box_truck', 'car_carrier'];
export const FLYING_ALTITUDES = [7.6, 8.6, 9.6];

export const BOLT_RADIUS = 1.3;
export const BOLT_SPACING = 3.6;
export const BOLT_Y = 0.9;
export const DISC2X_RADIUS = 2.3;
export const DISC2X_Y = 3.6;

export const REVIVE_INVULN = 3.0;

export const SIGN_TEXTS: ReadonlyArray<{ line1: string; line2: string; arrow: 'up' | 'down' | null }> = [
  { line1: 'Carpool lane closed', line2: 'Try up', arrow: 'up' },
  { line1: 'Brake lights', line2: 'Next 40 miles', arrow: 'down' },
  { line1: 'Sky', line2: 'Next exit', arrow: 'up' },
  { line1: 'Merge?', line2: 'Just fly', arrow: 'up' },
  { line1: 'Honking', line2: 'Does nothing', arrow: null },
  { line1: 'Speed limit', line2: 'Yes', arrow: null },
];
export const SIGN_SPACING = 260;

export const GAME_OVER_HEADLINES = ['TOTAL LOSS', 'END OF THE LINE', 'WRECKED', 'FENDER BENDER'] as const;
export const GAME_OVER_QUIPS = [
  'Maybe try going over next time.',
  'Somebody honked. Probably at you.',
  'Turns out the sky has traffic too.',
  'Gravity: 1. You: still pretty cool.',
  'Exit only means exit only.',
  'That was a car.',
] as const;
