// One run of Silver Surfer: player, traffic, bolts, 2x discs, signs, collisions and score.
// Ported from Neon Dash src/logic/run.js (MIT). Pure logic (no Three.js, no DOM).
// The renderer reads this state every frame; it never writes to it.
import {
  AIR, DISC2X_RADIUS, DISC2X_Y, BOLT_RADIUS, BOLT_SPACING, BOLT_Y, FLYING_ALTITUDES, FLYING_SPEED,
  LANE_COUNT, MULTIPLIER_2X_SECONDS, REVIVE_INVULN, SCORE, SIGN_SPACING, SIGN_TEXTS, SPEED,
  TRAFFIC_SPEED, VEHICLE, laneX, type VehicleType,
} from './constants';
import { createPlayer, resetPlayer, updatePlayer, playerBox, changeLane, hop, barrelRoll, type Player } from './player';
import { Pool, swapRemove, makeBox, overlaps, type Box } from './pool';
import { createSpawner, generateRow, rowGap, density, boltLineLength, next2xGap, type Spawner, type RowSlot } from './spawner';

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
  variant: number; // colour variant for flying cars
}
export interface Bolt { id: number; lane: number; x: number; y: number; z: number }
export interface Disc { id: number; lane: number; x: number; y: number; z: number }
export interface Sign { id: number; z: number; textIndex: number }
export interface BigAirBanner { seconds: number; points: number; timer: number }

export interface RunInput {
  steerLeftTrigger: boolean;
  steerRightTrigger: boolean;
  rollLeftTrigger: boolean;
  rollRightTrigger: boolean;
  hopTrigger: boolean;
  flyHeld: boolean;
  accelerate: boolean;
  dive: boolean;
}

export interface RunHooks {
  bolt: () => void;
  disc: () => void;
  roll: () => void;
  hop: () => void;
  crash: (v: Vehicle) => void;
  bigAir: (seconds: number, points: number) => void;
}

const noop = () => {};

export interface Run {
  hooks: RunHooks;
  player: Player;
  spawner: Spawner;
  state: 'running' | 'dead';
  time: number;
  speed: number;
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
  bigAirBanner: BigAirBanner | null;
  lastBigAirSeconds: number;
  // HUD mirrors (kept for the mode component).
  distance: number;
  airMeter: number;
  crashed: boolean;
  crashHumanReason: string;
  invulnerableTimer: number;
  // Entities.
  vehicles: Vehicle[];
  bolts: Bolt[];
  discs: Disc[];
  signs: Sign[];
  nextId: number;
  nextRowZ: number; // moving frame (advances at TRAFFIC_SPEED)
  nextFlyZ: number; // moving frame (advances at FLYING_SPEED)
  nextBoltZ: number;
  next2xZ: number;
  nextSignZ: number;
  signOrder: number[];
  signCursor: number;
  vehiclePool: Pool<Vehicle>;
  boltPool: Pool<Bolt>;
  _row: RowSlot[];
  _pb: Box;
  _vb: Box;
}

