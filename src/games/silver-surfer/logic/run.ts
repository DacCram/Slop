// One run of Silver Surfer: player, traffic, bolts, 2x discs, Subway-Surfers powerups, signs, collisions and score.
// Ported from Neon Dash src/logic/run.js (MIT). Pure logic (no Three.js, no DOM).
// The renderer reads this state every frame; it never writes to it.
import {
  AIR, AIR_CANISTER, DISC2X_RADIUS, DISC2X_Y, BOLT_RADIUS, BOLT_SPACING, BOLT_Y, CENTER_LANE, FLYING_ALTITUDES, FLYING_SPEED,
  LANE_COUNT, LANE_WIDTH, MULTIPLIER_2X_SECONDS, ORBITAL_RING, PHYS, PLAYER, POWERUP, REVIVE_INVULN, SCORE, SIGN_GANTRY,
  SIGN_SPACING, SIGN_TEXTS, SPEED, STARSHIP_ALTITUDES, STARSHIP_FLOOR, STUNT_REWARDS, TRAFFIC_SPEED, VEHICLE, laneX,
  type GroundType, type PowerupKind, type VehicleType,
} from './constants';
import { createPlayer, resetPlayer, updatePlayer, playerBox, changeLane, hop, barrelRoll, type Player } from './player';
import { Pool, swapRemove, makeBox, overlaps, type Box } from './pool';
import { createSpawner, generateRow, makeRng, rowGap, density, boltLineLength, next2xGap, type Rng, type Spawner, type RowSlot } from './spawner';

export const VIEW_AHEAD = 240; // metres of road kept spawned in front of the player
const BEHIND = 25;
export const FIXED_STEP = 1 / 120; // Neon Dash fixed-step: physics at 120 Hz regardless of frame rate
const MAX_STEPS = 12;

export interface Vehicle {
  id: number;
  type: VehicleType;
  lane: number;
  x: number;
  y: number; // bottom
  z: number; // centre along the road
  speed: number;
  flying: boolean;
  variant: number; // colour variant for Tesla fleet
  nearMissed?: boolean;
  flybyPlayed?: boolean;
  surfed?: boolean;
}
export interface Bolt {
  id: number;
  lane: number;
  x: number;
  y: number;
  z: number;
  followVehicleId?: number;
  followOffsetY?: number;
  followOffsetZ?: number;
}
export interface Disc { id: number; lane: number; x: number; y: number; z: number }
export interface AirCanister {
  id: number;
  lane: number;
  x: number;
  y: number;
  z: number;
  followVehicleId?: number;
  followOffsetY?: number;
  followOffsetZ?: number;
}
export interface AirRefillBanner { amount: number; timer: number }
export interface PowerupPickup { id: number; kind: PowerupKind; lane: number; x: number; y: number; z: number }
export interface ActivePowerups { jetpack: number; sneakers: number; magnet: number; hoverboard: number }
export interface Sign { id: number; z: number; textIndex: number; textIndex2: number; vaulted?: boolean }
export interface OrbitalRing { id: number; lane: number; x: number; y: number; z: number }
export interface StuntCallout {
  kind: 'ring' | 'roof_bounce' | 'gantry_vault' | 'sky_roll' | 'starship_launch';
  label: string;
  detail: string;
  timer: number;
}
export interface BigAirBanner { seconds: number; points: number; timer: number }
export interface RollBanner { points: number; timer: number }
export interface PowerupBanner { kind: PowerupKind | 'hoverboard_break'; title: string; subtitle: string; timer: number }
export interface MilestoneBanner { label: string; dist: number; timer: number }
export interface StarshipWarning { lane: number; dist: number; altitude: number }

export interface RunInput {
  steerLeftTrigger: boolean;
  steerRightTrigger: boolean;
  rollLeftTrigger: boolean;
  rollRightTrigger: boolean;
  rollInPlaceTrigger?: boolean;
  hopTrigger: boolean;
  flyHeld: boolean;
  accelerate: boolean;
  dive: boolean;
  fastFallTrigger?: boolean;
}

export interface RunHooks {
  bolt: () => void;
  disc: () => void;
  roll: () => void;
  hop: () => void;
  superJump?: () => void;
  lane?: (dir: -1 | 1) => void;
  land?: (impact: number) => void;
  nearMiss?: (pan: number) => void;
  starshipFlyby?: (pan: number) => void;
  milestone?: (dist: number, label: string) => void;
  ramp?: () => void;
  crash: (v: Vehicle | null) => void;
  bigAir: (seconds: number, points: number) => void;
  powerup?: (kind: PowerupKind, label: string) => void;
  powerupEnd?: (kind: PowerupKind) => void;
  hoverboardBreak?: () => void;
  airRefill?: (amount: number) => void;
  starshipLand?: () => void;
  ring?: (points: number) => void;
  roofBounce?: () => void;
  gantryVault?: () => void;
}

const noop = () => {};

const POWERUP_KINDS: readonly PowerupKind[] = ['jetpack', 'sneakers', 'magnet', 'hoverboard', 'mystery'];
const MILESTONE_LABELS = ['MAX Q', 'STAGE SEP', 'ORBITAL', 'TRANS-MARS', 'DEEP SPACE'] as const;

export interface Run {
  hooks: RunHooks;
  player: Player;
  spawner: Spawner;
  powerupRng: Rng;
  skyRng: Rng;
  worldSeed: number;
  state: 'running' | 'dead';
  time: number;
  speed: number;
  effectiveSpeed: number;
  accelerating: boolean;
  acc: number;
  invuln: number;
  deathT: number;
  deathBy: Vehicle | null;
  deathFrom: { y: number; dist: number };
  // Score. score = floor(distPoints) + eventPoints. At x1 distPoints === metres driven.
  distPoints: number;
  eventPoints: number;
  bigAirPoints: number;
  score: number;
  multiplier: number;
  multiplierT: number;
  bestCombo: number;
  boltsCollected: number;
  barrelRollsCount: number;
  hops: number;
  flights: number;
  laneChanges: number;
  bigAirBanner: BigAirBanner | null;
  rollBanner: RollBanner | null;
  powerupBanner: PowerupBanner | null;
  milestoneBanner: MilestoneBanner | null;
  starshipWarning: StarshipWarning | null;
  airRefillBanner: AirRefillBanner | null;
  nextMilestoneDist: number;
  lastBigAirSeconds: number;
  nearMissFlash: number;
  nearMissCount: number;
  nearMissStreak: number;
  nearMissStreakT: number;
  nearMissPan: number;
  // Event counters watched by renderer for particle bursts / camera shake.
  landEventCount: number;
  hoverboardBreakCount: number;
  powerupEventCount: number;
  airRefillEventCount: number;
  airRefillsCollected: number;
  starshipsSurfed: number;
  starshipSurfActive: boolean;
  starshipSurfFlash: number;
  draftActive: boolean;
  draftBlend: number;
  maxAltitude: number;
  ringsCollected: number;
  ringEventCount: number;
  roofBounces: number;
  roofBounceEventCount: number;
  gantriesVaulted: number;
  gantryVaultEventCount: number;
  overdriveT: number;
  overdriveBlend: number;
  stuntCallout: StuntCallout | null;
  // Powerups.
  powers: ActivePowerups;
  hoverboardCharges: number;
  // HUD mirrors (kept for the mode component).
  distance: number;
  altitude: number;
  airMeter: number;
  crashed: boolean;
  crashHumanReason: string;
  invulnerableTimer: number;
  // Entities.
  vehicles: Vehicle[];
  bolts: Bolt[];
  discs: Disc[];
  airCanisters: AirCanister[];
  powerups: PowerupPickup[];
  signs: Sign[];
  rings: OrbitalRing[];
  nextId: number;
  nextRowZ: number; // moving frame (advances at TRAFFIC_SPEED)
  nextFlyZ: number; // moving frame (advances at FLYING_SPEED)
  nextStarshipZ: number; // moving frame for high-altitude bellyflop Starships
  nextBoltZ: number;
  next2xZ: number;
  nextAirCanisterZ: number;
  nextPowerupZ: number;
  nextSignZ: number;
  nextRingZ: number;
  nextCarrierZ: number;
  carrierVariant: number;
  lastRampVehicleId: number;
  trafficSpawnCounts: Record<VehicleType, number>;
  signOrder: number[];
  signCursor: number;
  vehiclePool: Pool<Vehicle>;
  boltPool: Pool<Bolt>;
  _row: RowSlot[];
  _pb: Box;
  _vb: Box;
}

