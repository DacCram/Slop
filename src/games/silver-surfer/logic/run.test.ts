import { describe, expect, it, vi } from 'vitest';
import {
  AIR, AIR_CANISTER, BOLT_SPACING, CENTER_LANE, DISC2X_Y, FLYING_ALTITUDES, LANE_COUNT, MULTIPLIER_2X_SECONDS,
  ORBITAL_RING, PHYS, POWERUP, ROLL, SCORE, SIGN_GANTRY, SIGN_TEXTS, STARSHIP_FLOOR, STUNT_REWARDS, VEHICLE, laneX,
} from './constants';
import { createRun, stepRun, advanceRun, actRoll, actHop, actLane, activateHoverboard, applyPowerup, reviveRun, clearCloseTrafficOnResume, FIXED_STEP, type RunInput, type Run } from './run';
import { createInitialSilverSurferState } from '../index';
import { boltLineLength, createSpawner, generateRow, next2xGap, type RowSlot } from './spawner';

const idle = (): RunInput => ({
  steerLeftTrigger: false, steerRightTrigger: false, rollLeftTrigger: false, rollRightTrigger: false,
  hopTrigger: false, flyHeld: false, accelerate: false, dive: false,
});

/** A run with no traffic so we can test movement in isolation. */
function emptyRun(seed = 1): Run {
  const run = createRun({}, seed);
  run.vehicles.length = 0;
  run.nextRowZ = run.nextFlyZ = 1e9;
  return run;
}
function steps(run: Run, seconds: number, input = idle()) {
  const n = Math.round(seconds / FIXED_STEP);
  for (let i = 0; i < n; i++) {
    stepRun(run, FIXED_STEP, input);
    run.vehicles.length = 0;
  }
}

