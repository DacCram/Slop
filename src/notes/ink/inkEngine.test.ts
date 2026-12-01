import { describe, expect, it, vi } from 'vitest';
import {
  resolveEffectivePressure,
  StrokePointSmoother,
  subdivideStrokePoints,
} from './filter';
import {
  buildStrokeOutline,
  computePointRadius,
  computeSafeBackingScale,
  computeStrokeBBox,
  hitTestStroke,
  resolveStrokeRenderColor,
  splitStrokeByEraser,
  stabilizeHighlighterPoints,
} from './geometry';
import {
  duplicateSelectedStrokes,
  recolorSelectedStrokes,
  selectStrokesByPolygon,
  selectStrokesByRect,
  translateStrokes,
} from './lasso';
import { drawStroke } from './renderer';
import {
  detectAndSnapShape,
  detectScribbleToErase,
  snapPointToRuler,
} from './shapes';
import type { InkPoint, InkStroke } from './types';

describe('Ink Engine - Filter, Curves & Pressure', () => {
  it('subdivides points into smooth Catmull-Rom curve samples', () => {
    const pts: InkPoint[] = [
      { x: 0, y: 0, p: 0.4, tx: 0, ty: 0, t: 0 },
      { x: 20, y: 15, p: 0.6, tx: 0, ty: 0, t: 16 },
      { x: 40, y: 5, p: 0.8, tx: 0, ty: 0, t: 32 },
      { x: 60, y: 20, p: 0.5, tx: 0, ty: 0, t: 48 },
    ];
    const smooth = subdivideStrokePoints(pts);
    expect(smooth.length).toBeGreaterThan(pts.length);
  });

  it('uses responsive hardware pressure for pen and velocity fallback for mouse', () => {
    const light = resolveEffectivePressure(0.15, 'pen', 1.0, true);
    const firm = resolveEffectivePressure(0.8, 'pen', 1.0, true);
    expect(light).toBeCloseTo(0.287, 3);
    expect(firm).toBeCloseTo(0.957, 3);
    expect(firm).toBeGreaterThan(light);

    const slowMouse = resolveEffectivePressure(0.5, 'mouse', 0.05, false);
    const fastMouse = resolveEffectivePressure(0.5, 'mouse', 2.0, false);
    expect(slowMouse).toBeCloseTo(0.809, 3);
    expect(fastMouse).toBeCloseTo(0.384, 3);
    expect(slowMouse).toBeGreaterThan(fastMouse);
  });

  it('StrokePointSmoother tracks stylus without startup lag', () => {
    const smoother = new StrokePointSmoother();
    const p0 = smoother.push(
      { x: 100, y: 100, pressure: 0.2, tiltX: 10, tiltY: -8, t: 1000, pointerType: 'pen' },
      true,
    );
    expect(p0?.x).toBe(100);
    expect(smoother.hasHardwarePressure).toBe(true);

    const p1 = smoother.push({
      x: 120,
      y: 110,
      pressure: 0.8,
      tiltX: 12,
      tiltY: -6,
      t: 1016,
      pointerType: 'pen',
    });
    expect(p1).not.toBeNull();
    // Rate-independent smoothing: a big jump is followed most of the way at once (no startup
    // lag) without overshooting the raw sample.
    expect(p1!.x).toBeGreaterThan(110);
    expect(p1!.x).toBeLessThanOrEqual(120);

    // finish() ends the stroke exactly where the pen lifted.
    const last = smoother.finish({ x: 140, y: 112, pressure: 0.6, tiltX: 0, tiltY: 0, t: 1032, pointerType: 'pen' });
    expect(last).not.toBeNull();
    expect(last!.x).toBeCloseTo(140, 3);
    expect(last!.y).toBeCloseTo(112, 3);
  });
});