const emptySpawnCounts = (): Record<VehicleType, number> => ({
  sedan: 0,
  taxi: 0,
  pickup: 0,
  van: 0,
  box_truck: 0,
  car_carrier: 0,
  flying_car: 0,
  starship: 0,
});

const emptyPowers = (): ActivePowerups => ({
  jetpack: 0,
  sneakers: 0,
  magnet: 0,
  hoverboard: 0,
});

export function createRun(hooks: Partial<RunHooks> = {}, seed = (Math.random() * 2 ** 31) | 0): Run {
  const run: Run = {
    hooks: { bolt: noop, disc: noop, roll: noop, hop: noop, crash: noop, bigAir: noop, ...hooks },
    player: createPlayer(),
    spawner: createSpawner(seed),
    powerupRng: makeRng((seed ^ 0x51a7c3) >>> 0),
    skyRng: makeRng((seed ^ 0x9e3779b1) >>> 0),
    worldSeed: seed >>> 0,
    state: 'running',
    time: 0,
    speed: SPEED.start,
    effectiveSpeed: SPEED.start,
    accelerating: false,
    acc: 0,
    invuln: 0,
    deathT: 0,
    deathBy: null,
    deathFrom: { y: 0, dist: 0 },
    distPoints: 0,
    eventPoints: 0,
    bigAirPoints: 0,
    score: 0,
    multiplier: 1,
    multiplierT: 0,
    bestCombo: 1,
    boltsCollected: 0,
    barrelRollsCount: 0,
    hops: 0,
    flights: 0,
    laneChanges: 0,
    bigAirBanner: null,
    rollBanner: null,
    powerupBanner: null,
    milestoneBanner: null,
    starshipWarning: null,
    airRefillBanner: null,
    nextMilestoneDist: 500,
    lastBigAirSeconds: 0,
    nearMissFlash: 0,
    nearMissCount: 0,
    nearMissStreak: 0,
    nearMissStreakT: 0,
    nearMissPan: 0,
    landEventCount: 0,
    hoverboardBreakCount: 0,
    powerupEventCount: 0,
    airRefillEventCount: 0,
    airRefillsCollected: 0,
    starshipsSurfed: 0,
    starshipSurfActive: false,
    starshipSurfFlash: 0,
    draftActive: false,
    draftBlend: 0,
    maxAltitude: 0,
    ringsCollected: 0,
    ringEventCount: 0,
    roofBounces: 0,
    roofBounceEventCount: 0,
    gantriesVaulted: 0,
    gantryVaultEventCount: 0,
    overdriveT: 0,
    overdriveBlend: 0,
    stuntCallout: null,
    powers: emptyPowers(),
    hoverboardCharges: 0,
    distance: 0,
    altitude: 0,
    airMeter: AIR.max,
    crashed: false,
    crashHumanReason: '',
    invulnerableTimer: 0,
    vehicles: [],
    bolts: [],
    discs: [],
    airCanisters: [],
    powerups: [],
    signs: [],
    rings: [],
    nextId: 1,
    nextRowZ: 0,
    nextFlyZ: 0,
    nextStarshipZ: 0,
    nextBoltZ: 0,
    next2xZ: 0,
    nextAirCanisterZ: AIR_CANISTER.firstZ,
    nextPowerupZ: POWERUP.firstZ,
    nextSignZ: 0,
    nextRingZ: ORBITAL_RING.firstZ,
    nextCarrierZ: 115,
    carrierVariant: 0,
    lastRampVehicleId: -1,
    trafficSpawnCounts: emptySpawnCounts(),
    signOrder: [0, 1, 2, 3, 4, 5, 6],
    signCursor: 0,
    vehiclePool: new Pool<Vehicle>(() => ({ id: 0, type: 'sedan', lane: 0, x: 0, y: 0, z: 0, speed: 0, flying: false, variant: 0, nearMissed: false, flybyPlayed: false, surfed: false })),
    boltPool: new Pool<Bolt>(() => ({ id: 0, lane: 0, x: 0, y: 0, z: 0 }), null, 64),
    _row: [],
    _pb: makeBox(),
    _vb: makeBox(),
  };
  startRun(run, seed);
  return run;
}

export function startRun(run: Run, seed = (Math.random() * 2 ** 31) | 0): void {
  for (const v of run.vehicles) run.vehiclePool.release(v);
  for (const b of run.bolts) run.boltPool.release(b);
  run.vehicles.length = run.bolts.length = run.discs.length = run.airCanisters.length = run.powerups.length = run.signs.length = run.rings.length = 0;
  resetPlayer(run.player);
  const rawSeed = seed >>> 0;
  run.spawner = createSpawner(rawSeed);
  run.powerupRng = makeRng((rawSeed ^ 0x51a7c3) >>> 0);
  run.skyRng = makeRng((rawSeed ^ 0x9e3779b1) >>> 0);
  const r = run.spawner.rng;
  const pr = run.powerupRng;
  const sr = run.skyRng;
  Object.assign(run, {
    worldSeed: rawSeed,
    state: 'running', time: 0, speed: SPEED.start, effectiveSpeed: SPEED.start, accelerating: false, acc: 0, invuln: 0, deathT: 0, deathBy: null,
    distPoints: 0, eventPoints: 0, bigAirPoints: 0, score: 0, multiplier: 1, multiplierT: 0, bestCombo: 1,
    boltsCollected: 0, barrelRollsCount: 0, hops: 0, flights: 0, laneChanges: 0,
    bigAirBanner: null, rollBanner: null, powerupBanner: null, milestoneBanner: null, starshipWarning: null, airRefillBanner: null, nextMilestoneDist: 500,
    lastBigAirSeconds: 0, nearMissFlash: 0,
    nearMissCount: 0, nearMissStreak: 0, nearMissStreakT: 0, nearMissPan: 0,
    landEventCount: 0, hoverboardBreakCount: 0, powerupEventCount: 0, airRefillEventCount: 0,
    airRefillsCollected: 0, starshipsSurfed: 0, starshipSurfActive: false, starshipSurfFlash: 0, draftActive: false, draftBlend: 0, maxAltitude: 0,
    ringsCollected: 0, ringEventCount: 0, roofBounces: 0, roofBounceEventCount: 0, gantriesVaulted: 0, gantryVaultEventCount: 0,
    overdriveT: 0, overdriveBlend: 0, stuntCallout: null,
    powers: emptyPowers(), hoverboardCharges: 0,
    distance: 0, altitude: 0, airMeter: AIR.max, crashed: false, crashHumanReason: '', invulnerableTimer: 0,
    nextRowZ: 108 + Math.floor(r() * 44),
    nextFlyZ: 175 + Math.floor(sr() * 95),
    nextStarshipZ: 242 + Math.floor(sr() * 68),
    nextBoltZ: 28 + Math.floor(r() * 54),
    next2xZ: 340 + Math.floor(r() * 210),
    nextAirCanisterZ: AIR_CANISTER.firstZ - 15 + Math.floor(pr() * 85),
    nextPowerupZ: POWERUP.firstZ + Math.floor(pr() * 120),
    nextSignZ: 140 + Math.floor(r() * 20),
    nextRingZ: ORBITAL_RING.firstZ + Math.floor(sr() * 65),
    nextCarrierZ: 118 + Math.floor(r() * 112),
    carrierVariant: 0,
    lastRampVehicleId: -1,
    trafficSpawnCounts: emptySpawnCounts(),
    signCursor: 0,
  });
  // Shuffle highway sign order cleanly each run (all seven appear before any repeats).
  const o = run.signOrder;
  for (let i = o.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [o[i], o[j]] = [o[j], o[i]];
  }
  // Randomize early outer-lane vehicles (never center lane so straight-line launches stay fair).
  const outerLanes = [0, 1, 3, 4];
  for (let i = outerLanes.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [outerLanes[i], outerLanes[j]] = [outerLanes[j], outerLanes[i]];
  }
  const openerTypes: readonly GroundType[] = ['sedan', 'pickup', 'van', 'taxi', 'box_truck'];
  const z1 = 36 + r() * 28;
  const z2 = 72 + r() * 30;
  spawnVehicle(run, openerTypes[Math.floor(r() * openerTypes.length)], outerLanes[0], z1, 0, false);
  spawnVehicle(run, openerTypes[Math.floor(r() * openerTypes.length)], outerLanes[1], z2, 0, false);
  fill(run);
}

// ---------- input actions (applied immediately, also used by the touch buttons) ----------

export function actLane(run: Run, dir: -1 | 1): boolean {
  if (run.state !== 'running') return false;
  if (!changeLane(run.player, dir)) return false;
  run.laneChanges++;
  run.hooks.lane?.(dir);
  return true;
}

