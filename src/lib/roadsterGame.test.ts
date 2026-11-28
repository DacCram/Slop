import { describe, expect, it } from 'vitest';
import {
  CAMERA_LOOKAHEAD_ROWS,
  CHECKPOINT_INTERVAL,
  CROSSY_COL_SLANT_Y,
  CROSSY_ROW_SKEW_X,
  DEFAULT_HOP_ELEVATION,
  DEFAULT_TILE_HEIGHT,
  DEFAULT_TILE_WIDTH,
  GRID_COLS,
  HOP_DURATION_SEC,
  HORIZON_DEATH_DISTANCE,
  HORIZON_WARNING_DISTANCE,
  MAX_BUFFERED_HOPS,
  OBSTACLE_FORGIVENESS_MARGIN,
  ROADSTER_FLEET,
  TRAIN_FORGIVENESS_MARGIN,
  WORLD_WRAP_MAX,
  WORLD_WRAP_MIN,
  advanceLaneObstacles,
  calculateHopZ,
  checkItemCollection,
  checkLaneCollision,
  computeCrossyScale,
  computeOrthographicHeadingAngle,
  computeResponsiveTileSize,
  computeTargetCameraOffset,
  createInitialEngineState,
  detectCloseCall,
  easeCrossyHopProgress,
  enqueueSmartRoadsterHop,
  generateLane,
  getClearPositionsFromGrass,
  getHopsUntilCheckpoint,
  getStageInfo,
  isRoadsterMuted,
  lerpCameraOffset,
  lerpShortestAngle,
  loadRoadsterVehicle,
  projectGridTile,
  projectIso,
  projectWorld3D,
  drawPoly3D,
  drawWheel3D,
  drawPlayerFleetVehicle,
  renderRoadsterScene,
  saveRoadsterVehicle,
  setRoadsterMuted,
} from './roadsterGame';