export function createRun(hooks: Partial<RunHooks> = {}, seed = (Math.random() * 2 ** 31) | 0): Run {
  const run: Run = {
    hooks: { bolt: noop, disc: noop, roll: noop, hop: noop, crash: noop, bigAir: noop, ...hooks },
    player: createPlayer(),
    spawner: createSpawner(seed),
    state: 'running',
    time: 0,
    speed: SPEED.start,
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
    bigAirBanner: null,
    lastBigAirSeconds: 0,
    distance: 0,
    airMeter: AIR.max,
    crashed: false,
    crashHumanReason: '',
    invulnerableTimer: 0,
    vehicles: [],
    bolts: [],
    discs: [],
    signs: [],
    nextId: 1,
    nextRowZ: 0,
    nextFlyZ: 0,
    nextBoltZ: 0,
    next2xZ: 0,
    nextSignZ: 0,
    signOrder: [0, 1, 2, 3, 4, 5],
    signCursor: 0,
    vehiclePool: new Pool<Vehicle>(() => ({ id: 0, type: 'sedan', lane: 0, x: 0, y: 0, z: 0, speed: 0, flying: false, variant: 0 })),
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
  run.vehicles.length = run.bolts.length = run.discs.length = run.signs.length = 0;
  resetPlayer(run.player);
  run.spawner = createSpawner(seed);
  Object.assign(run, {
    state: 'running', time: 0, speed: SPEED.start, acc: 0, invuln: 0, deathT: 0, deathBy: null,
    distPoints: 0, eventPoints: 0, bigAirPoints: 0, score: 0, multiplier: 1, multiplierT: 0, bestCombo: 1,
    boltsCollected: 0, barrelRollsCount: 0, hops: 0, flights: 0, bigAirBanner: null, lastBigAirSeconds: 0,
    distance: 0, airMeter: AIR.max, crashed: false, crashHumanReason: '', invulnerableTimer: 0,
    nextRowZ: 110, nextFlyZ: 300, nextBoltZ: 45, next2xZ: next2xGap(run.spawner), nextSignZ: 150, signCursor: 0,
  });
  // Shuffle the sign order (all six appear before any repeats).
  const r = run.spawner.rng;
  const o = run.signOrder;
  for (let i = o.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [o[i], o[j]] = [o[j], o[i]];
  }
  fill(run);
}

// ---------- input actions (applied immediately, also used by the touch buttons) ----------

export function actLane(run: Run, dir: -1 | 1): boolean {
  if (run.state !== 'running') return false;
  return changeLane(run.player, dir);
}

export function actRoll(run: Run, dir: -1 | 1): boolean {
  if (run.state !== 'running') return false;
  if (!barrelRoll(run.player, dir)) return false;
  run.barrelRollsCount++;
  run.eventPoints += SCORE.perRoll * run.multiplier;
  refreshScore(run);
  run.hooks.roll();
  return true;
}

export function actHop(run: Run): boolean {
  if (run.state !== 'running') return false;
  if (!hop(run.player)) return false;
  run.hops++;
  run.hooks.hop();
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
  v.speed = flying ? FLYING_SPEED : TRAFFIC_SPEED;
  v.flying = flying;
  v.variant = Math.floor(run.spawner.rng() * 3);
  run.vehicles.push(v);
  return v;
}

function fill(run: Run): void {
  const p = run.player;
  const sp = run.spawner;
  const horizon = p.dist + VIEW_AHEAD;

  while (run.nextRowZ < horizon) {
    for (const s of generateRow(sp, run.nextRowZ, run._row)) spawnVehicle(run, s.type, s.lane, run.nextRowZ, 0, false);
    run.nextRowZ += rowGap(sp, run.nextRowZ);
  }

  while (run.nextFlyZ < horizon) {
    const lane = Math.floor(sp.rng() * LANE_COUNT);
    const alt = FLYING_ALTITUDES[Math.floor(sp.rng() * FLYING_ALTITUDES.length)];
    spawnVehicle(run, 'flying_car', lane, run.nextFlyZ, alt, true);
    const t = density(run.nextFlyZ);
    run.nextFlyZ += 150 - 80 * t + sp.rng() * 60;
  }

  while (run.nextBoltZ < horizon) {
    const n = boltLineLength(sp);
    const lane = sp.rng() < 0.6 ? sp.safeLane : Math.floor(sp.rng() * LANE_COUNT);
    for (let i = 0; i < n; i++) {
      const b = run.boltPool.acquire();
      b.id = run.nextId++;
      b.lane = lane;
      b.x = laneX(lane);
      b.y = BOLT_Y;
      b.z = run.nextBoltZ + i * BOLT_SPACING;
      run.bolts.push(b);
    }
    run.nextBoltZ += n * BOLT_SPACING + 35 + sp.rng() * 55;
  }

  while (run.next2xZ < horizon) {
    const lane = Math.floor(sp.rng() * LANE_COUNT);
    run.discs.push({ id: run.nextId++, lane, x: laneX(lane), y: DISC2X_Y, z: run.next2xZ });
    run.next2xZ += next2xGap(sp);
  }

  while (run.nextSignZ < horizon) {
    run.signs.push({ id: run.nextId++, z: run.nextSignZ, textIndex: run.signOrder[run.signCursor % SIGN_TEXTS.length] });
    run.signCursor++;
    run.nextSignZ += SIGN_SPACING;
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

function die(run: Run, v: Vehicle): void {
  run.state = 'dead';
  run.crashed = true;
  run.deathT = 0;
  run.deathBy = v;
  run.deathFrom.y = run.player.y;
  run.deathFrom.dist = run.player.dist;
  run.player.thrusting = false;
  run.crashHumanReason = `Collided with ${VEHICLE[v.type].name}!`;
  run.hooks.crash(v);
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
    return;
  }

  run.time += dt;
  run.speed = Math.min(SPEED.max, SPEED.start + SPEED.accel * run.time);
  const speed = run.speed * (input.accelerate ? SPEED.boost : 1);

  const wasThrusting = p.thrusting;
  const landedStint = updatePlayer(p, dt, speed, input);
  if (p.thrusting && !wasThrusting) run.flights++;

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

  run.distPoints += speed * dt * SCORE.perMetre * run.multiplier;
  if (run.multiplierT > 0) {
    run.multiplierT = Math.max(0, run.multiplierT - dt);
    if (run.multiplierT === 0) run.multiplier = 1;
  }
  if (run.invuln > 0) run.invuln = Math.max(0, run.invuln - dt);

  // Moving frames advance with the traffic.
  run.nextRowZ += TRAFFIC_SPEED * dt;
  run.nextFlyZ += FLYING_SPEED * dt;
  fill(run);

  // Traffic: move, recycle, collide.
  const pb = playerBox(p, run._pb);
  const vb = run._vb;
  for (let i = run.vehicles.length - 1; i >= 0; i--) {
    const v = run.vehicles[i];
    v.z += v.speed * dt;
    if (v.z < p.dist - BEHIND) {
      run.vehiclePool.release(v);
      swapRemove(run.vehicles, i);
      continue;
    }
    if (run.invuln > 0 || Math.abs(v.z - p.dist) > 10) continue;
    if (overlaps(pb, vehicleBox(v, vb))) {
      die(run, v);
      break;
    }
  }

  // Bolts: pickup, recycle, and drop any that traffic has driven over.
  for (let i = run.bolts.length - 1; i >= 0; i--) {
    const b = run.bolts[i];
    let gone = b.z < p.dist - BEHIND;
    if (!gone && run.state === 'running' && near(p, b.x, b.y, b.z, BOLT_RADIUS)) {
      run.boltsCollected++;
      run.eventPoints += SCORE.perBolt * run.multiplier;
      run.hooks.bolt();
      gone = true;
    }
    if (!gone) {
      for (const v of run.vehicles) {
        if (!v.flying && v.lane === b.lane && Math.abs(v.z - b.z) < VEHICLE[v.type].d / 2 + 0.8) {
          gone = true;
          break;
        }
      }
    }
    if (gone) {
      run.boltPool.release(b);
      swapRemove(run.bolts, i);
    }
  }

  // 2x discs.
  for (let i = run.discs.length - 1; i >= 0; i--) {
    const d = run.discs[i];
    const behind = d.z < p.dist - BEHIND;
    const got = !behind && run.state === 'running' && near(p, d.x, d.y, d.z, DISC2X_RADIUS);
    if (got) {
      run.multiplier = 2;
      run.multiplierT = MULTIPLIER_2X_SECONDS;
      run.bestCombo = Math.max(run.bestCombo, 2);
      run.hooks.disc();
    }
    if (behind || got) swapRemove(run.discs, i);
  }

  for (let i = run.signs.length - 1; i >= 0; i--) if (run.signs[i].z < p.dist - BEHIND) swapRemove(run.signs, i);

  refreshScore(run);
  run.distance = p.dist;
  run.airMeter = p.air;
  run.invulnerableTimer = run.invuln;
}

/** Frame entry point: apply one-shot triggers, then run fixed steps for the elapsed time. */
export function advanceRun(run: Run, frameDt: number, input: RunInput): void {
  if (input.steerLeftTrigger) actLane(run, -1);
  if (input.steerRightTrigger) actLane(run, 1);
  if (input.rollLeftTrigger) actRoll(run, -1);
  if (input.rollRightTrigger) actRoll(run, 1);
  if (input.hopTrigger) actHop(run);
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
  p.airStint = 0;
  p.rollT = 0;
  p.rollAngle = 0;
  p.tilt = 0;
  run.state = 'running';
  run.crashed = false;
  run.deathBy = null;
  run.deathT = 0;
  run.crashHumanReason = '';
  run.invuln = REVIVE_INVULN;
  run.invulnerableTimer = REVIVE_INVULN;
  run.acc = 0;
}