export function actRoll(run: Run, dir: -1 | 1, steerWithRoll = false): boolean {
  if (run.state !== 'running') return false;
  if (!barrelRoll(run.player, dir)) return false;
  if (steerWithRoll && changeLane(run.player, dir)) {
    run.laneChanges++;
    run.hooks.lane?.(dir);
  }
  run.barrelRollsCount++;
  const pts = SCORE.perRoll * run.multiplier;
  run.eventPoints += pts;
  run.rollBanner = { points: pts, timer: 1.25 };
  if (run.player.y >= STUNT_REWARDS.skyRollMinY) {
    run.player.air = Math.min(AIR.max, run.player.air + STUNT_REWARDS.skyRollAir);
    run.airMeter = run.player.air;
    run.stuntCallout = {
      kind: 'sky_roll',
      label: 'SKY ROLL',
      detail: `+${STUNT_REWARDS.skyRollAir} AIR`,
      timer: 1.4,
    };
  }
  refreshScore(run);
  run.hooks.roll();
  return true;
}

export function actHop(run: Run): boolean {
  if (run.state !== 'running') return false;
  const isSuper = run.powers.sneakers > 0;
  if (!hop(run.player, isSuper)) return false;
  run.hops++;
  if (isSuper) (run.hooks.superJump ?? run.hooks.hop)();
  else run.hooks.hop();
  return true;
}

/** Subway-Surfers-style downward flick while airborne: latches a fast-fall slam until touchdown. */
export function actFastFall(run: Run): boolean {
  if (run.state !== 'running' || run.player.grounded) return false;
  const p = run.player;
  p.fastFall = true;
  p.diving = true;
  p.thrusting = false;
  p.vy = Math.min(p.vy, -PHYS.diveFall);
  return true;
}

export function activateHoverboard(run: Run): boolean {
  if (run.state !== 'running') return false;
  if (run.powers.hoverboard > 0 || run.hoverboardCharges <= 0) return false;
  run.hoverboardCharges--;
  run.powers.hoverboard = POWERUP.hoverboardSeconds;
  run.powerupEventCount++;
  run.powerupBanner = {
    kind: 'hoverboard',
    title: 'HOVERBOARD DEPLOYED',
    subtitle: 'CRASH SHIELD ACTIVE',
    timer: 2.2,
  };
  run.hooks.powerup?.('hoverboard', 'HOVERBOARD DEPLOYED');
  return true;
}

// ---------- spawning ----------

function spawnVehicle(run: Run, type: VehicleType, lane: number, zRear: number, y: number, flying: boolean): Vehicle {
  const v = run.vehiclePool.acquire();
  v.id = run.nextId++;
  v.type = type;
  v.lane = lane;
  v.x = laneX(lane);
  v.y = y;
  v.z = zRear + VEHICLE[type].d / 2;
  v.speed = type === 'starship' ? FLYING_SPEED * 0.78 : flying ? FLYING_SPEED : TRAFFIC_SPEED;
  v.flying = flying;
  v.variant =
    type === 'car_carrier'
      ? run.carrierVariant++ + (run.worldSeed & 1)
      : Math.floor((flying ? run.skyRng() : run.spawner.rng()) * 8);
  v.nearMissed = false;
  v.flybyPlayed = false;
  v.surfed = false;
  run.trafficSpawnCounts[type] = (run.trafficSpawnCounts[type] ?? 0) + 1;
  run.vehicles.push(v);
  return v;
}

function spawnJetpackBolts(run: Run): void {
  let lane = run.player.lane;
  const startZ = run.player.dist + 24;
  for (let i = 0; i < 26; i++) {
    if (i > 0 && i % 6 === 0) {
      const dir = run.powerupRng() < 0.5 ? -1 : 1;
      lane = Math.max(0, Math.min(LANE_COUNT - 1, lane + dir));
    }
    const b = run.boltPool.acquire();
    b.id = run.nextId++;
    b.lane = lane;
    b.x = laneX(lane);
    b.y = POWERUP.jetpackAltitude + 0.3;
    b.z = startZ + i * BOLT_SPACING;
    b.followVehicleId = undefined;
    b.followOffsetY = undefined;
    b.followOffsetZ = undefined;
    run.bolts.push(b);
  }
}

export function applyPowerup(run: Run, kind: PowerupKind): void {
  run.powerupEventCount++;
  if (kind === 'jetpack') {
    run.powers.jetpack = POWERUP.jetpackSeconds;
    spawnJetpackBolts(run);
    run.powerupBanner = { kind: 'jetpack', title: 'JETPACK', subtitle: 'SKY COIN RUSH', timer: 2.4 };
    run.hooks.powerup?.('jetpack', 'JETPACK');
    return;
  }
  if (kind === 'sneakers') {
    run.powers.sneakers = POWERUP.sneakersSeconds;
    run.powerupBanner = { kind: 'sneakers', title: 'SUPER SNEAKERS', subtitle: 'MEGA HOP', timer: 2.2 };
    run.hooks.powerup?.('sneakers', 'SUPER SNEAKERS');
    return;
  }
  if (kind === 'magnet') {
    run.powers.magnet = POWERUP.magnetSeconds;
    run.powerupBanner = { kind: 'magnet', title: 'COIN MAGNET', subtitle: 'ALL-LANE PULL', timer: 2.2 };
    run.hooks.powerup?.('magnet', 'COIN MAGNET');
    return;
  }
  if (kind === 'hoverboard') {
    if (run.powers.hoverboard <= 0) {
      run.powers.hoverboard = POWERUP.hoverboardSeconds;
      run.powerupBanner = { kind: 'hoverboard', title: 'HOVERBOARD', subtitle: 'CRASH SHIELD', timer: 2.2 };
    } else {
      run.powers.hoverboard = POWERUP.hoverboardSeconds;
      run.hoverboardCharges = Math.min(POWERUP.hoverboardMaxCharges, run.hoverboardCharges + 1);
      run.powerupBanner = { kind: 'hoverboard', title: 'HOVERBOARD', subtitle: '+1 RESERVE CHARGE', timer: 2.2 };
    }
    run.hooks.powerup?.('hoverboard', 'HOVERBOARD');
    return;
  }

  // Mystery box: rolls bonus points or one of the four active powerups.
  const roll = run.powerupRng();
  if (roll < 0.28) {
    const pts = POWERUP.mysteryBonusPoints * run.multiplier;
    run.eventPoints += pts;
    refreshScore(run);
    run.powerupBanner = { kind: 'mystery', title: 'MYSTERY BOX', subtitle: `+${pts} PTS`, timer: 2.4 };
  } else if (roll < 0.46) {
    run.powers.jetpack = POWERUP.jetpackSeconds;
    spawnJetpackBolts(run);
    run.powerupBanner = { kind: 'mystery', title: 'MYSTERY BOX', subtitle: 'JETPACK!', timer: 2.4 };
  } else if (roll < 0.64) {
    run.powers.sneakers = POWERUP.sneakersSeconds;
    run.powerupBanner = { kind: 'mystery', title: 'MYSTERY BOX', subtitle: 'SUPER SNEAKERS!', timer: 2.4 };
  } else if (roll < 0.82) {
    run.powers.magnet = POWERUP.magnetSeconds;
    run.powerupBanner = { kind: 'mystery', title: 'MYSTERY BOX', subtitle: 'COIN MAGNET!', timer: 2.4 };
  } else {
    if (run.powers.hoverboard <= 0) run.powers.hoverboard = POWERUP.hoverboardSeconds;
    else run.hoverboardCharges = Math.min(POWERUP.hoverboardMaxCharges, run.hoverboardCharges + 1);
    run.powerupBanner = { kind: 'mystery', title: 'MYSTERY BOX', subtitle: 'HOVERBOARD!', timer: 2.4 };
  }
  run.hooks.powerup?.('mystery', run.powerupBanner.subtitle);
}

function isLaneClearForPickup(run: Run, lane: number, pickupZ: number): boolean {
  const eta = Math.max(0, (pickupZ - 20 - run.player.dist) / Math.max(22, run.effectiveSpeed));
  const travel = TRAFFIC_SPEED * eta;
  const minZ = pickupZ - 14;
  const maxZ = pickupZ + 34;
  for (const v of run.vehicles) {
    if (v.flying || v.lane !== lane) continue;
    const halfD = VEHICLE[v.type].d / 2;
    const nowOverlap = v.z + halfD >= minZ && v.z - halfD <= maxZ;
    const projZ = v.z + travel;
    const projOverlap = projZ + halfD >= minZ && projZ - halfD <= maxZ;
    if (nowOverlap || projOverlap) return false;
  }
  return true;
}