describe('Ink Engine - Geometry, Shapes, Lasso & Dark Paper', () => {
  const samplePoints: InkPoint[] = [
    { x: 0, y: 0, p: 0.2, tx: 0, ty: 0, t: 0 },
    { x: 20, y: 0, p: 0.5, tx: 0, ty: 0, t: 16 },
    { x: 40, y: 0, p: 0.9, tx: 0, ty: 0, t: 32 },
    { x: 60, y: 0, p: 0.5, tx: 0, ty: 0, t: 48 },
    { x: 80, y: 0, p: 0.3, tx: 0, ty: 0, t: 64 },
  ];

  it('widens pencil radius when tilted and inverts #000000 to #ffffff on dark paper', () => {
    const upright: InkPoint = { x: 20, y: 20, p: 0.6, tx: 0, ty: 0, t: 10 };
    const tilted: InkPoint = { x: 20, y: 20, p: 0.6, tx: 45, ty: 35, t: 10 };
    expect(computePointRadius(tilted, 'pencil', 3, 20, 80)).toBeGreaterThan(
      computePointRadius(upright, 'pencil', 3, 20, 80) * 1.6,
    );
    expect(resolveStrokeRenderColor('#000000', 'pen', true)).toBe('#ffffff');
    expect(resolveStrokeRenderColor('#fde047', 'highlighter', true)).toBe('#fde047');
  });

  it('recognizes held line and circle shapes and snaps to ruler', () => {
    const linePts: InkPoint[] = [
      { x: 10, y: 10, p: 0.6, tx: 0, ty: 0, t: 0 },
      { x: 50, y: 11, p: 0.6, tx: 0, ty: 0, t: 10 },
      { x: 90, y: 10, p: 0.6, tx: 0, ty: 0, t: 20 },
      { x: 130, y: 12, p: 0.6, tx: 0, ty: 0, t: 30 },
    ];
    const lineRes = detectAndSnapShape(linePts);
    expect(lineRes?.shapeKind).toBe('line');

    const circlePts: InkPoint[] = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 23) * Math.PI * 2;
      return {
        x: 200 + Math.cos(a) * 50,
        y: 200 + Math.sin(a) * 50,
        p: 0.6,
        tx: 0,
        ty: 0,
        t: i * 10,
      };
    });
    const circleRes = detectAndSnapShape(circlePts);
    expect(circleRes?.shapeKind).toBe('ellipse');

    const snapped = snapPointToRuler(120, 130, {
      visible: true,
      cx: 100,
      cy: 100,
      angleDeg: 0,
      length: 300,
    });
    expect(snapped.snapped).toBe(true);
    expect(snapped.y).toBeCloseTo(132, 3);
  });

  it('supports scribble-to-erase, pixel splitting, and lasso transforms', () => {
    const stroke: InkStroke = {
      id: 's1',
      tool: 'pen',
      color: '#000000',
      size: 3,
      opacity: 1,
      points: samplePoints,
      createdAt: 100,
      bbox: computeStrokeBBox(samplePoints, 4),
    };

    expect(hitTestStroke(stroke, 40, 2, 10)).toBe(true);
    expect(splitStrokeByEraser(stroke, 40, 0, 10).length).toBe(2);

    // Scribble back-and-forth over stroke
    const scribble: InkPoint[] = Array.from({ length: 14 }, (_, i) => ({
      x: i % 2 === 0 ? 15 : 65,
      y: i * 1.5 - 5,
      p: 0.6,
      tx: 0,
      ty: 0,
      t: i * 8,
    }));
    expect(detectScribbleToErase(scribble, [stroke])).toEqual(['s1']);

    // Lasso select & transform
    const selected = selectStrokesByRect([stroke], { minX: -10, minY: -10, maxX: 90, maxY: 20 });
    expect(selected).toEqual(['s1']);
    const polySel = selectStrokesByPolygon([stroke], [
      { x: -10, y: -10 },
      { x: 90, y: -10 },
      { x: 90, y: 20 },
      { x: -10, y: 20 },
    ]);
    expect(polySel).toEqual(['s1']);

    const moved = translateStrokes([stroke], new Set(['s1']), 50, 25);
    expect(moved[0].points[0].x).toBe(50);
    const recolored = recolorSelectedStrokes(moved, new Set(['s1']), '#1d4ed8');
    expect(recolored[0].color).toBe('#1d4ed8');
    const duped = duplicateSelectedStrokes(recolored, new Set(['s1']));
    expect(duped.all.length).toBe(2);
    expect(buildStrokeOutline(samplePoints, 'pen', 3).left.length).toBeGreaterThan(2);
    const safeScale = computeSafeBackingScale(1680, 1024);
    expect(safeScale).toBeGreaterThanOrEqual(1);
    expect(safeScale).toBeLessThanOrEqual(3);
    expect(safeScale).toBeLessThanOrEqual(Math.sqrt(12_000_000 / (1680 * 1024)));
  });

  it('renders pre-cutoff pressure-reactive pen ink with entry and exit taper', () => {
    const baseSize = 4;
    const lightPt: InkPoint = { x: 20, y: 20, p: 0.15, tx: 0, ty: 0, t: 10 };
    expect(computePointRadius(lightPt, 'pen', baseSize, 40, 80)).toBeCloseTo(1.273, 3);
    expect(computePointRadius(lightPt, 'pen', baseSize, 0, 80)).toBeCloseTo(0.700, 3);
    expect(computePointRadius(lightPt, 'pen', baseSize, 80, 80)).toBeCloseTo(0.535, 3);
  });

  it('renders highlighter as one round-capped stroke at full opacity (no outline holes)', () => {
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
      lineCap: 'butt',
      lineJoin: 'miter',
      lineWidth: 1,
      strokeStyle: '',
      fillStyle: '',
      globalAlpha: 1,
    };
    const hlStroke: InkStroke = {
      id: 'hl_1',
      tool: 'highlighter',
      color: '#FFF200',
      size: 20,
      opacity: 0.6,
      points: [
        { x: 10, y: 20, p: 0.5, tx: 0, ty: 0, t: 1 },
        { x: 60, y: 22, p: 0.5, tx: 0, ty: 0, t: 16 },
        { x: 120, y: 20, p: 0.5, tx: 0, ty: 0, t: 32 },
      ],
      createdAt: 1,
      bbox: { minX: 0, minY: 0, maxX: 130, maxY: 40 },
    };
    drawStroke(ctx as unknown as CanvasRenderingContext2D, hlStroke);
    expect(ctx.globalAlpha).toBe(1);
    expect(ctx.fill).not.toHaveBeenCalled();
    expect(ctx.stroke).toHaveBeenCalledTimes(1);
    expect(ctx.lineCap).toBe('round');
    expect(ctx.lineJoin).toBe('round');
    expect(ctx.lineWidth).toBe(20);
  });

  it('stabilises a hooked highlighter landing so the stroke cannot fold into a notch', () => {
    // Pencil lands, wobbles backwards 2 units, then sweeps right.
    const pts = [
      { x: 10, y: 20, p: 0.5, tx: 0, ty: 0, t: 1 },
      { x: 8, y: 20.4, p: 0.5, tx: 0, ty: 0, t: 4 },
      { x: 9, y: 20.1, p: 0.5, tx: 0, ty: 0, t: 8 },
      ...Array.from({ length: 30 }, (_, i) => ({ x: 12 + i * 4, y: 20, p: 0.5, tx: 0, ty: 0, t: 12 + i * 4 })),
    ];
    const out = stabilizeHighlighterPoints(pts, 10);
    expect(out.length).toBeGreaterThan(2);
    // Every kept point moves forward along the stroke: no backward hook remains.
    for (let i = 1; i < out.length; i++) expect(out[i].x).toBeGreaterThanOrEqual(out[i - 1].x - 0.01);
    expect(out[out.length - 1].x).toBeCloseTo(pts[pts.length - 1].x, 3);
  });
});