describe('roadsterGame bird-eye projection, physics, and state engine', () => {
  it('computes exact Crossy Road bird-eye projection coordinates from (row, col)', () => {
    const offset = { x: 200, y: 300 };
    const p0 = projectIso(0, 0, 80, 60, offset);
    expect(p0.isoX).toBe(200);
    expect(p0.isoY).toBe(300);

    const p1 = projectIso(2, 5, 80, 60, offset);
    expect(p1.isoX).toBeCloseTo(5 * 80 - 2 * (80 * CROSSY_ROW_SKEW_X) + 200, 4);
    expect(p1.isoY).toBeCloseTo(2 * 60 + 5 * (60 * CROSSY_COL_SLANT_Y) + 300, 4);

    const pElevated = projectIso(2, 5, 80, 60, offset, 18);
    expect(pElevated.isoX).toBeCloseTo(p1.isoX, 4);
    expect(pElevated.isoY).toBeCloseTo(p1.isoY - 18, 4);
  });

  it('projects continuous 3D world vertices (col, row, zPx) via projectWorld3D and renders 3D polygon faces & wheels', () => {
    const metrics = { tileWidth: 68, tileHeight: 52 };
    const cam = { x: 180, y: 420 };

    const center = projectWorld3D(4.0, 2.0, 0, metrics, cam);
    const tileMatch = projectGridTile(2.0, 4.0, 68, 52, cam, 0);
    expect(center.x).toBeCloseTo(tileMatch.isoX, 5);
    expect(center.y).toBeCloseTo(tileMatch.isoY, 5);

    // Fractional local offsets (dx, dy, dz)
    const elevatedNose = projectWorld3D(4.35, 2.42, 14, metrics, cam);
    expect(elevatedNose.x).toBeGreaterThan(center.x);
    expect(elevatedNose.y).toBeLessThan(center.y - 14);

    let fillCalls = 0;
    let strokeCalls = 0;
    const gradientStub = { addColorStop: () => {} };
    const mockCtx = {
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      ellipse: () => {},
      fill: () => {
        fillCalls++;
      },
      stroke: () => {
        strokeCalls++;
      },
      createLinearGradient: () => gradientStub,
      createRadialGradient: () => gradientStub,
    } as unknown as CanvasRenderingContext2D;

    const projectedPts = drawPoly3D(
      mockCtx,
      [
        [3.7, 1.8, 4],
        [4.3, 1.8, 4],
        [4.2, 2.2, 12],
        [3.8, 2.2, 12],
      ],
      {
        metrics,
        cameraOffset: cam,
        gradient: {
          from: [3.7, 1.8, 4],
          to: [4.2, 2.2, 12],
          stops: [
            [0, '#f8fafc'],
            [1, '#cbd5e1'],
          ],
        },
        stroke: '#94a3b8',
        specularEdge: [2, 3],
        specularColor: '#ffffff',
        aoShadow: true,
      },
    );

    expect(projectedPts).toHaveLength(4);
    expect(fillCalls).toBeGreaterThanOrEqual(1);
    expect(strokeCalls).toBeGreaterThanOrEqual(2);

    const wheelHub = drawWheel3D(mockCtx, 4.1, 1.9, 4, 4.5, metrics, cam, {
      rimColor: '#cbd5e1',
      tireColor: '#090d16',
      accentColor: '#38bdf8',
    });
    expect(Number.isFinite(wheelHub.x)).toBe(true);
    expect(Number.isFinite(wheelHub.y)).toBe(true);
  });

  it('projects forward lane rows steeply UP the screen in bird-eye view via projectGridTile', () => {
    const offset = { x: 200, y: 400 };
    const start = projectGridTile(0, 4, 68, 52, offset);
    const ahead = projectGridTile(5, 4, 68, 52, offset);

    expect(ahead.isoX).toBeGreaterThan(start.isoX);
    expect(ahead.isoY).toBeLessThan(start.isoY);
    // In bird's-eye view, vertical upward travel (-dy) is much larger than horizontal skew (+dx)
    expect(Math.abs(ahead.isoY - start.isoY)).toBeGreaterThan(
      Math.abs(ahead.isoX - start.isoX) * 2.5,
    );
  });

  it('calculates sinusoidal 3D hop arc elevation and Crossy Road squash-and-stretch scale', () => {
    expect(calculateHopZ(0, DEFAULT_HOP_ELEVATION)).toBeCloseTo(0, 5);
    expect(calculateHopZ(0.5, DEFAULT_HOP_ELEVATION)).toBeCloseTo(DEFAULT_HOP_ELEVATION, 5);
    expect(calculateHopZ(1, DEFAULT_HOP_ELEVATION)).toBeCloseTo(0, 5);

    // Pre-hop posie squash
    const posie = computeCrossyScale(1, true, 0);
    expect(posie.scaleX).toBeGreaterThan(1);
    expect(posie.scaleY).toBeLessThan(1);

    // Mid-air stretch
    const midAir = computeCrossyScale(0.5, false, 0);
    expect(midAir.scaleY).toBeGreaterThan(1);
    expect(midAir.scaleX).toBeLessThan(1);

    // Landing bounce
    const bounce = computeCrossyScale(1, false, 0.07);
    expect(bounce.scaleX).toBeGreaterThan(1);
  });

  it('smoothly interpolates camera offsets to center player in lower third of canvas', () => {
    const target = computeTargetCameraOffset(
      4,
      4,
      450,
      664,
      DEFAULT_TILE_WIDTH,
      DEFAULT_TILE_HEIGHT,
    );
    const projectedPlayer = projectGridTile(
      4,
      4,
      DEFAULT_TILE_WIDTH,
      DEFAULT_TILE_HEIGHT,
      target,
    );

    expect(projectedPlayer.isoX).toBeCloseTo(450 * 0.48, 1);
    expect(projectedPlayer.isoY).toBeCloseTo(664 * 0.68, 1);

    const current = { x: 0, y: 0 };
    const step = lerpCameraOffset(current, target, 0.05, 8);
    expect(Math.abs(target.x - step.x)).toBeLessThan(Math.abs(target.x - current.x));
    expect(Math.abs(target.y - step.y)).toBeLessThan(Math.abs(target.y - current.y));
  });

  it('scales bird-eye tile sizes responsively for 390px mobile and desktop viewports', () => {
    const mobile = computeResponsiveTileSize(390, 664);
    const desktop = computeResponsiveTileSize(900, 700);
    expect(mobile.tileWidth).toBeGreaterThanOrEqual(48);
    expect(mobile.tileHeight).toBe(Math.round(mobile.tileWidth * 0.76));
    expect(desktop.tileWidth).toBeGreaterThanOrEqual(mobile.tileWidth);
  });

  it('tracks 15-hop flashcard checkpoints, stage progression, and SpaceX/Tesla fleet persistence', () => {
    expect(CHECKPOINT_INTERVAL).toBe(15);
    expect(getHopsUntilCheckpoint(0)).toBe(15);
    expect(getHopsUntilCheckpoint(5)).toBe(10);
    expect(getHopsUntilCheckpoint(14)).toBe(1);
    expect(getHopsUntilCheckpoint(15)).toBe(15);

    const stage1 = getStageInfo(0);
    expect(stage1.fullLabel).toBe('STAGE 01: THE OUTER HIGHWAY');
    const stage2 = getStageInfo(15);
    expect(stage2.stageNumber).toBe(2);
    expect(stage2.fullLabel).toContain('STAGE 02:');

    expect(ROADSTER_FLEET.map((v) => v.id)).toEqual([
      'roadster',
      'cybertruck',
      'starship',
      'optimus',
    ]);
    saveRoadsterVehicle('cybertruck');
    expect(loadRoadsterVehicle()).toBe('cybertruck');
    saveRoadsterVehicle('roadster');
    expect(loadRoadsterVehicle()).toBe('roadster');

    setRoadsterMuted(true);
    expect(isRoadsterMuted()).toBe(true);
    setRoadsterMuted(false);
    expect(isRoadsterMuted()).toBe(false);
  });

  it('collects FSD data chips on lanes', () => {
    const lane = generateLane(3, 123);
    lane.items = [
      { col: 4, kind: 'chip', collected: false },
    ];

    const c1 = checkItemCollection(lane, 4);
    expect(c1).toBe('chip');
    expect(lane.items[0].collected).toBe(true);
    expect(checkItemCollection(lane, 4)).toBeNull();
  });

  it('initializes engine state with 1 life (like Crossy Road), 1.0x multiplier, and pre-populated lanes', () => {
    const state = createInitialEngineState(false, 42);
    expect(state.hp).toBe(1);
    expect(state.multiplier).toBe(1.0);
    expect(state.playerCol).toBe(Math.floor(GRID_COLS / 2));
    expect(state.lanes.size).toBeGreaterThan(20);

    const hyperloopLane = generateLane(8, 42);
    hyperloopLane.type = 'hyperloop';
    hyperloopLane.trainActive = true;
    expect(checkLaneCollision(hyperloopLane, 4).crashed).toBe(true);
  });

  it('generates all 5 lane varieties (plaza, hazard, highway, hyperloop, canal) across a 60-row run', () => {
    const seenTypes = new Set<string>();
    for (let r = 0; r <= 60; r++) {
      const lane = generateLane(r, 777);
      seenTypes.add(lane.type);
      if (r > 0 && r % CHECKPOINT_INTERVAL === 0) {
        expect(lane.type).toBe('plaza');
        expect(lane.trees.length).toBe(0);
      }
    }
    expect(seenTypes.has('plaza')).toBe(true);
    expect(seenTypes.has('hazard')).toBe(true);
    expect(seenTypes.has('highway')).toBe(true);
    expect(seenTypes.has('hyperloop')).toBe(true);
    expect(seenTypes.has('canal')).toBe(true);
  });

  it('renders the 2.5D Starbase Midnight scene and all 4 SpaceX/Tesla 3D Fleet vehicles cleanly on Canvas 2D', () => {
    const colorStops: string[] = [];
    const gradientStub = {
      addColorStop: (_offset: number, color: string) => {
        colorStops.push(color);
      },
    };
    const mockCtx = {
      clearRect: () => {},
      fillRect: () => {},
      strokeRect: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      arc: () => {},
      arcTo: () => {},
      ellipse: () => {},
      fill: () => {},
      stroke: () => {},
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      fillText: () => {},
      setLineDash: () => {},
      createLinearGradient: () => gradientStub,
      createRadialGradient: () => gradientStub,
    } as unknown as CanvasRenderingContext2D;

    for (const vehicle of ROADSTER_FLEET) {
      const state = createInitialEngineState(false, 99, vehicle.id);
      state.hopProgress = 0.5;
      state.hopZ = calculateHopZ(0.5);
      state.thrustBurstTimer = 0.1;
      state.invulnerableTimer = 0.5;
      state.particles.push({
        x: 4,
        y: 0,
        z: 8,
        vx: 0,
        vy: -1.5,
        life: 0.05,
        maxLife: 0.25,
        color: '#38bdf8',
        size: 2.5,
        kind: 'thruster',
      });
      state.floatingTexts.push({
        id: 1,
        row: 0,
        col: 4,
        z: 24,
        text: '+5 FSD CHIP',
        color: '#2dd4bf',
        life: 0.1,
        maxLife: 0.8,
      });

      const hyperloopWarn = generateLane(2, 99);
      hyperloopWarn.type = 'hyperloop';
      hyperloopWarn.warningTimer = 2.6;
      hyperloopWarn.trainActive = false;
      state.lanes.set(2, hyperloopWarn);

      const hyperloopTrain = generateLane(3, 99);
      hyperloopTrain.type = 'hyperloop';
      hyperloopTrain.warningTimer = 3.8;
      hyperloopTrain.trainActive = true;
      hyperloopTrain.trainPosition = 3.5;
      state.lanes.set(3, hyperloopTrain);

      expect(() =>
        renderRoadsterScene(mockCtx, state, 390, 664, 1200),
      ).not.toThrow();

      expect(() =>
        drawPlayerFleetVehicle(mockCtx, state, 68, 52, { x: 200, y: 400 }, 1200),
      ).not.toThrow();
    }

    // Verify pearlescent white (#f8fafc) and cold-gas cyan (#38bdf8) stops were used
    expect(colorStops).toContain('#f8fafc');
    expect(colorStops).toContain('#38bdf8');
  });

  it('spawns cars and logs across the 22-column Expo-Crossy-Road span [-7, 15] without phantom edge wrapping', () => {
    for (let r = 3; r <= 45; r++) {
      const lane = generateLane(r, 555);
      if (lane.type === 'highway') {
        expect(lane.obstacles.length).toBeGreaterThanOrEqual(2);
        expect(lane.obstacles.length).toBeLessThanOrEqual(3);
      } else if (lane.type === 'canal' && lane.waterMode === 'log') {
        expect(lane.obstacles.length).toBe(3);
        // At least one log is always immediately accessible inside playable corridor 0..8
        const hasPlayableLog = lane.obstacles.some(
          (obs) => obs.x + obs.width > 0.5 && obs.x < GRID_COLS - 0.5,
        );
        expect(hasPlayableLog).toBe(true);
      }
    }

    // Verify a truck exiting col 8 (x = 8.1, width = 1.85) does NOT phantom-collide at col 0
    const highway = generateLane(4, 111);
    highway.type = 'highway';
    highway.speed = 2.0;
    highway.obstacles = [{ x: 8.1, width: 1.85, kind: 'semi', color: '#fff' }];
    expect(checkLaneCollision(highway, 0).crashed).toBe(false);

    // Advance past WORLD_WRAP_MAX (15) and verify wrap to WORLD_WRAP_MIN (-7)
    highway.obstacles[0].x = WORLD_WRAP_MAX - 0.2;
    advanceLaneObstacles(highway, 0.5);
    expect(highway.obstacles[0].x).toBeGreaterThanOrEqual(WORLD_WRAP_MIN);
    expect(highway.obstacles[0].x).toBeLessThan(WORLD_WRAP_MIN + 2);
  });

  it('coordinates adjacent grass and lilypad water rows to guarantee a winnable path (CrossyGame.ts / Water.ts)', () => {
    const grassLane = generateLane(3, 321);
    grassLane.type = 'plaza';
    grassLane.trees = [0, 1, 2, 4, 5, 6, 7, 8]; // Only col 3 is clear
    const clearCols = getClearPositionsFromGrass(grassLane);
    expect(clearCols).toEqual([3]);

    // Row 8 % 4 === 0 generates a lilypad row when previous lane is not lilypad
    const lilyLane = generateLane(8, 321, grassLane);
    if (lilyLane.type === 'canal' && lilyLane.waterMode === 'lilypad') {
      expect(lilyLane.lilyPadPositions).toContain(3);
      expect(checkLaneCollision(lilyLane, 3).crashed).toBe(false);
    }

    // And a grass lane generated after a lilypad lane never places a tree on lilyPadPositions
    const fakeLilyLane = generateLane(4, 100);
    fakeLilyLane.type = 'canal';
    fakeLilyLane.waterMode = 'lilypad';
    fakeLilyLane.lilyPadPositions = [2, 5];

    for (let seed = 1; seed <= 30; seed++) {
      const nextLane = generateLane(5, seed * 97, fakeLilyLane);
      if (nextLane.type === 'plaza' || nextLane.type === 'hazard') {
        expect(nextLane.trees).not.toContain(2);
        expect(nextLane.trees).not.toContain(5);
      }
    }
  });

  it('drives SpaceX Starship trains across hyperloop tracks with position-accurate collision', () => {
    const starshipLane = generateLane(7, 888);
    starshipLane.type = 'hyperloop';
    starshipLane.speed = 28;
    starshipLane.trainWidth = 11;
    starshipLane.warningTimer = 3.15;
    starshipLane.trainActive = false;

    // Step across 3.2s threshold to launch the Starship from left (-14) toward right (+13)
    const { starshipJustLaunched } = advanceLaneObstacles(starshipLane, 0.1);
    expect(starshipJustLaunched).toBe(true);
    expect(starshipLane.trainActive).toBe(true);
    expect(starshipLane.trainMoving).toBe(true);

    // At 3.25s (just launched at x ~ -13), col 7 on the far right is still safe!
    expect(checkLaneCollision(starshipLane, 7).crashed).toBe(false);

    // At 3.85s (mid-pass), Starship spans the middle of the corridor -> col 4 collides!
    advanceLaneObstacles(starshipLane, 0.6);
    const midHit = checkLaneCollision(starshipLane, 4);
    expect(midHit.crashed).toBe(true);
    expect(midHit.reason).toContain('SpaceX Starship');

    // Past 4.5s, Starship completes flyby and resets track to safe
    advanceLaneObstacles(starshipLane, 0.8);
    expect(starshipLane.trainActive).toBe(false);
    expect(checkLaneCollision(starshipLane, 4).crashed).toBe(false);
  });

  it('implements Expo-Crossy-Road two-phase hop easing, forgiving bumper hitboxes, and per-row traffic spacing variety', () => {
    expect(HOP_DURATION_SEC).toBeCloseTo(0.19, 4);
    expect(MAX_BUFFERED_HOPS).toBe(4);
    expect(CAMERA_LOOKAHEAD_ROWS).toBeCloseTo(0.85, 4);
    expect(HORIZON_WARNING_DISTANCE).toBeLessThan(HORIZON_DEATH_DISTANCE);

    // Two-phase hop easing: 0 -> 0.75 at midpoint (0.5), 0.75 -> 1.0 at landing (1.0)
    expect(easeCrossyHopProgress(0)).toBeCloseTo(0, 5);
    expect(easeCrossyHopProgress(0.5)).toBeCloseTo(0.75, 5);
    expect(easeCrossyHopProgress(1)).toBeCloseTo(1, 5);

    // Forgiving bumper collision: near-miss at edge of col 3 (x = 3.72 -> trimmed left = 3.84 > playerRight 3.80) is forgiven
    const highway = generateLane(4, 222);
    highway.type = 'highway';
    highway.obstacles = [
      { x: 3.72, width: 1.15, kind: 'coupe', color: '#e11d48' },
    ];
    expect(OBSTACLE_FORGIVENESS_MARGIN).toBeCloseTo(0.12, 4);
    expect(checkLaneCollision(highway, 3).crashed).toBe(false);

    // Solid tile overlap at col 3 (x = 3.15) registers a hit accurately
    highway.obstacles = [
      { x: 3.15, width: 1.15, kind: 'coupe', color: '#e11d48' },
    ];
    expect(checkLaneCollision(highway, 3).crashed).toBe(true);
  });

  it('proves collision forgiveness boundaries for highway vehicles (0.12), Starship trains (0.18), and canal barges (+0.30)', () => {
    expect(OBSTACLE_FORGIVENESS_MARGIN).toBe(0.12);
    expect(TRAIN_FORGIVENESS_MARGIN).toBe(0.18);

    // 1. Highway vehicle graze vs hit at playerCol = 4 (player hitbox [4.20, 4.80]):
    // Right-side graze: coupe at x = 4.70 (raw overlap with [4.20, 4.80] is 0.10 < 0.12; trimmed obsLeft = 4.82 > 4.80) -> NO collision
    const highway = generateLane(4, 333);
    highway.type = 'highway';
    highway.obstacles = [{ x: 4.70, width: 1.15, kind: 'coupe', color: '#e11d48' }];
    expect(checkLaneCollision(highway, 4).crashed).toBe(false);

    // Left-side tailfin graze: coupe at x = 3.13 (raw right edge = 4.28, raw overlap with 4.20 is 0.08 < 0.12; trimmed obsRight = 4.16 < 4.20) -> NO collision
    highway.obstacles = [{ x: 3.13, width: 1.15, kind: 'coupe', color: '#e11d48' }];
    expect(checkLaneCollision(highway, 4).crashed).toBe(false);

    // Exceeding 0.12 margin: coupe at x = 4.62 (raw overlap is 0.18 > 0.12; trimmed obsLeft = 4.74 < 4.80) -> COLLISION
    highway.obstacles = [{ x: 4.62, width: 1.15, kind: 'coupe', color: '#e11d48' }];
    expect(checkLaneCollision(highway, 4).crashed).toBe(true);

    // 2. Starship train graze vs hit at playerCol = 4 (player hitbox [4.20, 4.80], trainWidth = 11):
    // Nose graze: trainPosition = 4.65 (raw nose at 4.65 overlaps 4.80 by 0.15 < 0.18; trimmed trainLeft = 4.83 > 4.80) -> NO collision
    const hyperloop = generateLane(6, 333);
    hyperloop.type = 'hyperloop';
    hyperloop.trainActive = true;
    hyperloop.trainMoving = true;
    hyperloop.trainWidth = 11;
    hyperloop.trainPosition = 4.65;
    expect(checkLaneCollision(hyperloop, 4).crashed).toBe(false);

    // Nose hit exceeding 0.18 margin: trainPosition = 4.55 (raw overlap 0.25 > 0.18; trimmed trainLeft = 4.73 < 4.80) -> COLLISION
    hyperloop.trainPosition = 4.55;
    expect(checkLaneCollision(hyperloop, 4).crashed).toBe(true);

    // 3. Canal barge landing forgiveness (+0.30 at each end of barge, player center = playerCol + 0.50 = 4.50):
    // Barge at x = 1.95, width = 2.65 -> raw right end is 4.60, forgiven right end is 4.90.
    // If barge is at x = 1.62, width = 2.65 -> raw right end is 4.27 (player center 4.50 is 0.23 past raw end, within +0.30 forgiveness -> SAFE landing!)
    const canal = generateLane(9, 333);
    canal.type = 'canal';
    canal.waterMode = 'log';
    canal.speed = 1.5;
    canal.obstacles = [{ x: 1.62, width: 2.65, kind: 'barge', color: '#38bdf8' }];
    const bargeGrazeLanding = checkLaneCollision(canal, 4);
    expect(bargeGrazeLanding.crashed).toBe(false);
    expect(bargeGrazeLanding.bargeCarrySpeed).toBe(1.5);

    // Outside +0.30 barge forgiveness: barge at x = 1.45, width = 2.65 -> raw right end is 4.10, forgiven right end is 4.40 < 4.50 -> DROWNS
    canal.obstacles = [{ x: 1.45, width: 2.65, kind: 'barge', color: '#38bdf8' }];
    expect(checkLaneCollision(canal, 4).crashed).toBe(true);
  });

  it('buffers smart 2-slot directional combos while capping same-direction spam at 1', () => {
    const sameDirQueue: Array<[number, number]> = [];
    for (let i = 0; i < 6; i++) {
      enqueueSmartRoadsterHop(sameDirQueue, 1, 0, 2);
    }
    expect(sameDirQueue).toEqual([[1, 0]]);

    const dodgeQueue: Array<[number, number]> = [];
    enqueueSmartRoadsterHop(dodgeQueue, 0, -1, 2);
    enqueueSmartRoadsterHop(dodgeQueue, 1, 0, 2);
    expect(dodgeQueue).toEqual([
      [0, -1],
      [1, 0],
    ]);

    const comboQueue: Array<[number, number]> = [];
    enqueueSmartRoadsterHop(comboQueue, 1, 0, 2);
    enqueueSmartRoadsterHop(comboQueue, 1, 0, 2); // capped duplicate
    enqueueSmartRoadsterHop(comboQueue, 0, 1, 2); // distinct dodge preserved
    expect(comboQueue).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });

  it('computes orthographic world-axis screen headings, smooth shortest-angle yaw, and un-inverted squash-and-stretch axes', () => {
    const state = createInitialEngineState(false, 42);
    expect(state.renderFacingAngle).toBe(state.facingAngle);

    const tileW = 68;
    const tileH = 52;
    const origin = projectGridTile(0, 0, tileW, tileH, { x: 0, y: 0 });
    const fwdPt = projectGridTile(1, 0, tileW, tileH, { x: 0, y: 0 });
    const rightPt = projectGridTile(0, 1, tileW, tileH, { x: 0, y: 0 });
    const leftPt = projectGridTile(0, -1, tileW, tileH, { x: 0, y: 0 });
    const backPt = projectGridTile(-1, 0, tileW, tileH, { x: 0, y: 0 });

    expect(computeOrthographicHeadingAngle(0, tileW, tileH)).toBeCloseTo(
      Math.atan2(fwdPt.isoY - origin.isoY, fwdPt.isoX - origin.isoX),
      5,
    );
    expect(computeOrthographicHeadingAngle(Math.PI / 2, tileW, tileH)).toBeCloseTo(
      Math.atan2(rightPt.isoY - origin.isoY, rightPt.isoX - origin.isoX),
      5,
    );
    expect(computeOrthographicHeadingAngle(-Math.PI / 2, tileW, tileH)).toBeCloseTo(
      Math.atan2(leftPt.isoY - origin.isoY, leftPt.isoX - origin.isoX),
      5,
    );
    expect(computeOrthographicHeadingAngle(Math.PI, tileW, tileH)).toBeCloseTo(
      Math.atan2(backPt.isoY - origin.isoY, backPt.isoX - origin.isoX),
      5,
    );

    // Shortest-angle wrap across -PI/+PI
    const yawStep = lerpShortestAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.016, 26);
    expect(Math.abs(yawStep)).toBeGreaterThan(2.9);

    // Verify drawPlayerFleetVehicle applies scaleY along forward +X and scaleX along lateral Y
    const scaleCalls: Array<[number, number]> = [];
    const gradStub = { addColorStop: () => {} };
    const spyCtx = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: (sx: number, sy: number) => {
        scaleCalls.push([sx, sy]);
      },
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      arc: () => {},
      arcTo: () => {},
      ellipse: () => {},
      fill: () => {},
      stroke: () => {},
      fillRect: () => {},
      createLinearGradient: () => gradStub,
      createRadialGradient: () => gradStub,
    } as unknown as CanvasRenderingContext2D;

    state.hopProgress = 1;
    state.isPreparingHop = true;
    drawPlayerFleetVehicle(spyCtx, state, 68, 52, { x: 200, y: 400 }, 100);
    // Crouch: nose (+X) squashes (scaleY = 0.78 < 1), lateral (+Y) widens (scaleX = 1.18 > 1)
    expect(scaleCalls[0][0]).toBeCloseTo(0.78, 3);
    expect(scaleCalls[0][1]).toBeCloseTo(1.18, 3);

    scaleCalls.length = 0;
    state.isPreparingHop = false;
    state.hopProgress = 0.5;
    drawPlayerFleetVehicle(spyCtx, state, 68, 52, { x: 200, y: 400 }, 100);
    // Airborne: nose (+X) elongates (scaleY = 1.22 > 1), lateral (+Y) narrows (scaleX = 0.88 < 1)
    expect(scaleCalls[0][0]).toBeCloseTo(1.22, 3);
    expect(scaleCalls[0][1]).toBeCloseTo(0.88, 3);
  });

  it('detects tight close-call near-misses on highways and hyperloop rails', () => {
    const highway = generateLane(4, 101);
    highway.type = 'highway';
    // Player hitbox [4.20, 4.80]; coupe trimmed left = 4.82 + 0.12 = 4.94 -> clearance = 0.14 (< 0.25)
    highway.obstacles = [{ x: 4.82, width: 1.15, kind: 'coupe', color: '#e11d48' }];
    expect(detectCloseCall(highway, 4)).toBe(true);

    // Wide clearance >= 0.25 -> no close call
    highway.obstacles = [{ x: 5.5, width: 1.15, kind: 'coupe', color: '#e11d48' }];
    expect(detectCloseCall(highway, 4)).toBe(false);

    // Direct collision -> not a close call
    highway.obstacles = [{ x: 4.1, width: 1.15, kind: 'coupe', color: '#e11d48' }];
    expect(detectCloseCall(highway, 4)).toBe(false);
  });
});