function liftPickupOverTraffic(run: Run, item: { lane: number; y: number; z: number }, dt: number): void {
  if (item.y >= 6.0) return;
  let targetY = item.y;
  for (const v of run.vehicles) {
    if (v.flying || v.lane !== item.lane) continue;
    if (v.z >= item.z - 5 && v.z <= item.z + 24) {
      targetY = Math.max(targetY, VEHICLE[v.type].h + 1.25);
    }
  }
  if (item.y < targetY) {
    item.y = Math.min(targetY, item.y + 18 * dt);
  }
}

function fill(run: Run): void {
  const p = run.player;
  const sp = run.spawner;
  const horizon = p.dist + VIEW_AHEAD;

  while (run.nextRowZ < horizon) {
    const slots = generateRow(sp, run.nextRowZ, run._row);
    let hasCarrier = slots.some((s) => s.type === 'car_carrier');
    if (run.nextRowZ >= run.nextCarrierZ) {
      if (!hasCarrier) {
        const upgrade = slots.find((s) => s.lane !== sp.safeLane);
        if (upgrade) {
          upgrade.type = 'car_carrier';
          hasCarrier = true;
        } else {
          const fallbackLane = (sp.safeLane + 2) % LANE_COUNT;
          spawnVehicle(run, 'car_carrier', fallbackLane, run.nextRowZ, 0, false);
          hasCarrier = true;
        }
      }
      const carrierStep = 110 + Math.floor(sp.rng() * 58);
      run.nextCarrierZ += carrierStep;
    } else if (hasCarrier) {
      const carrierStep = 110 + Math.floor(sp.rng() * 58);
      run.nextCarrierZ = Math.max(run.nextCarrierZ, run.nextRowZ + carrierStep);
    }
    for (const s of slots) spawnVehicle(run, s.type, s.lane, run.nextRowZ, 0, false);
    run.nextRowZ += rowGap(sp, run.nextRowZ);
  }

  // Bellyflop Starship high-altitude hazard & surfable dorsal deck: spawns on inner lanes (1..3) so outer lanes stay open.
  while (run.nextFlyZ < 1e8 && run.nextStarshipZ < horizon) {
    const t = density(run.nextStarshipZ);
    const innerLanes = [1, 2, 3];
    const lane = innerLanes[Math.floor(run.skyRng() * innerLanes.length)];
    const nearSign = run.signs.some((s) => Math.abs(s.z - run.nextStarshipZ) < 26);
    const altPool = nearSign ? [13.6, 15.2] : STARSHIP_ALTITUDES;
    const alt = altPool[Math.floor(run.skyRng() * altPool.length)];
    const ship = spawnVehicle(run, 'starship', lane, run.nextStarshipZ, alt, true);
    // Spawn 3 dorsal energy bolts gliding atop the Starship spine to telegraph surfability.
    for (const dz of [-3.2, 0, 3.2]) {
      const b = run.boltPool.acquire();
      b.id = run.nextId++;
      b.lane = lane;
      b.x = ship.x;
      b.y = ship.y + VEHICLE.starship.h + 0.8;
      b.z = ship.z + dz;
      b.followVehicleId = ship.id;
      b.followOffsetY = VEHICLE.starship.h + 0.8;
      b.followOffsetZ = dz;
      run.bolts.push(b);
    }
    // 60% of Starships also carry a pressurized Air Canister refill on the forward dorsal nose!
    if (run.skyRng() < 0.6) {
      run.airCanisters.push({
        id: run.nextId++,
        lane,
        x: ship.x,
        y: ship.y + VEHICLE.starship.h + 0.95,
        z: ship.z + 2.6,
        followVehicleId: ship.id,
        followOffsetY: VEHICLE.starship.h + 0.95,
        followOffsetZ: 2.6,
      });
    }
    run.nextStarshipZ += 155 - 40 * t + run.skyRng() * 65;
  }

  while (run.nextFlyZ < horizon) {
    const t = density(run.nextFlyZ);
    let lane = Math.floor(run.skyRng() * LANE_COUNT);
    const conflictingShip = run.vehicles.find(
      (v) => v.type === 'starship' && Math.abs(v.z - run.nextFlyZ) < 18,
    );
    if (conflictingShip && Math.abs(conflictingShip.lane - lane) <= 1) {
      lane = conflictingShip.lane <= 2 ? 4 : 0;
    }
    const alt = FLYING_ALTITUDES[Math.floor(run.skyRng() * FLYING_ALTITUDES.length)];
    spawnVehicle(run, 'flying_car', lane, run.nextFlyZ, alt, true);
    if (!conflictingShip && t > 0.25 && run.skyRng() < 0.4 + 0.28 * t) {
      const alt2 = FLYING_ALTITUDES[FLYING_ALTITUDES.length - 1];
      let lane2 = Math.floor(run.skyRng() * LANE_COUNT);
      if (lane2 === lane) lane2 = (lane + 1 + Math.floor(run.skyRng() * (LANE_COUNT - 1))) % LANE_COUNT;
      spawnVehicle(run, 'flying_car', lane2, run.nextFlyZ + 1.5, alt2, true);
    }
    run.nextFlyZ += 125 - 45 * t + run.skyRng() * 50;
  }

  while (run.nextBoltZ < horizon) {
    const n = boltLineLength(sp);
    const lane =
      run.bolts.length === 0 && run.nextBoltZ < 95
        ? Math.floor(sp.rng() * LANE_COUNT)
        : sp.rng() < 0.6
          ? sp.safeLane
          : Math.floor(sp.rng() * LANE_COUNT);
    for (let i = 0; i < n; i++) {
      const b = run.boltPool.acquire();
      b.id = run.nextId++;
      b.lane = lane;
      b.x = laneX(lane);
      b.y = BOLT_Y;
      b.z = run.nextBoltZ + i * BOLT_SPACING;
      b.followVehicleId = undefined;
      b.followOffsetY = undefined;
      b.followOffsetZ = undefined;
      run.bolts.push(b);
    }
    run.nextBoltZ += n * BOLT_SPACING + 35 + sp.rng() * 55;
  }

  // Cold-gas Air Canister refills: guarded by nextRowZ < 1e8 so emptyRun() stays obstacle/pickup free.
  while (run.nextRowZ < 1e8 && run.nextAirCanisterZ < horizon) {
    const allowed = run.laneChanges === 0 ? [0, 1, 3, 4] : [0, 1, 2, 3, 4];
    const inSky = run.powerupRng() < 0.35;
    if (inSky) {
      const y = 12.2 + run.powerupRng() * 4.0;
      const lane = allowed[Math.floor(run.powerupRng() * allowed.length)];
      run.airCanisters.push({
        id: run.nextId++,
        lane,
        x: laneX(lane),
        y,
        z: run.nextAirCanisterZ,
      });
    } else {
      const clear = allowed.filter((l) => isLaneClearForPickup(run, l, run.nextAirCanisterZ));
      const pool = clear.length > 0 ? clear : allowed;
      const lane = pool[Math.floor(run.powerupRng() * pool.length)];
      run.airCanisters.push({
        id: run.nextId++,
        lane,
        x: laneX(lane),
        y: AIR_CANISTER.groundY,
        z: run.nextAirCanisterZ,
      });
    }
    run.nextAirCanisterZ += AIR_CANISTER.minGap + run.powerupRng() * (AIR_CANISTER.maxGap - AIR_CANISTER.minGap);
  }

  while (run.next2xZ < horizon) {
    let lane =
      run.next2xZ < 600 && isLaneClearForPickup(run, CENTER_LANE, run.next2xZ)
        ? CENTER_LANE
        : sp.safeLane;
    if (!isLaneClearForPickup(run, lane, run.next2xZ)) {
      const clear = [0, 1, 2, 3, 4].filter((l) => isLaneClearForPickup(run, l, run.next2xZ));
      if (clear.length > 0) {
        lane = clear.sort((a, b) => Math.abs(a - sp.safeLane) - Math.abs(b - sp.safeLane))[0];
      }
    }
    run.discs.push({ id: run.nextId++, lane, x: laneX(lane), y: DISC2X_Y, z: run.next2xZ });
    run.next2xZ += next2xGap(sp);
  }

  while (run.nextPowerupZ < horizon) {
    // Keep center lane free of automatic powerups until the player steers at least once,
    // preserving deterministic straight-line scoring/physics test runs.
    const allowed = run.laneChanges === 0 ? [0, 1, 3, 4] : [0, 1, 2, 3, 4];
    const clear = allowed.filter((l) => isLaneClearForPickup(run, l, run.nextPowerupZ));
    const pool = clear.length > 0 ? clear : allowed;
    const lane = pool[Math.floor(run.powerupRng() * pool.length)];
    const kind = POWERUP_KINDS[Math.floor(run.powerupRng() * POWERUP_KINDS.length)];
    run.powerups.push({
      id: run.nextId++,
      kind,
      lane,
      x: laneX(lane),
      y: POWERUP.y,
      z: run.nextPowerupZ,
    });
    run.nextPowerupZ += POWERUP.minGap + run.powerupRng() * (POWERUP.maxGap - POWERUP.minGap);
  }

  while (run.nextSignZ < horizon) {
    let signZ = run.nextSignZ;
    if (run.vehicles.some((v) => v.type === 'car_carrier' && signZ - v.z >= 18 && signZ - v.z <= 58)) {
      signZ += 42;
      run.nextSignZ = signZ;
    }
    const textIndex = run.signOrder[run.signCursor % SIGN_TEXTS.length];
    let textIndex2 = run.signOrder[(run.signCursor + 1) % SIGN_TEXTS.length];
    if (textIndex2 === textIndex) textIndex2 = (textIndex + 1) % SIGN_TEXTS.length;
    run.signs.push({ id: run.nextId++, z: signZ, textIndex, textIndex2 });
    run.signCursor += 2;
    run.nextSignZ += SIGN_SPACING - 20 + Math.floor(sp.rng() * 50);
  }

  // High-altitude Orbital Boost Rings: guarded by nextRowZ < 1e8 && nextFlyZ < 1e8 so emptyRun() stays clean.
  while (run.nextRowZ < 1e8 && run.nextFlyZ < 1e8 && run.nextRingZ < horizon) {
    const blocked = new Set<number>();
    for (const v of run.vehicles) {
      if (!v.flying || Math.abs(v.z - run.nextRingZ) > 20) continue;
      blocked.add(v.lane);
    }
    const openLanes = [0, 1, 2, 3, 4].filter((l) => !blocked.has(l));
    const pool = openLanes.length > 0 ? openLanes : [0, 1, 2, 3, 4];
    const lane = pool[Math.floor(run.skyRng() * pool.length)];
    const y = ORBITAL_RING.minY + run.skyRng() * (ORBITAL_RING.maxY - ORBITAL_RING.minY);
    run.rings.push({
      id: run.nextId++,
      lane,
      x: laneX(lane),
      y,
      z: run.nextRingZ,
    });
    run.nextRingZ += ORBITAL_RING.minGap + run.skyRng() * (ORBITAL_RING.maxGap - ORBITAL_RING.minGap);
  }
}

