import { describe, expect, it } from 'vitest';
import { attachNormalizedCoordinates, resolveStrokeToPageRect, type PlacedPageRect } from './coordinates';
import { computeStrokeBBox } from './geometry';
import { tidyStroke } from './tidy';
import type { InkPoint, InkStroke } from './types';

function wobblyStroke(offsetX = 0, offsetY = 0): InkStroke {
  const pts: InkPoint[] = [];
  for (let i = 0; i <= 120; i++) {
    const x = offsetX + 100 + i * 0.8;
    const y = offsetY + 200 + Math.sin(i * 1.7) * 0.7;
    pts.push({ x, y, p: 0.6, tx: 0, ty: 0, t: i * 4 });
  }
  return {
    id: 'stk_test',
    tool: 'pen',
    color: '#111111',
    size: 3,
    opacity: 1,
    points: pts,
    createdAt: 1,
    bbox: computeStrokeBBox(pts, 4),
  };
}

const maxDev = (pts: InkPoint[], y0: number) => Math.max(...pts.map((p) => Math.abs(p.y - y0)));

describe('tidyStroke', () => {
  it('straightens a wobbly world-space pen stroke without moving it', () => {
    const s = wobblyStroke();
    const out = tidyStroke(s, [], 1);
    expect(out.id).toBe(s.id);
    expect(maxDev(out.points, 200)).toBeLessThan(maxDev(s.points, 200) * 0.5);
    expect(out.points[0]).toEqual(s.points[0]);
    expect(out.points[out.points.length - 1]).toEqual(s.points[s.points.length - 1]);
  });

  it('keeps page-anchored strokes pinned to their printout page', () => {
    const rect: PlacedPageRect = {
      printoutId: 'pr_1',
      pageIndex: 0,
      x: 40,
      y: 100,
      width: 760,
      height: 1075,
      rawWidthPt: 595,
      rawHeightPt: 842,
    };
    const anchored = attachNormalizedCoordinates(wobblyStroke(), [rect]);
    expect(anchored.coordSpace).toBe('normalized-page');

    const out = tidyStroke(anchored, [rect], 1.4);
    expect(out.coordSpace).toBe('normalized-page');
    expect(out.printoutId).toBe('pr_1');
    // Normalised points and world points agree after the tidy.
    const reResolved = resolveStrokeToPageRect(out, [rect]);
    reResolved.points.forEach((p, i) => {
      expect(p.x).toBeCloseTo(out.points[i].x, 6);
      expect(p.y).toBeCloseTo(out.points[i].y, 6);
    });
    // The stroke is straighter but still where it was drawn.
    expect(maxDev(out.points, 200)).toBeLessThan(maxDev(anchored.points, 200) * 0.5);
    expect(Math.abs(out.points[0].x - anchored.points[0].x)).toBeLessThan(0.01);
    expect(Math.abs(out.points[0].y - anchored.points[0].y)).toBeLessThan(0.01);
    // Moving the page moves the tidied stroke with it.
    const moved = resolveStrokeToPageRect(out, [{ ...rect, y: rect.y + 500 }]);
    expect(moved.points[0].y - out.points[0].y).toBeCloseTo(500, 4);
  });

  it('leaves highlighter strokes and snapped shapes alone', () => {
    const hl = { ...wobblyStroke(), tool: 'highlighter' as const };
    expect(tidyStroke(hl, [], 1)).toBe(hl);
    const shape = { ...wobblyStroke(), shapeKind: 'line' as InkStroke['shapeKind'] };
    expect(tidyStroke(shape, [], 1)).toBe(shape);
  });
});
