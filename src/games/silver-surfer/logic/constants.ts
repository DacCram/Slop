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

export type CameraMode = 'chase' | 'wide' | 'low';
export interface StarbasePadEvent {
  kind: 'launch' | 'booster_catch' | 'ship_land';
  padName: string;
  label: string;
  relDist: number;
}

export const SIGN_GANTRY = {
  panelBottomY: 7.8,
  panelTopY: 10.4,
  trussBottomY: 10.0,
  trussTopY: 11.0,
  postTopY: 11.1,
  leftMinX: -9.02,
  leftMaxX: -0.68,
  rightMinX: 0.68,
  rightMaxX: 9.02,
  trussHalfX: 10.2,
} as const;

export const PLAYER = {
  width: 1.9,
  height: 1.25,
  depth: 4.2,
};

export const PHYS = {
  gravity: 26,
  hopVelocity: 11.8, // Space tap: readable arc (~2.68 m peak), about 0.9 s in the air
  laneChangeTime: 0.115, // seconds to snap one lane (Subway Surfers feel)
  flyClimb: 14.5, // m/s upward while thrusting below the ceiling
  flyCeiling: 17.5, // hover altitude while thrusting (clears raised highway gantries cleanly)
  glideFall: 5.2, // max fall speed after the thrusters cut out (safe glide)
  diveFall: 32, // S / Down / mobile swipe-down slam
};

export const SPEED = {
  start: 22, // m/s
  max: 60,
  accel: 0.78, // m/s gained per second of driving (keeps building smoothly)
  boost: 1.55, // W / Up / Shift multiplier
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
export type VehicleType = GroundType | 'flying_car' | 'starship';
export type PowerupKind = 'jetpack' | 'sneakers' | 'magnet' | 'hoverboard' | 'mystery';

export const VEHICLE: Record<VehicleType, { w: number; h: number; d: number; name: string }> = {
  sedan: { w: 2.0, h: 1.5, d: 4.6, name: 'sedan' },
  taxi: { w: 2.0, h: 1.75, d: 4.7, name: 'taxi' },
  pickup: { w: 2.1, h: 1.85, d: 5.4, name: 'pickup' },
  van: { w: 2.2, h: 2.4, d: 5.2, name: 'van' },
  box_truck: { w: 2.5, h: 3.5, d: 8.5, name: 'box truck' },
  car_carrier: { w: 2.6, h: 3.9, d: 12, name: 'car carrier' },
  flying_car: { w: 2.0, h: 1.45, d: 4.5, name: 'flying car' },
  starship: { w: 4.8, h: 2.1, d: 11.4, name: 'a bellyflop Starship' },
};
export const GROUND_TYPES: GroundType[] = [
  'sedan', 'sedan', 'sedan', 'sedan', 'sedan',
  'van', 'van', 'van', 'van',
  'pickup', 'pickup', 'pickup',
  'taxi', 'taxi',
  'box_truck',
  'car_carrier',
];
export const FLYING_ALTITUDES = [12.4, 14.6, 16.5, 17.2];
export const STARSHIP_ALTITUDES = [11.8, 13.6, 15.2] as const;
export const STARSHIP_FLOOR = 11.3;

export const AIR_CANISTER = {
  radius: 1.85,
  refill: 40,
  firstZ: 145,
  minGap: 115,
  maxGap: 185,
  groundY: 1.05,
} as const;

export const ROADSTER_PAINTS = [
  { id: 'pearl', label: 'Pearl White', hex: '#eef0f3', metalness: 0.16 },
  { id: 'red', label: 'Ultra Red', hex: '#b8151f', metalness: 0.36 },
  { id: 'grey', label: 'Stealth Grey', hex: '#4d535e', metalness: 0.42 },
  { id: 'silver', label: 'Quicksilver', hex: '#aeb4bd', metalness: 0.5 },
  { id: 'black', label: 'Obsidian Black', hex: '#1a1d24', metalness: 0.34 },
] as const;
export type RoadsterPaintId = (typeof ROADSTER_PAINTS)[number]['id'];

export const BOLT_RADIUS = 1.4;
export const BOLT_SPACING = 3.6;
export const BOLT_Y = 0.65;
export const DISC2X_RADIUS = 2.4;
export const DISC2X_Y = 1.65;

export const POWERUP = {
  radius: 1.85,
  y: 1.25,
  firstZ: 310,
  minGap: 320,
  maxGap: 480,
  jetpackSeconds: 7.5,
  jetpackAltitude: 21.5,
  jetpackSpeedMult: 1.85,
  sneakersSeconds: 12,
  sneakersHopVelocity: 17.8,
  magnetSeconds: 12,
  magnetRange: 18,
  magnetPullSpeed: 52,
  hoverboardSeconds: 15,
  hoverboardBreakInvuln: 2.5,
  hoverboardMaxCharges: 3,
  mysteryBonusPoints: 250,
} as const;

export const ORBITAL_RING = {
  radius: 2.35,
  airRefill: 30,
  points: 120,
  overdriveSeconds: 2.4,
  firstZ: 215,
  minGap: 210,
  maxGap: 320,
  minY: 12.6,
  maxY: 16.2,
} as const;

export const STUNT_REWARDS = {
  roofBounceAir: 12,
  gantryVaultAir: 10,
  skyRollAir: 15,
  skyRollMinY: 6.0,
  starshipLaunchOverdrive: 1.5,
} as const;

export const REVIVE_INVULN = 3.0;

export const SIGN_TEXTS: ReadonlyArray<{ line1: string; line2: string; arrow: 'up' | 'down' | null }> = [
  { line1: 'Carpool lane closed', line2: 'Try up', arrow: 'up' },
  { line1: 'Brake lights', line2: 'Next 40 miles', arrow: 'down' },
  { line1: 'Sky', line2: 'Next exit', arrow: 'up' },
  { line1: 'Merge?', line2: 'Just fly', arrow: 'up' },
  { line1: 'Honking', line2: 'Does nothing', arrow: null },
  { line1: 'Speed limit', line2: 'Yes', arrow: null },
  { line1: 'Gravity', line2: 'Optional', arrow: 'up' },
];
export const STARBASE_SIGN_TEXTS: ReadonlyArray<{ line1: string; line2: string; arrow: 'up' | 'down' | null }> = [
  { line1: 'Mechazilla pad', line2: 'Catch zone', arrow: 'up' },
  { line1: 'Starbase TX', line2: 'Orbital hwy 4', arrow: null },
  { line1: 'Bellyflop zone', line2: 'Watch skies', arrow: 'up' },
  { line1: 'Max Q ahead', line2: 'Keep thrusting', arrow: 'up' },
  { line1: 'Stage zero', line2: 'No stopping', arrow: 'down' },
  { line1: 'Raptor test', line2: 'Ear pro reqd', arrow: null },
  { line1: 'Gravity', line2: 'Optional', arrow: 'up' },
];
export const SIGN_SPACING = 155;

export const GAME_OVER_HEADLINES = ['TOTAL LOSS', 'END OF THE LINE', 'WRECKED', 'FENDER BENDER'] as const;
export const GAME_OVER_QUIPS = [
  'Maybe try going over next time.',
  'Somebody honked. Probably at you.',
  'Turns out the sky has traffic too.',
  'Gravity: 1. You: still pretty cool.',
  'Exit only means exit only.',
  'That was a car.',
] as const;