function vehicleBox(v: Vehicle, out: Box): Box {
  const s = VEHICLE[v.type];
  out.minX = v.x - s.w / 2;
  out.maxX = v.x + s.w / 2;
  out.minY = v.y;
  out.maxY = v.y + s.h;
  out.minZ = v.z - s.d / 2;
  out.maxZ = v.z + s.d / 2;
  return out;
}

function refreshScore(run: Run): void {
  run.score = Math.floor(run.distPoints + 1e-6) + run.eventPoints;
}

function near(p: Player, x: number, y: number, z: number, r: number): boolean {
  const dx = p.x - x;
  const dy = p.y + 0.6 - y;
  const dz = p.dist - z;
  return dx * dx + dy * dy + dz * dz < r * r;
}

function tryAbsorbCrashWithHoverboard(run: Run): boolean {
  if (run.powers.hoverboard <= 0) return false;
  run.powers.hoverboard = 0;
  run.invuln = Math.max(run.invuln, POWERUP.hoverboardBreakInvuln);
  run.invulnerableTimer = run.invuln;
  const p = run.player;
  for (let i = run.vehicles.length - 1; i >= 0; i--) {
    const v = run.vehicles[i];
    const dz = v.z - p.dist;
    if ((Math.abs(v.x - p.x) < 2.6 && dz > -12 && dz < 52) || Math.abs(dz) < 14) {
      run.vehiclePool.release(v);
      swapRemove(run.vehicles, i);
    }
  }
  run.hoverboardBreakCount++;
  run.powerupBanner = {
    kind: 'hoverboard_break',
    title: 'HOVERBOARD SAVED!',
    subtitle: '2.5S SHIELD',
    timer: 2.2,
  };
  run.hooks.hoverboardBreak?.();
  return true;
}

function die(run: Run, v: Vehicle): void {
  if (tryAbsorbCrashWithHoverboard(run)) return;
  run.state = 'dead';
  run.crashed = true;
  run.deathT = 0;
  run.deathBy = v;
  run.deathFrom.y = run.player.y;
  run.deathFrom.dist = run.player.dist;
  run.player.thrusting = false;
  run.player.ridingStarshipId = -1;
  run.starshipSurfActive = false;
  run.draftActive = false;
  run.draftBlend = 0;
  run.crashHumanReason = `Collided with ${VEHICLE[v.type].name}!`;
  run.hooks.crash(v);
}

function dieFromSign(run: Run): void {
  if (tryAbsorbCrashWithHoverboard(run)) return;
  run.state = 'dead';
  run.crashed = true;
  run.deathT = 0;
  run.deathBy = null;
  run.deathFrom.y = run.player.y;
  run.deathFrom.dist = run.player.dist;
  run.player.thrusting = false;
  run.player.ridingStarshipId = -1;
  run.starshipSurfActive = false;
  run.draftActive = false;
  run.draftBlend = 0;
  run.crashHumanReason = 'Collided with highway sign!';
  run.hooks.crash(null);
}

// ---------- the fixed step ----------