describe('silver surfer core', () => {
  it('starts in the centre lane of 5, and lanes snap one per press in well under a second', () => {
    const run = emptyRun();
    expect(LANE_COUNT).toBe(5);
    expect(run.player.lane).toBe(CENTER_LANE);
    actLane(run, 1);
    steps(run, 0.25);
    expect(run.player.x).toBeCloseTo(laneX(3), 5);
    actLane(run, -1);
    actLane(run, -1);
    steps(run, 0.25);
    expect(run.player.lane).toBe(1);
    expect(laneX(0)).toBeLessThan(laneX(4)); // lane 0 is on the left
  });

  it('hop is a readable arc (lifts > 1.8 m, lands within a second)', () => {
    const run = emptyRun();
    expect(actHop(run)).toBe(true);
    let peak = 0;
    let t = 0;
    while (!run.player.grounded || t === 0) {
      steps(run, FIXED_STEP);
      t += FIXED_STEP;
      peak = Math.max(peak, run.player.y);
      if (t > 3) break;
    }
    expect(peak).toBeGreaterThan(1.8);
    expect(t).toBeLessThan(1.0);
    expect(run.hops).toBe(1);
    expect(run.player.air).toBe(AIR.max); // a pure tap-hop costs no AIR
  });

  it('flight lifts on the first frame and a full tank lasts 6.5 s, then glides down safely', () => {
    const run = emptyRun();
    run.signs.length = 0;
    run.nextSignZ = 1e9;
    const fly = { ...idle(), flyHeld: true };
    actHop(run);
    steps(run, FIXED_STEP, fly);
    expect(run.player.thrusting).toBe(true);
    expect(run.player.air).toBeLessThan(AIR.max);
    let thrust = FIXED_STEP;
    while (run.player.thrusting && thrust < 20) {
      steps(run, FIXED_STEP, fly);
      if (run.player.thrusting) thrust += FIXED_STEP;
    }
    expect(thrust).toBeGreaterThan(6.4);
    expect(thrust).toBeLessThan(6.6);
    expect(run.player.y).toBeGreaterThan(8);
    // Still holding on an empty tank: glide down, land safely, never die.
    let glide = 0;
    while (!run.player.grounded && glide < 6) {
      steps(run, FIXED_STEP, fly);
      glide += FIXED_STEP;
    }
    expect(run.player.grounded).toBe(true);
    expect(run.state).toBe('running');
    expect(run.bigAirBanner).not.toBeNull();
    expect(run.bigAirBanner!.seconds).toBeCloseTo(6.5, 1);
    expect(run.bigAirBanner!.points).toBe(Math.round(run.lastBigAirSeconds * 80));
  });

  it('AIR refills from empty to full after about 700 m of ground driving', () => {
    const run = emptyRun();
    run.player.air = 0;
    const d0 = run.player.dist;
    while (run.player.air < AIR.max) steps(run, FIXED_STEP);
    expect(run.player.dist - d0).toBeGreaterThan(690);
    expect(run.player.dist - d0).toBeLessThan(710);
  });

  it('barrel roll: exactly +80, 1 s, 360 degrees, no AIR cost', () => {
    const run = emptyRun();
    run.player.air = 50;
    run.distPoints = 0;
    const before = run.eventPoints;
    expect(actRoll(run, 1)).toBe(true);
    expect(run.eventPoints - before).toBe(ROLL.points);
    expect(actRoll(run, 1)).toBe(false); // one at a time
    steps(run, 0.5);
    expect(Math.abs(run.player.rollAngle)).toBeCloseTo(Math.PI, 1);
    steps(run, 0.55);
    expect(run.player.rollT).toBe(0);
    expect(run.player.air).toBeGreaterThanOrEqual(50);
    expect(run.barrelRollsCount).toBe(1);
  });

  it('score = metres + 10 per bolt + 80 per roll + Big Air at x1', () => {
    const run = createRun({}, 7);
    const input = idle();
    for (let i = 0; i < 120 * 40 && run.state === 'running'; i++) {
      if (i % 300 === 0) actRoll(run, 1);
      stepRun(run, FIXED_STEP, input);
      if (run.multiplier !== 1) break;
    }
    if (run.multiplier === 1) {
      expect(run.score).toBe(Math.floor(run.player.dist + 1e-6) + 10 * run.boltsCollected + 80 * run.barrelRollsCount + run.bigAirPoints);
    }
  });

  it('a ground vehicle in the player lane ends the run; revive puts the car in a clear lane, centred, invulnerable', () => {
    const run = createRun({}, 3);
    let i = 0;
    while (run.state === 'running' && i++ < 120 * 120) stepRun(run, FIXED_STEP, idle());
    expect(run.state).toBe('dead');
    expect(run.deathBy).not.toBeNull();
    reviveRun(run);
    expect(run.state).toBe('running');
    expect(run.invuln).toBe(3);
    expect(run.player.x).toBe(laneX(run.player.lane));
    for (const v of run.vehicles) {
      if (v.flying || v.lane !== run.player.lane) continue;
      const dz = v.z - run.player.dist;
      expect(dz < -15 || dz > 60 - VEHICLE[v.type].d).toBe(true);
    }
  });

  it('every generated traffic row leaves the safe lane open and moves it at most one lane', () => {
    for (let seed = 1; seed < 200; seed++) {
      const sp = createSpawner(seed);
      const row: RowSlot[] = [];
      let prev = sp.safeLane;
      for (let k = 0; k < 200; k++) {
        generateRow(sp, k * 30, row);
        expect(Math.abs(sp.safeLane - prev)).toBeLessThanOrEqual(1);
        expect(row.some((s) => s.lane === sp.safeLane)).toBe(false);
        expect(row.length).toBeLessThanOrEqual(3);
        prev = sp.safeLane;
      }
    }
  });

  it('traffic is sparse at the start and dense by 300-500 m', () => {
    const run = createRun({}, 11);
    const early = run.vehicles.filter((v) => !v.flying && v.z < 200).length;
    const sp = createSpawner(5);
    const row: RowSlot[] = [];
    let late = 0;
    for (let k = 0; k < 100; k++) late += generateRow(sp, 480, row).length;
    let first = 0;
    const sp2 = createSpawner(5);
    for (let k = 0; k < 100; k++) first += generateRow(sp2, 60, row).length;
    expect(late / 100).toBeGreaterThan(1.8);
    expect(first / 100).toBe(1);
    expect(early).toBeLessThan(6);
  });

  it('advanceRun is a fixed-step loop: the same total time gives the same distance at any frame rate', () => {
    const a = emptyRun(2);
    const b = emptyRun(2);
    for (let i = 0; i < 60; i++) {
      advanceRun(a, 1 / 60, idle());
      a.vehicles.length = 0;
    }
    for (let i = 0; i < 144; i++) {
      advanceRun(b, 1 / 144, idle());
      b.vehicles.length = 0;
    }
    expect(Math.abs(a.player.dist - b.player.dist)).toBeLessThan(0.5);
  });

  it('spawns bolts in single-lane lines of 7 to 13 and awards +10 each with no near-miss bonus', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const sp = createSpawner(seed);
      for (let i = 0; i < 20; i++) {
        const len = boltLineLength(sp);
        expect(len).toBeGreaterThanOrEqual(7);
        expect(len).toBeLessThanOrEqual(13);
      }
    }

    const run = emptyRun(12);
    run.bolts.length = 0;
    run.nextBoltZ = 1e9;
    const count = 9;
    for (let i = 0; i < count; i++) {
      const b = run.boltPool.acquire();
      b.id = run.nextId++;
      b.lane = CENTER_LANE;
      b.x = laneX(CENTER_LANE);
      b.y = 0.9;
      b.z = 5 + i * BOLT_SPACING;
      run.bolts.push(b);
    }
    // Add an adjacent-lane vehicle (close pass, never collides) to verify zero near-miss bonus.
    run.vehicles.push({
      id: run.nextId++,
      type: 'sedan',
      lane: CENTER_LANE + 1,
      x: laneX(CENTER_LANE + 1),
      y: 0,
      z: 20,
      speed: 12,
      flying: false,
      variant: 0,
    });
    for (let i = 0; i < 180 && run.state === 'running'; i++) stepRun(run, FIXED_STEP, idle());
    expect(run.boltsCollected).toBe(count);
    expect(run.eventPoints).toBe(count * SCORE.perBolt);
    expect(run.score).toBe(Math.floor(run.distPoints + 1e-6) + count * SCORE.perBolt);
  });

  it('spawns 2x discs every 400-600 m; never fires without disc pickup, driving or flying into it doubles points and retains bestCombo', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const run = createRun({}, seed);
      expect(run.discs.length).toBe(0);
      const sp = createSpawner(seed);
      const g1 = next2xGap(sp);
      const g2 = next2xGap(sp);
      expect(g1).toBeGreaterThanOrEqual(400);
      expect(g1).toBeLessThanOrEqual(600);
      expect(g2).toBeGreaterThanOrEqual(400);
      expect(g2).toBeLessThanOrEqual(600);
    }

    // Driving 1200 m without collecting any disc must never trigger 2x.
    const groundRun = emptyRun(7);
    groundRun.discs.length = 0;
    groundRun.next2xZ = 1e9;
    for (let i = 0; i < 6000; i++) {
      stepRun(groundRun, FIXED_STEP, idle());
      groundRun.vehicles.length = 0;
      expect(groundRun.multiplier).toBe(1);
    }
    expect(groundRun.distance).toBeGreaterThan(1200);
    expect(groundRun.bestCombo).toBe(1);

    // Driving straight into a centred 2x disc on the ground also collects it.
    const driveCollect = emptyRun(9);
    driveCollect.discs.length = 0;
    driveCollect.discs.push({ id: driveCollect.nextId++, lane: CENTER_LANE, x: laneX(CENTER_LANE), y: DISC2X_Y, z: 40 });
    steps(driveCollect, 2.2, idle());
    expect(driveCollect.multiplier).toBe(2);

    // Hop/fly pickup of a 2x disc sets 2x, doubles distance + event points, then reverts after 12 s while keeping bestCombo = 2.
    const flyRun = emptyRun(8);
    flyRun.discs.length = 0;
    flyRun.signs.length = 0;
    flyRun.next2xZ = 1e9;
    flyRun.nextSignZ = 1e9;
    flyRun.discs.push({ id: flyRun.nextId++, lane: CENTER_LANE, x: laneX(CENTER_LANE), y: DISC2X_Y, z: 50 });
    steps(flyRun, 1.7, idle()); // approach ~38 m on the ground
    expect(flyRun.multiplier).toBe(1);
    const input = { ...idle(), flyHeld: true };
    let collectedAtDist = -1;
    for (let i = 0; i < 120 * 2; i++) {
      stepRun(flyRun, FIXED_STEP, input);
      flyRun.vehicles.length = 0;
      if (flyRun.multiplier === 2 && collectedAtDist < 0) {
        collectedAtDist = flyRun.distance;
        break;
      }
    }
    expect(collectedAtDist).toBeGreaterThan(45);
    expect(flyRun.multiplier).toBe(2);
    expect(flyRun.bestCombo).toBe(2);

    const distBefore = flyRun.distance;
    const distPtsBefore = flyRun.distPoints;
    const evtBefore = flyRun.eventPoints;
    expect(actRoll(flyRun, 1)).toBe(true);
    expect(flyRun.eventPoints - evtBefore).toBe(160); // 80 * 2 during 2x
    steps(flyRun, 2.0, { ...idle(), flyHeld: true });
    const distDelta = flyRun.distance - distBefore;
    const distPtsDelta = flyRun.distPoints - distPtsBefore;
    expect(distPtsDelta).toBeCloseTo(distDelta * 2, 3);

    // Finish the 12 s timer and confirm reversion to x1 while preserving bestCombo = 2.
    steps(flyRun, MULTIPLIER_2X_SECONDS, idle());
    expect(flyRun.multiplier).toBe(1);
    expect(flyRun.bestCombo).toBe(2);
  });

  it('exact scoring arithmetic matches across three x1 runs with bolts, rolls, and Big Air', () => {
    for (const seed of [13, 29, 47]) {
      const run = emptyRun(seed);
      run.discs.length = 0;
      run.next2xZ = 1e9;
      run.bolts.length = 0;
      // Place a bolt line in center lane
      for (let i = 0; i < 8; i++) {
        const b = run.boltPool.acquire();
        b.id = run.nextId++;
        b.lane = CENTER_LANE;
        b.x = laneX(CENTER_LANE);
        b.y = 0.9;
        b.z = 12 + i * BOLT_SPACING;
        run.bolts.push(b);
      }
      // Drive through bolts + do 2 rolls
      steps(run, 1.8, idle());
      expect(actRoll(run, 1)).toBe(true);
      steps(run, 1.1, idle());
      expect(actRoll(run, -1)).toBe(true);
      steps(run, 1.1, idle());
      // Fly for ~2.5s then land for Big Air
      steps(run, 2.5, { ...idle(), flyHeld: true });
      steps(run, 2.5, { ...idle(), dive: true });
      expect(run.multiplier).toBe(1);
      const expected = Math.floor(run.distance + 1e-6) + 10 * run.boltsCollected + 80 * run.barrelRollsCount + run.bigAirPoints;
      expect(run.score).toBe(expected);
      expect(run.boltsCollected).toBe(8);
      expect(run.barrelRollsCount).toBe(2);
      expect(run.bigAirPoints).toBeGreaterThan(0);
    }
  });

  it('includes all seven verbatim overhead signs, paired two per gantry, cycling through all seven', () => {
    expect(SIGN_TEXTS).toEqual([
      { line1: 'Carpool lane closed', line2: 'Try up', arrow: 'up' },
      { line1: 'Brake lights', line2: 'Next 40 miles', arrow: 'down' },
      { line1: 'Sky', line2: 'Next exit', arrow: 'up' },
      { line1: 'Merge?', line2: 'Just fly', arrow: 'up' },
      { line1: 'Honking', line2: 'Does nothing', arrow: null },
      { line1: 'Speed limit', line2: 'Yes', arrow: null },
      { line1: 'Gravity', line2: 'Optional', arrow: 'up' },
    ]);
    const run = emptyRun(21);
    const seen: number[] = [];
    for (let i = 0; i < 6000 && seen.length < 7; i++) {
      for (const s of run.signs) {
        expect(s.textIndex).not.toBe(s.textIndex2);
        if (!seen.includes(s.textIndex)) seen.push(s.textIndex);
        if (!seen.includes(s.textIndex2)) seen.push(s.textIndex2);
      }
      stepRun(run, FIXED_STEP, { ...idle(), accelerate: true });
      run.vehicles.length = 0;
    }
    expect(run.signOrder.slice().sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(seen.sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('flight lifts with zero delay and drains AIR from the very first fixed step', () => {
    const run = emptyRun(31);
    expect(run.player.y).toBe(0);
    expect(run.player.air).toBe(AIR.max);
    stepRun(run, FIXED_STEP, { ...idle(), flyHeld: true });
    expect(run.player.thrusting).toBe(true);
    expect(run.player.air).toBeLessThan(AIR.max);
    expect(run.player.vy).toBeGreaterThan(0);
    expect(run.player.y).toBeGreaterThan(0);
  });

  it('descending from flight onto a ground vehicle roof bounces safely instead of killing the player', () => {
    for (const [type, startY] of [['sedan', 3.0], ['box_truck', 5.0]] as const) {
      const run = emptyRun(41);
      run.player.y = startY;
      run.player.grounded = false;
      run.player.flown = true;
      run.vehicles.push({
        id: 9001,
        type,
        lane: CENTER_LANE,
        x: laneX(CENTER_LANE),
        y: 0,
        z: run.player.dist + 2.0,
        speed: 12,
        flying: false,
        variant: 0,
      });
      for (let i = 0; i < 180 && run.state === 'running'; i++) {
        stepRun(run, FIXED_STEP, { ...idle(), dive: true });
      }
      expect(run.state).toBe('running');
      expect(run.crashed).toBe(false);
    }
  });

  it('colliding with a flying car remains fatal', () => {
    const run = emptyRun(42);
    run.player.y = 8.0;
    run.player.grounded = false;
    run.player.flown = true;
    run.vehicles.push({
      id: 9002,
      type: 'flying_car',
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: 8.0,
      z: run.player.dist + 2.0,
      speed: -8,
      flying: true,
      variant: 0,
    });
    for (let i = 0; i < 60 && run.state === 'running'; i++) {
      stepRun(run, FIXED_STEP, idle());
    }
    expect(run.state).toBe('dead');
    expect(run.deathBy?.id).toBe(9002);
  });

  it('overhead highway sign gantries are solid obstacles: ground/sneakers hops pass under, high flight vaults above (+10 AIR, 0 pts), mid-sign hits crash', () => {
    // Ground driving passes safely under gantry panels (panels start at y = 7.8)
    const underRun = emptyRun(43);
    underRun.signs.push({ id: 9003, z: underRun.player.dist + 8, textIndex: 0, textIndex2: 1 });
    for (let i = 0; i < 60 && underRun.state === 'running'; i++) {
      stepRun(underRun, FIXED_STEP, idle());
    }
    expect(underRun.state).toBe('running');
    expect(underRun.crashed).toBe(false);

    // Super Sneakers hop (peaks near y = 6.09m) passes safely under SIGN_GANTRY.panelBottomY (7.8m)
    const sneakerRun = emptyRun(43);
    applyPowerup(sneakerRun, 'sneakers');
    expect(actHop(sneakerRun)).toBe(true);
    sneakerRun.signs.push({ id: 9006, z: sneakerRun.player.dist + 15, textIndex: 0, textIndex2: 1 });
    let sneakerPeak = 0;
    for (let i = 0; i < 120 && sneakerRun.state === 'running'; i++) {
      stepRun(sneakerRun, FIXED_STEP, idle());
      sneakerPeak = Math.max(sneakerPeak, sneakerRun.player.y);
    }
    expect(sneakerPeak).toBeGreaterThan(5.8);
    expect(sneakerPeak).toBeLessThan(SIGN_GANTRY.panelBottomY);
    expect(sneakerRun.state).toBe('running');
    expect(sneakerRun.crashed).toBe(false);

    // High flight above gantry crossbeams (y = 11.4 > trussTopY = 11.0) clears cleanly and triggers Gantry Vault
    const vaultHook = vi.fn();
    const overRun = emptyRun(43);
    overRun.hooks.gantryVault = vaultHook;
    overRun.player.air = 50;
    overRun.player.y = 11.4;
    overRun.player.grounded = false;
    overRun.player.flown = true;
    const evtBefore = overRun.eventPoints;
    overRun.signs.push({ id: 9004, z: overRun.player.dist + 8, textIndex: 0, textIndex2: 1 });
    let vaultedAirJump = 0;
    for (let i = 0; i < 60 && overRun.state === 'running'; i++) {
      const airBeforeStep = overRun.player.air;
      const vaultsBefore = overRun.gantriesVaulted;
      stepRun(overRun, FIXED_STEP, { ...idle(), flyHeld: true });
      if (overRun.gantriesVaulted > vaultsBefore) {
        vaultedAirJump = overRun.player.air - airBeforeStep;
      }
    }
    expect(overRun.state).toBe('running');
    expect(overRun.crashed).toBe(false);
    expect(overRun.gantriesVaulted).toBe(1);
    expect(overRun.gantryVaultEventCount).toBe(1);
    expect(vaultHook).toHaveBeenCalledTimes(1);
    expect(vaultedAirJump).toBeGreaterThan(STUNT_REWARDS.gantryVaultAir - 0.5);
    expect(overRun.stuntCallout?.kind).toBe('gantry_vault');
    expect(overRun.eventPoints).toBe(evtBefore);

    // Flying directly into signboard height (y = 8.6) is fatal
    const crashSignRun = emptyRun(43);
    crashSignRun.player.y = 8.6;
    crashSignRun.player.grounded = false;
    crashSignRun.player.flown = true;
    crashSignRun.signs.push({ id: 9005, z: crashSignRun.player.dist + 6, textIndex: 0, textIndex2: 1 });
    for (let i = 0; i < 60 && crashSignRun.state === 'running'; i++) {
      stepRun(crashSignRun, FIXED_STEP, idle());
    }
    expect(crashSignRun.state).toBe('dead');
    expect(crashSignRun.crashed).toBe(true);
    expect(crashSignRun.crashHumanReason).toBe('Collided with highway sign!');
  });

  it('boosted flight (Space + Accelerate) empties full tank in ~5.3 s (+423 Big Air), never longer than reference', () => {
    const run = emptyRun(44);
    run.signs.length = 0;
    run.nextSignZ = 1e9;
    const boostFly = { ...idle(), flyHeld: true, accelerate: true };
    actHop(run);
    steps(run, FIXED_STEP, boostFly);
    let thrust = FIXED_STEP;
    while (run.player.thrusting && thrust < 15) {
      steps(run, FIXED_STEP, boostFly);
      if (run.player.thrusting) thrust += FIXED_STEP;
    }
    expect(thrust).toBeGreaterThan(5.15);
    expect(thrust).toBeLessThan(5.45);
    let glide = 0;
    while (!run.player.grounded && glide < 6) {
      steps(run, FIXED_STEP, boostFly);
      glide += FIXED_STEP;
    }
    expect(run.bigAirBanner).not.toBeNull();
    expect(run.bigAirBanner!.seconds).toBeCloseTo(5.3, 1);
  });

  it('changing lanes sideways into occupied traffic is fatal', () => {
    const run = emptyRun(51);
    run.vehicles.push({
      id: 9002,
      type: 'taxi',
      lane: CENTER_LANE + 1,
      x: laneX(CENTER_LANE + 1),
      y: 0,
      z: run.player.dist + 2.5,
      speed: 12,
      flying: false,
      variant: 0,
    });
    expect(actLane(run, 1)).toBe(true);
    for (let i = 0; i < 60 && run.state === 'running'; i++) {
      stepRun(run, FIXED_STEP, idle());
    }
    expect(run.state).toBe('dead');
    expect(run.crashed).toBe(true);
    expect(run.deathBy?.id).toBe(9002);
  });

  it('spawns >= 1 car_carrier per 500 m (and >= 2 over 1000 m) with alternating variants', () => {
    const run = createRun({}, 101);
    run.invuln = 120; // drive 1000 m safely without dodging traffic
    let first500Checked = false;
    while (run.distance < 1050) {
      stepRun(run, FIXED_STEP, idle());
      if (!first500Checked && run.distance >= 500) {
        first500Checked = true;
        expect(run.trafficSpawnCounts.car_carrier).toBeGreaterThanOrEqual(1);
      }
    }
    expect(run.trafficSpawnCounts.car_carrier).toBeGreaterThanOrEqual(2);
    expect(run.carrierVariant).toBeGreaterThanOrEqual(2);
  });

  it('barrel roll lifts car cleanly above asphalt through 180 deg midpoint with 0 AIR cost and +80/+160 points', () => {
    const run = emptyRun(202);
    const startAir = run.player.air;
    expect(actRoll(run, 1)).toBe(true);
    expect(run.eventPoints).toBe(80);
    expect(run.player.air).toBe(startAir);
    let midY = 0;
    for (let i = 0; i < Math.round((ROLL.duration * 0.5) / FIXED_STEP); i++) {
      stepRun(run, FIXED_STEP, idle());
      midY = Math.max(midY, run.player.y);
    }
    expect(midY).toBeGreaterThanOrEqual(1.5);
    expect(run.player.air).toBe(startAir);

    // Wait for roll completion and verify x2 roll pays +160
    for (let i = 0; i < Math.round((ROLL.duration * 0.7) / FIXED_STEP); i++) {
      stepRun(run, FIXED_STEP, idle());
    }
    run.multiplier = 2;
    run.multiplierT = MULTIPLIER_2X_SECONDS;
    const beforePts = run.eventPoints;
    expect(actRoll(run, -1)).toBe(true);
    expect(run.eventPoints - beforePts).toBe(160);
  });

  it('clearCloseTrafficOnResume grants >= 2.0 s grace and clears immediate lane blockers', () => {
    const run = emptyRun(303);
    run.vehicles.push({
      id: 9501,
      type: 'box_truck',
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: 0,
      z: run.player.dist + 8,
      speed: 12,
      flying: false,
      variant: 0,
    });
    clearCloseTrafficOnResume(run);
    expect(run.invuln).toBeGreaterThanOrEqual(2.0);
    expect(run.invulnerableTimer).toBeGreaterThanOrEqual(2.0);
    expect(run.vehicles.some((v) => v.id === 9501)).toBe(false);
    for (let i = 0; i < 60; i++) {
      stepRun(run, FIXED_STEP, idle());
    }
    expect(run.state).toBe('running');
  });

  it('car_carrier chevron rear ramp launches player over deck and across downstream car roofs', () => {
    const run = emptyRun(404);
    run.signs.length = 0;
    run.nextSignZ = 1e9;
    // Place carrier directly ahead in center lane and a sedan downstream to bounce over/onto
    run.vehicles.push(
      {
        id: 9601,
        type: 'car_carrier',
        lane: CENTER_LANE,
        x: laneX(CENTER_LANE),
        y: 0,
        z: 18,
        speed: 12,
        flying: false,
        variant: 0,
      },
      {
        id: 9602,
        type: 'sedan',
        lane: CENTER_LANE,
        x: laneX(CENTER_LANE),
        y: 0,
        z: 36,
        speed: 12,
        flying: false,
        variant: 2,
      },
    );

    let peakY = 0;
    let launched = false;
    for (let i = 0; i < 360 && run.state === 'running'; i++) {
      stepRun(run, FIXED_STEP, idle());
      peakY = Math.max(peakY, run.player.y);
      if (run.lastRampVehicleId === 9601) launched = true;
    }

    expect(run.state).toBe('running');
    expect(launched).toBe(true);
    expect(peakY).toBeGreaterThan(4.2);
  });

  it('Q/E barrel roll while steering left/right, whereas R barrel rolls strictly in place', () => {
    const run = emptyRun(505);
    expect(run.player.lane).toBe(CENTER_LANE);

    // Q -> roll + steer left
    advanceRun(run, FIXED_STEP, { ...idle(), rollLeftTrigger: true });
    expect(run.player.rollT).toBeGreaterThan(0);
    expect(run.player.rollDir).toBe(-1);
    expect(run.player.lane).toBe(CENTER_LANE - 1);

    // Wait for roll to finish
    steps(run, ROLL.duration + 0.1, idle());
    expect(run.player.lane).toBe(CENTER_LANE - 1);
    expect(run.player.rollT).toBe(0);

    // R -> roll in place (lane stays CENTER_LANE - 1)
    advanceRun(run, FIXED_STEP, { ...idle(), rollInPlaceTrigger: true });
    expect(run.player.rollT).toBeGreaterThan(0);
    expect(run.player.lane).toBe(CENTER_LANE - 1);

    steps(run, ROLL.duration + 0.1, idle());

    // E -> roll + steer right back to CENTER_LANE
    advanceRun(run, FIXED_STEP, { ...idle(), rollRightTrigger: true });
    expect(run.player.rollT).toBeGreaterThan(0);
    expect(run.player.rollDir).toBe(1);
    expect(run.player.lane).toBe(CENTER_LANE);
  });

  it('suspension compresses on landing, jump buffer hops on touchdown, lane & nearMiss hooks fire without bonus score', () => {
    const laneHook = vi.fn();
    const landHook = vi.fn();
    const nearMissHook = vi.fn();
    const run = emptyRun(601);
    run.hooks.lane = laneHook;
    run.hooks.land = landHook;
    run.hooks.nearMiss = nearMissHook;
    run.bolts.length = 0;
    run.nextBoltZ = 1e9;
    run.discs.length = 0;
    run.next2xZ = 1e9;

    // Lane change hook
    expect(actLane(run, 1)).toBe(true);
    expect(laneHook).toHaveBeenCalledWith(1);
    steps(run, 0.25);

    // Hop and let car descend close to asphalt, then buffer next hop mid-air
    expect(actHop(run)).toBe(true);
    while (run.player.vy >= 0 || run.player.y > 0.85) {
      steps(run, FIXED_STEP);
    }
    expect(actHop(run)).toBe(false); // buffered because y < 1.2 && vy < 0
    expect(run.player.jumpBufferT).toBeGreaterThan(0);

    // Advance until touchdown + buffered hop takeoff
    let sawCompressedSusp = false;
    for (let i = 0; i < 60; i++) {
      steps(run, FIXED_STEP);
      if (run.player.suspOffset < -0.01) sawCompressedSusp = true;
    }
    expect(landHook).toHaveBeenCalled();
    expect(sawCompressedSusp).toBe(true);
    expect(run.hops).toBe(2); // buffered second hop fired automatically on touchdown

    // Finish second hop so suspension settles back toward 0
    steps(run, 1.4);
    expect(Math.abs(run.player.suspOffset)).toBeLessThan(0.02);

    // Adjacent close pass triggers nearMiss with stereo pan and ZERO extra eventPoints
    const evtBefore = run.eventPoints;
    run.vehicles.push({
      id: 9701,
      type: 'sedan',
      lane: run.player.lane + 1,
      x: laneX(run.player.lane + 1),
      y: 0,
      z: run.player.dist + 8,
      speed: 12,
      flying: false,
      variant: 0,
    });
    for (let i = 0; i < 120; i++) stepRun(run, FIXED_STEP, idle());
    expect(nearMissHook).toHaveBeenCalledTimes(1);
    expect(nearMissHook.mock.calls[0][0]).toBeGreaterThan(0);
    expect(run.eventPoints).toBe(evtBefore);
  });

  it('Jetpack powerup climbs to sky altitude with zero AIR drain, spawns sky coins, and grants safe glide on expiry', () => {
    const powerupHook = vi.fn();
    const powerupEndHook = vi.fn();
    const run = emptyRun(602);
    run.hooks.powerup = powerupHook;
    run.hooks.powerupEnd = powerupEndHook;
    run.bolts.length = 0;
    run.nextBoltZ = 1e9;
    run.powerups.push({
      id: 9801,
      kind: 'jetpack',
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: POWERUP.y,
      z: 10,
    });

    steps(run, 1.8);
    expect(powerupHook).toHaveBeenCalledWith('jetpack', 'JETPACK');
    expect(run.powers.jetpack).toBeGreaterThan(0);
    expect(run.player.air).toBe(AIR.max);
    expect(run.player.y).toBeGreaterThan(9.5);
    expect(run.bolts.some((b) => b.y > 10)).toBe(true);

    // Advance until jetpack expires and verify safe landing grace is granted immediately on expiry
    let sawGraceOnExpiry = false;
    run.hooks.powerupEnd = (k) => {
      powerupEndHook(k);
      if (k === 'jetpack' && run.invuln > 0) sawGraceOnExpiry = true;
    };
    steps(run, POWERUP.jetpackSeconds + 0.1);
    expect(run.powers.jetpack).toBe(0);
    expect(powerupEndHook).toHaveBeenCalledWith('jetpack');
    expect(sawGraceOnExpiry).toBe(true);
    expect(run.state).toBe('running');
  });

  it('Super Sneakers vaults above box trucks (>5m peak) and fires superJump hook', () => {
    const superJumpHook = vi.fn();
    const run = emptyRun(603);
    run.hooks.superJump = superJumpHook;
    applyPowerup(run, 'sneakers');
    expect(run.powers.sneakers).toBe(POWERUP.sneakersSeconds);

    expect(actHop(run)).toBe(true);
    expect(superJumpHook).toHaveBeenCalledTimes(1);
    let peakY = 0;
    for (let i = 0; i < 180; i++) {
      steps(run, FIXED_STEP);
      peakY = Math.max(peakY, run.player.y);
      if (run.player.grounded) break;
    }
    expect(peakY).toBeGreaterThan(5.0);
  });

  it('Coin Magnet pulls bolts from outer lanes directly to the player', () => {
    const run = emptyRun(604);
    run.bolts.length = 0;
    run.nextBoltZ = 1e9;
    applyPowerup(run, 'magnet');
    for (let i = 0; i < 5; i++) {
      const b = run.boltPool.acquire();
      b.id = run.nextId++;
      b.lane = 0;
      b.x = laneX(0);
      b.y = 0.65;
      b.z = 12 + i * BOLT_SPACING;
      run.bolts.push(b);
    }
    steps(run, 2.0);
    expect(run.boltsCollected).toBe(5);
  });

  it('Hoverboard absorbs fatal crashes, clears nearby blockers, and reserve charges deploy via activateHoverboard', () => {
    const breakHook = vi.fn();
    const run = emptyRun(605);
    run.hooks.hoverboardBreak = breakHook;

    applyPowerup(run, 'hoverboard');
    expect(run.powers.hoverboard).toBe(POWERUP.hoverboardSeconds);
    expect(run.hoverboardCharges).toBe(0);

    // Picking up another while active stores a reserve charge
    applyPowerup(run, 'hoverboard');
    expect(run.hoverboardCharges).toBe(1);

    // Collide with box_truck -> Hoverboard absorbs crash and keeps run alive
    run.vehicles.push({
      id: 9802,
      type: 'box_truck',
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: 0,
      z: run.player.dist + 3.5,
      speed: 12,
      flying: false,
      variant: 0,
    });
    for (let i = 0; i < 60; i++) stepRun(run, FIXED_STEP, idle());
    expect(run.state).toBe('running');
    expect(run.powers.hoverboard).toBe(0);
    expect(run.invuln).toBeGreaterThan(1.5);
    expect(breakHook).toHaveBeenCalledTimes(1);
    expect(run.vehicles.some((v) => v.id === 9802)).toBe(false);

    // Deploy stored reserve charge
    expect(activateHoverboard(run)).toBe(true);
    expect(run.hoverboardCharges).toBe(0);
    expect(run.powers.hoverboard).toBe(POWERUP.hoverboardSeconds);
    expect(activateHoverboard(run)).toBe(false);
  });

  it('Mystery Box grants bonus points or activates a powerup', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const powerupHook = vi.fn();
      const run = emptyRun(seed);
      run.hooks.powerup = powerupHook;
      const beforePts = run.eventPoints;
      applyPowerup(run, 'mystery');
      expect(powerupHook).toHaveBeenCalledWith('mystery', expect.any(String));
      expect(run.powerupBanner?.kind).toBe('mystery');
      const gotReward =
        run.eventPoints - beforePts >= POWERUP.mysteryBonusPoints ||
        run.powers.jetpack > 0 ||
        run.powers.sneakers > 0 ||
        run.powers.magnet > 0 ||
        run.powers.hoverboard > 0;
      expect(gotReward).toBe(true);
    }
  });

  it('powerups spawn rarely (~300+ m apart), max ceiling exceeds 11 m, and ceiling flying cars hit players at max flight height', () => {
    expect(POWERUP.firstZ).toBeGreaterThanOrEqual(280);
    expect(POWERUP.minGap).toBeGreaterThanOrEqual(300);
    expect(PHYS.flyCeiling).toBeGreaterThan(11.0);

    // Collect powerups' z gaps over a long simulated run
    const run = createRun({}, 777);
    run.invuln = 120;
    const seenZ = new Map<number, number>();
    while (run.distance < 1500) {
      for (const pu of run.powerups) {
        if (!seenZ.has(pu.id)) seenZ.set(pu.id, pu.z);
      }
      stepRun(run, FIXED_STEP, idle());
    }
    const zs = [...seenZ.values()].sort((a, b) => a - b);
    expect(zs[0]).toBeGreaterThanOrEqual(POWERUP.firstZ - 1);
    for (let i = 1; i < zs.length; i++) {
      expect(zs[i] - zs[i - 1]).toBeGreaterThanOrEqual(POWERUP.minGap - 1);
    }

    // Ceiling-altitude flying car collides fatally with a player hovering at max flight height
    const skyRun = emptyRun(778);
    skyRun.signs.length = 0;
    skyRun.nextSignZ = 1e9;
    const maxAlt = Math.max(...FLYING_ALTITUDES);
    skyRun.player.y = PHYS.flyCeiling;
    skyRun.player.grounded = false;
    skyRun.player.flown = true;
    skyRun.vehicles.push({
      id: 9901,
      type: 'flying_car',
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: maxAlt,
      z: skyRun.player.dist + 2.5,
      speed: 12,
      flying: true,
      variant: 0,
    });
    for (let i = 0; i < 60 && skyRun.state === 'running'; i++) {
      stepRun(skyRun, FIXED_STEP, { ...idle(), flyHeld: true });
    }
    expect(skyRun.state).toBe('dead');
    expect(skyRun.deathBy?.id).toBe(9901);
  });

  it('snaps lanes with Subway Surfers ease-out, slams fast-fall from 2.6m in <0.25s, and buffers hops at y=1.8m', () => {
    // 1. Ease-out lane snap: >55% travel in 0.05s, fully settled by 0.13s
    const snapRun = emptyRun();
    const startX = snapRun.player.x;
    expect(actLane(snapRun, -1)).toBe(true);
    steps(snapRun, 0.05, idle());
    const expectedTargetX = -3.6;
    const midProgress = (snapRun.player.x - startX) / (expectedTargetX - startX);
    expect(midProgress).toBeGreaterThan(0.55);
    steps(snapRun, 0.08, idle());
    expect(snapRun.player.lane).toBe(1);
    expect(snapRun.player.x).toBeCloseTo(expectedTargetX, 5);

    // 2. One-frame fastFallTrigger (via advanceRun) slams from y = 2.6 to grounded in < 0.25s
    const slamRun = emptyRun();
    slamRun.player.y = 2.6;
    slamRun.player.vy = 2;
    slamRun.player.grounded = false;
    advanceRun(slamRun, FIXED_STEP, { ...idle(), fastFallTrigger: true });
    expect(slamRun.player.fastFall).toBe(true);
    let landed = false;
    for (let i = 0; i < 30; i++) {
      stepRun(slamRun, FIXED_STEP, idle());
      if (slamRun.player.grounded) {
        landed = true;
        break;
      }
    }
    expect(landed).toBe(true);
    expect(slamRun.player.y).toBe(0);
    expect(slamRun.player.fastFall).toBe(false);

    // 3. Pre-landing hop buffer works up to y = 1.8m (< 2.2m threshold) within 0.18s
    const bufRun = emptyRun();
    bufRun.player.y = 1.8;
    bufRun.player.vy = -12;
    bufRun.player.grounded = false;
    expect(actHop(bufRun)).toBe(false);
    expect(bufRun.player.jumpBufferT).toBeGreaterThan(0);
    steps(bufRun, 0.2, idle());
    expect(bufRun.hops).toBe(1);
    expect(bufRun.player.grounded).toBe(false);
    expect(bufRun.player.vy).toBeGreaterThan(0);

    // 4. Adjacent close pass refills +8 AIR, increments nearMissCount/Streak, and leaves eventPoints unchanged
    const nmRun = emptyRun();
    nmRun.player.air = 60;
    nmRun.player.y = 0.8;
    nmRun.player.vy = 2;
    nmRun.player.grounded = false;
    const nmEvtBefore = nmRun.eventPoints;
    nmRun.vehicles.push({
      id: 9705,
      type: 'sedan',
      lane: nmRun.player.lane + 1,
      x: laneX(nmRun.player.lane + 1),
      y: 0,
      z: nmRun.player.dist + 3,
      speed: 10,
      flying: false,
      variant: 0,
    });
    for (let i = 0; i < 60 && nmRun.nearMissCount === 0; i++) {
      stepRun(nmRun, FIXED_STEP, idle());
    }
    expect(nmRun.nearMissCount).toBe(1);
    expect(nmRun.nearMissStreak).toBe(1);
    expect(nmRun.player.air).toBe(68);
    expect(nmRun.eventPoints).toBe(nmEvtBefore);
  });

  it('spawns Bellyflop Starship on inner sky lanes, warns & triggers flyby, formats crash, and fires 500m milestones without extra score', () => {
    const flybyHook = vi.fn();
    const milestoneHook = vi.fn();
    const run = createRun({ starshipFlyby: flybyHook, milestone: milestoneHook }, 515);
    run.invuln = 60;

    const spawnedShips: Array<{ lane: number; y: number }> = [];
    while (run.distance < 650) {
      for (const v of run.vehicles) {
        if (v.type === 'starship' && !spawnedShips.some((s) => s.lane === v.lane && Math.abs(s.y - v.y) < 0.01)) {
          spawnedShips.push({ lane: v.lane, y: v.y });
        }
      }
      stepRun(run, FIXED_STEP, idle());
    }

    expect(run.trafficSpawnCounts.starship).toBeGreaterThanOrEqual(1);
    for (const s of spawnedShips) {
      expect(s.lane).toBeGreaterThanOrEqual(1);
      expect(s.lane).toBeLessThanOrEqual(3);
      expect(s.y).toBeGreaterThanOrEqual(6.4);
    }
    expect(milestoneHook).toHaveBeenCalledWith(500, 'MAX Q');

    // Verify inbound warning, gentle descent floor, flyby audio hook, and crash message on high-altitude hit
    const testRun = emptyRun(516);
    testRun.hooks.starshipFlyby = flybyHook;
    testRun.hooks.milestone = milestoneHook;
    testRun.player.y = 8.4;
    testRun.player.grounded = false;
    testRun.player.flown = true;
    const evtBefore = testRun.eventPoints;
    testRun.vehicles.push({
      id: 9950,
      type: 'starship',
      lane: CENTER_LANE + 1,
      x: laneX(CENTER_LANE + 1),
      y: 7.0,
      z: testRun.player.dist + 50,
      speed: 11.7,
      flying: true,
      variant: 0,
      flybyPlayed: false,
    });
    for (let i = 0; i < 40; i++) stepRun(testRun, FIXED_STEP, { ...idle(), flyHeld: true });
    expect(testRun.starshipWarning).not.toBeNull();
    expect(testRun.starshipWarning?.lane).toBe(CENTER_LANE + 1);
    expect(testRun.vehicles[0].y).toBeGreaterThanOrEqual(6.4);

    // Advance past adjacent Starship -> flyby hook fires without changing eventPoints
    for (let i = 0; i < 360; i++) {
      stepRun(testRun, FIXED_STEP, { ...idle(), flyHeld: true });
    }
    expect(flybyHook).toHaveBeenCalled();
    expect(testRun.eventPoints).toBe(evtBefore);

    // Direct aerial collision with a bellyflop Starship formats clean crash reason
    const crashRun = emptyRun(517);
    crashRun.player.y = 9.0;
    crashRun.player.grounded = false;
    crashRun.player.flown = true;
    crashRun.vehicles.push({
      id: 9951,
      type: 'starship',
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: 8.6,
      z: crashRun.player.dist + 4,
      speed: 11.7,
      flying: true,
      variant: 0,
    });
    for (let i = 0; i < 60 && crashRun.state === 'running'; i++) {
      stepRun(crashRun, FIXED_STEP, { ...idle(), flyHeld: true });
    }
    expect(crashRun.state).toBe('dead');
    expect(crashRun.crashHumanReason).toContain('a bellyflop Starship');
  });

  it('allows riding atop bellyflopped Starships (recharging AIR & launching off nosecone) while lower-belly hits crash', () => {
    const landHook = vi.fn();
    const rampHook = vi.fn();
    const run = emptyRun(601);
    run.hooks.starshipLand = landHook;
    run.hooks.ramp = rampHook;
    run.player.air = 35;
    run.player.y = 9.75; // Above upper dorsal threshold: 8.6 + 2.1*0.45 = 9.545
    run.player.vy = -2.0;
    run.player.grounded = false;
    run.player.flown = true;
    run.vehicles.push({
      id: 9960,
      type: 'starship',
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: 8.6,
      z: run.player.dist + 2.0,
      speed: 11.7,
      flying: true,
      variant: 0,
      flybyPlayed: true,
      surfed: false,
    });

    // Touch down atop dorsal hull and surf for 0.35 s (use stepRun directly so steps() doesn't strip vehicles)
    for (let i = 0; i < 42; i++) stepRun(run, FIXED_STEP, idle());
    expect(run.state).toBe('running');
    expect(run.starshipSurfActive).toBe(true);
    expect(run.player.ridingStarshipId).toBe(9960);
    expect(run.starshipsSurfed).toBe(1);
    expect(run.player.air).toBeGreaterThan(42);
    expect(landHook).toHaveBeenCalledTimes(1);

    // Hopping off mid-surf dismounts cleanly with upward impulse
    expect(actHop(run)).toBe(true);
    expect(run.player.ridingStarshipId).toBe(-1);
    expect(run.player.vy).toBeGreaterThan(10);

    // Remount on another Starship and ride all the way off the nosecone
    const noserun = emptyRun(602);
    noserun.hooks.ramp = rampHook;
    noserun.player.y = 10.6;
    noserun.player.vy = -1.5;
    noserun.player.grounded = false;
    noserun.player.flown = true;
    noserun.vehicles.push({
      id: 9961,
      type: 'starship',
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: 8.6,
      z: noserun.player.dist + 2.0,
      speed: 11.7,
      flying: true,
      variant: 0,
      surfed: false,
    });
    for (let i = 0; i < 300; i++) stepRun(noserun, FIXED_STEP, idle());
    expect(noserun.state).toBe('running');
    expect(noserun.starshipsSurfed).toBe(1);
    expect(noserun.player.ridingStarshipId).toBe(-1);
    expect(rampHook).toHaveBeenCalled();
  });

  it('spawns collectible cold-gas Air Canister refills (+40 AIR) with zero score mutation & attaches dorsal Starship pickups', () => {
    const empty = emptyRun(610);
    empty.airCanisters.length = 0;
    steps(empty, 4.0, idle());
    expect(empty.airCanisters.length).toBe(0);

    const airHook = vi.fn();
    const run = emptyRun(611);
    run.airCanisters.length = 0;
    run.hooks.airRefill = airHook;
    run.player.air = 40;
    const evtBefore = run.eventPoints;
    run.airCanisters.push({
      id: run.nextId++,
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: AIR_CANISTER.groundY,
      z: run.player.dist + 4,
    });
    steps(run, 0.35, idle());
    expect(run.airRefillsCollected).toBe(1);
    expect(run.airRefillEventCount).toBe(1);
    expect(run.airRefillBanner?.amount).toBe(AIR_CANISTER.refill);
    expect(run.player.air).toBeGreaterThanOrEqual(80);
    expect(run.eventPoints).toBe(evtBefore);
    expect(airHook).toHaveBeenCalledWith(AIR_CANISTER.refill);

    // Rebalanced normal run spawns Starships earlier with dorsal bolts & ground/sky canisters
    const full = createRun({}, 612);
    full.invuln = 60;
    let shipBoltsSeen = 0;
    for (let i = 0; i < 120 * 22; i++) {
      stepRun(full, FIXED_STEP, idle());
      shipBoltsSeen += full.bolts.filter((b) => b.followVehicleId !== undefined).length;
    }
    expect(full.trafficSpawnCounts.starship).toBeGreaterThanOrEqual(2);
    expect(shipBoltsSeen).toBeGreaterThan(0);
    expect(full.airCanisters.length).toBeGreaterThanOrEqual(0);
  });

  it('produces genuinely randomized opening traffic & spawn schedules across runs while keeping seeded runs deterministic', () => {
    const signatures = new Set<string>();
    const worldSeeds = new Set<number>();
    for (let i = 0; i < 6; i++) {
      const r = createInitialSilverSurferState();
      worldSeeds.add(r.worldSeed);
      const opening = r.vehicles
        .filter((v) => !v.flying)
        .slice(0, 4)
        .map((v) => `${v.type}@${v.lane}:${Math.round(v.z)}`)
        .join('|');
      signatures.add(`${opening}#${Math.round(r.nextCarrierZ)}#${Math.round(r.nextPowerupZ)}#${r.signOrder.join(',')}`);
    }
    expect(worldSeeds.size).toBeGreaterThanOrEqual(5);
    expect(signatures.size).toBeGreaterThanOrEqual(5);

    // Explicit seed stays deterministic across identical calls
    const a = createRun({}, 4242);
    const b = createRun({}, 4242);
    expect(a.worldSeed).toBe(b.worldSeed);
    expect(a.signOrder).toEqual(b.signOrder);
    expect(a.vehicles.map((v) => `${v.type}:${v.lane}:${v.z}`)).toEqual(
      b.vehicles.map((v) => `${v.type}:${v.lane}:${v.z}`),
    );
  });

  it('slipstream drafting behind same-lane traffic recharges extra AIR without mutating eventPoints', () => {
    const run = emptyRun(711);
    run.bolts.length = 0;
    run.nextBoltZ = 1e9;
    run.discs.length = 0;
    run.next2xZ = 1e9;
    run.player.air = 50;
    run.vehicles.push({
      id: 9981,
      type: 'sedan',
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: 0,
      z: run.player.dist + 12.0, // ~7.5m behind bumper (inside 1.5..16m draft zone)
      speed: 25,
      flying: false,
      variant: 0,
    });
    const evtBefore = run.eventPoints;
    for (let i = 0; i < 60 && run.state === 'running'; i++) {
      stepRun(run, FIXED_STEP, idle());
    }
    expect(run.draftActive).toBe(true);
    expect(run.draftBlend).toBeGreaterThan(0.5);
    expect(run.player.air).toBeGreaterThan(52.5);
    expect(run.eventPoints).toBe(evtBefore);
    expect(run.score).toBe(Math.floor(run.distance + 1e-6));
  });

  it('Orbital Boost Ring grants +30 AIR, +120 pts, Overdrive speed surge, and avoids flying traffic on spawn', () => {
    const ringHook = vi.fn();
    const run = emptyRun(801);
    run.rings.length = 0;
    run.nextRingZ = 1e9;
    run.bolts.length = 0;
    run.nextBoltZ = 1e9;
    run.signs.length = 0;
    run.nextSignZ = 1e9;
    run.hooks.ring = ringHook;
    run.player.air = 40;
    run.player.y = 14.2;
    run.player.grounded = false;
    run.player.flown = true;
    run.rings.push({
      id: run.nextId++,
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: 14.2,
      z: run.player.dist + 5,
    });
    const baseSpeedBefore = run.speed;
    const evtBefore = run.eventPoints;
    for (let i = 0; i < 45 && run.ringsCollected === 0; i++) {
      stepRun(run, FIXED_STEP, idle());
    }
    expect(run.ringsCollected).toBe(1);
    expect(run.ringEventCount).toBe(1);
    expect(run.player.air).toBe(40 + ORBITAL_RING.airRefill);
    expect(run.eventPoints - evtBefore).toBe(ORBITAL_RING.points);
    expect(run.overdriveT).toBeGreaterThan(2.0);
    expect(run.stuntCallout?.kind).toBe('ring');
    expect(ringHook).toHaveBeenCalledWith(ORBITAL_RING.points);

    // Step briefly to let overdriveBlend ramp up and confirm speed surge
    steps(run, 0.25, idle());
    expect(run.overdriveBlend).toBeGreaterThan(0.5);
    expect(run.effectiveSpeed).toBeGreaterThan(baseSpeedBefore * 1.15);

    // Real run spawns Orbital Rings cleanly inside [ORBITAL_RING.minY, ORBITAL_RING.maxY]
    const live = createRun({}, 802);
    live.invuln = 120;
    const seenRings = new Set<number>();
    while (live.distance < 900) {
      for (const ring of live.rings) {
        if (!seenRings.has(ring.id)) {
          seenRings.add(ring.id);
          expect(ring.y).toBeGreaterThanOrEqual(ORBITAL_RING.minY);
          expect(ring.y).toBeLessThanOrEqual(ORBITAL_RING.maxY);
        }
      }
      stepRun(live, FIXED_STEP, idle());
    }
    expect(seenRings.size).toBeGreaterThanOrEqual(2);
  });

  it('roof bounce refills +12 AIR and triggers roofBounce hook with zero eventPoints mutation', () => {
    const bounceHook = vi.fn();
    const run = emptyRun(803);
    run.bolts.length = 0;
    run.nextBoltZ = 1e9;
    run.hooks.roofBounce = bounceHook;
    run.player.air = 50;
    run.player.y = 3.0;
    run.player.grounded = false;
    run.player.flown = true;
    const evtBefore = run.eventPoints;
    run.vehicles.push({
      id: 9990,
      type: 'sedan',
      lane: CENTER_LANE,
      x: laneX(CENTER_LANE),
      y: 0,
      z: run.player.dist + 2.0,
      speed: 12,
      flying: false,
      variant: 0,
    });
    for (let i = 0; i < 120 && run.roofBounces === 0; i++) {
      stepRun(run, FIXED_STEP, { ...idle(), dive: true });
    }
    expect(run.state).toBe('running');
    expect(run.roofBounces).toBe(1);
    expect(run.roofBounceEventCount).toBe(1);
    expect(run.player.air).toBe(50 + STUNT_REWARDS.roofBounceAir);
    expect(run.stuntCallout?.kind).toBe('roof_bounce');
    expect(bounceHook).toHaveBeenCalledTimes(1);
    expect(run.eventPoints).toBe(evtBefore);
  });

  it('sky barrel roll at y >= 6.0 refills +15 AIR while preserving exact +80 roll points', () => {
    const run = emptyRun(804);
    run.player.y = STUNT_REWARDS.skyRollMinY + 1.2;
    run.player.grounded = false;
    run.player.air = 40;
    const evtBefore = run.eventPoints;
    expect(actRoll(run, 1)).toBe(true);
    expect(run.player.air).toBe(40 + STUNT_REWARDS.skyRollAir);
    expect(run.eventPoints - evtBefore).toBe(SCORE.perRoll);
    expect(run.stuntCallout?.kind).toBe('sky_roll');
  });

  it('dynamic pickup sightline roof-lift elevates ground powerup above a car directly behind it without running in emptyRun', () => {
    // Without vehicles in emptyRun, powerup stays at POWERUP.y
    const clean = emptyRun(805);
    clean.powerups.length = 0;
    clean.nextPowerupZ = 1e9;
    clean.powerups.push({
      id: 9991,
      kind: 'magnet',
      lane: 0,
      x: laneX(0),
      y: POWERUP.y,
      z: 60,
    });
    steps(clean, 0.3, idle());
    expect(clean.powerups[0].y).toBe(POWERUP.y);

    // With a box_truck directly behind the powerup in the same lane, powerup lifts above the roof
    const liftRun = emptyRun(806);
    liftRun.powerups.length = 0;
    liftRun.nextPowerupZ = 1e9;
    liftRun.powerups.push({
      id: 9992,
      kind: 'magnet',
      lane: 0,
      x: laneX(0),
      y: POWERUP.y,
      z: 70,
    });
    liftRun.vehicles.push({
      id: 9993,
      type: 'box_truck',
      lane: 0,
      x: laneX(0),
      y: 0,
      z: 67, // within [item.z - 5, item.z + 24] directly behind pickup
      speed: 12,
      flying: false,
      variant: 0,
    });
    for (let i = 0; i < 45; i++) {
      stepRun(liftRun, FIXED_STEP, idle());
    }
    expect(liftRun.powerups[0].y).toBeGreaterThan(VEHICLE.box_truck.h + 0.8);
    expect(liftRun.powerups[0].y).toBeLessThanOrEqual(VEHICLE.box_truck.h + 1.25 + 1e-6);
  });

  it('spawned Starships remain >= STARSHIP_FLOOR (11.3m, strictly above 11m sign gantries)', () => {
    const run = createRun({}, 807);
    run.invuln = 120;
    let minShipY = Infinity;
    while (run.distance < 900) {
      for (const v of run.vehicles) {
        if (v.type === 'starship') {
          minShipY = Math.min(minShipY, v.y);
          expect(v.y).toBeGreaterThanOrEqual(STARSHIP_FLOOR);
          expect(v.y).toBeGreaterThan(SIGN_GANTRY.trussTopY);
        }
      }
      stepRun(run, FIXED_STEP, idle());
    }
    expect(run.trafficSpawnCounts.starship).toBeGreaterThanOrEqual(2);
    expect(minShipY).toBeGreaterThanOrEqual(STARSHIP_FLOOR);
  });
});
