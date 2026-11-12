import { describe, expect, it } from 'vitest';
import { AIR, BOLT_SPACING, CENTER_LANE, DISC2X_Y, LANE_COUNT, MULTIPLIER_2X_SECONDS, ROLL, SCORE, SIGN_TEXTS, VEHICLE, laneX } from './constants';
import { createRun, stepRun, advanceRun, actRoll, actHop, actLane, reviveRun, FIXED_STEP, type RunInput, type Run } from './run';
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

  it('spawns 2x discs every 400-600 m in the air; ground never triggers x2, aerial pickup doubles points and retains bestCombo', () => {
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

    // Driving 1200 m on the ground must never trigger 2x.
    const groundRun = emptyRun(7);
    for (let i = 0; i < 6000; i++) {
      stepRun(groundRun, FIXED_STEP, idle());
      groundRun.vehicles.length = 0;
      expect(groundRun.multiplier).toBe(1);
    }
    expect(groundRun.distance).toBeGreaterThan(1200);
    expect(groundRun.bestCombo).toBe(1);

    // Hop/fly pickup of a 2x disc sets 2x, doubles distance + event points, then reverts after 12 s while keeping bestCombo = 2.
    const flyRun = emptyRun(8);
    flyRun.discs.length = 0;
    flyRun.discs.push({ id: flyRun.nextId++, lane: CENTER_LANE, x: laneX(CENTER_LANE), y: DISC2X_Y, z: 50 });
    steps(flyRun, 1.35, idle()); // approach ~38m on the ground (never auto-collected at y=0)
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

  it('includes all six verbatim overhead signs and cycles through all six before repeating', () => {
    expect(SIGN_TEXTS).toEqual([
      { line1: 'Carpool lane closed', line2: 'Try up', arrow: 'up' },
      { line1: 'Brake lights', line2: 'Next 40 miles', arrow: 'down' },
      { line1: 'Sky', line2: 'Next exit', arrow: 'up' },
      { line1: 'Merge?', line2: 'Just fly', arrow: 'up' },
      { line1: 'Honking', line2: 'Does nothing', arrow: null },
      { line1: 'Speed limit', line2: 'Yes', arrow: null },
    ]);
    const run = emptyRun(21);
    const seen: number[] = [];
    for (let i = 0; i < 6000 && seen.length < 6; i++) {
      for (const s of run.signs) {
        if (!seen.includes(s.textIndex)) seen.push(s.textIndex);
      }
      stepRun(run, FIXED_STEP, { ...idle(), accelerate: true });
      run.vehicles.length = 0;
    }
    expect(run.signOrder.slice().sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(seen.sort()).toEqual([0, 1, 2, 3, 4, 5]);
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

  it('landing from flight onto an occupied traffic lane is fatal', () => {
    const run = emptyRun(41);
    run.player.y = 3.0;
    run.player.grounded = false;
    run.player.flown = true;
    run.vehicles.push({
      id: 9001,
      type: 'sedan',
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
    expect(run.state).toBe('dead');
    expect(run.crashed).toBe(true);
    expect(run.deathBy?.id).toBe(9001);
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
});