/** Advance the run by exactly one fixed step. */
export function stepRun(run: Run, dt: number, input: RunInput): void {
  const p = run.player;

  if (run.state === 'dead') {
    // Tumble onto the vehicle that was hit: rise onto its roof, spin, settle.
    run.deathT += dt;
    const v = run.deathBy;
    const k = Math.min(1, run.deathT / 0.75);
    const top = v ? v.y + VEHICLE[v.type].h : 0;
    const arc = Math.sin(k * Math.PI) * 1.6;
    p.y = run.deathFrom.y + (top - run.deathFrom.y) * k + arc;
    if (v) p.dist = run.deathFrom.dist + (v.z - run.deathFrom.dist) * 0.5 * k;
    p.rollAngle = k * Math.PI * 1.25 * (p.rollDir || 1);
    run.speed *= Math.exp(-5 * dt);
    run.effectiveSpeed = run.speed;
    return;
  }

  run.time += dt;
  run.accelerating = Boolean(input.accelerate);
  p.accelerating = Boolean(input.accelerate);

  // Tick active powerups
  const powerKinds = ['jetpack', 'sneakers', 'magnet', 'hoverboard'] as const;
  for (const k of powerKinds) {
    if (run.powers[k] > 0) {
      run.powers[k] = Math.max(0, run.powers[k] - dt);
      if (run.powers[k] === 0) {
        if (k === 'jetpack') {
          p.flown = true;
          run.invuln = Math.max(run.invuln, 1.5);
        }
        run.hooks.powerupEnd?.(k);
      }
    }
  }
  if (run.powerupBanner) {
    run.powerupBanner.timer -= dt;
    if (run.powerupBanner.timer <= 0) run.powerupBanner = null;
  }
  if (run.nearMissFlash > 0) {
    run.nearMissFlash = Math.max(0, run.nearMissFlash - dt);
  }
  if (run.nearMissStreakT > 0) {
    run.nearMissStreakT = Math.max(0, run.nearMissStreakT - dt);
    if (run.nearMissStreakT === 0) run.nearMissStreak = 0;
  }
  if (run.overdriveT > 0) {
    run.overdriveT = Math.max(0, run.overdriveT - dt);
  }
  const overdriveTarget = run.overdriveT > 0 ? 1 : 0;
  const overdriveTau = run.overdriveT > 0 ? 0.12 : 0.35;
  run.overdriveBlend += (overdriveTarget - run.overdriveBlend) * (1 - Math.exp(-dt / overdriveTau));
  if (run.overdriveT === 0 && run.overdriveBlend < 1e-4) run.overdriveBlend = 0;

  const accelRate = input.accelerate ? SPEED.accel * 2.4 : SPEED.accel;
  run.speed = Math.min(SPEED.max, run.speed + accelRate * dt);
  const jetpackOn = run.powers.jetpack > 0;
  const baseSpeed = jetpackOn
    ? Math.max(run.speed * POWERUP.jetpackSpeedMult, 48)
    : run.speed * (1 + (SPEED.boost - 1) * p.boostBlend);
  const speed = jetpackOn
    ? baseSpeed
    : baseSpeed * (1 + 0.06 * run.draftBlend) * (1 + 0.24 * run.overdriveBlend);
  run.effectiveSpeed = speed;

  const wasThrusting = p.thrusting;
  const landedStint = updatePlayer(p, dt, speed, {
    flyHeld: input.flyHeld,
    dive: input.dive,
    accelerate: input.accelerate,
    jetpackActive: jetpackOn,
    sneakersActive: run.powers.sneakers > 0,
  });
  if (p.thrusting && !wasThrusting) run.flights++;
  if (p.bufferedHopTriggered) {
    run.hops++;
    if (run.powers.sneakers > 0) (run.hooks.superJump ?? run.hooks.hop)();
    else run.hooks.hop();
  }
  if (p.lastLandImpact > 3.5) {
    run.landEventCount++;
    run.hooks.land?.(p.lastLandImpact);
  }

  if (landedStint >= SCORE.bigAirMinSeconds) {
    const secs = Math.round(landedStint * 10) / 10;
    const pts = Math.round(landedStint * SCORE.bigAirPerSecond) * run.multiplier;
    run.eventPoints += pts;
    run.bigAirPoints += pts;
    run.lastBigAirSeconds = landedStint;
    run.bigAirBanner = { seconds: secs, points: pts, timer: 2.5 };
    run.hooks.bigAir(secs, pts);
  }
  if (run.bigAirBanner) {
    run.bigAirBanner.timer -= dt;
    if (run.bigAirBanner.timer <= 0) run.bigAirBanner = null;
  }
  if (run.rollBanner) {
    run.rollBanner.timer -= dt;
    if (run.rollBanner.timer <= 0) run.rollBanner = null;
  }
  if (run.milestoneBanner) {
    run.milestoneBanner.timer -= dt;
    if (run.milestoneBanner.timer <= 0) run.milestoneBanner = null;
  }
  if (run.airRefillBanner) {
    run.airRefillBanner.timer -= dt;
    if (run.airRefillBanner.timer <= 0) run.airRefillBanner = null;
  }
  if (run.stuntCallout) {
    run.stuntCallout.timer -= dt;
    if (run.stuntCallout.timer <= 0) run.stuntCallout = null;
  }
  if (run.starshipSurfFlash > 0) {
    run.starshipSurfFlash = Math.max(0, run.starshipSurfFlash - dt);
  }

  run.distPoints += speed * dt * SCORE.perMetre * run.multiplier;
  if (run.multiplierT > 0) {
    run.multiplierT = Math.max(0, run.multiplierT - dt);
    if (run.multiplierT === 0) run.multiplier = 1;
  }
  if (run.invuln > 0) run.invuln = Math.max(0, run.invuln - dt);

  // Moving frames advance with the traffic.
  run.nextRowZ += TRAFFIC_SPEED * dt;
  run.nextCarrierZ += TRAFFIC_SPEED * dt;
  run.nextFlyZ += FLYING_SPEED * dt;
  run.nextStarshipZ += FLYING_SPEED * dt;
  fill(run);

  // Traffic: move, recycle, bellyflop glide & surfing, collide, near-miss whoosh.
  const pb = playerBox(p, run._pb);
  const vb = run._vb;
  let nearestShip: StarshipWarning | null = null;
  let surfedShipFound = false;
  let draftingFound = false;
  const starshipById = new Map<number, Vehicle>();

  for (let i = run.vehicles.length - 1; i >= 0; i--) {
    const v = run.vehicles[i];
    const isRiddenShip = p.ridingStarshipId >= 0 && p.ridingStarshipId === v.id;
    if (isRiddenShip) {
      // Match Starship slipstream speed to player cruise fraction so rooftop rides last ~1.2-1.6 s.
      v.speed = Math.max(v.speed, speed * 0.68);
    }
    v.z += v.speed * dt;
    if (v.z < p.dist - BEHIND) {
      if (isRiddenShip) {
        p.ridingStarshipId = -1;
        p.flown = true;
      }
      run.vehiclePool.release(v);
      swapRemove(run.vehicles, i);
      continue;
    }
    if (v.type === 'starship') {
      const floor = v.y >= STARSHIP_FLOOR ? STARSHIP_FLOOR : 6.4;
      v.y = Math.max(floor, v.y - (isRiddenShip ? 0.14 : 0.28) * dt);
      starshipById.set(v.id, v);
      const rel = v.z - p.dist;
      if (!v.flybyPlayed && Math.abs(rel) < 12) {
        v.flybyPlayed = true;
        const pan = Math.max(-0.9, Math.min(0.9, (v.x - p.x) / 6));
        run.hooks.starshipFlyby?.(pan);
      }
      if (rel >= 12 && rel <= 115 && (p.y > 2.0 || rel < 68)) {
        if (!nearestShip || rel < nearestShip.dist) {
          nearestShip = { lane: v.lane, dist: Math.round(rel), altitude: Number(v.y.toFixed(1)) };
        }
      }
    }

    if (isRiddenShip) {
      const deckY = v.y + VEHICLE.starship.h;
      if (Math.abs(p.x - v.x) > VEHICLE.starship.w * 0.52) {
        p.ridingStarshipId = -1;
        p.grounded = false;
        p.flown = true;
        p.vy = Math.max(p.vy, 3.5);
      } else if (p.dist >= v.z + VEHICLE.starship.d * 0.52) {
        // Automatic nosecone kickflip launch off the forward hull!
        p.ridingStarshipId = -1;
        p.grounded = false;
        p.flown = true;
        p.vy = Math.max(p.vy, 11.8);
        run.overdriveT = Math.max(run.overdriveT, STUNT_REWARDS.starshipLaunchOverdrive);
        run.stuntCallout = {
          kind: 'starship_launch',
          label: 'STARSHIP LAUNCH',
          detail: 'OVERDRIVE',
          timer: 1.6,
        };
        run.hooks.ramp?.();
      } else {
        surfedShipFound = true;
        p.y = deckY;
        p.vy = 0;
        p.grounded = false;
        p.flown = true;
        p.fastFall = false;
        p.diving = false;
      }
      continue;
    }

    if (!v.flying && p.grounded && p.y < 1.0 && !jetpackOn && Math.abs(v.x - p.x) < 1.35) {
      const gap = v.z - VEHICLE[v.type].d / 2 - (p.dist + PLAYER.depth / 2);
      if (gap >= 1.5 && gap <= 16.0) {
        draftingFound = true;
      }
    }

    if (jetpackOn || run.invuln > 0 || Math.abs(v.z - p.dist) > 10) continue;

    // Usable Car Carrier rear chevron launch ramp: drive onto the open ramp deck to vault cleanly over the front tractor cab.
    if (v.type === 'car_carrier') {
      const vbRear = v.z - VEHICLE.car_carrier.d / 2;
      if (
        Math.abs(p.x - v.x) <= VEHICLE.car_carrier.w / 2 + 0.35 &&
        pb.maxZ >= vbRear - 1.0 &&
        p.dist <= vbRear + 7.5 &&
        p.y <= VEHICLE.car_carrier.h + 0.5
      ) {
        const rampU = Math.max(0, Math.min(1, (pb.maxZ - (vbRear - 1.0)) / 5.2));
        const rampY = rampU * 3.55;
        if (p.y <= rampY + 1.35 || run.lastRampVehicleId === v.id) {
          p.y = Math.max(p.y, rampY);
          p.grounded = false;
          p.flown = true;
          p.fastFall = false;
          p.diving = false;
          if (rampU >= 0.14) {
            p.vy = Math.max(p.vy, 20.5);
            if (run.lastRampVehicleId !== v.id) {
              run.lastRampVehicleId = v.id;
              run.hooks.ramp?.();
            }
          } else {
            p.vy = Math.max(p.vy, 10.4);
          }
          continue;
        }
      }
    }

    if (run.lastRampVehicleId === v.id && p.y >= 1.8) continue;

    if (overlaps(pb, vehicleBox(v, vb))) {
      // Landing on the upper stainless dorsal deck of a bellyflopped Starship engages Starship Surfing!
      if (
        v.type === 'starship' &&
        !p.grounded &&
        p.y >= v.y + VEHICLE.starship.h * 0.45 &&
        p.vy <= 8
      ) {
        p.ridingStarshipId = v.id;
        p.y = v.y + VEHICLE.starship.h;
        p.vy = 0;
        p.grounded = false;
        p.flown = true;
        p.fastFall = false;
        p.diving = false;
        surfedShipFound = true;
        run.starshipSurfFlash = 0.65;
        if (!v.surfed) {
          v.surfed = true;
          run.starshipsSurfed++;
        }
        run.hooks.starshipLand?.();
        continue;
      }
      // Descending or airborne onto any ground vehicle's hood/roof bounces cleanly so you can jump from car to car.
      const roofY = v.y + VEHICLE[v.type].h;
      if (
        !v.flying &&
        !p.grounded &&
        (p.y >= Math.min(roofY * 0.52, 0.95) || (p.flown && p.y >= 0.45))
      ) {
        p.y = Math.max(p.y, roofY + 0.05);
        p.vy = Math.max(10.5, Math.abs(p.vy) * 0.65);
        p.grounded = false;
        p.fastFall = false;
        p.diving = false;
        p.air = Math.min(AIR.max, p.air + STUNT_REWARDS.roofBounceAir);
        run.airMeter = p.air;
        run.roofBounces++;
        run.roofBounceEventCount++;
        run.stuntCallout = {
          kind: 'roof_bounce',
          label: 'ROOF BOUNCE',
          detail: `+${STUNT_REWARDS.roofBounceAir} AIR`,
          timer: 1.4,
        };
        run.hooks.hop();
        run.hooks.roofBounce?.();
        continue;
      }
      die(run, v);
      break;
    }

    // Adjacent close pass triggers stereo doppler near-miss sound, slipstream AIR refill, & streak (no score change).
    if (
      !v.nearMissed &&
      Math.abs(v.z - p.dist) < 2.2 &&
      Math.abs(v.x - p.x) > 1.2 &&
      Math.abs(v.x - p.x) < LANE_WIDTH + 0.45 &&
      Math.abs(p.y - v.y) < 2.4
    ) {
      v.nearMissed = true;
      run.nearMissFlash = 0.55;
      run.nearMissCount++;
      run.nearMissStreak = run.nearMissStreakT > 0 ? run.nearMissStreak + 1 : 1;
      run.nearMissStreakT = 4.5;
      run.nearMissPan = v.x > p.x ? 1 : -1;
      p.air = Math.min(AIR.max, p.air + 8);
      run.airMeter = p.air;
      run.hooks.nearMiss?.(v.x > p.x ? 0.85 : -0.85);
    }
  }
  if (p.ridingStarshipId >= 0 && !surfedShipFound && !starshipById.has(p.ridingStarshipId)) {
    p.ridingStarshipId = -1;
  }
  run.starshipSurfActive = p.ridingStarshipId >= 0;
  run.starshipWarning = run.state === 'running' ? nearestShip : null;
  run.draftActive = run.state === 'running' && draftingFound;
  const draftTarget = run.draftActive ? 1 : 0;
  run.draftBlend += (draftTarget - run.draftBlend) * Math.min(1, 5 * dt);
  if (run.draftActive) {
    p.air = Math.min(AIR.max, p.air + 5.5 * dt);
    run.airMeter = p.air;
  }

  // Bolts: follow Starship spine (if attached), magnet pull, pickup, recycle, and drop ground bolts that traffic has driven over.
  const magnetOn = run.powers.magnet > 0;
  for (let i = run.bolts.length - 1; i >= 0; i--) {
    const b = run.bolts[i];
    if (b.followVehicleId !== undefined) {
      const host = starshipById.get(b.followVehicleId);
      if (host) {
        b.x = host.x;
        b.y = host.y + (b.followOffsetY ?? VEHICLE.starship.h + 0.8);
        b.z = host.z + (b.followOffsetZ ?? 0);
      } else {
        b.followVehicleId = undefined;
      }
    }
    if (magnetOn) {
      const dx = p.x - b.x;
      const dy = p.y + 0.7 - b.y;
      const dz = p.dist - b.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > 1e-6 && distSq < POWERUP.magnetRange * POWERUP.magnetRange) {
        b.followVehicleId = undefined;
        const d = Math.sqrt(distSq);
        const pull = Math.min(d, POWERUP.magnetPullSpeed * dt);
        b.x += (dx / d) * pull;
        b.y += (dy / d) * pull;
        b.z += (dz / d) * pull;
      }
    }
    let gone = b.z < p.dist - BEHIND;
    if (!gone && run.state === 'running' && near(p, b.x, b.y, b.z, BOLT_RADIUS)) {
      run.boltsCollected++;
      run.eventPoints += SCORE.perBolt * run.multiplier;
      run.hooks.bolt();
      gone = true;
    }
    if (!gone && b.y < 3.5 && !magnetOn) {
      for (const v of run.vehicles) {
        if (!v.flying && v.lane === b.lane && Math.abs(v.z - b.z) < VEHICLE[v.type].d / 2 + 0.8) {
          gone = true;
          break;
        }
      }
    }
    if (gone) {
      b.followVehicleId = undefined;
      b.followOffsetY = undefined;
      b.followOffsetZ = undefined;
      run.boltPool.release(b);
      swapRemove(run.bolts, i);
    }
  }

  // Cold-gas Air Canister refills (+40 AIR, no score mutation).
  for (let i = run.airCanisters.length - 1; i >= 0; i--) {
    const c = run.airCanisters[i];
    if (c.followVehicleId !== undefined) {
      const host = starshipById.get(c.followVehicleId);
      if (host) {
        c.x = host.x;
        c.y = host.y + (c.followOffsetY ?? VEHICLE.starship.h + 0.95);
        c.z = host.z + (c.followOffsetZ ?? 2.6);
      } else {
        c.followVehicleId = undefined;
      }
    }
    if (magnetOn) {
      const dx = p.x - c.x;
      const dy = p.y + 0.7 - c.y;
      const dz = p.dist - c.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > 1e-6 && distSq < POWERUP.magnetRange * POWERUP.magnetRange) {
        c.followVehicleId = undefined;
        const d = Math.sqrt(distSq);
        const pull = Math.min(d, POWERUP.magnetPullSpeed * dt);
        c.x += (dx / d) * pull;
        c.y += (dy / d) * pull;
        c.z += (dz / d) * pull;
      }
    }
    if (c.followVehicleId === undefined && !magnetOn) {
      liftPickupOverTraffic(run, c, dt);
    }
    const behind = c.z < p.dist - BEHIND;
    const got = !behind && run.state === 'running' && near(p, c.x, c.y, c.z, AIR_CANISTER.radius);
    if (got) {
      p.air = Math.min(AIR.max, p.air + AIR_CANISTER.refill);
      run.airMeter = p.air;
      run.airRefillsCollected++;
      run.airRefillEventCount++;
      run.airRefillBanner = { amount: AIR_CANISTER.refill, timer: 1.6 };
      run.hooks.airRefill?.(AIR_CANISTER.refill);
    }
    if (behind || got) swapRemove(run.airCanisters, i);
  }

  // 2x discs.
  for (let i = run.discs.length - 1; i >= 0; i--) {
    const d = run.discs[i];
    liftPickupOverTraffic(run, d, dt);
    const behind = d.z < p.dist - BEHIND;
    const got =
      !behind &&
      run.state === 'running' &&
      Math.abs(p.x - d.x) <= 1.85 &&
      Math.abs(p.dist - d.z) <= DISC2X_RADIUS &&
      p.y <= d.y + 4.2 &&
      p.y + PLAYER.height >= d.y - 1.8;
    if (got) {
      run.multiplier = 2;
      run.multiplierT = MULTIPLIER_2X_SECONDS;
      run.bestCombo = Math.max(run.bestCombo, 2);
      run.hooks.disc();
    }
    if (behind || got) swapRemove(run.discs, i);
  }

  // Subway-Surfers powerup pickups.
  for (let i = run.powerups.length - 1; i >= 0; i--) {
    const pu = run.powerups[i];
    liftPickupOverTraffic(run, pu, dt);
    const behind = pu.z < p.dist - BEHIND;
    const got = !behind && run.state === 'running' && near(p, pu.x, pu.y, pu.z, POWERUP.radius);
    if (got) {
      applyPowerup(run, pu.kind);
    }
    if (behind || got) swapRemove(run.powerups, i);
  }

  // High-altitude Orbital Boost Rings (+30 AIR, +120 pts * multiplier, Overdrive surge).
  for (let i = run.rings.length - 1; i >= 0; i--) {
    const ring = run.rings[i];
    const behind = ring.z < p.dist - BEHIND;
    const got = !behind && run.state === 'running' && near(p, ring.x, ring.y, ring.z, ORBITAL_RING.radius);
    if (got) {
      p.air = Math.min(AIR.max, p.air + ORBITAL_RING.airRefill);
      run.airMeter = p.air;
      run.overdriveT = Math.max(run.overdriveT, ORBITAL_RING.overdriveSeconds);
      const pts = ORBITAL_RING.points * run.multiplier;
      run.eventPoints += pts;
      run.ringsCollected++;
      run.ringEventCount++;
      run.stuntCallout = {
        kind: 'ring',
        label: 'ORBITAL GATE',
        detail: `+${ORBITAL_RING.airRefill} AIR \u00b7 +${pts}`,
        timer: 1.8,
      };
      run.hooks.ring?.(pts);
    }
    if (behind || got) swapRemove(run.rings, i);
  }

  // Overhead highway signs: solid physical gantry panels & upper truss (SIGN_GANTRY), plus Gantry Vault stunts above.
  for (let i = run.signs.length - 1; i >= 0; i--) {
    const s = run.signs[i];
    if (s.z < p.dist - BEHIND) {
      swapRemove(run.signs, i);
      continue;
    }
    if (!jetpackOn && run.state === 'running') {
      const dz = Math.abs(s.z - p.dist);
      let hitSign = false;
      if (run.invuln === 0 && dz <= 1.25) {
        const hitsLeftPanel =
          pb.maxX > SIGN_GANTRY.leftMinX &&
          pb.minX < SIGN_GANTRY.leftMaxX &&
          pb.maxY > SIGN_GANTRY.panelBottomY &&
          pb.minY < SIGN_GANTRY.panelTopY;
        const hitsRightPanel =
          pb.maxX > SIGN_GANTRY.rightMinX &&
          pb.minX < SIGN_GANTRY.rightMaxX &&
          pb.maxY > SIGN_GANTRY.panelBottomY &&
          pb.minY < SIGN_GANTRY.panelTopY;
        const hitsTruss =
          pb.maxX > -SIGN_GANTRY.trussHalfX &&
          pb.minX < SIGN_GANTRY.trussHalfX &&
          pb.maxY > SIGN_GANTRY.trussBottomY &&
          pb.minY < SIGN_GANTRY.trussTopY;
        if (hitsLeftPanel || hitsRightPanel || hitsTruss) {
          hitSign = true;
          dieFromSign(run);
          if (run.state !== 'running') break;
        }
      }
      if (!hitSign && !s.vaulted && dz <= 1.8 && p.y >= SIGN_GANTRY.trussTopY - 0.15) {
        s.vaulted = true;
        p.air = Math.min(AIR.max, p.air + STUNT_REWARDS.gantryVaultAir);
        run.airMeter = p.air;
        run.gantriesVaulted++;
        run.gantryVaultEventCount++;
        run.stuntCallout = {
          kind: 'gantry_vault',
          label: 'GANTRY VAULT',
          detail: `+${STUNT_REWARDS.gantryVaultAir} AIR`,
          timer: 1.5,
        };
        run.hooks.gantryVault?.();
      }
    }
  }

  while (run.state === 'running' && p.dist >= run.nextMilestoneDist) {
    const idx = Math.min(MILESTONE_LABELS.length - 1, Math.floor(run.nextMilestoneDist / 500) - 1);
    const label = MILESTONE_LABELS[Math.max(0, idx)];
    run.milestoneBanner = { label, dist: run.nextMilestoneDist, timer: 2.3 };
    run.hooks.milestone?.(run.nextMilestoneDist, label);
    run.nextMilestoneDist += 500;
  }

  refreshScore(run);
  run.distance = p.dist;
  run.altitude = p.y;
  run.maxAltitude = Math.max(run.maxAltitude, p.y);
  run.airMeter = p.air;
  run.invulnerableTimer = run.invuln;
}

