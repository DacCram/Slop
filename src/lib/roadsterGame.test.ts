import { describe, expect, it } from 'vitest';
import {
  CHECKPOINT_INTERVAL,
  DEFAULT_HOP_ELEVATION,
  DEFAULT_TILE_HEIGHT,
  DEFAULT_TILE_WIDTH,
  GRID_COLS,
  calculateHopZ,
  checkItemCollection,
  checkLaneCollision,
  computeResponsiveTileSize,
  computeTargetCameraOffset,
  createInitialEngineState,
  generateLane,
  getHopsUntilCheckpoint,
  getStageInfo,
  lerpCameraOffset,
  projectGridTile,
  projectIso,
} from './roadsterGame';

describe('roadsterGame isometric math, physics, and state engine', () => {
  it('computes exact isometric projection coordinates from (row, col)', () => {
    const offset = { x: 200, y: 300 };
    const p0 = projectIso(0, 0, 80, 40, offset);
    expect(p0.isoX).toBe(200);
    expect(p0.isoY).toBe(300);

    // isoX = (col - row) * (tileWidth / 2) + offset.x
    // isoY = (col + row) * (tileHeight / 2) + offset.y
    const p1 = projectIso(2, 5, 80, 40, offset);
    expect(p1.isoX).toBe((5 - 2) * 40 + 200);
    expect(p1.isoY).toBe((5 + 2) * 20 + 300);

    // With 3D hop elevation z
    const pElevated = projectIso(2, 5, 80, 40, offset, 18);
    expect(pElevated.isoX).toBe(p1.isoX);
    expect(pElevated.isoY).toBe(p1.isoY - 18);
  });

  it('projects forward lane rows upward-right in screen space via projectGridTile', () => {
    const offset = { x: 200, y: 400 };
    const start = projectGridTile(0, 4, 80, 40, offset);
    const ahead = projectGridTile(5, 4, 80, 40, offset);

    // Ahead row has higher isoX (right) and smaller isoY (higher up on canvas)
    expect(ahead.isoX).toBeGreaterThan(start.isoX);
    expect(ahead.isoY).toBeLessThan(start.isoY);
  });

  it('calculates sinusoidal 3D hop arc elevation z = sin(progress * PI) * height', () => {
    expect(calculateHopZ(0, DEFAULT_HOP_ELEVATION)).toBeCloseTo(0, 5);
    expect(calculateHopZ(0.5, DEFAULT_HOP_ELEVATION)).toBeCloseTo(DEFAULT_HOP_ELEVATION, 5);
    expect(calculateHopZ(1, DEFAULT_HOP_ELEVATION)).toBeCloseTo(0, 5);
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

    // Player should be centered horizontally and in the lower third (~68%) vertically
    expect(projectedPlayer.isoX).toBeCloseTo(450 * 0.48, 1);
    expect(projectedPlayer.isoY).toBeCloseTo(664 * 0.68, 1);

    const current = { x: 0, y: 0 };
    const step = lerpCameraOffset(current, target, 0.05, 8);
    expect(Math.abs(target.x - step.x)).toBeLessThan(Math.abs(target.x - current.x));
    expect(Math.abs(target.y - step.y)).toBeLessThan(Math.abs(target.y - current.y));
  });

  it('scales tile sizes responsively for 390px mobile and desktop viewports', () => {
    const mobile = computeResponsiveTileSize(390, 664);
    const desktop = computeResponsiveTileSize(900, 700);
    expect(mobile.tileWidth).toBeGreaterThanOrEqual(48);
    expect(mobile.tileHeight).toBeCloseTo(mobile.tileWidth / 2, 2);
    expect(desktop.tileWidth).toBeGreaterThanOrEqual(mobile.tileWidth);
  });

  it('tracks 15-hop flashcard checkpoints and stage progression', () => {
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
  });

  it('collects data chips and golden shields on lanes', () => {
    const lane = generateLane(3, 123);
    lane.items = [
      { col: 4, kind: 'chip', collected: false },
      { col: 6, kind: 'shield', collected: false },
    ];

    const c1 = checkItemCollection(lane, 4);
    expect(c1).toBe('chip');
    expect(lane.items[0].collected).toBe(true);
    expect(checkItemCollection(lane, 4)).toBeNull();

    const c2 = checkItemCollection(lane, 6);
    expect(c2).toBe('shield');
    expect(lane.items[1].collected).toBe(true);
  });

  it('initializes engine state with 3 HP shields, 1.0x multiplier, and pre-populated lanes', () => {
    const state = createInitialEngineState(false, 42);
    expect(state.hp).toBe(3);
    expect(state.multiplier).toBe(1.0);
    expect(state.playerCol).toBe(Math.floor(GRID_COLS / 2));
    expect(state.lanes.size).toBeGreaterThan(20);

    const hyperloopLane = generateLane(8, 42);
    hyperloopLane.type = 'hyperloop';
    hyperloopLane.trainActive = true;
    expect(checkLaneCollision(hyperloopLane, 4).crashed).toBe(true);
  });
});
