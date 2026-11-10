import { describe, expect, it } from 'vitest';
import { AIR, CENTER_LANE, LANE_COUNT, ROLL, VEHICLE, laneX } from './constants';
import { createRun, stepRun, advanceRun, actRoll, actHop, actLane, reviveRun, FIXED_STEP, type RunInput, type Run } from './run';
import { createSpawner, generateRow, type RowSlot } from './spawner';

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
});