/** Frame entry point: apply one-shot triggers, then run fixed steps for the elapsed time. */
export function advanceRun(run: Run, frameDt: number, input: RunInput): void {
  if (input.steerLeftTrigger) actLane(run, -1);
  if (input.steerRightTrigger) actLane(run, 1);
  if (input.rollLeftTrigger) actRoll(run, -1, true);
  if (input.rollRightTrigger) actRoll(run, 1, true);
  if (input.rollInPlaceTrigger) actRoll(run, run.barrelRollsCount % 2 === 0 ? 1 : -1, false);
  if (input.hopTrigger) actHop(run);
  if (input.fastFallTrigger) actFastFall(run);
  run.acc += Math.min(0.1, Math.max(0, frameDt));
  let n = 0;
  while (run.acc >= FIXED_STEP && n < MAX_STEPS) {
    stepRun(run, FIXED_STEP, input);
    run.acc -= FIXED_STEP;
    n++;
  }
  if (n === MAX_STEPS) run.acc = 0;
}

/**
 * Clear immediate close-range traffic on pause resume and grant 2 s post-pause grace
 * so unpausing right before a hazard never causes an unfair instant crash.
 */
export function clearCloseTrafficOnResume(run: Run): void {
  if (run.state !== 'running') return;
  const p = run.player;
  for (let i = run.vehicles.length - 1; i >= 0; i--) {
    const v = run.vehicles[i];
    if (v.flying) continue;
    const dz = v.z - p.dist;
    if (Math.abs(v.x - p.x) < 2.3 && dz > -12 && dz < 48) {
      run.vehiclePool.release(v);
      swapRemove(run.vehicles, i);
    }
  }
  run.invuln = Math.max(run.invuln, 2.0);
  run.invulnerableTimer = run.invuln;
  run.acc = 0;
}

/**
 * Revive (Slopcards rule, 1 per run): respawn on the ground in a SAFE lane, centred exactly on
 * the lane (never on an edge line), with no traffic on or right around the car, 3 s invulnerable.
 */
export function reviveRun(run: Run): void {
  const p = run.player;
  p.dist = run.deathFrom.dist;
  // Pick the lane with the longest clear stretch ahead, preferring the centre.
  let best = 2;
  let bestClear = -1;
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    let clear = 400;
    for (const v of run.vehicles) {
      if (v.flying || v.lane !== lane) continue;
      const rear = v.z - VEHICLE[v.type].d / 2 - p.dist;
      const front = v.z + VEHICLE[v.type].d / 2 - p.dist;
      if (front < -8) continue;
      clear = Math.min(clear, Math.max(0, rear));
    }
    const score = clear - Math.abs(lane - 2) * 0.5;
    if (score > bestClear) {
      bestClear = score;
      best = lane;
    }
  }
  // Clear anything on or immediately around the respawn point.
  for (let i = run.vehicles.length - 1; i >= 0; i--) {
    const v = run.vehicles[i];
    const dz = v.z - p.dist;
    if ((v.lane === best && dz > -15 && dz < 60) || Math.abs(dz) < 12) {
      run.vehiclePool.release(v);
      swapRemove(run.vehicles, i);
    }
  }
  p.lane = best;
  p.x = laneX(best);
  p.laneFromX = p.x;
  p.laneT = 1;
  p.y = 0;
  p.vy = 0;
  p.grounded = true;
  p.thrusting = false;
  p.flown = false;
  p.fastFall = false;
  p.diving = false;
  p.prevFlyHeld = false;
  p.airStint = 0;
  p.rollT = 0;
  p.rollAngle = 0;
  p.tilt = 0;
  p.suspOffset = 0;
  p.suspVel = 0;
  p.bodyPitch = 0;
  p.bodyPitchVel = 0;
  p.bodyRoll = 0;
  p.bodyRollVel = 0;
  p.steerAngle = 0;
  p.jumpBufferT = 0;
  p.lastLandImpact = 0;
  p.bufferedHopTriggered = false;
  p.ridingStarshipId = -1;
  run.powers = emptyPowers();
  run.powerupBanner = null;
  run.milestoneBanner = null;
  run.starshipWarning = null;
  run.airRefillBanner = null;
  run.starshipSurfActive = false;
  run.starshipSurfFlash = 0;
  run.draftActive = false;
  run.draftBlend = 0;
  run.overdriveT = 0;
  run.overdriveBlend = 0;
  run.stuntCallout = null;
  run.altitude = 0;
  run.state = 'running';
  run.crashed = false;
  run.deathBy = null;
  run.deathT = 0;
  run.crashHumanReason = '';
  run.invuln = REVIVE_INVULN;
  run.invulnerableTimer = REVIVE_INVULN;
  run.lastRampVehicleId = -1;
  run.acc = 0;
}
